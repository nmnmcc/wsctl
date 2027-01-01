/** One table of what servers and registrars have and no record here knows, in which staff say whose it is. */
import { Array, Option, pipe, Predicate, Result, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Action from "#components/Action";
import { Button } from "#components/Button";
import { Check } from "#components/Control";
import { explain } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { Notice } from "#components/Show";
import { Outcome, Submit } from "#components/Submission";
import { Rows, Table } from "#components/Table";
import { told as toastOf } from "#components/Toasts";
import { type Wording, Words } from "#components/Words";
import { isRecurring } from "#domain/Cycle";
import { Refused } from "#domain/Errors";
import { noNumber } from "#domain/Problem";
import {
  Entries,
  EntriesResult,
  type Entry,
  Thing,
  type Unentered,
  type UnenteredView,
  UsualQuestion,
  UsualTerms,
} from "#domain/Unentered";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";
import { answerText } from "#localization/Refusals";

import { commands, outside, queries } from "../../Client.ts";
import { ChosenCustomer, CustomerField, customerQueries } from "../../CustomerField.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

class FindUnentered extends UiHttpApi.QueryService<FindUnentered>()("staff/FindUnentered", {
  ...outside,
  group: "unentered",
  endpoint: "find",
}) {}
class FindUsual extends UiHttpApi.QueryService<FindUsual>()("staff/FindUsualTerms", {
  ...queries,
  group: "unentered",
  endpoint: "usual",
}) {}
class EnterAll extends UiHttpApi.CommandService<EnterAll>()("staff/EnterAll", {
  ...commands,
  group: "unentered",
  endpoint: "enter",
}) {}
class Hide extends UiHttpApi.CommandService<Hide>()("staff/HideUnentered", {
  ...commands,
  group: "unentered",
  endpoint: "hide",
}) {}

/** Asks all of them once more, such as after somebody has put something right there. */
const ReadAgain = Command.make("ReadUnenteredAgain", { args: {} }, () => FindUnentered.invalidate({}));

const ShowButton = Action.make("ShowUnentered", Thing, {
  command: Hide,
  args: (thing) => ({ payload: { things: [thing], isHidden: false } }),
});

const thingOf = (one: Unentered): Thing =>
  one._tag === "Account"
    ? { _tag: "Account", serverId: one.server.id, account: one.account.id }
    : { _tag: "Domain", registrar: one.registrar, name: one.name };

/** What it is called: its domain, or how one signs in to an account without one. */
const calledOf = ({ format }: Wording, one: Unentered): string => {
  if (one._tag === "Domain") return format.host(one.name);
  const { domain, username } = one.account;
  return domain === null ? username : format.host(domain);
};

type Draft = (typeof Entry)["Encoded"];

const keyOf = (thing: Draft | typeof Thing.Encoded): string => {
  if (thing._tag === "Account") return `${thing.serverId} ${thing.account}`;
  return thing._tag === "Domain" ? `${thing.registrar} ${thing.name}` : "";
};

/** What is entered, each thing with whatever staff say of it. What nobody has ticked is not in it. */
const Input = Schema.Struct({ ...Struct.omit(Entries.fields, ["hidden"]), hidesOthers: Schema.Boolean });
type Whole = typeof Input.Encoded;

/** Those that are still to be entered. The page is read anew while somebody fills it in, and what has gone since has no row. */
const stillIn = <A extends Draft>(entries: ReadonlyArray<A>, all: ReadonlyArray<Thing>): ReadonlyArray<A> =>
  Array.filter(entries, (entry) => entry._tag === "Other" || Array.some(all, (thing) => keyOf(thing) === keyOf(entry)));

const EnteringForm = Form.about("EnteringForm", Schema.Array(Thing), {
  input: Input,
  command: EnterAll,
  args: ({ entries: written, hidesOthers, ...payload }, all) => {
    const entries = stillIn(written, all);
    return {
      payload: {
        ...payload,
        entries,
        hidden: hidesOthers
          ? Array.filter(all, (thing) => !Array.some(entries, (entry) => keyOf(thing) === keyOf(entry)))
          : [],
      },
    };
  },
  isOnceOnly: true,
});

const Message = UiSchema.TaggedEnum({ Entered: { result: EntriesResult }, Again: {} });

const unsaid = { customerId: "", nextDue: null, price: null } as const;
const blank: Draft = { _tag: "Other", ...unsaid, productId: "", cycle: "monthly", domain: null };

/** Where something begins: with whom the server knows it, and with the product that is set up with its plan. */
const begun = (one: Unentered, products: UnenteredView["products"]): Draft => {
  if (one._tag === "Domain") return { _tag: "Domain", ...unsaid, registrar: one.registrar, name: one.name };
  const cycles = pipe(
    Array.findFirst(products, ({ id }) => id === one.productId),
    Option.match({ onNone: () => [], onSome: Struct.get("cycles") }),
  );
  return {
    _tag: "Account",
    ...unsaid,
    serverId: one.server.id,
    account: one.account.id,
    customerId: one.customer?.id ?? "",
    productId: one.productId ?? "",
    cycle: cycles[0] ?? "monthly",
  };
};

const read = Schema.decodeOption(UsualQuestion);

/** What is asked about something that is ticked, as soon as it is known whose it is. */
const questionOf = (one: Unentered | null, entry: Draft): UsualQuestion | null => {
  const { customerId } = entry;
  return Option.getOrNull(
    read(
      entry._tag === "Domain"
        ? { _tag: "Domain", customerId, name: entry.name, expiresOn: one?._tag === "Domain" ? one.expiresOn : null }
        : {
            _tag: "Service",
            customerId,
            productId: entry.productId,
            cycle: entry.cycle,
            since: one?._tag === "Account" ? one.account.since : null,
          },
    ),
  );
};

const Known = Schema.Struct({ usual: Schema.NullOr(UsualTerms) });
const UsualMessage = UiSchema.TaggedEnum({ Entered: Known.fields, Left: {} });

/**
 * Finds what something is entered with as long as nobody writes anything else. Whoever is in its field keeps what stood
 * there when they came, as what comes later would get in the middle of what they write.
 */
const Usual = Html.component({
  name: "UsualTerms",
  props: Schema.Struct({ question: Schema.NullOr(UsualQuestion) }),
  model: Schema.Struct({ kept: Schema.NullOr(Known) }),
  message: UsualMessage,
  queries: {
    usual: {
      query: FindUsual,
      args: ({ props: { question } }) => (question === null ? undefined : { payload: question }),
    },
  },
}).make({
  init: () => ({ kept: null }),
  update: {
    Entered: (_, { usual }) => ({ kept: { usual } }),
    Left: () => ({ kept: null }),
  },
  parts: (p, { kept }) => {
    const { usual } = kept ?? { usual: Option.getOrNull(AsyncResult.value(p.queries.usual)) };
    return {
      usual,
      field: p.part("div", (b) => b.on("focusin", UsualMessage.Entered({ usual })).on("focusout", UsualMessage.Left())),
    };
  },
});

/** Whether something is billed again. */
const isBilled = (entry: Draft) => entry._tag === "Domain" || isRecurring(entry.cycle);

/** A product with one of its cycles, which are chosen together. */
const planKey = ({ cycle, productId }: { readonly cycle: string; readonly productId: string }) =>
  productId === "" ? "" : `${productId} ${cycle}`;

const EntryTable = <M>(
  h: Html.H<M>,
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  form: Fields.Parts<Whole>,
  { currency, found, products }: UnenteredView,
) => {
  const { format, messages, naming, translate } = words;
  const { vocabulary } = messages;
  const { sales, titles } = texts;
  const own = sales.unentered;
  const fields = Fields.of(h, words, form);
  const cells = Form.entriesOf(fields.cell("entries"));
  /** A number is the place of something that staff have added themselves. */
  type Row = Unentered | number;
  const { entries } = form.whole.value;
  const keyOfRow = (row: Row) => (Predicate.isNumber(row) ? `${row}` : keyOf(thingOf(row)));
  const placeOf = (row: Row) =>
    Predicate.isNumber(row)
      ? row
      : Option.getOrElse(
          Array.findFirstIndex(entries, (entry) => keyOf(entry) === keyOfRow(row)),
          () => -1,
        );
  const cellOf = (row: Row) => Array.get(cells, placeOf(row));
  const added = Array.flatMap(cells, ({ value }, index) => (value._tag === "Other" ? [index] : []));
  const rows: ReadonlyArray<Row> = [...found, ...added];

  /** What staff have added is called as its product, once that is chosen. */
  const addedAs = (place: number) =>
    pipe(
      Array.get(cells, place),
      Option.flatMap(({ value }) =>
        Array.findFirst(products, ({ id }) => value._tag === "Other" && id === value.productId),
      ),
      Option.match({ onNone: () => titles.Service, onSome: ({ name }) => translate(name) }),
    );
  const saidOf = (row: Row): readonly [name: string, more: string] => {
    if (Predicate.isNumber(row)) return [addedAs(row), ""];
    const name = calledOf(words, row);
    if (row._tag === "Domain") return [name, row.expiresOn === null ? "" : own.until(format.day(row.expiresOn))];
    const { domain, usedMegabytes, username } = row.account;
    const told = [
      domain === null ? "" : username,
      usedMegabytes === undefined ? "" : format.fileSize(usedMegabytes * 2 ** 20),
    ];
    return [name, Array.join(Array.filter(told, String.isNonEmpty), " · ")];
  };
  const sourceOf = (row: Row): readonly [name: string, more: string] => {
    if (Predicate.isNumber(row)) return [own.byHand, ""];
    if (row._tag === "Domain") return [moduleName(row.registrar, naming), row.isLocked === true ? own.locked : ""];
    return [row.server.name, row.account.plan === "" ? "" : own.plan(row.account.plan)];
  };
  const two = ([name, more]: readonly [name: string, more: string]) =>
    h.div.children(h.div(name), more !== "" && h.div.class("faint small").children(more));

  /** What an account can become is what its panel sets up. Anything else can become any product. */
  const plansFor = (row: Row) =>
    Array.flatMap(products, ({ cycles, id, module, name }) =>
      !Predicate.isNumber(row) && row._tag === "Account" && module !== row.server.module
        ? []
        : Array.map(cycles, (cycle) => ({ productId: id, cycle, name: translate(name) })),
    );
  const PlanField = (row: Row, cell: Form.Cell<Draft, Whole>) => {
    const { path, set, value } = cell;
    if (value._tag === "Domain") return null;
    const plans = plansFor(row);
    return fields.select(
      {
        path: `${path}.productId`,
        value: planKey(value),
        set: (key) =>
          Option.match(
            Array.findFirst(plans, (plan) => planKey(plan) === key),
            { onNone: () => form.whole.value, onSome: ({ cycle, productId }) => set({ ...value, productId, cycle }) },
          ),
      },
      {
        label: titles.Product,
        options: Array.map(plans, (plan) => ({
          value: planKey(plan),
          label: messages.common.about(plan.name, vocabulary.cycle[plan.cycle]),
        })),
      },
    );
  };

  /** Which domain something is for that no server tells of. */
  const DomainField = ({ path, set, value }: Form.Cell<Draft, Whole>) =>
    value._tag === "Other" &&
    fields.optionalText(
      { path: `${path}.domain`, value: value.domain, set: (domain) => set({ ...value, domain }) },
      { label: titles.Domain },
    );

  /** What stands in the row of something that is ticked. */
  const ticked = <A>(row: Row, draw: (cell: Form.Cell<Draft, Whole>) => A): A | null =>
    Option.getOrNull(Option.map(cellOf(row), draw));
  const box = h.div.class("cell-field");
  /** What stands in a field is what is entered, whether staff have written it or not. */
  const usualFor = (row: Row, { value }: Form.Cell<Draft, Whole>, field: "nextDue" | "price") => ({
    key: `${keyOfRow(row)} ${field}`,
    props: { question: questionOf(Predicate.isNumber(row) ? null : row, value) },
  });
  /** What is not billed again has neither a day nor a price for that. */
  const billed = <A>(row: Row, draw: (cell: Form.Cell<Draft, Whole>) => A) =>
    ticked(row, (cell) => (isBilled(cell.value) ? draw(cell) : null));

  return Table(h, words, {
    rows,
    empty: { text: own.none, add: null },
    key: keyOfRow,
    columns: [
      {
        name: own.object,
        // The box says what is entered, so that a row has nothing to fill in until it is ticked.
        cell: (row) =>
          h.div.class("stack stack-s").children(
            form.control(h, `entries-${keyOfRow(row)}`, (within, tell) => {
              const [label, about] = saidOf(row);
              return Check(within, {
                label,
                about,
                isChecked: Option.isSome(cellOf(row)),
                onToggle: (isOn) =>
                  tell({
                    ...form.whole.value,
                    entries: isOn
                      ? [...entries, Predicate.isNumber(row) ? blank : begun(row, products)]
                      : Array.filter(entries, (_, place) => place !== placeOf(row)),
                  }),
              });
            }),
            ticked(row, DomainField),
          ),
      },
      { name: own.source, cell: (row) => two(sourceOf(row)) },
      {
        name: titles.Customer,
        cell: (row) =>
          ticked(row, (cell) =>
            box.children(
              CustomerField(h, { texts, words }, form, Form.at(cell, "customerId"), { label: titles.Customer }),
            ),
          ),
      },
      { name: titles.Product, cell: (row) => ticked(row, (cell) => box.children(PlanField(row, cell))) },
      {
        name: sales.nextDue,
        cell: (row) =>
          billed(row, (cell) => {
            const { path, set, value } = Form.at(cell, "nextDue");
            return Usual(h, {
              ...usualFor(row, cell, "nextDue"),
              view: ({ field, usual }) =>
                field(box).children(
                  fields.day({ path, value: value ?? usual?.nextDue ?? "", set }, { label: sales.nextDue }),
                ),
            });
          }),
      },
      {
        name: sales.price,
        cell: (row) =>
          billed(row, (cell) => {
            const { path, set, value } = Form.at(cell, "price");
            return Usual(h, {
              ...usualFor(row, cell, "price"),
              view: ({ field, usual }) =>
                field(box).children(
                  ChosenCustomer(h, {
                    props: { chosen: cell.value.customerId },
                    view: ({ card }) =>
                      fields.amount(
                        { path, value: value ?? usual?.price?.amount ?? noNumber, set },
                        Option.match(AsyncResult.value(card), {
                          onNone: () => currency,
                          onSome: Struct.get("currency"),
                        }),
                        { label: sales.price },
                      ),
                  }),
                ),
            });
          }),
      },
    ],
  });
};

export const EnterHoldings = Html.component({
  name: "EnterHoldings",
  props: Schema.Struct({ route: StaffRoute.subset(["EnterHoldings"]) }),
  /** What could not be entered the last time, and why. */
  model: Schema.Struct({ left: EntriesResult.fields.left }),
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { all: { query: FindUnentered, args: () => ({}) } },
})
  .make({
    init: () => ({ left: [] }),
    update: {
      Entered: ($, { result: { entered, left } }) => {
        const { texts, words } = $.reads;
        return $.set({ left }).send(ToastProvider, toastOf(texts.sales.unentered.entered(words.format.count(entered))));
      },
      Again: ($) => $.run(ReadAgain.make({}).pipe(Command.asNoop)),
    },
    view: (h, { left }) => {
      const { texts, words } = h.reads;
      const { format, messages, naming } = words;
      const { common } = messages;
      const { titles } = texts;
      const own = texts.sales.unentered;

      return LoadedPage(h, words, h.queries.all, (all) =>
        Page(h, {
          props: { title: titles.EnterHoldings },
          view: (page) =>
            h.div.class("stack stack-l").children(
              EnteringForm(h, {
                props: {
                  subject: Array.map(all.found, thingOf),
                  initial: { entries: [], isAligned: false, isMailed: false, hidesOthers: false },
                },
                onEmit: { Sent: ({ result }) => Message.Entered({ result }) },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  const entries = stillIn(form.whole.value.entries, Array.map(all.found, thingOf));
                  // What was written of those that are ticked already stays.
                  const [byHand, told] = Array.partition(entries, (entry) =>
                    entry._tag === "Other" ? Result.succeed(entry) : Result.fail(entry),
                  );
                  const areAll = told.length === all.found.length;
                  const each = Array.map(all.found, (one) =>
                    Option.getOrElse(
                      Array.findFirst(told, (entry) => keyOf(entry) === keyOf(thingOf(one))),
                      () => begun(one, all.products),
                    ),
                  );
                  return fields.sections(
                    h.section.class("stack").children(
                      Head(h, {
                        title: page.title(h.h1),
                        actions: [
                          Submit(
                            h,
                            own.submit(format.count(entries.length)),
                            form.submission,
                            "main",
                            Array.isReadonlyArrayEmpty(entries),
                          ),
                          Button(h, { label: own.again, icon: "renew", onPress: Message.Again() }),
                          form.control(h, "added", (within, tell) =>
                            Button(within, {
                              label: own.add,
                              icon: "add",
                              onPress: tell(Form.added(fields.cell("entries"), blank)),
                            }),
                          ),
                        ],
                      }),
                      Outcome(h, words, form.submission),
                      ...Array.map(all.silent, ({ source, trouble }) => {
                        const name = source._tag === "Server" ? source.name : moduleName(source.name, naming);
                        return Notice(h, "bad", `${name} · ${answerText(words.messages, trouble.detail)}`).key(name);
                      }),
                      Array.isReadonlyArrayNonEmpty(left) &&
                        Notice(
                          h,
                          "bad",
                          h.div(
                            h.div(own.left),
                            ...Array.map(left, ({ entry, name, ...refusal }) =>
                              h.div
                                .key(`${entry}`)
                                .children(
                                  Array.join(
                                    [...(name === "" ? [] : [name]), explain(new Refused(refusal), words)],
                                    " · ",
                                  ),
                                ),
                            ),
                          ),
                        ).attr("role", "status"),
                    ),
                    h.div
                      .class("stack", "entering")
                      .children(
                        Array.isReadonlyArrayNonEmpty(all.found) &&
                          h.div
                            .class("row")
                            .children(
                              form.changes(
                                Button(h, { label: areAll ? common.several.none : common.several.all, look: "text" }),
                                { ...form.whole.value, entries: [...(areAll ? [] : each), ...byHand] },
                              ),
                            ),
                        EntryTable(h, { texts, words }, form, all),
                      ),
                    h.section
                      .class("stack")
                      .children(
                        fields.checkbox(fields.cell("isAligned"), { label: own.aligns, isSwitch: true }),
                        fields.checkbox(fields.cell("isMailed"), { label: own.mails, isSwitch: true }),
                        fields.checkbox(fields.cell("hidesOthers"), { label: own.hides, isSwitch: true }),
                      ),
                  );
                },
              }),
              Array.isReadonlyArrayNonEmpty(all.hidden) &&
                Part(
                  h,
                  { title: own.hidden },
                  Rows(h, words, {
                    rows: all.hidden,
                    key: (one) => keyOf(thingOf(one)),
                    columns: [
                      {
                        name: own.object,
                        cell: (one) => calledOf(words, one),
                      },
                      {
                        name: own.source,
                        cell: (one) => (one._tag === "Domain" ? moduleName(one.registrar, naming) : one.server.name),
                      },
                      {
                        name: null,
                        cell: (one) =>
                          ShowButton(h, {
                            key: keyOf(thingOf(one)),
                            props: {
                              subject: thingOf(one),
                              label: own.show,
                              look: "text",
                              object: calledOf(words, one),
                            },
                          }),
                      },
                    ],
                  }),
                ),
            ),
        }),
      );
    },
  })
  .pipe(Component.provide([FindUnentered.layer, FindUsual.layer, EnterAll.layer, Hide.layer, customerQueries]));
