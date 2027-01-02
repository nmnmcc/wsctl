/**
 * Domains that somebody pays for by their names, whoever has them and without an account. Nothing is told of them but when
 * they expire and what their renewal costs.
 */
import { Array, Option, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton } from "#components/Button";
import { BareSelect } from "#components/Control";
import { explain } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Arriving } from "#components/Loaded";
import { Page } from "#components/Page";
import { Path } from "#components/Place";
import { Head } from "#components/Record";
import { Facts } from "#components/Show";
import { Outcome, type Submission, Submit, Wrong } from "#components/Submission";
import { Table } from "#components/Table";
import { Unsent } from "#components/Unsent";
import { type Wording, Words } from "#components/Words";
import { type CustomerSession, mayAccess } from "#domain/Access";
import * as Amount from "#domain/Amount";
import { type KeptCart, mostOthers, type NamedRenewal, Years } from "#domain/Cart";
import { Placed } from "#domain/Orders";
import type { CustomerVisit } from "#domain/Site";
import type { Stranger } from "#domain/Store";
import { HostName } from "#domain/Text";
import { refusalText } from "#localization/Refusals";

import { Agreement, termsRead } from "../../Agreement.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListPayMethods, usableIn } from "../billing/Way.ts";
import { WithdrawalPart } from "../withdrawals/Told.ts";
import { begunOf } from "./Begun.ts";
import { AccountParts, FirstOrderForm, PlaceFirstOrder, Said, Saying } from "./FirstOrder.ts";
import type { Line } from "./Lines.ts";
import { NameEntry } from "./NameEntry.ts";
import { arriving, isPaidAtOnce, Onward, PayOrder } from "./Onward.ts";
import { PurchaseOrder, WaysPart } from "./OrderFields.ts";
import { beginningOrder, ChosenWay, keptFor, type OrderWay, orderWays, wayChosen } from "./Ordering.ts";
import { OrderPart } from "./OrderPart.ts";
import { Due, OrderSum, payLabel } from "./OrderSum.ts";
import { OrderForm, PlaceOrder } from "./PlaceOrder.ts";
import {
  asking,
  asOpened,
  beginningWith,
  Opened,
  openedIn,
  orderKept,
  PriceBasket,
  type Priced,
  strangerKnown,
  strangerOf,
} from "./Priced.ts";
import { lookOf } from "./Queries.ts";
import type { StoreTexts } from "./Shelf.ts";

const Message = UiSchema.TaggedEnum({
  Named: { name: HostName },
  Removed: { name: HostName },
  Chosen: { name: HostName, years: Schema.String },
  Said: { said: Said },
  Ordered: { placed: Placed, way: Schema.NullOr(ChosenWay) },
  Led: { placed: Placed, onward: Onward },
});

const Here = Router.navigable(CustomerRoute);

const nothing = { domains: [] };

const cartOf = (renewedNames: ReadonlyArray<NamedRenewal>): KeptCart => ({
  products: [],
  domains: [],
  renewals: [],
  renewedServices: [],
  renewedNames,
  promotion: null,
});

/** What to ask for the price of the renewals, for somebody new where they say that they are. */
const inquiryOf = (visit: CustomerVisit, chosen: ReadonlyArray<NamedRenewal>, stranger: Stranger | null) =>
  Array.isReadonlyArrayEmpty(chosen)
    ? undefined
    : {
        ids: [],
        cart: cartOf(chosen),
        look: lookOf(visit.reading),
        stranger: visit.session === null ? stranger : null,
      };

type DomainsRoute = Extract<CustomerRoute, { readonly _tag: "Domains" }>;

const namesIn = ({ search }: DomainsRoute): ReadonlyArray<HostName> => Array.dedupe(search.renew ?? []);

/** What is to be renewed: the names are in the address, so that whoever has that finds the same. */
const chosenIn = (
  route: DomainsRoute,
  { years }: { readonly years: Readonly<Record<string, number>> },
): ReadonlyArray<NamedRenewal> =>
  Array.map(namesIn(route), (name) => ({ name, years: Option.getOrElse(Record.get(years, name), () => 1) }));

const goingTo = ({ search }: DomainsRoute, renew: ReadonlyArray<HostName>) =>
  Here.Domains.push({ search: { ...search, renew } });

/** What stands beside the fields of either form. */
const subjectOf = (
  { cart: priced, quote: { total } }: Priced,
  paidBy: ReadonlyArray<OrderWay>,
  { frame }: CustomerVisit,
) => ({
  ids: [],
  cart: priced,
  total,
  referrer: null,
  registrant: null,
  ways: paidBy,
  isBasket: false,
  ...termsRead(frame),
});

/** The order as long as no domain is named. */
const Nothing = <M>(h: Html.H<M>, words: Wording, store: StoreTexts, { reading, site }: CustomerVisit) =>
  h.section
    .class("order-sum")
    .attr("aria-label", store.bill.title)
    .children(
      h.h2(store.bill.title),
      Option.getOrNull(
        Option.map(
          Option.orElse(
            Array.findFirst(site.currencies, ({ code }) => code === reading.currency),
            () => Array.head(site.currencies),
          ),
          (currency) =>
            Due(h, words, store, { currency, credit: Amount.zero, isEstimate: false, total: Amount.zero }, false),
        ),
      ),
      Button(h, { label: payLabel(words, store, null), look: "main", isOff: true }),
    );

const readYears = Schema.decodeOption(Schema.FiniteFromString.pipe(Schema.decodeTo(Years)));

export const RenewNames = Html.component({
  name: "RenewNames",
  props: Schema.Struct({ route: CustomerRoute.subset(["Domains"]) }),
  model: Schema.Struct({
    opened: Schema.NullOr(Opened),
    /** For how many years each is renewed, if that is not a single one. */
    years: Schema.Record(Schema.String, Years),
    /** What was said in the form, once it is there. */
    said: Schema.NullOr(Said),
    /** Nothing is left to fill in, and the page is still there for a moment. */
    isLeft: Schema.Boolean,
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, unsent: Unsent },
  queries: {
    /** What the form is made of. It depends on nothing that is typed there, so that no answer takes the form away. */
    priced: {
      query: PriceBasket,
      args: ({ model, props, reads: { visit } }) => {
        const then = asOpened(visit, model.opened);
        return inquiryOf(then, chosenIn(props.route, model), strangerKnown(then));
      },
    },
    /** What it costs for somebody new where they say that they are. */
    price: {
      query: PriceBasket,
      args: ({ model, props, reads: { visit } }) =>
        model.said === null || visit.session !== null
          ? undefined
          : inquiryOf(visit, chosenIn(props.route, model), model.said.stranger),
      debounce: "300 millis",
    },
    methods: {
      query: ListPayMethods,
      args: ({ reads: { visit } }) => (visit.session !== null && mayAccess(visit.session, "billing") ? {} : undefined),
    },
  },
})
  .make({
    init: () => ({ opened: null, years: {}, said: null, isLeft: false }),
    update: {
      Named: ($, { name }) =>
        $.run(goingTo($.props.route, Array.dedupe([...namesIn($.props.route), name])).pipe(Command.asNoop)),
      Removed: ($, { name }) =>
        $.run(
          goingTo(
            $.props.route,
            Array.filter(namesIn($.props.route), (one) => one !== name),
          ).pipe(Command.asNoop),
        ),
      Chosen: ($, { name, years }) =>
        Option.match(readYears(years), {
          onNone: () => $.model,
          onSome: (some) => ({ ...$.model, years: Record.set($.model.years, name, some) }),
        }),
      Said: ($, { said }) => ({ ...$.model, said, opened: $.model.opened ?? openedIn($.reads.visit) }),
      Ordered: ($, { placed, way }) => {
        const { visit } = $.reads;
        const next = $.set({ ...$.model, isLeft: true });
        return isPaidAtOnce(visit, placed, way)
          ? next.run(PayOrder.make({ placed, way }).pipe(Command.map((onward) => Message.Led({ placed, onward }))))
          : next.run(...arriving(visit, placed, Onward.cases.Order.make({ payment: null })));
      },
      Led: ($, { onward, placed }) => $.run(...arriving($.reads.visit, placed, onward)),
    },
    view: (h, { isLeft, said, years }) => {
      const { texts, unsent, visit, words } = h.reads;
      const { store, titles } = texts;
      const { cart, checkout: own, domain, renew } = store;
      const { format, messages } = words;
      const { common, document, entrance } = messages;
      const { person, session, site } = visit;
      const { route } = h.props;
      const chosen = chosenIn(route, { years });
      const here = CustomerRoute.print(route);
      const signIn = CustomerRoute.SignIn.href({ search: { next: here } });
      const kept = orderKept(visit, unsent, CustomerRoute.Domains.href());

      const isStrange = said !== null && session === null;
      // The first price stands until there is an answer for whoever fills in the form.
      const quoted = isStrange && !AsyncResult.isInitial(h.queries.price) ? h.queries.price : h.queries.priced;
      const isWaiting = h.queries.priced.waiting || (isStrange && h.queries.price.waiting);
      const known = Array.isReadonlyArrayEmpty(chosen) ? Option.none<Priced>() : AsyncResult.value(quoted);
      const quote = Option.getOrNull(Option.map(known, Struct.get("quote")));

      const rows = Array.map(chosen, (one) => ({
        ...one,
        found: Option.getOrNull(
          Option.flatMap(known, (all) => Array.findFirst(all.quote.renewedNames, ({ name }) => name === one.name)),
        ),
      }));
      type Row = (typeof rows)[number];
      const priceOf = ({ found }: Row) =>
        quote === null || found === null || found.refusal !== null
          ? null
          : format.money({
              amount: Amount.sumAll(Array.map(found.lines, ({ amount }) => amount)),
              currency: quote.currency,
            });
      const isRefused = Array.some(rows, ({ found }) => found !== null && found.refusal !== null);

      const lines = Array.flatMap(rows, ({ found, name }): ReadonlyArray<Line<{ name: string; host: HostName }>> => {
        const host = format.host(name);
        const about = { lang: undefined, address: null, bundle: null, details: [], cycle: "", edit: null };
        const removal = { name: host, host: name };
        return quote === null || found === null || found.refusal !== null
          ? [
              {
                ...about,
                key: name,
                name: host,
                amount: null,
                refusal: found === null || found.refusal === null ? null : refusalText(found.refusal, messages),
                removal,
              },
            ]
          : Array.map(found.lines, ({ amount, name: called }, index) => ({
              ...about,
              key: `${name} ${index}`,
              name: called,
              amount: format.money({ amount, currency: quote.currency }),
              refusal: null,
              removal: index === 0 ? removal : null,
            }));
      });

      const names = OrderPart(
        h,
        { title: domain.title },
        chosen.length < mostOthers &&
          NameEntry(h, { props: {}, onEmit: { Named: ({ name }) => Message.Named({ name }) } }),
        Array.isReadonlyArrayNonEmpty(rows) &&
          Table(h, words, {
            rows,
            key: ({ name }) => name,
            columns: [
              {
                name: domain.title,
                cell: ({ found, name }) =>
                  h.div.children(
                    h.span(format.host(name)),
                    found !== null &&
                      found.refusal !== null &&
                      h.div.class("small").children(refusalText(found.refusal, messages)),
                  ),
              },
              {
                name: renew.expires,
                cell: ({ found }) => found !== null && found.period !== null && format.day(found.period.start),
              },
              {
                name: domain.years,
                cell: ({ found, name, years: some }) =>
                  found !== null &&
                  Array.isReadonlyArrayNonEmpty(found.years) &&
                  BareSelect(h, {
                    id: h.id(name),
                    name,
                    label: renew.years(format.host(name)),
                    options: Array.map(found.years, (each) => ({
                      value: `${each}`,
                      label: cart.years(format.count(each)),
                    })),
                    value: `${some}`,
                    isRequired: true,
                    onPick: (picked) => Message.Chosen({ name, years: picked }),
                  }),
              },
              {
                name: renew.until,
                cell: ({ found }) => found !== null && found.period !== null && format.day(found.period.end),
              },
              { name: document.amount, isNumber: true, cell: (row) => priceOf(row) },
            ],
          }),
        h.p.class("faint small").children(renew.stays),
      );

      /** What it comes to, with whatever leads on. */
      const card = <C extends View.Children<typeof Message.Type>>(...ways: C) =>
        OrderSum(
          h,
          words,
          store,
          { lines, onRemove: ({ host }) => Message.Removed({ name: host }), quote, isWaiting },
          Option.match(AsyncResult.error(quoted), {
            onNone: () => null,
            onSome: (failure) => Wrong(h, explain(failure, words)),
          }),
          ...ways,
        );
      const off = Button(h, { label: payLabel(words, store, quote), look: "main", isOff: true });
      const sending = (submission: Submission) => [
        Outcome(h, words, submission),
        Submit(h, payLabel(words, store, quote), submission, "main", isRefused || isWaiting || quote === null),
      ];

      const ofCustomer = (reader: CustomerSession, priced: Priced) => {
        const paidBy = orderWays(words, usableIn(h.queries.methods), priced.quote.ways, mayAccess(reader, "billing"));
        return OrderForm(h, {
          props: {
            success: null,
            kept: keptFor(kept, paidBy),
            subject: { ...subjectOf(priced, paidBy, visit), handedOn: null, leadsTo: null },
            initial: { order: beginningOrder(priced, paidBy, { gateway: reader.gateway, frame: visit.frame }) },
          },
          onEmit: {
            Sent: ({ result, values }) =>
              result._tag === "Ordered"
                ? Message.Ordered({ placed: result.placed, way: wayChosen(paidBy, values.order) })
                : undefined,
          },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const order = fields.cell("order");
            return fields.rest(
              h.div.class("stack").children(
                OrderPart(
                  h,
                  { title: own.details },
                  Facts(h, [
                    [common.account, reader.name],
                    [entrance.signIn.email, reader.email],
                  ]),
                ),
                OrderPart(
                  h,
                  { title: own.invoice },
                  h.div.class("halves").children(PurchaseOrder(words, fields, order)),
                ),
                WaysPart(h, words, fields, order, paidBy),
              ),
              card(
                WithdrawalPart(h, words, texts, priced.quote.withdrawal, (box) =>
                  fields.checkbox(Form.at(order, "beginsAtOnce"), box),
                ),
                Agreement(texts, fields, Form.at(order, "isAgreed"), Struct.pick(visit.frame, ["terms"])),
                ...sending(form.submission),
              ),
            );
          },
        });
      };

      const ofStranger = (priced: Priced) => {
        const paidBy = orderWays(words, [], priced.quote.ways, true);
        const { taxId } = priced.quote;
        const isCompany = said !== null && said.isCompany;
        const asked = asking(visit, nothing, { registrant: null, isCompany });
        return FirstOrderForm(h, {
          props: {
            success: null,
            kept: keptFor(kept, paidBy),
            subject: { ...subjectOf(priced, paidBy, visit), isFromElsewhere: false },
            initial: {
              // The prices that they have seen are those that they pay.
              account: {
                ...beginningWith(asked, "", { isCompany, country: said?.stranger?.country ?? null }, taxId),
                currency: priced.quote.currency.code,
              },
              email: "",
              order: beginningOrder(priced, paidBy, { frame: visit.frame }),
            },
          },
          onEmit: {
            Sent: ({ result, values }) => Message.Ordered({ placed: result, way: wayChosen(paidBy, values.order) }),
          },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { submission } = form;
            const account = fields.cell("account");
            const email = fields.cell("email");
            const order = fields.cell("order");
            return fields.rest(
              h.div.class("stack").children(
                ...AccountParts(h, words, texts, asked, fields, account, {
                  email,
                  known: taxId?.state ?? null,
                  newcomer: null,
                  order,
                  signIn,
                  next: null,
                }),
                WaysPart(h, words, fields, order, paidBy),
              ),
              Saying(h, {
                props: {
                  said: {
                    stranger: strangerOf(account.value),
                    isCompany: account.value.company !== null,
                    email: email.value,
                    begun: begunOf(order.value, form.known.order, null),
                    failure: submission._tag === "Failed" ? submission.failure : null,
                    total: priced.quote.total,
                  },
                },
                onEmit: { Said: Message.Said },
                view: () =>
                  card(
                    WithdrawalPart(
                      h,
                      words,
                      texts,
                      account.value.company === null ? priced.quote.withdrawal : null,
                      (box) => fields.checkbox(Form.at(order, "beginsAtOnce"), box),
                    ),
                    Agreement(texts, fields, Form.at(order, "isAgreed"), Struct.pick(visit.frame, ["terms"])),
                    ...sending(submission),
                  ),
              }),
            );
          },
        });
      };

      /** What is to be done first where nobody new can order just like that. */
      const first =
        session !== null
          ? null
          : person !== null
            ? {
                text: own.noAccount,
                label: titles.Accounts,
                href: CustomerRoute.Accounts.href({ search: { next: here } }),
              }
            : site.registration === "closed"
              ? { text: own.notSignedIn, label: common.signIn, href: signIn }
              : site.verifyEmail
                ? {
                    text: own.confirmedOnly,
                    label: titles.Register,
                    href: CustomerRoute.Register.href({ search: { next: here } }),
                  }
                : null;

      const rest = () => {
        if (first !== null) {
          return [
            OrderPart(
              h,
              { title: own.details },
              h.p(first.text),
              h.div(LinkButton(h, { label: first.label, look: "main", href: first.href })),
            ),
            card(off),
          ];
        }
        if (Array.isReadonlyArrayEmpty(chosen)) return [Nothing(h, words, store, visit)];
        const beginning = AsyncResult.value(h.queries.priced);
        return Option.match(
          Option.orElse(known, () => beginning),
          {
            onNone: () => [card(off)],
            onSome: (priced) => [session === null ? ofStranger(priced) : ofCustomer(session, priced)],
          },
        );
      };

      return Page(h, {
        props: { title: renew.title, description: renew.about(site.companyName) },
        view: (page) =>
          h.section.class("stack stack-l").children(
            h.div.class("stack").children(
              Path(h, words, [
                session === null
                  ? {
                      label: titles.DomainSearch,
                      href: CustomerRoute.DomainSearch.href(),
                    }
                  : { label: titles.Domains, href: CustomerRoute.Domains.href() },
              ]),
              Head(h, {
                title: page.title(h.h1),
                actions: [session === null && person === null && LinkButton(h, { label: common.signIn, href: signIn })],
              }),
            ),
            isLeft ? Arriving(h, words) : h.div.class("form-beside").children(names, ...rest()),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      PriceBasket.layer,
      ListPayMethods.layer,
      PlaceFirstOrder.layer,
      PlaceOrder.layer,
      PayOrder.layer,
    ]),
  );
