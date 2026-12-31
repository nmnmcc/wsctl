/** What the pages of price changes have in common: what a change is for, what it would do, and the last look at that before it is planned. */
import { Array, Number, Option, pipe, Predicate, Schema, Struct } from "effect";
import { type Command, UiHttpApi, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Button } from "#components/Button";
import { Dialog } from "#components/Dialog";
import { Effects } from "#components/Effects";
import type { Failure } from "#components/Failure";
import type { Fields, Parts } from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Figures, Part } from "#components/Record";
import { Day, Facts, type Mood, Notice, Status } from "#components/Show";
import { type Column, Table } from "#components/Table";
import { Timeline } from "#components/Timeline";
import { type Wording, Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { type CalendarDate, max } from "#domain/CalendarDate";
import { Recurring, monthsOf } from "#domain/Cycle";
import { PriceChangeId } from "#domain/Ids";
import type { Money } from "#domain/Money";
import {
  earliestOf,
  mostNamed,
  NewPrice,
  PriceChange,
  type PriceChangeChoices,
  PriceChangeDraft,
  type PriceChangeEntry,
  PriceChangeOrder,
  PriceChangePreview,
  PriceChangeQuestion,
  PriceChangeShare,
  type PriceChangeState,
  type PriceChangeView,
  type PricedItem,
  PriceNotice,
  type PriceStep,
  Repriced,
  type RepricedItem,
} from "#domain/PriceChanges";
import * as Rate from "#domain/Rate";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";
import { CustomerLink, DomainLink, type Reader, ServiceLink } from "../../Links.ts";
import { type PlannedBefore, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "priceChanges";

export class ListPriceChanges extends UiHttpApi.QueryService<ListPriceChanges>()("staff/ListPriceChanges", {
  ...queries,
  group: "priceChanges",
  endpoint: "list",
}) {}
export class GetPriceChange extends UiHttpApi.QueryService<GetPriceChange>()("staff/GetPriceChange", {
  ...queries,
  group: "priceChanges",
  endpoint: "get",
}) {}
export class GetPriceChangeChoices extends UiHttpApi.QueryService<GetPriceChangeChoices>()(
  "staff/GetPriceChangeChoices",
  { ...queries, group, endpoint: "choices" },
) {}
class ReckonChange extends UiHttpApi.QueryService<ReckonChange>()("staff/ReckonPriceChange", {
  ...queries,
  group,
  endpoint: "preview",
}) {}
class NameShare extends UiHttpApi.QueryService<NameShare>()("staff/NameShareOfPriceChange", {
  ...queries,
  group,
  endpoint: "share",
}) {}
class CheckChange extends UiHttpApi.CommandService<CheckChange>()("staff/CheckPriceChange", {
  ...commands,
  group,
  endpoint: "preview",
  // It only asks.
  invalidates: () => [],
}) {}
class PlanChange extends UiHttpApi.CommandService<PlanChange>()("staff/PlanPriceChange", {
  ...commands,
  group,
  endpoint: "plan",
}) {}

class ReplanChange extends UiHttpApi.CommandService<ReplanChange>()("staff/EditPriceChange", {
  ...commands,
  group,
  endpoint: "edit",
}) {}

class AddDraft extends UiHttpApi.CommandService<AddDraft>()("staff/AddPriceChangeDraft", {
  ...commands,
  group,
  endpoint: "addDraft",
}) {}
class EditDraft extends UiHttpApi.CommandService<EditDraft>()("staff/EditPriceChangeDraft", {
  ...commands,
  group,
  endpoint: "editDraft",
}) {}
class RemoveDraft extends UiHttpApi.CommandService<RemoveDraft>()("staff/RemovePriceChangeDraft", {
  ...commands,
  group,
  endpoint: "removeDraft",
}) {}

/** Pages on which a change is planned provide this. */
export const planningLayers = [
  NameShare.layer,
  AddDraft.layer,
  EditDraft.layer,
  RemoveDraft.layer,
  GetPriceChange.layer,
  GetPriceChangeChoices.layer,
  ReckonChange.layer,
  CheckChange.layer,
  PlanChange.layer,
  ReplanChange.layer,
] as const;

const moods: Readonly<Record<PriceChangeState, Mood>> = {
  draft: "quiet",
  planned: "info",
  running: "good",
  done: "good",
  withdrawn: "quiet",
};

export const PriceChangeBadge = <M>(h: Html.H<M>, { sales }: StaffTexts, state: PriceChangeState) =>
  Status(h, moods[state], sales.priceChange.state[state]);

/** The form on which such a change is planned. */
export const formOf = (change: PriceChange, former: PlannedBefore) =>
  change._tag === "Product"
    ? StaffRoute.ProductPrice.href({ params: { id: change.productId }, search: former })
    : StaffRoute.NewPriceChange.href({ search: former });

/** What a change is for, in the words of whoever made the products. */
export const subjectOf = (
  { format, translate }: Wording,
  { titles }: StaffTexts,
  { change, products }: Pick<PriceChangeEntry, "change" | "products">,
): string => {
  const named = format.list(Array.map(products, ({ name }) => translate(name)));
  return change._tag === "Product"
    ? named
    : Repriced.match(change.of, {
        Services: () => named || titles.Services,
        Domains: ({ extensions }) => format.list(Array.map(extensions, format.host)) || titles.Domains,
      });
};

/** What something costs now and then. Where many prices change, it is what becomes of each of them, such as "+10%". */
export const pricesOf = (
  { format }: Wording,
  { sales }: StaffTexts,
  { change, currency, price }: Pick<PriceChangeEntry, "change" | "currency" | "price">,
): { readonly now: string | null; readonly next: string } => {
  if (price !== null) return { now: format.money(price.now), next: format.money(price.next) };
  return {
    now: null,
    next: PriceChange.match(change, {
      Product: ({ prices }) => format.money({ amount: prices[0].price, currency }),
      Held: ({ price: wanted }) =>
        NewPrice.match(wanted, {
          Exactly: ({ amount }) => format.money({ amount, currency }),
          Raised: ({ amount }) => format.moneyChange({ amount, currency }),
          Lowered: ({ amount }) => format.moneyChange({ amount: Amount.subtract(Amount.zero, amount), currency }),
          RaisedByShare: ({ rate }) => format.shareChange(Rate.whole, Rate.whole + rate),
          LoweredByShare: ({ rate }) => format.shareChange(Rate.whole, Rate.whole - rate),
          Listed: () => sales.priceChange.kinds.Listed,
        }),
    }),
  };
};

/** The days on which the new price is paid for the first time, by the first and by the last. */
export const renewalsOf = (
  { sales }: StaffTexts,
  begins: PriceChangePreview["begins"],
): ReadonlyArray<readonly [name: string, day: CalendarDate | null]> => {
  const { first, last } = sales.priceChange.steps;
  return [
    [first, begins?.first ?? null],
    [last, begins === null || begins.last === begins.first ? null : begins.last],
  ];
};

/** For how long a price is paid: the cycle of a service, or the years of a domain. */
const termOf = (
  { format, messages: { vocabulary } }: Wording,
  { sales }: StaffTexts,
  months: number,
  isOfDomain: boolean,
): string =>
  isOfDomain
    ? sales.priceChange.every(format.count(months / 12))
    : pipe(
        Array.findFirst(Recurring.literals, (cycle) => monthsOf(cycle) === months),
        Option.match({ onNone: () => format.months(months), onSome: (cycle) => vocabulary.cycle[cycle] }),
      );

/** By how much something becomes dearer or cheaper. */
export const changeOf = ({ format }: Wording, { next, now }: { readonly now: Money; readonly next: Money }): string =>
  format.moneyChange({ ...next, amount: Amount.subtract(next.amount, now.amount) });

export const idOf = ({ what }: PricedItem) => (what._tag === "Service" ? what.service.id : what.domain.id);

/** What the columns say of some services and domains: whose they are, for how long each is paid, and how much it is now. */
export const itemColumns = <M>(h: Html.H<M>, words: Wording, texts: StaffTexts, reader: Reader) => {
  const { sales, titles } = texts;
  const { priceChange: own } = sales;
  return [
    {
      name: own.item,
      cell: ({ what }: PricedItem) =>
        what._tag === "Service"
          ? ServiceLink(h, words, reader, what.service)
          : DomainLink(h, words, reader, what.domain),
    },
    { name: titles.Customer, cell: ({ customer }: PricedItem) => CustomerLink(h, words, reader, customer) },
    {
      name: own.cycle,
      cell: ({ months, what }: PricedItem) => termOf(words, texts, months, what._tag === "Domain"),
    },
    { name: own.now, isNumber: true, cell: ({ now }: PricedItem) => words.format.money(now) },
  ] as const;
};

/** Some services and domains with their prices before and after. */
export const ItemTable = <M, A extends RepricedItem, C extends View.Children<M>[number] = null>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  reader: Reader,
  rows: ReadonlyArray<A>,
  /** What else there is to say of each. */
  ...more: ReadonlyArray<Column<A, C>>
) => {
  const { priceChange: own } = texts.sales;
  return Table(h, words, {
    rows,
    key: idOf,
    empty: { text: own.nothing, add: null },
    columns: [
      ...itemColumns(h, words, texts, reader),
      { name: own.next, isNumber: true, cell: ({ next }) => words.format.money(next) },
      { name: own.begins, isNumber: true, cell: ({ firstOn }) => Day(h, words, firstOn) },
      ...more,
    ],
  });
};

type Share = PriceChangeShare["of"];

/** A number of services or domains. Where they can be named, it is a button for that. */
const Numbered = <M>(
  h: Html.H<M>,
  { format, messages: { common } }: Wording,
  count: number,
  of: string,
  onPress: M | undefined,
) =>
  onPress === undefined
    ? format.number(count)
    : Button(h, { label: format.number(count), look: "text", onPress }).attr(
        "aria-label",
        common.about(of, format.number(count)),
      );

const stepText = ({ format }: Wording, { next, now }: Pick<PriceStep, "next" | "now">) =>
  `${format.money(now)} → ${format.money(next)}`;

/** The prices of now with what they become and bring in. */
export const StepTable = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  { monthly, prices }: Pick<PriceChangePreview, "monthly" | "prices">,
  isOfDomains: boolean,
  /** Asks who pays one of the prices. */
  asking?: (of: Share) => M,
) => {
  const { sales, titles } = texts;
  const { priceChange: own } = sales;
  const { format, messages } = words;
  return Table(h, words, {
    rows: prices,
    key: ({ months, next, now }) => `${now.currency.code} ${months} ${now.amount} ${next.amount}`,
    empty: { text: own.nothing, add: null },
    sums: [{ label: messages.document.total, value: changeOf(words, monthly), isTotal: true }],
    columns: [
      { name: own.now, cell: ({ now }) => format.money(now) },
      { name: own.next, cell: ({ next }) => h.strong(format.money(next)) },
      {
        name: own.cycle,
        cell: ({ months }) => termOf(words, texts, months, isOfDomains),
      },
      {
        name: isOfDomains ? titles.Domains : titles.Services,
        isNumber: true,
        cell: (step) =>
          Numbered(
            h,
            words,
            step.count,
            stepText(words, step),
            asking?.({ _tag: "Moved", ...Struct.pick(step, ["months", "now", "next"]) }),
          ),
      },
      { name: titles.Customers, isNumber: true, cell: ({ customers }) => format.number(customers) },
      { name: own.difference, isNumber: true, cell: (step) => changeOf(words, step.monthly) },
    ],
  });
};

/** What keeps its price, by the reason. */
export const UnmovedTable = <M>(
  h: Html.H<M>,
  words: Wording,
  { sales, titles }: StaffTexts,
  { unmoved }: Pick<PriceChangePreview, "unmoved">,
  isOfDomains: boolean,
  asking: (of: Share) => M,
) =>
  Array.isReadonlyArrayNonEmpty(unmoved)
    ? Part(
        h,
        { title: sales.priceChange.unmoved },
        Table(h, words, {
          rows: unmoved,
          key: ({ reason }) => reason,
          empty: { add: null },
          columns: [
            { name: sales.priceChange.where, cell: ({ reason }) => sales.priceChange.reasons[reason] },
            {
              name: isOfDomains ? titles.Domains : titles.Services,
              isNumber: true,
              cell: ({ count, reason }) =>
                Numbered(h, words, count, sales.priceChange.reasons[reason], asking({ _tag: "Unmoved", reason })),
            },
          ],
        }),
      )
    : null;

const totalOf = (steps: Array.NonEmptyReadonlyArray<PriceStep>, when: "next" | "now"): Money => ({
  ...steps[0].monthly[when],
  amount: Amount.sumAll(Array.map(steps, ({ monthly }) => monthly[when].amount)),
});

/** How many services pay a price of a cycle and a currency, and what that brings in. */
export const paidFor = (
  prices: ReadonlyArray<PriceStep>,
  { currency, cycle }: { readonly currency: string; readonly cycle: Recurring },
): Pick<PriceStep, "count" | "monthly"> | null =>
  pipe(
    Array.filter(prices, ({ months, now }) => now.currency.code === currency && months === monthsOf(cycle)),
    Array.match({
      onEmpty: () => null,
      onNonEmpty: (steps) => ({
        count: Number.sumAll(Array.map(steps, Struct.get("count"))),
        monthly: { now: totalOf(steps, "now"), next: totalOf(steps, "next") },
      }),
    }),
  );

/** Asks what a change would do as long as somebody fills in the form. */
export const Reckoned = Html.component({
  name: "ReckonedPriceChange",
  props: Schema.Struct({
    /** Nothing before all of it is filled in. */
    question: Schema.NullOr(PriceChangeQuestion),
  }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    preview: {
      query: ReckonChange,
      args: ({ props: { question } }) => (question === null ? undefined : { payload: question }),
      debounce: "400 millis",
    },
  },
}).make({ init: () => null, update: ($) => $.model, parts: ({ queries: { preview } }) => preview });

/** The figures of what a change would do, or does. */
export const EffectFigures = <M>(
  h: Html.H<M>,
  words: Wording,
  { sales, titles }: StaffTexts,
  { count, customers, guaranteed, invoicedOn, monthly }: PriceChangePreview,
  isOfDomains: boolean,
) => {
  const { format } = words;
  return Figures(h, [
    [isOfDomains ? titles.Domains : titles.Services, format.number(count)],
    [titles.Customers, format.number(customers)],
    [sales.priceChange.monthly, format.money(monthly.next)],
    [sales.priceChange.difference, changeOf(words, monthly)],
    [sales.priceChange.steps.invoiced, invoicedOn === null ? null : Day(h, words, invoicedOn)],
    [sales.priceChange.guaranteed, guaranteed === 0 ? null : format.number(guaranteed)],
  ]);
};

const isForStore = (change: PriceChange): boolean => change._tag === "Product" && change.reach !== "services";

/** From when on the store has the new price, if the change is for it. */
export const storeFrom = <Day>({ change, day }: { readonly change: PriceChange; readonly day: Day }): Day | null =>
  isForStore(change) ? day : null;

type Written = typeof PriceChangeDraft.Encoded;

const read = Schema.decodeOption(PriceChangeDraft);

/** What was written into the form of a change, once all of it can be read. */
export const draftOf = (written: Written): PriceChangeDraft | null => Option.getOrNull(read(written));

/** What is asked about a change that is planned, or that is given to one which is there. */
export const questionOf = (draft: PriceChangeDraft, edited: Edited): PriceChangeQuestion => ({
  // What customers are told does not change what becomes of the prices.
  ...Struct.omit(draft, ["notice"]),
  ...(edited === null ? {} : { instead: edited.id }),
});

/** The change that a form is about, unless it makes a new one. */
export const Edited = Schema.NullOr(Schema.Struct({ id: PriceChangeId, isDraft: Schema.Boolean }));
export type Edited = typeof Edited.Type;

export const editedOf = (edit: PriceChangeId | undefined, former: PriceChangeView | null): Edited =>
  edit === undefined ? null : { id: edit, isDraft: former?.state === "draft" };

/** What comes back: what the change would do, or the ID of a new draft. Nothing does if one is only kept once more. */
const Answer = Schema.Union([PriceChangePreview, PriceChangeId, Schema.Void]);

/** What the form of a change sends: what is wanted, to see what that would do, or all of it, to keep it as a draft. */
export const planned = {
  command: {
    success: Schema.toType(Answer),
    make: ({
      draft,
      edited,
      isDraft,
    }: {
      readonly draft: PriceChangeDraft;
      readonly edited: Edited;
      readonly isDraft: boolean;
    }): Command.Unmatched<typeof Answer.Type, Failure, AddDraft | CheckChange | EditDraft, "Effect"> =>
      !isDraft
        ? CheckChange.make({ payload: questionOf(draft, edited) })
        : edited === null
          ? AddDraft.make({ payload: draft })
          : EditDraft.make({ params: { id: edited.id }, payload: draft }),
  },
  args: ({ isDraft, ...draft }: PriceChangeDraft & { readonly isDraft: boolean }, edited: Edited) => ({
    draft,
    edited,
    isDraft,
  }),
};

/** What stands in front of a form: a last look at what is planned, or those that a number in it stands for. */
export const InFront = Schema.NullOr(
  Schema.TaggedUnion({
    Look: { draft: PriceChangeDraft, preview: PriceChangePreview },
    Share: { share: PriceChangeShare },
  }),
);
export type InFront = typeof InFront.Type;

/** What the pages with such a form hear from it, and from what is in front of it. */
export const PlanningMessage = UiSchema.TaggedEnum({
  Checked: { preview: PriceChangePreview, values: Schema.toEncoded(PriceChangeDraft) },
  /** Without an ID it is the draft that the page is about. */
  Kept: { id: Schema.NullOr(PriceChangeId) },
  Asked: { share: PriceChangeShare },
  Closed: {},
  Planned: { id: PriceChangeId },
});

export const answered = (answer: typeof Answer.Type, values: Written) =>
  answer === undefined
    ? PlanningMessage.Kept({ id: null })
    : Predicate.isString(answer)
      ? PlanningMessage.Kept({ id: answer })
      : PlanningMessage.Checked({ preview: answer, values });

export const lookAt = (values: Written, preview: PriceChangePreview): InFront => {
  const draft = draftOf(values);
  return draft === null ? null : { _tag: "Look", draft, preview };
};

const RemoveButton = Action.make("RemovePriceChangeDraft", PriceChangeId, {
  command: RemoveDraft,
  args: (id) => ({ params: { id } }),
  backTo: () => StaffRoute.PriceChanges.href(),
});

/** The top of the form: it plans what is wanted, or keeps it for another time as long as nobody was told of it. */
export const planningHead = <Title, M, Whole extends { readonly isDraft: boolean }>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Parts<Whole>,
  title: Title,
  edited: Edited,
) => {
  const { billing, sales } = texts;
  const isPlanned = edited !== null && !edited.isDraft;
  return {
    title,
    state: isPlanned ? null : PriceChangeBadge(h, texts, "draft"),
    label: isPlanned ? words.messages.common.save : sales.priceChange.plan,
    more: isPlanned
      ? null
      : h.div.class("row").children(
          form.sends(
            Button(h, { label: billing.newInvoice.save, look: "side", isOff: form.submission._tag === "Pending" }),
            { ...form.whole.value, isDraft: true },
          ),
          edited !== null &&
            RemoveButton(h, {
              props: {
                subject: edited.id,
                label: billing.invoice.remove,
                doubt: { question: billing.invoice.remove, consequence: billing.invoice.removeConsequence },
              },
            }),
        ),
    back: StaffRoute.PriceChanges.href(),
  };
};

/** The change with which a form begins, as something to ask for. */
export const formerOf = ({ edit, like }: PlannedBefore) => {
  const id = edit ?? like;
  return id === undefined ? undefined : { params: { id } };
};

/** What a form begins with, taken from a former change if there is one. Nobody can be told of it before today. */
export const beginningOf = (
  { today }: Pick<Wording, "today">,
  noticeDays: number,
  former: PriceChangeView | null,
  sparesUnlisted: boolean,
) => {
  const notice =
    former === null
      ? { on: today, reason: {}, templateId: null }
      : former.notice && { ...former.notice, on: max(former.notice.on, today) };
  const earliest = earliestOf({ today, days: noticeDays }, notice);
  return former === null
    ? { day: earliest, sparesUnlisted, sparesPromoted: true, notice, isDraft: false }
    : {
        ...Struct.pick(former, ["sparesUnlisted", "sparesPromoted"]),
        day: max(former.day, earliest),
        notice,
        isDraft: false,
      };
};

/** Says that customers were told already of a change that is edited, and are told again. */
export const ToldBefore = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { sales }: StaffTexts,
  former: PriceChangeView | null,
) =>
  former === null || former.noticedAt === null
    ? null
    : Notice(h, "info", sales.priceChange.toldBefore(format.day(format.dayOf(former.noticedAt))));

/** Until when a change can be withdrawn, and when the first invoice at a new price is issued. */
export const courseOf = (
  { sales }: StaffTexts,
  { invoicedOn, withdrawnUntil }: Pick<PriceChangePreview, "invoicedOn" | "withdrawnUntil">,
) => {
  const { steps } = sales.priceChange;
  return [
    [steps.withdrawable, withdrawnUntil, "all day"],
    [steps.invoiced, invoicedOn],
  ] as const;
};

/** When what happens with a change that is not planned yet, and who is written to. */
export const Ahead = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  { begins, customers, languages, ...course }: PriceChangePreview,
  { notice, ...draft }: PriceChangeDraft,
) => {
  const { priceChange: own } = texts.sales;
  const { format } = words;
  return Part(
    h,
    { title: own.timing },
    Timeline(h, words, null, [
      [own.steps.told, notice?.on ?? null],
      ...courseOf(texts, course),
      [own.steps.listed, storeFrom(draft)],
      ...renewalsOf(texts, begins),
    ]),
    notice !== null &&
      customers > 0 &&
      Effects(h, words, [
        {
          icon: "mail",
          name: own.mailed(format.count(languages), format.day(notice.on)),
          end: format.number(customers),
        },
      ]),
  );
};

/** From when on it counts, what keeps its price, and what customers are told of it. */
export const IntentFields = <M, Whole extends object>(
  fields: Fields<M, Whole>,
  {
    day,
    notice,
    sparesPromoted,
    sparesUnlisted,
  }: {
    readonly [Key in "day" | "notice" | "sparesPromoted" | "sparesUnlisted"]: Form.Cell<Written[Key], Whole>;
  },
  h: Html.H<M>,
  { format, today }: Wording,
  { customers, sales, templates: { title } }: StaffTexts,
  { noticeDays, templates }: Pick<PriceChangeChoices, "noticeDays" | "templates">,
) => {
  const { priceChange: own } = sales;
  const told = pipe(Schema.decodeOption(Schema.NullOr(PriceNotice))(notice.value), Option.getOrNull);
  return {
    day: fields.day(day, {
      label: own.day,
      hint: own.earliest(format.day(earliestOf({ today, days: noticeDays }, told))),
    }),
    sparesUnlisted: fields.checkbox(sparesUnlisted, { label: own.sparesUnlisted }),
    sparesPromoted: fields.checkbox(sparesPromoted, { label: own.sparesPromoted }),
    notice: fields.switched(
      notice,
      { label: own.notice, start: { on: today, reason: {}, templateId: null } },
      (given) =>
        h.div.class("stack").children(
          h.div.class("columns columns-s").children(
            fields.day(Form.at(given, "on"), { label: own.noticeOn }),
            Array.isReadonlyArrayNonEmpty(templates) &&
              fields.optionalSelect(Form.at(given, "templateId"), {
                label: customers.mailing.template,
                none: title.PricesChanged,
                options: Array.map(templates, ({ id, name }) => ({ value: id, label: name })),
              }),
          ),
          fields.translated(Form.at(given, "reason"), { label: own.reason, hint: own.reasonHint, rows: 3 }),
        ),
    ),
  };
};

const PlanButton = Action.make("PlanPriceChange", PriceChangeOrder, {
  command: PlanChange,
  args: (payload) => ({ payload }),
});
const EditButton = Action.make("EditPriceChange", Schema.Struct({ id: PriceChangeId, order: PriceChangeOrder }), {
  command: ReplanChange,
  args: ({ id, order }) => ({ params: { id }, payload: order }),
});

const Closing = UiSchema.TaggedEnum({ Closed: {} });

/** Those that a number stands for, in front of the form in which it is. */
const Shared = Html.component({
  name: "ShareOfPriceChange",
  props: Schema.Struct({ share: Schema.NullOr(PriceChangeShare) }),
  model: Schema.Null,
  message: Closing,
  events: Closing,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    items: { query: NameShare, args: ({ props: { share } }) => (share === null ? undefined : { payload: share }) },
  },
}).make({
  init: () => null,
  update: ($, message) => $.emit(message),
  view: (h) => {
    const { texts, visit, words } = h.reads;
    const { priceChange: own } = texts.sales;
    const { share } = h.props;
    const title =
      share === null
        ? ""
        : PriceChangeShare.fields.of.match(share.of, {
            All: () => own.affected,
            Moved: (step) => stepText(words, step),
            Unmoved: ({ reason }) => own.reasons[reason],
          });
    return Dialog(
      h,
      words,
      { title, isOpen: share !== null, isRead: true, onClosed: Closing.Closed() },
      h.div.class("front-body").children(
        share !== null &&
          Loaded(h, words, h.queries.items, (items) =>
            h.div.class("stack").children(
              Table(h, words, {
                rows: items,
                key: idOf,
                empty: { text: own.nothing, add: null },
                columns: itemColumns(h, words, texts, visit),
              }),
              // Whoever wants to see all of them narrows down what the change is for.
              items.length === mostNamed && h.p.class("faint").children(own.first(words.format.number(mostNamed))),
            ),
          ),
      ),
    );
  },
});

const Message = UiSchema.TaggedEnum({ Closed: {}, Planned: { id: PriceChangeId } });

/** What a change does, in front of the form, before it is planned. */
const LastLook = Html.component({
  name: "LastLook",
  props: Schema.Struct({
    asked: Schema.NullOr(Schema.Struct({ draft: PriceChangeDraft, preview: PriceChangePreview })),
    /** The change that gets these terms, unless a new one does. */
    edited: Edited,
  }),
  model: Schema.Null,
  message: Message,
  events: Message,
  reads: { words: Words, texts: Texts },
}).make({
  init: () => null,
  update: ($, message) => $.emit(message),
  view: (h) => {
    const { texts, words } = h.reads;
    const { priceChange: own } = texts.sales;
    const { format } = words;
    const { asked, edited } = h.props;
    const isPlanned = edited !== null && !edited.isDraft;
    const does = isPlanned ? words.messages.common.save : own.plan;
    const looked = ({ draft, preview }: NonNullable<typeof asked>) => {
      const { count, customers, monthly } = preview;
      const storedOn = storeFrom(draft);
      if (count === 0 && storedOn === null) return h.p(own.nothing);
      return h.div.class("stack").children(
        Facts(h, [
          [own.affected, format.number(count)],
          [texts.titles.Customers, format.number(customers)],
          [own.difference, changeOf(words, monthly)],
          [own.store, storedOn === null ? null : Day(h, words, storedOn)],
          [own.begins, preview.begins === null ? null : Day(h, words, preview.begins.first)],
          [own.notice, draft.notice === null || customers === 0 ? null : Day(h, words, draft.notice.on)],
        ]),
        edited === null
          ? PlanButton(h, {
              props: { subject: { ...draft, count }, label: does, look: "main" },
              onEmit: { Done: ({ result }) => Message.Planned({ id: result }) },
            })
          : EditButton(h, {
              props: { subject: { id: edited.id, order: { ...draft, count } }, label: does, look: "main" },
              onEmit: { Done: () => Message.Planned({ id: edited.id }) },
            }),
      );
    };
    return Dialog(
      h,
      words,
      { title: isPlanned ? own.editing : own.plan, isOpen: asked !== null, onClosed: Message.Closed() },
      h.div.class("front-body").children(asked === null ? null : looked(asked)),
    );
  },
});

/** What stands in front of such a form, or nothing. */
export const Before = <M>(
  h: Html.H<M>,
  front: InFront,
  edited: Edited,
  said: { readonly closed: M; readonly planned: (id: PriceChangeId) => M },
) => [
  LastLook(h, {
    props: { asked: front?._tag === "Look" ? front : null, edited },
    onEmit: { Closed: () => said.closed, Planned: ({ id }) => said.planned(id) },
  }),
  Shared(h, {
    props: { share: front?._tag === "Share" ? front.share : null },
    onEmit: { Closed: () => said.closed },
  }),
];
