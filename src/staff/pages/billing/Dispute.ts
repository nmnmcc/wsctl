/** A disputed payment: where it stands, what was answered, and what staff can still do. */
import { Array, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Button, LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Detail, Figures, Part } from "#components/Record";
import { Day, Facts, Moment, Notice } from "#components/Show";
import { DisputeBadge } from "#components/Status";
import { Outcome, Submit } from "#components/Submission";
import { Rows } from "#components/Table";
import { type Event, Timeline } from "#components/Timeline";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { Evidence, missingIn, neededEvidence } from "#domain/Disputes";
import { DisputeId } from "#domain/Ids";
import { moduleName } from "#localization/Cells";
import { disputeReason } from "#localization/Disputed";

import { commands, queries } from "../../Client.ts";
import { CustomerBeside, Sticking } from "../../CustomerBar.ts";
import { History } from "../../History.ts";
import { CustomerLink, InvoiceNumber } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetDispute extends UiHttpApi.QueryService<GetDispute>()("staff/GetDispute", {
  ...queries,
  group: "staffBilling",
  endpoint: "dispute",
}) {}
class AnswerDispute extends UiHttpApi.CommandService<AnswerDispute>()("staff/AnswerDispute", {
  ...commands,
  group: "staffBilling",
  endpoint: "answerDispute",
}) {}
class AcceptDispute extends UiHttpApi.CommandService<AcceptDispute>()("staff/AcceptDispute", {
  ...commands,
  group: "staffBilling",
  endpoint: "acceptDispute",
}) {}

/** Enter keeps the draft. It goes to the bank by a button of its own, as it does so only once. */
const EvidenceForm = Form.about("DisputeEvidenceForm", DisputeId, {
  input: Evidence,
  command: AnswerDispute,
  otherwise: AnswerDispute,
  needs: "billing.disputes.answer",
  args: (evidence, id) => ({ params: { id }, payload: { evidence, submit: false } }),
  argsOtherwise: (evidence, id) => ({ params: { id }, payload: { evidence, submit: true } }),
});
const AcceptButton = Action.make("AcceptDisputeButton", DisputeId, {
  command: AcceptDispute,
  needs: "billing.disputes.close",
  args: (id) => ({ params: { id } }),
});

/** First what only staff know, and then what the records have filled in for them. */
const order = [
  "refundPolicyDisclosure",
  "cancellationPolicyDisclosure",
  "productDescription",
  "accessActivityLog",
  "serviceDate",
  "billingAddress",
  "customerName",
  "customerEmailAddress",
  "uncategorizedText",
] as const satisfies ReadonlyArray<keyof Evidence>;

/** Where the draft of each comes from. */
const origins = {
  productDescription: "invoice",
  serviceDate: "held",
  accessActivityLog: "log",
  customerName: "customer",
  customerEmailAddress: "customer",
  billingAddress: "customer",
  cancellationPolicyDisclosure: "before",
  refundPolicyDisclosure: "before",
  uncategorizedText: null,
} as const satisfies { readonly [Key in keyof Evidence]: string | null };

/** What is written in one line. The others are text of several lines. */
const isShort = (key: keyof Evidence) =>
  key === "customerName" || key === "customerEmailAddress" || key === "serviceDate";

export const Dispute = Html.component({
  name: "Dispute",
  props: Schema.Struct({ route: StaffRoute.subset(["Dispute"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { dispute: { query: GetDispute, args: ({ props: { route } }) => ({ params: route.params }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document } = messages;
      const { billing, titles } = texts;
      const own = billing.disputes;

      return LoadedPage(h, words, h.queries.dispute, (dispute) => {
        const { amount, customer, evidence, gateway, id, invoices, outcome, payment, reference, state } = dispute;
        const canAnswer = dispute.isAnsweredHere && state === "answer" && dispute.submittedAt === null;
        const mayAnswer = canAnswer && visit.may("billing.disputes.answer");
        const mayAccept = dispute.isAnsweredHere && state === "answer" && visit.may("billing.disputes.close");

        const evidenceForm = () =>
          EvidenceForm(h, {
            props: { subject: id, initial: evidence },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              const missing = missingIn(form.whole.value);
              const filled = format.count(neededEvidence.length - missing.length).text;
              const labelled = (key: keyof Evidence) => {
                const origin = origins[key];
                return {
                  label: own.evidence[key],
                  hint: dispute.isDraft && evidence[key] !== "" && origin !== null ? own.from[origin] : undefined,
                  isDemanded: Array.contains(neededEvidence, key),
                  refused: Array.contains(missing, key)
                    ? common.problem(format).Missing({ _tag: "Missing" })
                    : undefined,
                };
              };
              return fields.sheet(
                Part(
                  h,
                  { title: own.evidenceTitle, more: own.filled(filled, format.count(neededEvidence.length).text) },
                  h.div
                    .class("halves")
                    .children(
                      ...Array.map(order, (key) =>
                        isShort(key)
                          ? fields.text(fields.cell(key), labelled(key))
                          : fields.area(fields.cell(key), { ...labelled(key), rows: 3 }),
                      ),
                    ),
                ),
                h.div.class("stack").children(
                  Outcome(h, words, form.submission),
                  h.div.class("row").children(
                    form.otherwise !== null &&
                      form.otherwise(
                        Button(h, {
                          label: own.submit,
                          look: "main",
                          isOff: Array.isReadonlyArrayNonEmpty(missing) || form.submission._tag === "Pending",
                        }),
                      ),
                    Submit(h, common.save, form.submission, "side"),
                    h.span.class("faint").children(own.submitHint),
                  ),
                ),
              );
            },
          });

        const isOver = state === "won" || state === "lost";
        const money = (part: Amount.Amount) => format.money({ amount: part, currency: amount.currency });
        /** What moved, and what the provider kept for it in a line of its own. */
        const flows = Array.flatMap(dispute.movements, ({ fee, ...movement }) => [
          { ...movement, key: movement.id, name: messages.vocabulary.transactionKind[movement.kind] },
          ...(fee === 0
            ? []
            : [{ ...movement, key: `${movement.id} fee`, name: billing.fee, amount: Amount.negate(fee) }]),
        ]);

        const written = Array.filter(order, (key) => evidence[key] !== "");

        return Page(h, {
          props: { title: own.title(reference) },
          view: (page) =>
            h.div.class("as-is").children(
              Detail(
                h,
                {
                  title: page.title(h.h1),
                  state: DisputeBadge(h, words, state),
                  actions: [
                    dispute.link !== null &&
                      !isOver &&
                      LinkButton(h, {
                        label: dispute.isAnsweredHere ? moduleName(gateway, words.naming) : own.atProvider,
                        href: dispute.link,
                        icon: "external",
                      }),
                    mayAccept &&
                      AcceptButton(h, {
                        props: {
                          subject: id,
                          label: own.accept,
                          look: "bad",
                          doubt: {
                            question: own.acceptQuestion(format.money(amount)),
                            consequence: own.acceptConsequence,
                          },
                        },
                      }),
                  ],
                  notices: [Sticking(h, customer.id), outcome !== null && Notice(h, "info", own.outcome[outcome])],
                  figures: Figures(h, [
                    [titles.Customer, CustomerLink(h, words, visit, customer)],
                    [
                      own.payment,
                      h.a
                        .attr("href", StaffRoute.Transaction.href({ params: { id: payment.id } }))
                        .children(format.day(payment.paidOn)),
                    ],
                    [
                      titles.Invoices,
                      Array.isReadonlyArrayNonEmpty(invoices)
                        ? h.div(...Array.map(invoices, (invoice) => h.div(InvoiceNumber(h, words, visit, invoice))))
                        : null,
                    ],
                    [own.reason, disputeReason(words.messages, dispute)],
                    [
                      document.method,
                      payment.method === ""
                        ? moduleName(gateway, words.naming)
                        : document.moved(moduleName(gateway, words.naming), payment.method),
                    ],
                    [own.dueBy, dispute.dueBy === null ? null : Moment(h, words, dispute.dueBy)],
                    [document.amount, format.money(amount)],
                  ]),
                  timeline: Timeline(h, words, null, [
                    [own.payment, payment.paidOn],
                    [own.opened, format.dayOf(dispute.createdAt)],
                    [own.submitted, dispute.submittedAt === null ? null : format.dayOf(dispute.submittedAt)],
                    [own.dueBy, dispute.dueBy === null || !canAnswer ? null : format.dayOf(dispute.dueBy)],
                    ...Array.map(Array.drop(dispute.movements, 1), ({ kind, paidOn }): Event => [
                      messages.vocabulary.transactionKind[kind],
                      paidOn,
                    ]),
                  ]),
                  across: mayAnswer && evidenceForm(),
                  aside: [CustomerBeside(h, { props: { customer } })],
                },
                isOver &&
                  Array.isReadonlyArrayNonEmpty(flows) &&
                  Part(
                    h,
                    { title: own.money },
                    Rows(h, words, {
                      rows: flows,
                      key: ({ key }) => key,
                      columns: [
                        { name: document.day, cell: ({ paidOn }) => Day(h, words, paidOn) },
                        {
                          name: document.description,
                          isName: true,
                          cell: ({ id: movement, name }) =>
                            h.a.attr("href", StaffRoute.Transaction.href({ params: { id: movement } })).children(name),
                        },
                        {
                          name: titles.Invoices,
                          cell: (flow) =>
                            h.div(
                              ...Array.map(flow.invoices, (invoice) => h.div(InvoiceNumber(h, words, visit, invoice))),
                            ),
                        },
                        { name: document.amount, isNumber: true, cell: (flow) => money(flow.amount) },
                      ],
                      total: [money(Amount.sumAll(Array.map(flows, Struct.get("amount"))))],
                      totalName: billing.balances.net,
                    }),
                  ),
                dispute.isAnsweredHere &&
                  Array.isReadonlyArrayNonEmpty(written) &&
                  dispute.submittedAt !== null &&
                  h.section.class("stack").children(
                    h.h2(own.evidenceTitle),
                    Facts(
                      h,
                      Array.map(written, (key) => [own.evidence[key], h.div.class("written").children(evidence[key])]),
                    ),
                  ),
                History(h, { props: { kind: "Payment", id: payment.id } }),
              ),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetDispute.layer, AnswerDispute.layer, AcceptDispute.layer]));
