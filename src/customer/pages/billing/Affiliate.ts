/** The affiliate programme: what it earns and how to take part, or the link to share and what it has brought. */
import { Array, Equal, Schema, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton, LinkButton } from "#components/Button";
import { Columns } from "#components/Chart";
import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import { Filter, FilterChoice } from "#components/Filter";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Pager } from "#components/Pager";
import { QrCode } from "#components/QrCode";
import { Figures, Head, Part } from "#components/Record";
import { Day, Facts, type Mood, Notice, Recent, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { isOnErrand } from "#domain/Access";
import {
  AffiliateChoice,
  type AffiliateProgram,
  type OwnTerms,
  type AffiliateView,
  type CommissionState,
  SelfBillingChoice,
  stateOf,
} from "#domain/Affiliates";
import { addressIn } from "#domain/Site";
import { priceWithTerm } from "#localization/Priced";

import { addresses, commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetAffiliate } from "../store/Queries.ts";
import { Payout, WaitingPayouts } from "./Payouts.ts";

const from = { ...queries, group: "affiliate" } as const;

class GetProgram extends UiHttpApi.QueryService<GetProgram>()("customer/GetProgram", {
  ...from,
  endpoint: "program",
}) {}
class ListCommissions extends UiHttpApi.QueryService<ListCommissions>()("customer/ListCommissions", {
  ...from,
  endpoint: "commissions",
}) {}
class ListPayouts extends UiHttpApi.QueryService<ListPayouts>()("customer/ListPayouts", {
  ...from,
  endpoint: "payouts",
}) {}
class JoinAffiliates extends UiHttpApi.CommandService<JoinAffiliates>()("customer/JoinAffiliates", {
  ...commands,
  group: "affiliate",
  endpoint: "join",
}) {}
class RenameAffiliate extends UiHttpApi.CommandService<RenameAffiliate>()("customer/RenameAffiliate", {
  ...commands,
  group: "affiliate",
  endpoint: "rename",
}) {}
class BillAffiliate extends UiHttpApi.CommandService<BillAffiliate>()("customer/BillAffiliate", {
  ...commands,
  group: "affiliate",
  endpoint: "bill",
}) {}

const JoinForm = Form.about("JoinForm", Schema.Null, {
  input: AffiliateChoice,
  command: JoinAffiliates,
  args: (payload) => ({ payload }),
});
const CodeForm = Form.about("AffiliateCodeForm", Schema.Null, {
  input: AffiliateChoice,
  command: RenameAffiliate,
  args: (payload) => ({ payload }),
});

const BillingForm = Form.about("SelfBillingForm", Schema.Null, {
  input: SelfBillingChoice,
  command: BillAffiliate,
  args: (payload) => ({ payload }),
});

const moods: Readonly<Record<CommissionState, Mood>> = { maturing: "warn", payable: "good", takenBack: "quiet" };

/** Whether some product earns something else than the others, which has to be said. */
const isVaried = ({ commission, products: promoted, recurring }: AffiliateProgram) => {
  const usual: OwnTerms = { commission, recurring };
  return Array.some(promoted, ({ terms }) => !Equal.equals(terms, usual));
};

const Message = UiSchema.TaggedEnum({ Finished: {} });

const { Affiliate: address } = Router.navigable(CustomerRoute);

export const Affiliate = Html.component({
  name: "Affiliate",
  props: Schema.Struct({ route: CustomerRoute.subset(["Affiliate"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    affiliate: { query: GetAffiliate, args: () => ({}) },
    program: { query: GetProgram, args: () => ({}) },
    commissions: {
      query: ListCommissions,
      args: ({ props: { route } }) => ({
        query: route.search.commissions === undefined ? {} : { before: route.search.commissions },
      }),
    },
    payouts: {
      query: ListPayouts,
      args: ({ props: { route } }) => ({
        query: route.search.payouts === undefined ? {} : { before: route.search.payouts },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.run(address.push({}).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, today } = words;
      const { document, vocabulary } = messages;
      const { affiliate: own, payouts: labels } = texts.billing;
      const { route } = h.props;
      const { search } = route;
      const rule = messages.common.problem(format).Misshapen({ _tag: "Misshapen", shape: "affiliate_code" });

      /** What is earned with a payment: a share of it, or always the same. */
      const commissionText = ({ commission }: Pick<OwnTerms, "commission">) =>
        commission._tag === "Share" ? format.rate(commission.rate) : format.money(commission.amount);

      /** The conditions that count most, in one line, with what they get for joining or got for it. */
      const conditions = (
        { commission, maturesAfter, minimum, remembersFor }: AffiliateProgram,
        { gift }: Pick<AffiliateView, "gift">,
      ) =>
        Figures(h, [
          [own.rate, commissionText({ commission })],
          [own.remembersFor, format.days(remembersFor)],
          [own.maturesAfter, format.days(maturesAfter)],
          [own.minimum, format.money(minimum)],
          [own.gift, gift.amount > 0 ? format.money(gift) : null],
        ]);

      const products = ({ products: promoted }: AffiliateProgram) =>
        Part(
          h,
          { title: own.commissions },
          Table(h, words, {
            rows: promoted,
            key: ({ slug }) => slug,
            empty: { add: null },
            columns: [
              {
                name: own.product,
                cell: ({ group, name, slug: product }) =>
                  h.a
                    .attr("href", CustomerRoute.Product.href({ params: { group, product } }))
                    .children(words.translate(name)),
              },
              {
                name: own.price,
                isNumber: true,
                cell: ({ cycle, price }) => priceWithTerm(words, price, cycle),
              },
              {
                name: own.rate,
                isNumber: true,
                cell: ({ terms }) => (terms === null ? null : commissionText(terms)),
              },
              { name: own.commission, isNumber: true, cell: ({ commission }) => format.money(commission) },
            ],
          }),
        );

      const invitation = (program: AffiliateProgram) => {
        const { gift, maturesAfter, recurring, remembersFor, toBank } = program;
        return h.div.class("stack stack-l").children(
          conditions(program, program),
          h.div.class("columns-l columns").children(
            h.div.class("stack stack-l").children(
              products(program),
              Part(
                h,
                { title: own.conditions },
                Facts(h, [
                  [own.remembersFor, own.afterVisit(format.days(remembersFor))],
                  [own.earnedWith, vocabulary.commissionFor[recurring ? "every" : "first"]],
                  [own.notEarnedWith, own.exclusions],
                  [own.basis, own.untaxed],
                  [own.maturesAfter, own.afterPayment(format.days(maturesAfter))],
                  [own.refund, own.refunded],
                  [own.payout, toBank ? own.asCreditOrToBank : own.asCredit],
                  [own.gift, gift.amount > 0 && own.withCommission(format.money(gift))],
                ]),
              ),
            ),
            h.section.class("stack").children(
              h.h2(own.join),
              JoinForm(h, {
                props: { subject: null, initial: { code: "" }, success: null },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    fields.text(fields.cell("code"), { label: own.code, hint: rule }),
                    fields.submit(own.join, "main"),
                  );
                },
              }),
            ),
          ),
        );
      };

      /** The link that is given to others. It can lead to any page of the store. */
      const linkTo = ({ code, link }: AffiliateView): string =>
        new URL(CustomerRoute.Referral.href({ params: { code }, search: Struct.pick(search, ["to"]) }), link).href;

      const sharing = (affiliate: AffiliateView, program: AffiliateProgram) =>
        h.section.class("stack").children(
          h.h2(own.link),
          Copyable(h, { props: { text: linkTo(affiliate) } }),
          CodeForm(h, {
            props: { subject: null, initial: { code: affiliate.code }, success: messages.common.saved },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                h.div.class("columns columns-s").children(
                  fields.text(fields.cell("code"), { label: own.code, hint: rule }),
                  // It stands in the address, and is not sent with the code.
                  Filter(
                    h,
                    FilterChoice({
                      label: own.target,
                      name: "to",
                      value: search.to,
                      none: own.store,
                      options: Array.map(program.products, ({ group, name, slug }) => ({
                        value: CustomerRoute.Product.href({ params: { group, product: slug } }),
                        label: words.translate(name),
                      })),
                    }),
                  ),
                ),
                h.div.class("row").children(
                  fields.save("side"),
                  LinkButton(h, {
                    label: own.qr,
                    icon: "qr",
                    href: CustomerRoute.Affiliate.href({ search: { ...search, form: "qr" } }),
                  }),
                ),
              );
            },
          }),
        );

      const lately = ({ lately: { orders, takenBack, visitors } }: AffiliateView) => {
        const visits = Array.reduce(visitors, 0, (sum, { count }) => sum + count);
        return h.section.class("stack").children(
          h.h2(own.visits),
          Columns(
            h,
            words,
            own.lately(format.number(visits), format.number(orders), format.number(takenBack)),
            Array.map(visitors, ({ count, month }) => ({
              label: format.monthInShort(month),
              value: count,
              written: format.number(count),
            })),
          ),
        );
      };

      const commissions = () =>
        Part(
          h,
          { title: own.commissions },
          Loaded(h, words, h.queries.commissions, (found) =>
            h.div.class("stack").children(
              Table(h, words, {
                rows: found.entries,
                key: ({ id }) => id,
                empty: { text: own.noCommissions, add: null },
                columns: [
                  { name: document.day, cell: ({ createdAt }) => Recent(h, words, createdAt) },
                  {
                    name: own.product,
                    cell: ({ isRenewal, sold }) => {
                      if (sold === null) return h.span.class("faint").children(messages.common.erased);
                      const name = sold._tag === "Product" ? words.translate(sold.name) : sold.extension;
                      return isRenewal ? own.renewal(name) : name;
                    },
                  },
                  { name: own.paid, isNumber: true, cell: ({ paid }) => format.money(paid) },
                  { name: own.rate, isNumber: true, cell: ({ rate }) => (rate === null ? null : format.rate(rate)) },
                  {
                    name: own.state,
                    cell: (entry) => {
                      const state = stateOf(entry, today);
                      return Status(h, moods[state], vocabulary.commissionState[state]);
                    },
                  },
                  {
                    name: own.maturesOn,
                    cell: ({ maturesOn, reversed }) =>
                      maturesOn === null || reversed ? null : Day(h, words, maturesOn),
                  },
                  { name: own.commission, isNumber: true, cell: ({ amount }) => format.money(amount) },
                ],
              }),
              Pager(
                h,
                search.commissions,
                found,
                ({ before }) =>
                  CustomerRoute.Affiliate.href({
                    search: {
                      ...Struct.omit(search, ["commissions"]),
                      ...(before === undefined ? {} : { commissions: before }),
                    },
                  }),
                { about: own.commissions },
              ),
            ),
          ),
        );

      const payouts = () =>
        Part(
          h,
          { title: own.payouts },
          Loaded(h, words, h.queries.payouts, (found) =>
            h.div.class("stack").children(
              Table(h, words, {
                rows: found.entries,
                key: ({ id }) => id,
                empty: { text: own.noPayouts, add: null },
                columns: [
                  { name: document.day, cell: ({ paidOn }) => Day(h, words, paidOn) },
                  { name: document.reference, cell: ({ reference }) => reference ?? own.asCredit },
                  {
                    name: vocabulary.documentKind.self_billing,
                    cell: ({ bill, id }) =>
                      bill &&
                      h.a
                        .attrs({
                          href: addressIn(visit.site, addresses.documents.selfBilling({ params: { id } })),
                          download: "",
                        })
                        .children(bill.number),
                  },
                  { name: document.amount, isNumber: true, cell: ({ amount }) => format.money(amount) },
                  {
                    name: document.paid,
                    isNumber: true,
                    cell: ({ amount, bill }) => format.money(bill?.total ?? amount),
                  },
                ],
              }),
              Pager(
                h,
                search.payouts,
                found,
                ({ before }) =>
                  CustomerRoute.Affiliate.href({
                    search: {
                      ...Struct.omit(search, ["payouts"]),
                      ...(before === undefined ? {} : { payouts: before }),
                    },
                  }),
                { about: own.payouts },
              ),
            ),
          ),
        );

      /** Under which number they get invoices about their commission, or that they get none. */
      const billing = ({ billing: agreed }: AffiliateView, { isBilled }: AffiliateProgram) =>
        (isBilled || agreed !== null) &&
        Part(
          h,
          {
            title: own.billedBy(visit.site.companyName),
            more: LinkButton(h, {
              label: messages.common.edit,
              href: CustomerRoute.Affiliate.href({ search: { ...search, form: "billing" } }),
            }),
          },
          agreed === null
            ? h.p.class("faint").children(vocabulary.answer.no)
            : Facts(h, [
                [own.taxNumber, agreed.taxNumber],
                [own.isTaxed, vocabulary.answer[agreed.isTaxed ? "yes" : "no"]],
              ]),
        );

      const details = (affiliate: AffiliateView, program: AffiliateProgram) =>
        h.div.class("stack stack-l").children(
          affiliate.isStopped && Notice(h, "warn", own.stopped),
          Figures(h, [
            [own.payable, h.span.class("figure").children(format.money(affiliate.payable))],
            [own.maturing, h.span.class("figure").children(format.money(affiliate.maturing))],
            [
              own.carried,
              affiliate.carried.amount > 0 ? h.span.class("figure").children(format.money(affiliate.carried)) : null,
            ],
            [own.paidOut, h.span.class("figure").children(format.money(affiliate.paidOut))],
            [own.customers, h.span.class("figure").children(format.number(affiliate.customers))],
          ]),
          conditions(program, affiliate),
          WaitingPayouts(h, { props: { source: "commission", waiting: affiliate.payouts.waiting } }),
          h.div.class("columns-l columns").children(sharing(affiliate, program), lately(affiliate)),
          commissions(),
          isVaried(program) && products(program),
          payouts(),
          billing(affiliate, program),
        );

      /** Staff who are there for the customer need not wait for the minimum. */
      const canPayOut = ({ isStopped, payable }: AffiliateView, { minimum }: AffiliateProgram) =>
        !isStopped && payable.amount > 0 && (payable.amount >= minimum.amount || isOnErrand(visit.session));

      const front = (affiliate: AffiliateView, program: AffiliateProgram) => {
        const back = CustomerRoute.Affiliate.href({ search: Struct.omit(search, ["form"]) });
        const isPaying = search.form === "payout" && canPayOut(affiliate, program);
        const isScanned = search.form === "qr";
        const isBilling = search.form === "billing";
        return Front(h, {
          props: {
            name: "form",
            title: isPaying ? own.payOut : isScanned ? own.qr : isBilling ? vocabulary.documentKind.self_billing : null,
          },
          slots: {
            form: isPaying
              ? Payout(h, {
                  props: {
                    source: "commission",
                    available: affiliate.payable,
                    minimum: program.minimum,
                    toBank: affiliate.payouts.offer !== null,
                    kept: affiliate.payouts.offer?.account ?? null,
                    back,
                  },
                  onEmit: { Requested: () => Message.Finished() },
                })
              : isScanned
                ? QrCode(h, { label: own.qr, text: linkTo(affiliate) })
                : isBilling &&
                  BillingForm(h, {
                    props: { subject: null, initial: { billing: affiliate.billing } },
                    onEmit: { Sent: () => Message.Finished() },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        fields.switched(
                          fields.cell("billing"),
                          {
                            label: own.billedBy(visit.site.companyName),
                            start: { taxNumber: "", isTaxed: false },
                          },
                          (agreed) =>
                            h.div
                              .class("stack")
                              .children(
                                fields.text(Form.at(agreed, "taxNumber"), { label: own.taxNumber }),
                                fields.checkbox(Form.at(agreed, "isTaxed"), { label: own.isTaxed }),
                              ),
                        ),
                        fields.finish(messages.common.save, back),
                      );
                    },
                  }),
          },
        });
      };

      return Page(h, {
        props: { title: texts.titles.Affiliate, isPrivate: true },
        view: (page) =>
          Loaded(h, words, h.queries.affiliate, (affiliate) =>
            Loaded(h, words, h.queries.program, (program) =>
              h.section.class("stack").children(
                Head(h, {
                  title: page.title(h.h1),
                  about: affiliate === null ? Status(h, "quiet", own.notJoined) : null,
                  actions:
                    affiliate === null
                      ? []
                      : [
                          canPayOut(affiliate, program) &&
                            LinkButton(h, {
                              label: labels.payOut,
                              look: "main",
                              href: CustomerRoute.Affiliate.href({ search: { ...search, form: "payout" } }),
                            }),
                          DownloadButton(h, visit.site, {
                            label: texts.products.export,
                            path: addresses.affiliate.commissionsFile(),
                          }),
                        ],
                }),
                affiliate !== null && front(affiliate, program),
                affiliate !== null
                  ? details(affiliate, program)
                  : visit.site.affiliates === null
                    ? h.p(own.closed)
                    : visit.site.affiliates.canJoin
                      ? invitation(program)
                      : h.p(own.byInvitation),
              ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      GetAffiliate.layer,
      GetProgram.layer,
      ListCommissions.layer,
      ListPayouts.layer,
      JoinAffiliates.layer,
      RenameAffiliate.layer,
      BillAffiliate.layer,
    ]),
  );
