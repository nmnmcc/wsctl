/** The fields of a quote, whether it is new or changes. What the lines cost shows while one writes them. */
import { Array, Option, pipe, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Html } from "effect/ui/html";

import { WhereFields } from "#components/Address";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { currencies, languageOptions } from "#components/Profile";
import { Part } from "#components/Record";
import type { Wording } from "#components/Words";
import { Amount, allocate, times } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { isRecurring } from "#domain/Cycle";
import { CustomerId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Currency } from "#domain/Money";
import { noNumber } from "#domain/Problem";
import { amountOf, Deposit, type QuoteInput, QuoteLine, QuoteReminder, remindersOf } from "#domain/Quotes";
import type { StaffVisit } from "#domain/Site";
import * as Translated from "#domain/Translated";
import { LinesInput } from "#domain/WrittenLines";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { taxIdField } from "#localization/TaxId";

import { ChosenCustomer, CustomerField } from "../../CustomerField.ts";
import { ProductLinesField } from "../../ProductField.ts";
import { TaxClassField } from "../../TaxField.ts";
import { LinesTotal, summable } from "./LinesTotal.ts";

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
  readonly visit: Pick<StaffVisit, "reading" | "site" | "taxClasses" | "taxWrittenLines">;
}

type Written = typeof QuoteInput.Encoded;
type Recipient = Written["recipient"];
type Prospect = Extract<Recipient, { readonly _tag: "Prospect" }>;

export const blankLine = (taxable: boolean): Written["lines"][number] => ({
  description: "",
  details: "",
  quantity: 1,
  unitPrice: noNumber,
  discount: 0,
  taxable,
  taxClassId: null,
});

/** A country that staff have to choose, as nobody would notice that one proposed is wrong. */
const nowhere = { country: "", area: "" };

/** Where somebody is, as soon as that is written. The rest of their address says nothing of their taxes. */
const knownPlace = Schema.decodeUnknownOption(LinesInput.fields.payer.cases.Prospect.fields.address);

const knownDeposit = Schema.decodeUnknownOption(Deposit);
const knownReminder = Schema.decodeUnknownOption(QuoteReminder);
const isCustomer = Schema.is(CustomerId);
const isDay = Schema.is(CalendarDate);
const isAmount = Schema.is(Amount);

/** So many services are set up for a line at most. */
const mostServices = 50;

/** So often its reader is reminded of it at most. */
const mostReminders = 5;

/** What a line costs as soon as its numbers are there. */
const costOf = (line: Written["lines"][number]) =>
  Option.map(
    Schema.decodeOption(Schema.Struct(Struct.pick(QuoteLine.fields, ["discount", "quantity", "unitPrice"])))(line),
    amountOf,
  );

/** What each further period costs of what a line sells, as soon as its numbers are there. */
const renewalIn = ({ product = null, quantity, unitPrice }: Written["lines"][number]) =>
  product === null || !isRecurring(product.cycle) || !isAmount(unitPrice) || !Number.isInteger(quantity)
    ? {}
    : { renewal: { productId: product.productId, cycle: product.cycle, amount: times(unitPrice, quantity) } };

export const QuoteFields = <M>(h: Html.H<M>, { texts, visit, words }: Reads, form: Fields.Parts<Written>) => {
  const { format, language, messages } = words;
  const { document } = messages;
  const { billing, catalog, customers } = texts;
  const { lines: ownLines, quote: own } = billing;
  const labels = customers.fields;
  const { site } = visit;
  const fields = Fields.of(h, words, form);
  const recipient = fields.cell("recipient");
  const lines = fields.cell("lines");
  const deposit = fields.cell("deposit");
  const reminder = fields.cell("reminder");
  const { value: reader } = recipient;
  /** What a quote says of a service holds for its customer alone, and is paid at once. */
  const isOfChange = Array.some(lines.value, ({ isChange }) => isChange === true);

  /** Whoever has an account is chosen by it, and everybody else by their address, with all that was written of them. */
  const chosen: Form.Cell<string, Written> = {
    path: `${recipient.path}.id`,
    value: reader._tag === "Customer" ? reader.id : reader.prospect.email,
    set: (value) =>
      recipient.set(
        value === "" || isCustomer(value)
          ? { _tag: "Customer", id: value }
          : reader._tag === "Prospect"
            ? { ...reader, prospect: { ...reader.prospect, email: value } }
            : {
                _tag: "Prospect",
                prospect: { name: "", company: "", email: value, address: nowhere, taxId: "", language },
                currency: site.currencies[0]?.code ?? "",
              },
      ),
  };

  const prospectFields = (cell: Form.Cell<Prospect, Written>) => {
    const prospect = Form.at(cell, "prospect");
    const address = Form.at(prospect, "address");
    return h.div.class("stack").children(
      h.div.class("columns columns-s").children(
        fields.text(Form.at(prospect, "name"), { label: labels.name }),
        fields.text(Form.at(prospect, "company"), { label: labels.company }),
        fields.select(Form.at(cell, "currency"), {
          label: labels.currency,
          options: currencies(words, site.currencies),
        }),
        fields.select(Form.at(prospect, "language"), {
          label: labels.language,
          options: languageOptions(words.languages, [prospect.value.language]),
        }),
        fields.text(Form.at(prospect, "taxId"), taxIdField(address.value.country, { label: labels.taxId })),
      ),
      WhereFields(
        h,
        words,
        fields,
        { ...address, set: (where) => address.set(where ?? nowhere) },
        { isDemanded: false, label: own.withAddress, hasArea: true },
      ),
    );
  };

  const whom = Part(
    h,
    { title: own.kind },
    !isOfChange && CustomerField(h, { texts, words }, form, chosen, { label: own.reader, stranger: own.prospect }),
    reader._tag === "Prospect" && prospectFields({ ...recipient, value: reader }),
  );

  /** What is ordered with a line that was taken from a product. Whoever wants it only billed leaves the product out. */
  const soldFields = (line: Form.Cell<Written["lines"][number], Written>) => {
    const { product } = line.value;
    if (product === undefined || product === null) return [];
    const domain: Form.Cell<string | null, Written> = {
      path: `${line.path}.product.domain`,
      value: product.domain,
      set: (name) => line.set({ ...line.value, product: { ...product, domain: name } }),
    };
    return [
      fields.checkbox(
        { path: `${line.path}.product`, value: true, set: () => line.set({ ...line.value, product: null }) },
        { label: own.isOrdered, hint: messages.vocabulary.cycle[product.cycle] },
      ),
      fields.optionalText(domain, { label: catalog.trials.domain, hint: own.namedLater }),
    ];
  };

  const lineFields = (currency: Currency) => (line: Form.Cell<Written["lines"][number], Written>) =>
    h.div.class("stack").children(
      fields.text(Form.at(line, "description"), { label: document.description }),
      fields.area(Form.at(line, "details"), { label: own.details, rows: 2 }),
      h.div
        .class("columns columns-xs")
        .children(
          fields.integer(Form.at(line, "quantity"), { label: document.quantity }),
          fields.amount(Form.at(line, "unitPrice"), currency, { label: document.unitPrice }),
          fields.rate(Form.at(line, "discount"), { label: document.discount }),
        ),
      fields.checkbox(Form.at(line, "taxable"), { label: ownLines.taxable }),
      TaxClassField(
        fields,
        { texts, visit },
        { taxable: Form.at(line, "taxable"), taxClassId: Form.at(line, "taxClassId") },
      ),
      ...soldFields(line),
      Option.match(costOf(line.value), {
        onNone: () => null,
        onSome: (amount) => h.p(ownLines.cost(format.money({ amount, currency }))),
      }),
    );

  /**
   * What the lines come to, once it is known whose taxes are added. Each service has a line of its own on the invoice, for
   * which its taxes may be rounded.
   */
  const summed = (payer: LinesInput["payer"] | null) =>
    payer === null
      ? null
      : summable(
          payer,
          Array.flatMap(lines.value, (line) => {
            const { product = null, quantity, taxable, taxClassId } = line;
            const services = product === null || quantity > mostServices ? 1 : quantity;
            return Option.match(costOf(line), {
              onNone: () => [{ amount: noNumber, taxable, taxClassId }],
              onSome: (cost) =>
                Array.map(allocate(cost, Array.replicate(1, services)), (amount, index) => ({
                  amount,
                  taxable,
                  taxClassId,
                  ...(index === 0 ? renewalIn(line) : {}),
                })),
            });
          }),
          Option.getOrNull(knownDeposit(deposit.value)),
        );

  /** The days on which its reader is reminded, as soon as it is known when it ends. */
  const { value: last } = fields.cell("validUntil");
  const remindsOn = isDay(last)
    ? Option.map(knownReminder(reminder.value), (known) => remindersOf(last, known))
    : Option.none();

  /** The rest can only be written once it is known in which currency. */
  const offer = ({
    currency,
    language: read,
    payer,
  }: {
    readonly currency: Currency;
    readonly language: Language;
    /** Nobody is taxed before it is known where they are. */
    readonly payer: LinesInput["payer"] | null;
  }) => {
    const input = summed(payer);
    return [
      h.div.class("stack stack-l").children(
        whom,
        Part(
          h,
          { title: own.content },
          h.div
            .class("columns columns-s")
            .children(
              fields.text(fields.cell("subject"), { label: own.subject }),
              fields.day(fields.cell("validUntil"), { label: document.validUntil }),
            ),
          fields.area(fields.cell("introduction"), { label: own.introduction }),
        ),
        h.section.class("stack").children(
          fields.entries(lines, {
            label: ownLines.title,
            add: ownLines.add,
            isLasting: ({ isChange }) => isChange === true,
            blank: blankLine(visit.taxWrittenLines),
            entry: lineFields(currency),
          }),
          ProductLinesField(h, { texts, words }, form, currency, (costs) =>
            lines.set([
              ...Array.filter(
                lines.value,
                ({ description: text, unitPrice }) => text !== "" || !Number.isNaN(unitPrice),
              ),
              ...Array.map(costs, ({ cycle, description, id, isOrderable, name, price, taxable, taxClassId }) => ({
                ...blankLine(taxable),
                description: Translated.resolve(name, [read]),
                details: Translated.resolve(description, [read]),
                unitPrice: price,
                taxClassId,
                // The change of a service is an order by itself.
                product: isOrderable && !isOfChange ? { productId: id, cycle, domain: null } : null,
              })),
            ]),
          ),
        ),
        h.section.class("stack").children(
          fields.entries(fields.cell("steps"), {
            label: document.steps,
            add: own.addStep,
            blank: { name: "", begins: "", takes: "" },
            isOrdered: true,
            entry: (step) =>
              h.div
                .class("stack")
                .children(
                  fields.text(Form.at(step, "name"), { label: document.step }),
                  h.div
                    .class("row")
                    .children(
                      fields.text(Form.at(step, "begins"), { label: document.begins }),
                      fields.text(Form.at(step, "takes"), { label: document.takes }),
                    ),
                ),
          }),
        ),
        h.section
          .class("stack")
          .children(
            fields.area(fields.cell("notes"), { label: document.notes }),
            fields.area(fields.cell("staffNotes"), { label: own.staffNotes }),
          ),
      ),
      h.div.class("stack stack-l").children(
        input !== null &&
          Part(h, { title: document.total }, LinesTotal(h, { key: "sum", props: { currency, input, part: "sum" } })),
        !isOfChange &&
          Part(
            h,
            { title: own.payment },
            fields.switched(
              deposit,
              { label: own.withDeposit, start: { share: noNumber, restAfter: noNumber }, isSwitch: true },
              (terms) =>
                h.div
                  .class("columns columns-s")
                  .children(
                    fields.rate(Form.at(terms, "share"), { label: own.deposit }),
                    fields.integer(Form.at(terms, "restAfter"), { label: own.restAfter }),
                  ),
            ),
            LinesTotal(h, { key: "payment", props: { currency, input, part: "payment" } }),
          ),
        // Before it is saved for the first time it is as usual.
        reminder.value !== undefined &&
          Part(
            h,
            { title: own.reminder },
            fields.switched(
              { ...reminder, value: reminder.value },
              { label: own.reminds, start: { days: 3, times: 1 }, isSwitch: true },
              (when) => {
                const often = Form.at(when, "times");
                return h.div.class("columns columns-s").children(
                  fields.integer(Form.at(when, "days"), { label: own.remindDays }),
                  fields.placeOf(
                    { path: often.path, value: often.value - 1, set: (index) => often.set(index + 1) },
                    {
                      label: own.remindTimes,
                      options: Array.makeBy(mostReminders, (index) => format.number(index + 1)),
                    },
                  ),
                );
              },
            ),
            Option.getOrNull(
              Option.map(remindsOn, (days) =>
                h.p.class("faint").children(own.remindsOn(format.list(Array.map(days, format.day)))),
              ),
            ),
          ),
      ),
    ] as const;
  };

  return ChosenCustomer(h, {
    props: { chosen: reader._tag === "Customer" ? reader.id : "" },
    view: ({ card }) =>
      h.div.class("form-beside").children(
        ...pipe(
          reader._tag === "Customer"
            ? Option.map(AsyncResult.value(card), ({ currency, id, language: read }) => ({
                currency,
                language: read,
                payer: { _tag: "Customer" as const, id },
              }))
            : Option.map(
                Array.findFirst(site.currencies, ({ code }) => code === reader.currency),
                (currency) => ({
                  currency,
                  language: reader.prospect.language,
                  payer: Option.getOrNull(
                    Option.map(knownPlace(reader.prospect.address), (address) => ({
                      _tag: "Prospect" as const,
                      address,
                      taxId: reader.prospect.taxId,
                      language: reader.prospect.language,
                      currency: currency.code,
                    })),
                  ),
                }),
              ),
          Option.match({ onNone: () => [whom] as const, onSome: offer }),
        ),
      ),
  });
};
