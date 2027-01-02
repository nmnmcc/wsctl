/** Closes the account: what has to be over before, and once nothing is left, what follows from it. */
import { Array, Order, Schema, String } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Leave } from "#components/Leave";
import { type Line, Lines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { type Wording, Words } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import { type ClosingView, ClosingWish, obstacleOf } from "#domain/Closing";
import { AutomaticRenewals } from "#domain/OwnProducts";
import { mostAtOnce } from "#domain/Several";
import { Email } from "#domain/Text";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetClosing extends UiHttpApi.QueryService<GetClosing>()("customer/GetClosing", {
  ...queries,
  group: "ownership",
  endpoint: "closing",
}) {}
class CloseOwn extends UiHttpApi.CommandService<CloseOwn>()("customer/CloseOwn", {
  ...commands,
  group: "ownership",
  endpoint: "close",
}) {}

class EndRenewals extends UiHttpApi.CommandService<EndRenewals>()("customer/EndRenewals", {
  ...commands,
  group: "account",
  endpoint: "chooseRenewals",
}) {}

const EndButton = Action.make("EndRenewals", AutomaticRenewals, {
  command: EndRenewals,
  args: (payload) => ({ payload }),
});

const CloseForm = Form.make("CloseAccountForm", {
  input: ClosingWish,
  command: CloseOwn,
  args: (payload) => ({ payload }),
});

const Message = UiSchema.TaggedEnum({ Closed: {} });

/** What is in the way, each with the page on which it can be brought to its end. */
const obstacles = (
  { format, messages, translate }: Wording,
  { account }: CustomerTexts,
  { credit, domains, hasDispute, hasPayout, invoices, orders, services }: ClosingView,
  company: string,
): ReadonlyArray<Line<never>> => {
  const { closing: own, profile } = account;
  const { document, vocabulary } = messages;
  const ends = (day: ClosingView["domains"][number]["endsOn"]) =>
    day === null ? own.endless : own.ends(format.day(day));
  const creditPage = CustomerRoute.Credit.href();
  return [
    ...Array.map(services, ({ domain, endsOn, id, product }) => ({
      key: id,
      name: translate(product),
      icon: "server" as const,
      about: Array.join(
        Array.filter([domain === null ? "" : format.host(domain), ends(endsOn)], String.isNonEmpty),
        " · ",
      ),
      href: CustomerRoute.Service.href({ params: { id } }),
    })),
    ...Array.map(domains, ({ endsOn, id, name }) => ({
      key: id,
      name: format.host(name),
      icon: "globe" as const,
      about: ends(endsOn),
      href: CustomerRoute.Domain.href({ params: { name } }),
    })),
    ...Array.map(orders, ({ id, number }) => ({
      key: id,
      name: own.order(number),
      icon: "order" as const,
      href: CustomerRoute.Order.href({ params: { id } }),
    })),
    ...Array.map(invoices, ({ balance, id, number }) => ({
      key: id,
      icon: "invoice" as const,
      about: format.money(balance),
      // The customer sees no draft yet.
      ...(number === null
        ? { name: own.draft }
        : {
            name: document.numbered(vocabulary.documentKind.invoice, number),
            href: CustomerRoute.Invoice.href({ params: { id } }),
          }),
    })),
    ...(credit.amount > 0
      ? [
          {
            key: "credit",
            name: profile.credit,
            icon: "payment" as const,
            about: format.money(credit),
            href: creditPage,
          },
        ]
      : []),
    ...(hasPayout
      ? [
          {
            key: "payout",
            name: own.payout,
            icon: "schedule" as const,
            about: own.payoutFrom(company),
            href: creditPage,
          },
        ]
      : []),
    ...(hasDispute ? [{ key: "dispute", name: own.dispute, icon: "warning" as const, about: own.disputeDecided }] : []),
  ];
};

/** What has no end yet, so many as can be given one at once. Whoever has more finds the others here afterwards. */
const goingOn = <Id>(all: ReadonlyArray<{ readonly endsOn: CalendarDate | null; readonly id: Id }>) =>
  Array.take(
    Array.flatMap(all, ({ endsOn, id }) => (endsOn === null ? [id] : [])),
    mostAtOnce,
  );

/** What of the account goes on by itself, and of what does not the day on which the last of it is over. */
const runningIn = ({ domains, services }: ClosingView) => {
  const ends = Array.map([...services, ...domains], ({ endsOn }) => endsOn);
  const days = Array.filter(ends, (day) => day !== null);
  return {
    services: goingOn(services),
    domains: goingOn(domains),
    overOn: days.length === ends.length && Array.isReadonlyArrayNonEmpty(days) ? Array.max(days, Order.String) : null,
  };
};

export const CloseAccount = Html.component({
  name: "CloseAccount",
  props: Schema.Struct({
    /** Where the mail about it goes. */
    email: Email,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { closing: { query: GetClosing, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: {
      Closed: ($) =>
        $.run(Leave.make({ to: CustomerRoute.Accounts.href({ search: { closed: "yes" } }) }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { closing: own, owner } = texts.account;
      return Loaded(h, words, h.queries.closing, (closing) => {
        const { overOn, ...running } = runningIn(closing);
        // Some operators want to hear from whoever ends a service.
        const ended = { ...running, services: visit.site.cancellation ? running.services : [], isAutomatic: false };
        return obstacleOf(closing) === null
          ? h.div.class("stack").children(
              Effects(h, words, [
                {
                  icon: "logout",
                  name: own.people,
                  before: words.format.number(closing.members),
                  end: words.format.number(0),
                },
                { icon: "mail", name: owner.mails, end: h.props.email },
              ]),
              h.p(own.reopening),
              CloseForm(h, {
                props: { subject: null, initial: { erases: false } },
                onEmit: { Sent: () => Message.Closed() },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    fields.checkbox(fields.cell("erases"), { label: own.erases, hint: own.erasesHint }),
                    fields.finish(own.title, CustomerRoute.Account.href(), "bad"),
                  );
                },
              }),
            )
          : h.div.class("stack").children(
              h.p(own.first),
              h.h3(own.open),
              Lines(h, own.open, obstacles(words, texts, closing, visit.site.companyName)),
              overOn !== null && h.p.class("faint").children(own.overOn(words.format.day(overOn))),
              ended.services.length + ended.domains.length > 0 &&
                h.div.children(
                  EndButton(h, {
                    props: {
                      subject: ended,
                      label: own.endAll,
                      look: "bad",
                      doubt: { question: own.endAll, consequence: own.endAllEffect },
                    },
                  }),
                ),
            );
      });
    },
  })
  .pipe(Component.provide([GetClosing.layer, CloseOwn.layer, EndRenewals.layer]));
