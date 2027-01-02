/** Closes the account: what has to be over before, and once nothing is left, what follows from it. */
import { Array, Option, Order, Schema, String } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Effects } from "#components/Effects";
import { explain } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Leave } from "#components/Leave";
import { type Line, Lines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { type Wording, Words } from "#components/Words";
import { type ClosingView, ClosingWish, endable, obstacleOf } from "#domain/Closing";
import { Refused } from "#domain/Errors";
import { HoldingsRefusals } from "#domain/Holdings";
import { AutomaticRenewals } from "#domain/OwnProducts";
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

const Message = UiSchema.TaggedEnum({ Closed: {}, Ended: { refused: HoldingsRefusals } });

/** What is in the way, each with the page on which it can be brought to its end. */
const obstacles = (
  words: Wording,
  { account }: CustomerTexts,
  { credit, domains, hasDispute, hasPayout, invoices, orders, services }: ClosingView,
  company: string,
  refused: HoldingsRefusals,
): ReadonlyArray<Line<never>> => {
  const { format, messages, translate } = words;
  const { closing: own, profile } = account;
  const { document, vocabulary } = messages;
  const ends = ({
    endsOn,
    id,
  }: Pick<ClosingView["domains"][number] | ClosingView["services"][number], "endsOn" | "id">) =>
    endsOn === null
      ? Option.match(
          Array.findFirst(refused, (refusal) => refusal.id === id),
          { onNone: () => own.endless, onSome: (refusal) => explain(new Refused(refusal), words) },
        )
      : own.ends(format.day(endsOn));
  const creditPage = CustomerRoute.Credit.href();
  return [
    ...Array.map(services, ({ domain, endsOn, id, product, status }) => ({
      key: id,
      name: translate(product),
      icon: "server" as const,
      about: Array.join(
        Array.filter(
          [
            domain === null ? "" : format.host(domain),
            status === "pending" ? vocabulary.serviceStatus.pending : ends({ endsOn, id }),
          ],
          String.isNonEmpty,
        ),
        " · ",
      ),
      href: CustomerRoute.Service.href({ params: { id } }),
    })),
    ...Array.map(domains, ({ endsOn, id, name }) => ({
      key: id,
      name: format.host(name),
      icon: "globe" as const,
      about: ends({ endsOn, id }),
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

/** The day on which the last of what runs in the account is over, once all of it has one. */
const overOn = ({ domains, services }: ClosingView) => {
  const ends = Array.map([...services, ...domains], ({ endsOn }) => endsOn);
  const days = Array.filter(ends, (day) => day !== null);
  return days.length === ends.length && Array.isReadonlyArrayNonEmpty(days) ? Array.max(days, Order.String) : null;
};

export const CloseAccount = Html.component({
  name: "CloseAccount",
  props: Schema.Struct({
    /** Where the mail about it goes. */
    email: Email,
  }),
  model: Schema.Struct({
    /** What could not be given an end just now, and why. */
    refused: HoldingsRefusals,
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { closing: { query: GetClosing, args: () => ({}) } },
})
  .make({
    init: () => ({ refused: [] }),
    update: {
      Ended: (_, { refused }) => ({ refused }),
      Closed: ($) =>
        $.run(Leave.make({ to: CustomerRoute.Accounts.href({ search: { closed: "yes" } }) }).pipe(Command.asNoop)),
    },
    view: (h, { refused }) => {
      const { texts, visit, words } = h.reads;
      const { closing: own, owner } = texts.account;
      return Loaded(h, words, h.queries.closing, (closing) => {
        const over = overOn(closing);
        const { domains, services } = endable(closing);
        // Some operators want to hear from whoever ends a service.
        const ended = { domains, services: visit.site.cancellation ? services : [], isAutomatic: false };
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
              Lines(h, own.open, obstacles(words, texts, closing, visit.site.companyName, refused)),
              over !== null && h.p.class("faint").children(own.overOn(words.format.day(over))),
              ended.services.length + ended.domains.length > 0 &&
                h.div.children(
                  EndButton(h, {
                    props: {
                      subject: ended,
                      label: own.endAll,
                      doubt: { question: own.endAll, consequence: own.endAllEffect },
                    },
                    onEmit: { Done: ({ result }) => Message.Ended({ refused: result }) },
                  }),
                ),
            );
      });
    },
  })
  .pipe(Component.provide([GetClosing.layer, CloseOwn.layer, EndRenewals.layer]));
