/** The field in which staff choose a customer: they type a part of the name, and take one of those who match. */
import { Array, Layer, Option, pipe, Schema, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import { Lookup, type Offer } from "#components/Lookup";
import { type Wording, Words } from "#components/Words";
import type { CustomerCard, FoundCustomer } from "#domain/Accounts";
import { CustomerId, InvoiceId } from "#domain/Ids";
import { Email, HostName } from "#domain/Text";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "./Client.ts";
import { ForNew, StaffRoute } from "./routes.ts";
import { Texts } from "./Texts.ts";
import { Visit } from "./Visit.ts";

class FindCustomers extends UiHttpApi.QueryService<FindCustomers>()("staff/FindCustomers", {
  ...queries,
  group: "customers",
  endpoint: "cards",
}) {}
class GetCustomerCard extends UiHttpApi.QueryService<GetCustomerCard>()("staff/GetCustomerCard", {
  ...queries,
  group: "customers",
  endpoint: "card",
}) {}

/** What a page with this field needs besides its own calls. */
export const customerQueries = Layer.mergeAll(FindCustomers.layer, GetCustomerCard.layer);

/** A form holds an empty text as long as nobody is chosen. */
const decode = Schema.decodeOption(CustomerId);
const cardOf = (chosen: string) => Option.getOrUndefined(Option.map(decode(chosen), (id) => ({ params: { id } })));

/** Who was chosen, for a form that shows more of the customer than the field does, such as the currency. */
export const ChosenCustomer = Html.component({
  name: "ChosenCustomer",
  props: Schema.Struct({ chosen: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  queries: { card: { query: GetCustomerCard, args: ({ props: { chosen } }) => cardOf(chosen) } },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ card: p.queries.card }),
});

const CustomerCards = Html.component({
  name: "CustomerCards",
  props: Schema.Struct({ chosen: Schema.String, search: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    card: { query: GetCustomerCard, args: ({ props: { chosen } }) => cardOf(chosen) },
    found: {
      query: FindCustomers,
      args: ({ props: { search } }) => (String.trim(search) === "" ? undefined : { query: { search } }),
      debounce: "250 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ card: p.queries.card, found: p.queries.found }),
});

/** The invoice by whose number somebody was found. The page goes on from it. */
const invoiceOf = (found: AsyncResult.AsyncResult<ReadonlyArray<FoundCustomer>, unknown>, chosen: string) =>
  pipe(
    Option.getOrElse(AsyncResult.value(found), Array.empty<FoundCustomer>),
    Array.findFirst(({ id }) => id === chosen),
    Option.flatMapNullishOr(({ invoice }) => invoice?.id),
    Option.getOrNull,
  );

/** Whoever gives something to another customer, who has to have the same currency. */
type Giver = Pick<CustomerCard, "currency" | "id">;

interface Taking {
  /** Only others with the same currency can be chosen. */
  readonly giver?: Giver | undefined;
  /** What is said of an address that is of no customer. Without it only customers can be chosen. */
  readonly stranger?: string | undefined;
}

/** Who cannot take what is given stands there all the same, with the currency if it is another one. */
const offerOf =
  (giver: Giver | undefined) =>
  ({ company, currency, email, id, invoice, name }: CustomerCard & Partial<FoundCustomer>): Offer => {
    const isForeign = giver !== undefined && currency.code !== giver.currency.code;
    return {
      value: id,
      label: name,
      detail: pipe(
        [invoice?.number ?? "", company, email, isForeign ? currency.code : ""],
        Array.filter(String.isNonEmpty),
        Array.join(" · "),
      ),
      disabled: isForeign || id === giver?.id,
    };
  };

const isEmail = Schema.is(Email);

const isSettled = (found: AsyncResult.AsyncResult<unknown, unknown>): boolean =>
  AsyncResult.isSuccess(found) && !found.waiting;

/**
 * What the field offers: whoever was found for the text, or the one who is chosen as long as nobody types. With a `stranger`
 * it takes an address too of whoever has no account, and says that of it.
 */
const offering = (
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  chosen: string,
  search: string,
  {
    card,
    found,
  }: {
    readonly card: AsyncResult.AsyncResult<CustomerCard, unknown>;
    readonly found: AsyncResult.AsyncResult<ReadonlyArray<FoundCustomer>, unknown>;
  },
  { giver, stranger }: Taking = {},
) => {
  const own = texts.sales.customerField;
  const address = search === "" ? chosen : search;
  return {
    found: [
      ...Array.map(
        search === ""
          ? Option.toArray(AsyncResult.value(card))
          : Option.getOrElse(AsyncResult.value(found), Array.empty<FoundCustomer>),
        offerOf(giver),
      ),
      ...(stranger !== undefined && isEmail(address) ? [{ value: address, label: address, detail: stranger }] : []),
    ],
    empty: search === "" ? own.hint : found.waiting ? words.messages.common.loading : own.nobody,
    // Whoever nobody may see any more has no name that would still come, and somebody else can be chosen.
    isComing:
      chosen !== "" && !isEmail(chosen) && Option.isNone(AsyncResult.value(card)) && !AsyncResult.isFailure(card),
  };
};

const { NewCustomer } = Router.navigable(StaffRoute);

/** What is picked to add whoever was not found. It is no ID. */
const adding = "new";

/** The field on its own, where a way begins with a customer or goes on with another one. */
export const WhichCustomer = Html.component({
  name: "WhichCustomer",
  props: Schema.Struct({
    chosen: Schema.optionalKey(CustomerId),
    /** For what somebody without an account may get one here. */
    adds: Schema.optionalKey(Schema.Struct({ next: ForNew, domain: Schema.optionalKey(HostName) })),
  }),
  model: Schema.Struct({ search: Schema.String }),
  message: UiSchema.TaggedEnum({
    Typed: { text: Schema.String },
    Picked: { value: Schema.String, invoice: Schema.NullOr(InvoiceId) },
  }),
  events: UiSchema.TaggedEnum({ Picked: { id: CustomerId, invoice: Schema.NullOr(InvoiceId) } }),
  reads: { words: Words, texts: Texts, visit: Visit },
}).make({
  init: () => ({ search: "" }),
  update: {
    Typed: (_, { text }) => ({ search: String.trim(text) }),
    Picked: ($, { invoice, value }) => {
      const { search } = $.model;
      const { adds } = $.props;
      if (value === adding && adds !== undefined) {
        const who = isEmail(search) ? { email: search } : { name: search };
        return $.run(NewCustomer.push({ search: { ...who, ...adds } }).pipe(Command.asNoop));
      }
      return Option.match(decode(value), {
        onNone: () => $.model,
        onSome: (id) => $.set({ search: "" }).emit({ _tag: "Picked", id, invoice }),
      });
    },
  },
  view: (h, { search }) => {
    const { texts, visit } = h.reads;
    const { adds, chosen } = h.props;
    return CustomerCards(h, {
      props: { chosen: chosen ?? "", search },
      view: (cards) => {
        const { empty, found, isComing } = offering(h.reads, chosen ?? "", search, cards);
        // Before the answer is there, nobody knows whether they have an account.
        const isNew = adds !== undefined && visit.sees("NewCustomer") && search !== "" && isSettled(cards.found);
        return Lookup(h, {
          props: {
            about: {
              id: h.id("customer"),
              label: texts.titles.Customer,
              isRequired: true,
            },
            options: isNew ? [...found, { value: adding, label: search, detail: texts.titles.NewCustomer }] : found,
            value: chosen ?? null,
            empty,
            isComing,
          },
          onEmit: {
            Typed: ({ text }) => ({ _tag: "Typed", text }),
            Picked: ({ value }) => ({ _tag: "Picked", value, invoice: invoiceOf(cards.found, value) }),
          },
        });
      },
    });
  },
});

/** The field for a part of a form that holds the ID of a customer, or an address with a `stranger`. */
export const CustomerField = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  form: Fields.Parts<Whole>,
  cell: Form.Cell<string, Whole>,
  { giver, stranger, ...options }: Fields.Labelled & Taking,
) => {
  const fields = Fields.of(h, words, form);
  const search = String.trim(fields.looking(cell));
  return CustomerCards(h, {
    key: cell.path,
    props: { chosen: cell.value, search },
    view: (cards) =>
      fields.lookup(cell, {
        ...options,
        ...offering({ texts, words }, cell.value, search, cards, { giver, stranger }),
      }),
  });
};
