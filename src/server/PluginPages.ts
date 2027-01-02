/**
 * The pages and sections that plugins bring, for whoever may see them and as long as their plugin is on. A plugin is
 * asked each time that somebody looks, for ten seconds at most, and nothing of its answer is kept.
 */
import { Array, DateTime, Duration, Effect, Option, Predicate, Schema, Struct } from "effect";

import { type CustomerSession, mayAccess, personIn, type StaffSession } from "#domain/Access";
import { NotFound, Refused } from "#domain/Errors";
import { ownDeeds } from "#domain/Hearing";
import type { Language } from "#domain/Language";
import { LoggedValue } from "#domain/Logged";
import type { RecordId } from "#domain/Matter";
import type { ModuleName, Words } from "#domain/Modules";
import { grants, type Permission } from "#domain/Permission";
import {
  Holder,
  isGuarded,
  neededToSee,
  type PluginContent,
  PluginDeedDone,
  type PluginDeedOrder,
  type PluginPageName,
  PluginPart,
} from "#domain/PluginPages";
import { resolve } from "#domain/Translated";
import type { ContactPermission } from "#domain/Vocabulary";
import { Declined } from "#plugin/Deed";
import type { Viewed } from "#plugin/Kinds";

import { beyond } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import { exclusively } from "./Lease.ts";
import * as Modules from "./Modules.ts";
import { Lent } from "./modules/Connector.ts";
import { ModuleError, unreachable } from "./modules/ModuleError.ts";
import { asked, audit, auditAccount, inquiry, Office, operation, withAccount } from "./Operation.ts";
import type { BroughtDeed, BroughtPage } from "./plugins/BroughtPages.ts";
import { BroughtSurfaces } from "./plugins/Loader.ts";
import * as Reach from "./Reach.ts";
import { colleague, seenBy } from "./Support.ts";

/** How long a plugin may take to say what there is, while somebody waits for it. */
const patience = Duration.seconds(10);

/** How long it may take to do something. */
const workingTime = Duration.minutes(2);

/** Those whose plugin is on, and whose connector is in use if they have one. */
export const standing = <One extends Pick<BroughtPage<unknown>, "by" | "plugin">>(brought: ReadonlyArray<One>) =>
  Effect.filter(brought, ({ by, plugin }) => (by === null ? Modules.isOn(plugin) : Modules.isInUse("connector", by)));

const ofStaff = (permissions: ReadonlyArray<Permission>) =>
  Effect.flatMap(BroughtSurfaces, ({ staff }) =>
    standing(
      Array.filter(
        staff,
        ({ needs, view: { on } }) =>
          grants(permissions, needs) && (on === null || grants(permissions, neededToSee[on].staff)),
      ),
    ),
  );

/** Whoever gets to one website only finds what is about that, and no page about nothing in particular. */
const ofCustomer = (session: CustomerSession) =>
  Effect.flatMap(BroughtSurfaces, ({ customer }) =>
    standing(
      Array.filter(
        customer,
        ({ needs, view: { on } }) =>
          mayAccess(session, needs) &&
          (on === null || on === "Customer" ? session.website === null : true) &&
          (on === null || mayAccess(session, neededToSee[on].customer)),
      ),
    ),
  );

/** All that an administrator with these permissions finds. */
export const forStaff = (permissions: ReadonlyArray<Permission>) =>
  Effect.map(ofStaff(permissions), Array.map(Struct.get("view")));

/** All that somebody in an account finds. */
export const forCustomer = (session: CustomerSession) => Effect.map(ofCustomer(session), Array.map(Struct.get("view")));

/** Lets a plugin work through its connector, as it is opened at the moment. Nothing is lent to one that names none. */
export const through = <A, E, R>(by: ModuleName | null, task: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    if (by === null) return yield* Effect.provideService(task, Lent, {});
    const { lend } = yield* Modules.chosen("connector", by);
    return yield* lend(task);
  });

type Page<Needs> = BroughtPage<Needs>;

const isDeclined = Schema.is(Declined);

const isAnswer = Schema.is(Schema.Union([ModuleError, Refused, Declined]));

/** Of what fails in a plugin, only an answer is for somebody to read. Anything else is a mistake, as in wsctl itself. */
export const answering = <A, E, R>(task: Effect.Effect<A, E, R>) =>
  Effect.catchIf(task, isAnswer, Effect.fail, Effect.die);

/** Asks a plugin what there is. What keeps it from an answer stands in the log of calls, and what goes well does not. */
const look = <Needs>({ by, plugin, read, view: { name } }: Page<Needs>, viewed: Viewed) =>
  through(by, read(viewed)).pipe(
    Effect.timeoutOrElse({
      duration: patience,
      orElse: () => unreachable("The plugin did not answer within ten seconds."),
    }),
    answering,
    Effect.tapCause(
      Modules.lapsed(plugin, `${ownDeeds.show} ${name}`, { customerId: viewed.customerId, request: viewed.id ?? "" }),
    ),
    Effect.withSpan("Plugin.show", { attributes: { plugin, page: name } }),
  );

const nothing: PluginContent = { parts: [], deeds: [], offered: [] };

/** What a page shows now to somebody who may do what `may` says, with only that. */
const contentOf = Effect.fnUntraced(function* <Needs>(
  page: Page<Needs>,
  viewed: Viewed,
  may: (needs: Needs) => boolean,
) {
  // What a plugin says can come from anywhere, so nobody keeps it.
  yield* beyond;
  const shown = yield* look(page, viewed);
  if (shown === null) return nothing;
  const deeds = Array.map(
    Array.filter(page.deeds, ({ needs }) => may(needs)),
    Struct.get("view"),
  );
  const isOpen = (name: ModuleName) => Array.some(deeds, (deed) => deed.name === name);
  return {
    deeds,
    offered: Array.filter(shown.offered, isOpen),
    parts: Array.map(shown.parts, (part) =>
      PluginPart.guards.Table(part)
        ? { ...part, rows: Array.map(part.rows, (row) => ({ ...row, deeds: Array.filter(row.deeds, isOpen) })) }
        : part,
    ),
  } satisfies PluginContent;
});

/** Whether something can be done now with the row of a table, or with the whole without one. */
const isOffered = (
  { offered, parts }: PluginContent,
  { of, view: { name } }: Pick<BroughtDeed<unknown>, "of" | "view">,
  row: string | null,
): boolean =>
  row === null
    ? Array.contains(offered, name)
    : Array.some(
        parts,
        (part) =>
          PluginPart.guards.Table(part) &&
          part.name === of &&
          Array.some(part.rows, ({ deeds, id }) => id === row && Array.contains(deeds, name)),
      );

const decodeDone = Schema.decodeEffect(PluginDeedDone);
const named = (words: Words) => LoggedValue.cases.Name.make({ name: words });

/**
 * Has a plugin do something. What there is is read once more before, so that nobody does anything with what they are not
 * shown, whatever they send, and one thing is done after the other, whoever wants it. The log has it once it is done, in
 * the words of the plugin.
 */
const doneOn = <Needs>(
  page: Page<Needs>,
  viewed: Viewed,
  may: (needs: Needs) => boolean,
  name: ModuleName,
  { row, settings }: PluginDeedOrder,
) =>
  Effect.gen(function* () {
    const { by, plugin, view } = page;
    const deed = yield* Effect.fromOption(
      Array.findFirst(page.deeds, (one) => one.view.name === name),
      () => new NotFound(),
    );
    if (!isOffered(yield* contentOf(page, viewed, may), deed, row)) return yield* new NotFound();
    const filled = yield* Modules.accepted({ fields: deed.view.fields, settings: deed.settings }, settings);
    const about = Option.getOrNull(
      view.on === null ? Option.none() : Schema.decodeUnknownOption(Holder)({ _tag: view.on, id: viewed.id }),
    );
    const answer = yield* through(by, deed.does(viewed, row, filled)).pipe(
      Effect.timeoutOrElse({
        duration: workingTime,
        orElse: () => unreachable("The plugin did not come to an end within two minutes."),
      }),
      answering,
      Modules.logged(plugin, `${ownDeeds.do} ${view.name}:${name}`, row ?? "", {
        customerId: viewed.customerId,
        matters: about === null ? [] : [about],
      }),
      Effect.withSpan("Plugin.do", { attributes: { plugin, page: view.name, deed: name } }),
      Effect.catchIf(isDeclined, ({ reason }) =>
        Effect.flatMap(inquiry(Office), ({ settings: { language } }) =>
          Effect.fail(
            new Refused({
              rule: "deed_declined",
              detail: Predicate.isString(reason) ? reason : resolve(reason, [viewed.language, language]),
            }),
          ),
        ),
      ),
    );
    const entry = {
      _tag: "PluginDeedDone",
      deed: named(deed.view.label),
      page: named(view.title),
      about,
    } as const;
    const { customerId } = viewed;
    yield* operation(customerId === null ? audit(entry) : withAccount(customerId)(auditAccount(entry)));
    // An answer that the plugin has not announced is a mistake of it, and so is a link to anywhere else.
    return yield* Effect.orDie(decodeDone(answer));
  }).pipe(exclusively(`plugin:${page.view.name}:${viewed.id ?? viewed.customerId ?? ""}`));

/** The clocks and the day by which somebody reads. */
const now = Effect.fnUntraced(function* ({
  language,
  timeZone,
}: {
  readonly language: Language;
  readonly timeZone: string | null;
}) {
  const { settings, today } = yield* inquiry(Office);
  return { language, today, timeZone: timeZone ?? DateTime.zoneToString(settings.timeZone) };
});

const find = <Needs>(pages: ReadonlyArray<Page<Needs>>, name: PluginPageName) =>
  Effect.fromOption(
    Array.findFirst(pages, ({ view }) => view.name === name),
    () => new NotFound(),
  );

/** Whose a record is that whoever of the staff acts can see. A ticket can be that of somebody without an account. */
const ownerOf = Effect.fnUntraced(function* (holder: Holder) {
  const { query } = (yield* Database).read;
  const columns = { customerId: true } as const;
  const { customerId } = yield* inquiry(
    Holder.match(holder, {
      Customer: ({ id }) =>
        Effect.map(asked(query.customers.findFirst({ where: { id }, columns: { id: true } })), (customer) => ({
          customerId: customer.id,
        })),
      Service: ({ id }) => asked(query.services.findFirst({ where: { id }, columns })),
      Domain: ({ id }) => asked(query.domains.findFirst({ where: { id }, columns })),
      Invoice: ({ id }) => asked(query.invoices.findFirst({ where: { id }, columns })),
      Ticket: ({ id }) =>
        Effect.flatMap(colleague, (who) => asked(query.tickets.findFirst({ where: { id, ...seenBy(who) }, columns }))),
    }),
  );
  return customerId;
});

/** The record on whose page somebody is. A page of its own is about none. */
const holderOf = ({ on }: BroughtPage<unknown>["view"], about: RecordId | undefined) =>
  (on === null) !== (about === undefined)
    ? Effect.fail(new NotFound())
    : Effect.succeed(
        on === null ? null : Option.getOrNull(Schema.decodeUnknownOption(Holder)({ _tag: on, id: about })),
      );

const byStaff = Effect.fnUntraced(function* (session: StaffSession, name: PluginPageName, about?: RecordId) {
  const page = yield* find(yield* ofStaff(session.permissions), name);
  const holder = yield* holderOf(page.view, about);
  const viewed: Viewed = {
    ...(yield* now(session)),
    who: { _tag: "Admin", id: session.id },
    customerId: holder === null ? null : yield* ownerOf(holder),
    id: holder?.id ?? null,
  };
  return { page, viewed, may: (needs: Permission) => grants(session.permissions, needs) };
});

const byCustomer = Effect.fnUntraced(function* (session: CustomerSession, name: PluginPageName, about?: RecordId) {
  const page = yield* find(yield* ofCustomer(session), name);
  const holder = yield* holderOf(page.view, about);
  if (holder !== null && !(yield* Reach.reaches(session.id, holder))) return yield* new NotFound();
  const viewed: Viewed = {
    ...(yield* now(session)),
    who:
      session.errand === null
        ? { _tag: "User", id: personIn(session) }
        : { _tag: "Admin", id: session.errand.staff.id },
    customerId: session.id,
    id: holder?.id ?? null,
  };
  return { page, viewed, may: (needs: ContactPermission) => mayAccess(session, needs) };
});

/** Whether whoever wants to do something has to show first that it is them, if there is such a thing. */
const isGuardedOn = <Needs>({ deeds }: Page<Needs>, name: ModuleName): boolean =>
  Array.some(deeds, ({ view }) => view.name === name && isGuarded(view));

/** What an administrator sees there. */
export const showStaff = Effect.fn("PluginPages.showStaff")(function* (...wanted: Parameters<typeof byStaff>) {
  const { may, page, viewed } = yield* byStaff(...wanted);
  return yield* contentOf(page, viewed, may);
});

/** What somebody in an account sees there. */
export const showCustomer = Effect.fn("PluginPages.showCustomer")(function* (...wanted: Parameters<typeof byCustomer>) {
  const { may, page, viewed } = yield* byCustomer(...wanted);
  return yield* contentOf(page, viewed, may);
});

/** What is done there, by whom and with what. */
interface Doing<Session> {
  readonly session: Session;
  readonly page: PluginPageName;
  readonly about: RecordId | undefined;
  readonly deed: ModuleName;
  readonly order: PluginDeedOrder;
}

/** Does something there for an administrator, who shows before that it is them where `confirm` has to. */
export const doStaff = Effect.fn("PluginPages.doStaff")(function* <E, R>(
  { about, deed, order, page: name, session }: Doing<StaffSession>,
  confirm: Effect.Effect<void, E, R>,
) {
  const { may, page, viewed } = yield* byStaff(session, name, about);
  if (isGuardedOn(page, deed)) yield* confirm;
  return yield* doneOn(page, viewed, may, deed, order);
});

/** The same for somebody in an account. */
export const doCustomer = Effect.fn("PluginPages.doCustomer")(function* <E, R>(
  { about, deed, order, page: name, session }: Doing<CustomerSession>,
  confirm: Effect.Effect<void, E, R>,
) {
  const { may, page, viewed } = yield* byCustomer(session, name, about);
  if (isGuardedOn(page, deed)) yield* confirm;
  return yield* doneOn(page, viewed, may, deed, order);
});
