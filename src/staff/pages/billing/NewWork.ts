/** Notes the hours of several days for a customer, such as those of a week, each of which becomes a billable item. */
import { Array, Number, Option, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded, LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Reckoned } from "#components/Reckoned";
import { Settled } from "#components/Settled";
import { Facts } from "#components/Show";
import { Words } from "#components/Words";
import { costOf, type WorkedLine, WorkInput } from "#domain/Billables";
import { CustomerId } from "#domain/Ids";
import { usualDays } from "#domain/Invoices";
import { noNumber } from "#domain/Problem";
import * as Tax from "#domain/Tax";

import { commands } from "../../Client.ts";
import { ChosenCustomer, customerQueries } from "../../CustomerField.ts";
import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { TaxFields } from "../../TaxField.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetBillablePayer } from "./BillablePayer.ts";

class AddWork extends UiHttpApi.CommandService<AddWork>()("staff/AddWork", {
  ...commands,
  group: "staffBilling",
  endpoint: "addWork",
}) {}

const WorkForm = Form.about("NewWorkForm", CustomerId, {
  input: WorkInput,
  command: AddWork,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});

type Written = typeof WorkInput.Encoded;
type WrittenLine = typeof WorkedLine.Encoded;
type Plan = Written["plan"];

const readWork = Schema.decodeOption(WorkInput);

const Message = UiSchema.TaggedEnum({ Added: {} });

const { Billables: address } = Router.navigable(StaffRoute);

export const NewWork = Html.component({
  name: "NewWork",
  props: Schema.Struct({ route: StaffRoute.subset(["NewWork"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { payer: { query: GetBillablePayer, args: ({ props: { route } }) => ({ params: route.params }) } },
})
  .make({
    init: () => null,
    update: {
      Added: ($) => $.run(address.push({ search: { customerId: $.props.route.params.id } }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { titles } = texts;
      const { billables: own, lines: ofLines, money } = texts.billing;
      const { common, document } = words.messages;
      const { format, today } = words;
      const { id } = h.props.route.params;
      const back = StaffRoute.Billables.href({ search: { customerId: id } });
      return ChosenCustomer(h, {
        props: { chosen: id },
        view: ({ card }) =>
          LoadedPage(h, words, card, (customer) =>
            Page(h, {
              props: { title: titles.NewWork },
              view: (page) =>
                h.section.class("stack").children(
                  page.title(h.h1),
                  Facts(h, [[titles.Customer, CustomerLink(h, words, visit, customer)]]),
                  Loaded(h, words, h.queries.payer, ({ currency, email, hourlyRate, nextInvoiceOn, taxes }) => {
                    const first: WrittenLine = {
                      doneOn: today,
                      description: "",
                      hours: noNumber,
                      rate: hourlyRate ?? noNumber,
                    };
                    return WorkForm(h, {
                      props: {
                        subject: id,
                        initial: { lines: [first], taxable: true, taxClassId: null, plan: { _tag: "Held" } },
                      },
                      onEmit: { Sent: () => Message.Added() },
                      view: (form) => {
                        const fields = Fields.of(h, words, form);
                        const lines = fields.cell("lines");
                        const plan = fields.cell("plan");
                        const { value: planned } = plan;
                        const plans = {
                          Held: { label: own.states.held, plan: { _tag: "Held" } },
                          NextInvoice: { label: own.nextOn, plan: { _tag: "NextInvoice" } },
                          On: {
                            label: own.onDay,
                            plan: { _tag: "On", day: today, daysToPay: usualDays, notify: true },
                          },
                        } as const satisfies Readonly<
                          Record<Plan["_tag"], { readonly label: string; readonly plan: Plan }>
                        >;
                        // Whoever adds a line goes on where the last one ended, at the same rate.
                        const { doneOn, rate } = Option.getOrElse(Array.last(lines.value), () => first);
                        const known = Option.map(readWork(form.whole.value), ({ lines: read, ...taxed }) => ({
                          hours: Number.sumAll(Array.map(read, (line) => line.hours)),
                          total: Tax.expected(
                            taxes,
                            Array.map(read, (line) => ({ ...taxed, amount: costOf({ _tag: "Hours", ...line }) })),
                            currency,
                          ),
                        }));
                        return fields.form(
                          h.div.class("stack line-room").children(
                            fields.entries(lines, {
                              label: own.hours,
                              add: ofLines.add,
                              blank: { ...first, doneOn, rate },
                              entry: (line) =>
                                h.div
                                  .class("work-fields")
                                  .children(
                                    fields.day(Form.at(line, "doneOn"), { label: own.day }),
                                    fields.text(Form.at(line, "description"), { label: document.description }),
                                    fields.decimal(Form.at(line, "hours"), { label: own.hours }),
                                    fields.amount(Form.at(line, "rate"), currency, { label: own.rate }),
                                  ),
                            }),
                          ),
                          h.div.class("form-pairs").children(
                            h.div.class("stack").children(
                              ...TaxFields(
                                fields,
                                h.reads,
                                { taxable: fields.cell("taxable"), taxClassId: fields.cell("taxClassId") },
                                taxes,
                              ),
                              Settled(h, words, {
                                name: "hours",
                                label: own.hours,
                                value: Option.match(known, {
                                  onNone: () => "",
                                  onSome: ({ hours }) => format.decimal(hours),
                                }),
                              }),
                              Reckoned(h, words, {
                                name: "total",
                                label: document.total,
                                money: Option.getOrNull(Option.map(known, ({ total }) => total)),
                                currency,
                              }),
                            ),
                          ),
                          fields.segments(
                            { path: "planKind", value: planned._tag, set: (tag) => plan.set(plans[tag].plan) },
                            {
                              label: own.plan,
                              options: Array.map(["Held", "NextInvoice", "On"] as const, (value) => ({
                                value,
                                label: plans[value].label,
                              })),
                            },
                          ),
                          planned._tag === "NextInvoice" &&
                            Facts(h, [[own.nextOn, nextInvoiceOn === null ? "–" : format.day(nextInvoiceOn)]]),
                          planned._tag === "On" &&
                            h.div.class("form-pairs").children(
                              h.div.class("stack").children(
                                fields.day(Form.at({ ...plan, value: planned }, "day"), { label: own.nextOn }),
                                fields.integer(Form.at({ ...plan, value: planned }, "daysToPay"), {
                                  label: own.daysToPay,
                                  unit: texts.setup.settings.units.days(format.count(planned.daysToPay)),
                                }),
                                fields.checkbox(Form.at({ ...plan, value: planned }, "notify"), {
                                  label: money.mailTo(email),
                                }),
                              ),
                            ),
                          fields.finish(common.save, back),
                        );
                      },
                    });
                  }),
                ),
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([customerQueries, GetBillablePayer.layer, AddWork.layer]));
