/** What of the time of a project is billed: a choice of its tasks, what an hour costs, and what all of it comes to. */
import { Array, Number, Option, Schema, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import { costOf } from "#domain/Billables";
import { perhaps } from "#domain/Money";
import { hoursOf, limitOf, minutesIn, type ProjectView, type TimeBilling } from "#domain/Projects";
import type { StaffVisit } from "#domain/Site";
import * as Tax from "#domain/Tax";
import { Invoicing } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { TaxFields } from "../../TaxField.ts";
import { billableIn } from "./Sums.ts";

const readRate = Schema.decodeOption(Amount.Price);
const readTaxable = Schema.decodeOption(Tax.Taxable);

export const BillFields = <M>(
  h: Html.H<M>,
  {
    texts,
    visit,
    words,
  }: { readonly texts: StaffTexts; readonly words: Wording; readonly visit: Pick<StaffVisit, "taxClasses"> },
  form: Fields.Parts<typeof TimeBilling.Encoded>,
  project: ProjectView,
  { currency, nextInvoiceOn, taxes }: NonNullable<ProjectView["billing"]>,
  back: string,
) => {
  const { format, messages, openedAt } = words;
  const { document, vocabulary } = messages;
  const { forms: own, project: about, time: times } = texts.projects;
  const { costs, tasks } = project;
  const fields = Fields.of(h, words, form);
  const entries = fields.cell("entries");
  const { rate: written, taxable, taxClassId, invoicing } = form.whole.value;
  const rate = readRate(written);

  // The time of a task becomes one item, however often somebody worked on it.
  const rows = Array.map(billableIn(project), (time) => {
    const task = Array.findFirst(tasks, (each) => each.id === time[0].taskId);
    const minutes = Number.sumAll(Array.map(time, ({ span }) => minutesIn(span, openedAt)));
    return {
      title: Option.match(task, { onNone: () => times.noTask, onSome: ({ title }) => title }),
      entries: Array.map(time, (entry) => entry.id),
      minutes,
      hours: hoursOf(minutes),
    };
  });
  type Row = (typeof rows)[number];
  const amountOf = ({ hours }: Row) => Option.map(rate, (known) => costOf({ _tag: "Hours", hours, rate: known }));
  const chosen = Array.filter(rows, (row) => Array.contains(entries.value, row.entries[0]));

  const lines = Option.flatMap(readTaxable(form.whole.value), (taxed) =>
    Option.all(Array.map(chosen, (row) => Option.map(amountOf(row), (amount) => ({ ...taxed, amount })))),
  );
  const totals = Option.map(lines, (known) => Tax.estimate(taxes, known));
  const charges = Option.match(totals, {
    onNone: () => [],
    onSome: (known) => Tax.charges(known, words.translate),
  });
  const money = (amount: Option.Option<Amount.Amount>) =>
    Option.match(amount, { onNone: () => "–", onSome: (known) => format.money({ amount: known, currency }) });
  /** A service says what the taxes are only once this is invoiced. */
  const taxed = (amountIn: (known: ReturnType<typeof Tax.estimate>) => Amount.Amount) =>
    Option.match(totals, {
      onNone: () => "–",
      onSome: (known) => format.money(perhaps(known.isEstimate, { amount: amountIn(known), currency })),
    });
  const total = taxed(Struct.get("total"));
  const minutes = Number.sumAll(Array.map(chosen, (row) => row.minutes));
  const limit = limitOf(costs);
  const isTaxed = taxable && !Tax.areFree(Tax.levelsOf(taxes, taxClassId));

  return fields.form(
    fields.composed(
      entries,
      { label: times.unbilled },
      Array.isReadonlyArrayNonEmpty(rows)
        ? fields.drawn(entries, (within, tell) =>
            Rows(within, words, {
              rows,
              isFixed: true,
              key: (row) => row.entries[0],
              choosing: {
                chosen,
                name: (row) => row.title,
                onChosen: (all) => tell(entries.set(Array.flatMap(all, (row) => row.entries))),
              },
              columns: [
                { name: messages.common.project.task, cell: (row) => row.title },
                { name: times.duration, isNumber: true, cell: (row) => format.worked(row.minutes) },
                { name: own.hours, isNumber: true, cell: (row) => format.number(row.hours) },
                { name: document.amount, isNumber: true, cell: (row) => money(amountOf(row)) },
              ],
            }),
          )
        : h.p.class("faint").children(times.empty),
    ),
    h.div.class("columns columns-s").children(
      fields.amount(fields.cell("rate"), currency, {
        label: isTaxed ? (taxes.inclusive ? own.rateWithTax : own.rateBeforeTax) : own.rate,
      }),
      fields.select(fields.cell("invoicing"), {
        label: vocabulary.projectField.invoicing,
        options: Array.map(Invoicing.literals, (value) => ({ value, label: vocabulary.invoicing[value] })),
      }),
    ),
    !Tax.isFree(taxes) &&
      h.div
        .class("columns columns-s")
        .children(
          ...TaxFields(
            fields,
            { texts, visit, words },
            { taxable: fields.cell("taxable"), taxClassId: fields.cell("taxClassId") },
            taxes,
          ),
        ),
    h.div
      .class("stack stack-s")
      .children(
        h.ul
          .class("brief")
          .children(
            h.li
              .key("net")
              .children(
                h.span(own.net(format.count(Number.sumAll(Array.map(chosen, (row) => row.hours))))),
                h.span.class("number").children(money(Option.map(totals, ({ subtotal }) => subtotal))),
              ),
            ...Array.map(charges, ({ amount, base, name, rate: share }) =>
              h.li
                .key(name)
                .children(
                  h.span(
                    share === null
                      ? document.taxOn(name, money(Option.some(base)))
                      : document.tax(name, format.rate(share), money(Option.some(base))),
                  ),
                  h.span.class("number").children(taxed(() => amount)),
                ),
            ),
          ),
        h.p.class("sum-total").children(h.span(document.total), h.strong.class("figure").children(total)),
        limit !== null &&
          h.p.class("faint small").children(messages.common.about(about.limit, money(Option.some(limit)))),
      ),
    Array.isReadonlyArrayNonEmpty(chosen) &&
      Effects(h, words, [
        invoicing === "now"
          ? { icon: "invoice", name: texts.titles.Invoice, end: total }
          : {
              icon: "file",
              name: about.billables(format.count(chosen.length)),
              end: invoicing === "next" && nextInvoiceOn !== null ? format.day(nextInvoiceOn) : "",
            },
        { icon: "lock", name: own.locked, end: format.worked(minutes) },
      ]),
    fields.finish(
      Option.isSome(totals) && Array.isReadonlyArrayNonEmpty(chosen) ? own.billAmount(total) : own.bill,
      back,
    ),
  );
};
