/** Enters something that the operator has paid: anew, like one before, or from the e-invoice that the supplier has sent. */
import { Array, Option, Schema, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import { Enclosures, Files, packing } from "#components/Files";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Facts } from "#components/Show";
import { Words, type Wording } from "#components/Words";
import { negate } from "#domain/Amount";
import { ExpenseInput } from "#domain/Expenses";
import { ExpenseId, SupplierInvoiceId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import { noNumber } from "#domain/Problem";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ExpenseFields } from "./ExpenseFields.ts";
import { GetExpense } from "./GetExpense.ts";
import { usualWay, wayCalled } from "./MoneyFields.ts";

type Written = typeof ExpenseInput.Encoded;

const pack = packing(ExpenseInput);

class AddExpense extends UiHttpApi.CommandService<AddExpense>()("staff/AddExpense", {
  ...commands,
  group: "expenses",
  endpoint: "add",
  args: { input: ExpenseInput, files: Files },
  request: ({ files, input }) => ({ payload: pack(input, files) }),
}) {}
class GetSupplierInvoice extends UiHttpApi.QueryService<GetSupplierInvoice>()("staff/GetSupplierInvoice", {
  ...queries,
  group: "supplierInvoices",
  endpoint: "list",
}) {}

const ExpenseForm = Form.about("NewExpenseForm", Schema.Null, {
  input: Schema.Struct({ expense: ExpenseInput, enclosures: Enclosures }),
  command: AddExpense,
  args: ({ enclosures, expense }) => ({ input: expense, files: enclosures.files }),
});

const Message = UiSchema.TaggedEnum({ Added: { id: ExpenseId } });

const { Expense: address } = Router.navigable(StaffRoute);

/** One of today that says nothing yet. */
const blank = ({ naming, today }: Wording, currencies: ReadonlyArray<Currency>): Written => ({
  paidOn: today,
  supplier: "",
  description: "",
  reference: "",
  currency: currencies[0]?.code ?? "",
  amount: noNumber,
  tax: 0,
  account: null,
  gateway: usualWay(naming),
  note: "",
  supplierInvoiceId: null,
});

const EnteringExpense = Html.component({
  name: "EnteringExpense",
  /** What the form says before anybody has written something. */
  props: Schema.Struct({ initial: Schema.toEncoded(ExpenseInput) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: { Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { currencies, files: accepted } = visit.site;
      return ExpenseForm(h, {
        props: {
          subject: null,
          initial: { expense: h.props.initial, enclosures: { files: [], limits: accepted.downloads } },
        },
        onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            ExpenseFields(h, { texts, words }, fields, fields.cell("expense"), currencies),
            fields.files(fields.cell("enclosures"), { label: texts.reports.books.files }),
            fields.finish(words.messages.common.save, StaffRoute.Expenses.href()),
          );
        },
      });
    },
  })
  .pipe(Component.provide(AddExpense.layer));

/** The same as one before, such as the rent of a server a month ago, but for the day, the bill and what was paid of it. */
const LikeExpense = Html.component({
  name: "LikeExpense",
  props: Schema.Struct({ id: ExpenseId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, visit: Visit },
  queries: { expense: { query: GetExpense, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { visit, words } = h.reads;
      return Loaded(h, words, h.queries.expense, ({ amount: { amount, currency }, gateway, tax, ...expense }) =>
        EnteringExpense(h, {
          props: {
            initial: {
              ...blank(words, visit.site.currencies),
              ...Struct.pick(expense, ["supplier", "description", "account", "note"]),
              gateway: wayCalled(words.naming, gateway),
              currency: currency.code,
              amount,
              tax: tax.amount,
            },
          },
        }),
      );
    },
  })
  .pipe(Component.provide(GetExpense.layer));

/** What the e-invoice of a supplier says already. What of it is tax is read on it. */
const PayingInvoice = Html.component({
  name: "PayingInvoice",
  props: Schema.Struct({ id: SupplierInvoiceId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { invoices: { query: GetSupplierInvoice, args: ({ props: { id } }) => ({ query: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { document, vocabulary } = words.messages;
      return Loaded(h, words, h.queries.invoices, ({ entries }) =>
        Option.match(Array.head(entries), {
          onNone: () => h.p(words.messages.common.notFound),
          onSome: ({ id, kind, number, supplier, total: { amount, currency } }) =>
            h.div.class("stack").children(
              Facts(h, [[texts.billing.expenses.pays, document.numbered(vocabulary.documentKind[kind], number)]]),
              EnteringExpense(h, {
                props: {
                  initial: {
                    ...blank(words, visit.site.currencies),
                    supplier: supplier.name,
                    reference: number,
                    currency: currency.code,
                    // A credit note says above zero what comes back.
                    amount: kind === "credit_note" ? negate(amount) : amount,
                    supplierInvoiceId: id,
                  },
                },
              }),
            ),
        }),
      );
    },
  })
  .pipe(Component.provide(GetSupplierInvoice.layer));

export const NewExpense = Html.component({
  name: "NewExpense",
  props: Schema.Struct({ route: StaffRoute.subset(["NewExpense"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts, visit: Visit, words: Words },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { invoice, like } = h.props.route.search;
    return Page(h, {
      props: { title: h.reads.texts.titles.NewExpense },
      view: (page) =>
        h.section.class("stack").children(
          page.title(h.h1),
          like !== undefined
            ? LikeExpense(h, { key: like, props: { id: like } })
            : invoice !== undefined
              ? PayingInvoice(h, { key: invoice, props: { id: invoice } })
              : EnteringExpense(h, {
                  key: "new",
                  props: { initial: blank(h.reads.words, h.reads.visit.site.currencies) },
                }),
        ),
    });
  },
});
