/**
 * Mails to many customers that go out in portions. Whom one is for is settled
 * when it begins, and looked at again when their turn comes: whoever has
 * closed the account or wants no news any more does not get it.
 */
import {
  and,
  count,
  desc,
  eq,
  exists,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  not,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, DateTime, Duration, Effect, HashSet, Number as Num, Option, Order, pipe, Stream, Struct } from "effect";

import {
  type CampaignCopy,
  type CampaignEntry,
  type CampaignFilter,
  type CampaignInput,
  type CampaignProgress,
  type CampaignResumption,
  type CampaignStatus,
  type CampaignStep,
  type CampaignView,
  openStatus,
  type Reach,
  type Reached,
  type ReachedInSteps,
  type Reader,
  type ReaderFilter,
  type Readership,
  type Reaction,
  type ReceiptState,
  restingStatus,
  type SkipReason,
  stageOf,
  stepsFrom,
  undoWithin,
} from "#domain/Campaigns";
import { eachOf } from "#domain/Conditions";
import type { CampaignFileId, CampaignId, CustomerId, MailId, PromotionId } from "#domain/Ids";
import { needsConsent } from "#domain/Message";
import { oneMore, pageOf } from "#domain/Page";
import type { Receipt, ReceiptFilter, ReceiptSelection } from "#domain/Receipts";
import { maxAttachments } from "#domain/Support";
import { variablesOf } from "#domain/Templates";
import type { Halt } from "#domain/Trouble";

import { actingAdmin, Actor, system } from "./Actor.ts";
import { requireOpen, sending, type StoredFile } from "./Attachments.ts";
import { ofCustomers } from "./Conditions.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, containing } from "./database/Search.ts";
import { mailKept, mailStaff } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import { checkAll } from "./mail/Template.ts";
import { admit, hadNews, isReader, isSought } from "./News.ts";
import { asked, audit, auditWork, first, known, Office, onItsOwn, operation } from "./Operation.ts";
import * as OrderIncome from "./OrderIncome.ts";
import * as Receipts from "./Receipts.ts";
import * as Senders from "./Senders.ts";
import { permitted } from "./Staff.ts";
import { troubleOf } from "./Trouble.ts";

const {
  campaignExclusions: exclusions,
  campaignFiles,
  campaignRecipients: recipients,
  campaigns,
  customers,
  emailLogs,
  orders,
} = tables;

type Campaign = typeof campaigns.$inferSelect;

/**
 * Whether the last mail to the address of a customer came back. Mail servers think less of a sender who goes on writing
 * to nobody. A mail that arrives there, such as one about an invoice, or another address ends it.
 */
const comesBack = Effect.gen(function* () {
  const { read } = yield* Database;
  const later = alias(emailLogs, "later");
  return exists(
    read
      .select({ one: sql`1` })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.recipient, customers.email),
          isNotNull(emailLogs.returned),
          notExists(
            read
              .select({ one: sql`1` })
              .from(later)
              .where(
                and(
                  eq(later.customerId, customers.id),
                  eq(later.recipient, customers.email),
                  gt(later.id, emailLogs.id),
                  isNotNull(later.sentAt),
                  isNull(later.returned),
                ),
              ),
          ),
        ),
      ),
  );
});

/** Whom some conditions mean, and why not everybody of them gets the mail. Closed accounts are never meant. */
const meantBy = Effect.fnUntraced(function* ({ conditions, kind }: typeof Reach.Type) {
  const { today } = yield* Office;
  const returns = yield* comesBack;
  const isUnwanted = needsConsent(kind)
    ? sql`when ${eq(customers.marketing, "none")} then 'news' when ${hadNews(today)} then 'quarter'`
    : undefined;
  return {
    isMeant: and(isReader("notice"), yield* ofCustomers(conditions)),
    skipped: sql<SkipReason | null>`case ${isUnwanted} when ${returns} then 'returned' end`,
  };
});

/** How many customers would get a mail now, and how many each condition leaves. */
export const reach = Effect.fn("Campaigns.reach")(function* (asking: typeof Reach.Type) {
  const { read } = yield* Database;
  const { isMeant, skipped } = yield* meantBy(asking);
  const found = yield* read
    .select({
      customers: sql`count(*) filter (where ${skipped} is null)`.mapWith(Number),
      skipped: sql`count(*) filter (where ${skipped} is not null)`.mapWith(Number),
    })
    .from(customers)
    .where(isMeant);
  const each = eachOf(asking.conditions);
  const met = yield* Effect.forEach(each, ofCustomers);
  const steps = yield* Effect.forEach(
    each,
    (condition, index) =>
      Effect.map(read.$count(customers, and(isReader("notice"), ...Array.take(met, index + 1))), (left) => ({
        condition,
        customers: left,
      })),
    { concurrency: 3 },
  );
  return {
    ...Option.getOrElse(Array.head(found), (): Reached => ({ customers: 0, skipped: 0 })),
    steps,
  } satisfies ReachedInSteps;
});

/** Those whom staff have left out of a campaign. */
const isExcluded = Effect.fnUntraced(function* (id: CampaignId) {
  const { read } = yield* Database;
  return exists(
    read
      .select({ one: sql`1` })
      .from(exclusions)
      .where(and(eq(exclusions.campaignId, id), eq(exclusions.customerId, customers.id))),
  );
});

const reading = {
  columns: { id: true, conditions: true, kind: true },
} as const;

/** Whom a campaign would go to if it began now, and in which languages they read. */
export const readership = Effect.fn("Campaigns.readership")(function* (id: CampaignId) {
  const { read } = yield* Database;
  const campaign = yield* asked(read.query.campaigns.findFirst({ ...reading, where: { id } }));
  const { isMeant, skipped } = yield* meantBy(campaign);
  const isLeftOut = yield* isExcluded(id);
  const readers = read.$with("readers").as(
    read
      .select({
        language: customers.language,
        skipped: skipped.as("skipped"),
        excluded: sql`${isLeftOut}`.as("excluded"),
      })
      .from(customers)
      .where(isMeant),
  );
  const found = yield* read
    .with(readers)
    .select({
      language: readers.language,
      customers: sql`count(*) filter (where ${readers.skipped} is null and not ${readers.excluded})`.mapWith(Number),
      skipped: sql`count(*) filter (where ${readers.skipped} is not null and not ${readers.excluded})`.mapWith(Number),
      excluded: sql`count(*) filter (where ${readers.excluded})`.mapWith(Number),
    })
    .from(readers)
    .groupBy(readers.language);
  const sum = (of: "customers" | "excluded" | "skipped") => Num.sumAll(Array.map(found, Struct.get(of)));
  const reached = Array.filter(found, (each) => each.customers > 0);
  return {
    customers: sum("customers"),
    skipped: sum("skipped"),
    excluded: sum("excluded"),
    languages: Array.sort(
      Array.map(reached, Struct.pick(["language", "customers"])),
      Order.mapInput(Order.flip(Order.Number), ({ customers: number }: { readonly customers: number }) => number),
    ),
  } satisfies Readership;
});

/** Those who would get a campaign now, those who are passed over, or those who were left out. */
export const readers = Effect.fn("Campaigns.readers")(function* (
  id: CampaignId,
  { before, kind, limit, search }: ReaderFilter,
) {
  const { read } = yield* Database;
  const campaign = yield* asked(read.query.campaigns.findFirst({ ...reading, where: { id } }));
  const { isMeant, skipped } = yield* meantBy(campaign);
  const isLeftOut = yield* isExcluded(id);
  const pattern = containing(search ?? "");
  const kinds = {
    readers: and(isNull(skipped), not(isLeftOut)),
    skipped: and(isNotNull(skipped), not(isLeftOut)),
    excluded: isLeftOut,
  } satisfies Record<ReaderFilter["kind"], SQL | undefined>;
  const page = pageOf(
    yield* read
      .select({
        id: customers.id,
        name: customers.name,
        email: customers.email,
        language: customers.language,
        skipped,
      })
      .from(customers)
      .where(
        and(
          isMeant,
          kinds[kind],
          or(ilike(customers.name, pattern), ilike(customers.email, pattern)),
          before === undefined ? undefined : lt(customers.id, before),
        ),
      )
      .orderBy(desc(customers.id))
      .limit(oneMore({ limit })),
    { limit },
  );
  return {
    ...page,
    // Whoever has no address any more was erased, and is not meant.
    entries: Array.flatMap(page.entries, ({ email, ...reader }): ReadonlyArray<Reader> =>
      email === null ? [] : [{ ...reader, email }],
    ),
  };
});

/** What became of the mail to a customer. */
const stateOf = Effect.map(
  Receipts.outcomeOf(recipients.mailId),
  (outcome) =>
    sql<ReceiptState>`case when ${recipients.skipped} then 'skipped' when ${recipients.orderedAt} is null then 'waiting' else ${outcome} end`,
);

/** What a recipient has ordered with the code of a promotion since the mail went out. */
const orderedWith = (promotionId: PromotionId) =>
  and(
    eq(orders.promotionId, promotionId),
    OrderIncome.standing,
    eq(orders.customerId, recipients.customerId),
    gte(orders.createdAt, recipients.orderedAt),
  );

/** What those did for whom a campaign is, as conditions on them. */
const reactionsOf = Effect.fnUntraced(function* ({
  kind,
  promotionId,
}: Pick<typeof campaigns.$inferSelect, "kind" | "promotionId">) {
  const { read } = yield* Database;
  const isAnswered = yield* Receipts.isAnswered;
  // Whoever ends the news after a mail about their account does not do so for its sake.
  const endedAt = needsConsent(kind)
    ? Receipts.endedNews(recipients.customerId, recipients.orderedAt)
    : sql<null>`null::timestamptz`;
  return {
    endedAt,
    has: {
      ordered:
        promotionId === null
          ? sql`false`
          : exists(
              read
                .select({ one: sql`1` })
                .from(orders)
                .where(orderedWith(promotionId)),
            ),
      answered: isAnswered(recipients.mailId),
      ended: isNotNull(endedAt),
    } satisfies Record<Reaction, SQL>,
  };
});

const nobody: CampaignProgress = { waiting: 0, ordered: 0, sent: 0, returned: 0, failed: 0, skipped: 0 };

/** How far some campaigns are. */
const progressesOf = Effect.fnUntraced(function* (ids: ReadonlyArray<CampaignId>) {
  const { read } = yield* Database;
  const state = yield* stateOf;
  const states = read.$with("states").as(
    read
      .select({ campaignId: recipients.campaignId, state: state.as("state") })
      .from(recipients)
      .where(inArray(recipients.campaignId, ids)),
  );
  const counted = yield* read
    .with(states)
    .select({ campaignId: states.campaignId, state: states.state, number: count() })
    .from(states)
    .groupBy(states.campaignId, states.state);
  return (id: CampaignId) =>
    Array.reduce(counted, nobody, (all, { campaignId, number, state: became }): CampaignProgress =>
      campaignId === id ? { ...all, [became]: number } : all,
    );
});

const failedIn = ({ failed, returned }: CampaignProgress) => failed + returned;

const entry = {
  columns: {
    id: true,
    name: true,
    status: true,
    conditions: true,
    kind: true,
    startsAt: true,
    endedAt: true,
    recipients: true,
    halt: true,
  },
  with: { admin: { columns: { name: true } } },
} as const;

/** The states in which somebody looks for campaigns. A template is no mailing, so whoever wants one asks for them. */
const statesOf = (stage: CampaignFilter["stage"]) =>
  stage === undefined ? { ne: "template" as const } : { in: [...stageOf[stage]] };

/** So many of those written last that a filter asks for. */
export const newest = Effect.fn("Campaigns.newest")(function* (
  { stage, ...filter }: Omit<CampaignFilter, "before">,
  most: number,
) {
  const { read } = yield* Database;
  return yield* read.query.campaigns.findMany({
    columns: { id: true, name: true },
    where: {
      status: statesOf(stage),
      RAW: (row) => isSought(row, filter),
    },
    orderBy: { id: "desc" },
    limit: most,
  });
});

export const list = Effect.fn("Campaigns.list")(function* ({ before, stage, ...filter }: CampaignFilter) {
  const { read } = yield* Database;
  const page = pageOf(
    yield* read.query.campaigns.findMany({
      ...entry,
      where: {
        id: after(before),
        status: statesOf(stage),
        RAW: (row) => isSought(row, filter),
      },
      orderBy: { id: "desc" },
      limit: oneMore(filter),
    }),
    filter,
  );
  const progressOf = yield* progressesOf(Array.map(page.entries, Struct.get("id")));
  return {
    ...page,
    entries: Array.map(page.entries, ({ admin, ...campaign }): CampaignEntry => {
      const progress = progressOf(campaign.id);
      return {
        ...campaign,
        by: admin?.name ?? null,
        handled: campaign.recipients - progress.waiting,
        failed: failedIn(progress),
      };
    }),
  };
});

/** So many of the last portions are told. */
const lastPortions = 6;

export const find = Effect.fn("Campaigns.find")(function* (id: CampaignId) {
  const { read } = yield* Database;
  const { admin, ...campaign } = yield* asked(
    read.query.campaigns.findFirst({
      where: { id },
      with: {
        admin: { columns: { name: true } },
        promotion: { columns: { id: true, code: true } },
        files: { columns: { id: true, name: true, size: true, scan: true }, orderBy: { id: "asc" } },
      },
    }),
  );
  const { promotionId } = campaign;
  const may = yield* permitted;
  const progress = (yield* progressesOf([id]))(id);
  const state = yield* stateOf;
  const portions = yield* read
    .select({
      number: sql`${recipients.portion}`.mapWith(Number),
      at: sql<DateTime.Utc>`min(${recipients.orderedAt})`.mapWith(recipients.orderedAt),
      mails: count(),
      failed: sql`count(*) filter (where ${state} in ('failed', 'returned'))`.mapWith(Number),
    })
    .from(recipients)
    .where(and(eq(recipients.campaignId, id), isNotNull(recipients.portion)))
    .groupBy(recipients.portion)
    .orderBy(desc(recipients.portion))
    .limit(lastPortions);
  const { has } = yield* reactionsOf(campaign);
  const reactions = yield* known(
    first(
      read
        .select({
          ordered: sql`count(*) filter (where ${has.ordered})`.mapWith(Number),
          answered: sql`count(*) filter (where ${has.answered})`.mapWith(Number),
          ended: sql`count(*) filter (where ${has.ended})`.mapWith(Number),
        })
        .from(recipients)
        .where(eq(recipients.campaignId, id)),
    ),
  );
  return {
    ...campaign,
    by: admin?.name ?? null,
    handled: campaign.recipients - progress.waiting,
    failed: failedIn(progress),
    progress,
    reactions,
    income:
      promotionId === null || !may("reports.promotions")
        ? null
        : yield* OrderIncome.of(
            exists(
              read
                .select({ one: sql`1` })
                .from(recipients)
                .where(and(eq(recipients.campaignId, id), orderedWith(promotionId))),
            ),
          ),
    excluded: yield* read.$count(exclusions, eq(exclusions.campaignId, id)),
    portions: Array.reverse(portions),
  } satisfies CampaignView;
});

/** Those whom a campaign is for, or those of them of whom something is true. */
export const receipts = Effect.fn("Campaigns.receipts")(function* (
  id: CampaignId,
  { before, limit, only, state: wanted }: ReceiptFilter,
) {
  const { read } = yield* Database;
  const campaign = yield* asked(
    read.query.campaigns.findFirst({ where: { id }, columns: { kind: true, promotionId: true } }),
  );
  const may = yield* permitted;
  const state = yield* stateOf;
  const { endedAt, has } = yield* reactionsOf(campaign);
  const found = yield* read
    .select({
      id: recipients.customerId,
      mailId: recipients.mailId,
      portion: recipients.portion,
      at: recipients.orderedAt,
      language: customers.language,
      state,
      endedNewsAt: endedAt,
    })
    .from(recipients)
    .innerJoin(customers, eq(customers.id, recipients.customerId))
    .where(
      and(
        eq(recipients.campaignId, id),
        before === undefined ? undefined : sql`${recipients.customerId} < ${before}`,
        wanted === undefined ? undefined : eq(state, wanted),
        only === undefined ? undefined : has[only],
      ),
    )
    .orderBy(sql`${recipients.customerId} desc`)
    .limit(oneMore({ limit }));
  const page = pageOf(found, { limit });
  const mailIds = Array.map(page.entries, Struct.get("mailId"));
  const nameOf = yield* Receipts.namesOf(Array.map(page.entries, Struct.get("id")));
  const logOf = yield* Receipts.logsOf(mailIds);
  const answerTo = yield* Receipts.answersTo(mailIds);
  const { promotionId } = campaign;
  const ordered =
    promotionId === null || !may("orders")
      ? []
      : yield* read
          .select({ customerId: orders.customerId, id: orders.id, number: orders.number, on: orders.placedOn })
          .from(orders)
          .innerJoin(recipients, orderedWith(promotionId))
          .where(
            and(
              eq(recipients.campaignId, id),
              inArray(recipients.customerId, Array.map(page.entries, Struct.get("id"))),
            ),
          )
          .orderBy(orders.id);
  return {
    ...page,
    entries: Array.flatMap(page.entries, ({ mailId, ...receipt }): ReadonlyArray<Receipt> =>
      Array.map(nameOf(receipt.id), (customer) => ({
        ...receipt,
        ...logOf(mailId),
        customer,
        answer: answerTo(mailId),
        order: pipe(
          Array.findFirst(ordered, ({ customerId }) => customerId === receipt.id),
          Option.map(Struct.omit(["customerId"])),
          Option.getOrNull,
        ),
      })),
    ),
  };
});

/** The same one after the other. */
export const allReceipts = (id: CampaignId, filter: ReceiptSelection) =>
  Stream.paginate(undefined, (before: CustomerId | undefined) =>
    Effect.map(
      receipts(id, { ...filter, ...(before === undefined ? {} : { before }) }),
      ({ entries, next }) => [entries, Option.fromNullOr(next)] as const,
    ),
  );

const savedAs = (id: CampaignId, name: string) =>
  ({ _tag: "RecordSaved", record: "campaign", name, recordId: id }) as const;
const saved = (id: CampaignId, name: string) => audit(savedAs(id, name));

/** Adds one that can be changed. A copy has the sender of what it was made from, whatever the templates say by now. */
const insert = Effect.fnUntraced(function* (input: CampaignInput, status: CampaignCopy["as"]) {
  const writer = yield* Writer;
  yield* checkAll(input.draft, variablesOf("Customer"));
  const { id } = yield* known(
    first(
      writer
        .insert(campaigns)
        .values({ ...input, status, adminId: yield* actingAdmin })
        .returning({ id: campaigns.id }),
    ),
  );
  yield* saved(id, input.name);
  return id;
});

export const add = Effect.fn("Campaigns.add")(function* (input: CampaignInput) {
  yield* Senders.check(input.sender);
  return yield* insert(input, "draft");
});

/** A campaign in one of some states. Nobody else changes it until the operation ends. */
const held = Effect.fnUntraced(function* (id: CampaignId, states: ReadonlyArray<CampaignStatus>) {
  const writer = yield* Writer;
  const campaign = yield* asked(
    Effect.map(writer.select().from(campaigns).where(eq(campaigns.id, id)).for("update"), (rows) => rows[0]),
  );
  if (!Array.contains(states, campaign.status)) return yield* refuse("campaign_not_in_state");
  return campaign;
});

/** What can still be changed of a campaign is all of it, or nothing. One that is planned is taken back first. */
export const edit = Effect.fn("Campaigns.edit")(function* (id: CampaignId, input: CampaignInput) {
  const writer = yield* Writer;
  const { sender } = yield* held(id, openStatus.literals);
  yield* Senders.check(input.sender, sender);
  yield* checkAll(input.draft, variablesOf("Customer"));
  yield* writer.update(campaigns).set(input).where(eq(campaigns.id, id));
  yield* auditWork(savedAs(id, input.name));
});

/** Leaves a customer out of a campaign that has not begun, or takes them in again. */
export const exclude = Effect.fn("Campaigns.exclude")(function* (
  id: CampaignId,
  customerId: CustomerId,
  isLeftOut: boolean,
) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const { name } = yield* held(id, ["draft"]);
  yield* asked(read.query.customers.findFirst({ where: { id: customerId }, columns: { id: true } }));
  yield* isLeftOut
    ? writer.insert(exclusions).values({ campaignId: id, customerId }).onConflictDoNothing()
    : writer.delete(exclusions).where(and(eq(exclusions.campaignId, id), eq(exclusions.customerId, customerId)));
  yield* saved(id, name);
});

/** Puts files into a campaign, which has no more than go along with a mail. */
const enclose = Effect.fnUntraced(function* (campaignId: CampaignId, files: ReadonlyArray<StoredFile>) {
  const writer = yield* Writer;
  if (Array.isReadonlyArrayNonEmpty(files)) {
    yield* writer.insert(campaignFiles).values(Array.map(files, (each) => ({ ...each, campaignId })));
  }
  const all = yield* writer.$count(campaignFiles, eq(campaignFiles.campaignId, campaignId));
  return yield* all > maxAttachments ? refuse("attachments_too_many") : Effect.void;
});

export const addFiles = Effect.fn("Campaigns.addFiles")(function* (id: CampaignId, files: ReadonlyArray<StoredFile>) {
  const { name } = yield* held(id, openStatus.literals);
  yield* enclose(id, files);
  yield* saved(id, name);
});

const fileOf = Effect.fnUntraced(function* (campaignId: CampaignId, id: CampaignFileId) {
  const { read } = yield* Database;
  return yield* asked(read.query.campaignFiles.findFirst({ where: { id, campaignId } }));
});

export const file = Effect.fn("Campaigns.file")(function* (campaignId: CampaignId, id: CampaignFileId) {
  return yield* sending(yield* fileOf(campaignId, id));
});

export const removeFile = Effect.fn("Campaigns.removeFile")(function* (campaignId: CampaignId, id: CampaignFileId) {
  const writer = yield* Writer;
  const { name } = yield* held(campaignId, openStatus.literals);
  yield* fileOf(campaignId, id);
  yield* writer.delete(campaignFiles).where(eq(campaignFiles.id, id));
  yield* saved(campaignId, name);
});

/** Makes a new draft or a template of one that may have been sent. */
export const copy = Effect.fn("Campaigns.copy")(function* (id: CampaignId, { as }: CampaignCopy) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const campaign = yield* asked(read.query.campaigns.findFirst({ where: { id } }));
  const made = yield* insert(
    Struct.pick(campaign, [
      "name",
      "sender",
      "conditions",
      "draft",
      "substitute",
      "kind",
      "promotionId",
      "portion",
      "minutes",
      "failureLimit",
    ]),
    as,
  );
  // Nobody moves or deletes them until the copy is there.
  const files = yield* writer
    .select(Struct.pick(campaignFiles, ["name", "scan", "size", "storedAs", "storeId"]))
    .from(campaignFiles)
    .where(eq(campaignFiles.campaignId, id))
    .orderBy(campaignFiles.id)
    .for("share");
  yield* enclose(made, files);
  return made;
});

export const remove = Effect.fn("Campaigns.remove")(function* (id: CampaignId) {
  const writer = yield* Writer;
  const { name } = yield* held(id, restingStatus.literals);
  yield* writer.delete(campaigns).where(eq(campaigns.id, id));
  yield* audit({ _tag: "RecordDeleted", record: "campaign", name });
});

const waiting = (id: CampaignId) =>
  and(eq(recipients.campaignId, id), sql`${recipients.orderedAt} is null and not ${recipients.skipped}`);

const moved = Effect.fnUntraced(function* (
  { id, name }: Pick<Campaign, "id" | "name">,
  to: CampaignStatus,
  values: Partial<typeof campaigns.$inferInsert> = {},
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  yield* writer
    .update(campaigns)
    .set({
      halt: null,
      ...values,
      status: to,
      nextAt: to === "sending" ? now : null,
      goesOnSince: to === "sending" ? now : null,
      endedAt: to === "sent" || to === "cancelled" ? now : null,
    })
    .where(eq(campaigns.id, id));
  yield* audit({ _tag: "CampaignMoved", name, status: to });
});

/** The mail of a campaign to one customer. It is about them, so that it can name what they have. */
const mailTo = (
  {
    conditions,
    draft,
    id,
    kind,
    sender,
    substitute,
  }: Pick<Campaign, "conditions" | "draft" | "id" | "kind" | "sender" | "substitute">,
  customerId: CustomerId,
  mailId: MailId,
) =>
  mailKept(mailId, customerId, {
    _tag: "Custom",
    draft,
    ...(substitute === null ? {} : { substitute }),
    about: { _tag: "Customer", id: customerId },
    // It lists the services for which its readers get it, such as those on one server.
    meant: Array.map(
      Array.filter(conditions.services, ({ atMost }) => atMost !== 0),
      Struct.omit(["atLeast", "atMost"]),
    ),
    templateId: null,
    sender,
    kind,
    campaignId: id,
  });

/** Orders the mails of the next portion, and ends the campaign after the last one. */
const order = Effect.fnUntraced(function* (campaign: Campaign) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { id, kind, minutes, portion } = campaign;
  const { last } = yield* known(
    first(
      writer
        .select({ last: max(recipients.portion) })
        .from(recipients)
        .where(eq(recipients.campaignId, id)),
    ),
  );
  const next = yield* writer
    .select({ customerId: recipients.customerId, mailId: recipients.mailId })
    .from(recipients)
    .where(waiting(id))
    .orderBy(recipients.customerId)
    .limit(portion + 1);
  const portioned = Array.take(next, portion);
  const admitted = yield* admit(Array.map(portioned, Struct.get("customerId")), kind);
  yield* Effect.forEach(
    portioned,
    Effect.fnUntraced(function* ({ customerId, mailId }) {
      const isAdmitted = HashSet.has(admitted, customerId);
      yield* writer
        .update(recipients)
        .set(isAdmitted ? { orderedAt: now, portion: (last ?? 0) + 1 } : { skipped: true })
        .where(and(eq(recipients.campaignId, id), eq(recipients.customerId, customerId)));
      if (isAdmitted) yield* mailTo(campaign, customerId, mailId);
    }),
    { discard: true },
  );
  if (next.length <= portion) {
    yield* moved(campaign, "sent");
    return;
  }
  const nextAt = DateTime.addDuration(now, Duration.minutes(minutes));
  yield* writer.update(campaigns).set({ nextAt }).where(eq(campaigns.id, id));
});

/** So many mails have to have arrived or not before they say how a campaign does. */
const enoughToTell = 10;

/** What stands against going on: that too many of the mails since the campaign began or went on have not arrived. */
const failuresOf = Effect.fnUntraced(function* ({ failureLimit, goesOnSince, id }: Campaign) {
  if (failureLimit === null || goesOnSince === null) return Option.none();
  const writer = yield* Writer;
  const state = yield* stateOf;
  const became = writer.$with("became").as(
    writer
      .select({ mailId: recipients.mailId, state: state.as("state") })
      .from(recipients)
      .where(and(eq(recipients.campaignId, id), gte(recipients.orderedAt, goesOnSince))),
  );
  const isFailed = inArray(became.state, ["failed", "returned"]);
  const counted = yield* known(
    first(
      writer
        .with(became)
        .select({ of: count(), failed: sql`count(*) filter (where ${isFailed})`.mapWith(Number) })
        .from(became)
        .where(inArray(became.state, ["failed", "returned", "sent"])),
    ),
  );
  if (counted.of < enoughToTell || counted.failed * 100 < failureLimit * counted.of) return Option.none();
  const last = yield* known(
    first(
      writer
        .with(became)
        .select({ detail: sql<string>`coalesce(${emailLogs.error}, ${emailLogs.returned})` })
        .from(became)
        .innerJoin(emailLogs, eq(emailLogs.mailId, became.mailId))
        .where(and(isFailed, or(isNotNull(emailLogs.error), isNotNull(emailLogs.returned))))
        .orderBy(desc(emailLogs.id))
        .limit(1),
    ),
  );
  return Option.some<Halt>({ _tag: "Failures", ...counted, ...last });
});

/** Stops a campaign that somebody has to look at, and tells the staff. One that has not begun is a draft again. */
const halted = Effect.fnUntraced(function* (campaign: Pick<Campaign, "id" | "name" | "status">, halt: Halt) {
  yield* campaign.status === "scheduled"
    ? moved(campaign, "draft", { startsAt: null, halt })
    : moved(campaign, "paused", { halt });
  yield* mailStaff({ _tag: "StaffCampaignHalted", campaignId: campaign.id, halt });
});

const proceed = Effect.fnUntraced(function* (campaign: Campaign) {
  yield* Option.match(yield* failuresOf(campaign), {
    onNone: () => order(campaign),
    onSome: (halt) => halted(campaign, halt),
  });
});

/** Settles whom a campaign is for, and sends the first portion. */
const begin = Effect.fnUntraced(function* (campaign: Campaign) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { id } = campaign;
  const { isMeant, skipped } = yield* meantBy(campaign);
  const isLeftOut = yield* isExcluded(id);
  yield* writer.insert(recipients).select(
    writer
      .select({ campaignId: sql<CampaignId>`${id}::uuid`.as("campaign_id"), customerId: customers.id })
      .from(customers)
      .where(and(isMeant, isNull(skipped), not(isLeftOut))),
  );
  const number = writer.select({ number: count() }).from(recipients).where(eq(recipients.campaignId, id));
  yield* writer
    .update(campaigns)
    .set({ recipients: sql`(${number})` })
    .where(eq(campaigns.id, id));
  yield* moved(campaign, "sending", { startsAt: now });
  yield* order(campaign);
});

/** Plans when a campaign begins. Until then, and so for two minutes at least, it can be taken back. */
export const start = Effect.fn("Campaigns.start")(function* (id: CampaignId, at: DateTime.Utc | null) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const campaign = yield* held(id, ["draft"]);
  // It would be missing in every mail.
  yield* Effect.forEach(yield* read.query.campaignFiles.findMany({ where: { campaignId: id } }), requireOpen, {
    discard: true,
  });
  const soonest = DateTime.addDuration(now, undoWithin);
  yield* moved(campaign, "scheduled", {
    startsAt: at === null ? soonest : DateTime.max(at, soonest),
  });
});

/** Orders the mails again that did not get to somebody. Whoever has got theirs gets no other. */
const retry = Effect.fnUntraced(function* (campaign: Campaign) {
  const writer = yield* Writer;
  const failed = yield* writer
    .select({ customerId: recipients.customerId, mailId: recipients.mailId })
    .from(recipients)
    .where(and(eq(recipients.campaignId, campaign.id), eq(yield* stateOf, "failed")));
  yield* Effect.forEach(failed, ({ customerId, mailId }) => mailTo(campaign, customerId, mailId), { discard: true });
});

const steps = {
  withdraw: (campaign) => moved(campaign, "draft", { startsAt: null }),
  pause: (campaign) => moved(campaign, "paused"),
  cancel: (campaign) => moved(campaign, "cancelled"),
  retry,
} satisfies Record<CampaignStep, (campaign: Campaign) => unknown>;

export const step = Effect.fn("Campaigns.step")(function* (id: CampaignId, wanted: CampaignStep) {
  yield* steps[wanted](yield* held(id, stepsFrom[wanted]));
});

/** Has a campaign that rests go on, as fast as is said now. */
export const resume = Effect.fn("Campaigns.resume")(function* (id: CampaignId, { again, ...pace }: CampaignResumption) {
  const campaign = yield* held(id, ["paused"]);
  yield* moved(campaign, "sending", pace);
  if (again) yield* retry(campaign);
});

/** Begins what was planned, and sends the next portion of what has begun. Several processes may do so at once. */
export const advance = Effect.gen(function* () {
  const { read } = yield* Database;
  const now = yield* DateTime.now;
  const isDue = sql`(${campaigns.status} = 'scheduled' and ${lte(campaigns.startsAt, now)})
    or (${campaigns.status} = 'sending' and ${lte(campaigns.nextAt, now)})`;
  const due = yield* Effect.orDie(read.select({ id: campaigns.id }).from(campaigns).where(isDue));
  /** Does something with a campaign that is still due, unless another process has it. */
  const withDue = (id: CampaignId, act: (campaign: Campaign) => ReturnType<typeof proceed>) =>
    operation(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const rows = yield* writer
          .select()
          .from(campaigns)
          .where(and(eq(campaigns.id, id), isDue))
          .for("update", { skipLocked: true });
        yield* Effect.forEach(rows, act, { discard: true });
      }),
    );
  yield* Effect.forEach(
    due,
    ({ id }) =>
      withDue(id, (campaign) => (campaign.status === "scheduled" ? begin(campaign) : proceed(campaign))).pipe(
        Effect.catchCause((cause) =>
          Effect.andThen(
            Effect.logError("A campaign did not go on", cause),
            withDue(id, (campaign) => halted(campaign, { _tag: "Trouble", trouble: troubleOf(cause) })),
          ),
        ),
        // The others do not wait for one that cannot even be stopped. It is tried again.
        (effect) => onItsOwn(effect, "A campaign could not be stopped"),
      ),
    { discard: true },
  );
}).pipe(Effect.provideService(Actor, system), Effect.withSpan("Campaigns.advance"));
