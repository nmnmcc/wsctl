/** How a domain goes away: to another provider with its code, to another customer, or altogether. */
import { Array, Match, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Releasing, Removing } from "#components/domain/Leaving";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { SettingLines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import * as Revealed from "#components/Revealed";
import { Day, Facts, Notice, Status } from "#components/Show";
import { Words } from "#components/Words";
import { CodeLinkInput } from "#domain/CodeLinks";
import { StaffDomainView } from "#domain/Domains";
import { DomainId } from "#domain/Ids";
import { isMoving, settlesUntil } from "#domain/Whois";

import { commands } from "../../Client.ts";
import { History } from "../../History.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { addresseeOf, GetBelongings, keyOf, peopleIn } from "../customers/Belongings.ts";
import { GetInformation, lockLine } from "./DomainRegistry.ts";
import { LookUpDomain } from "./Whois.ts";

class ShowAuthCode extends UiHttpApi.CommandService<ShowAuthCode>()("staff/ShowAuthCode", {
  ...commands,
  group: "staffDomains",
  endpoint: "showAuthCode",
  invalidates: () => [],
}) {}
class SendCodeLink extends UiHttpApi.CommandService<SendCodeLink>()("staff/SendCodeLink", {
  ...commands,
  group: "staffDomains",
  endpoint: "sendCodeLink",
}) {}
class WithdrawCodeLink extends UiHttpApi.CommandService<WithdrawCodeLink>()("staff/WithdrawCodeLink", {
  ...commands,
  group: "staffDomains",
  endpoint: "withdrawCodeLink",
}) {}

const needs = "services.passwords";

const TransferCode = Revealed.make("TransferCode", DomainId, {
  command: ShowAuthCode,
  needs,
  args: (id) => ({ params: { id } }),
  secretOf: ({ code }) => code,
});
const LinkForm = Form.about("CodeLinkForm", DomainId, {
  input: CodeLinkInput,
  command: SendCodeLink,
  needs,
  args: (payload, id) => ({ params: { id }, payload }),
});
const WithdrawButton = Action.make("WithdrawCodeLink", DomainId, {
  command: WithdrawCodeLink,
  needs,
  args: (id) => ({ params: { id } }),
});

export const LeavingDomain = Html.component({
  name: "LeavingDomain",
  props: Schema.Struct({ domain: StaffDomainView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    information: {
      query: GetInformation,
      args: ({ props: { domain } }) =>
        Array.contains(domain.actions, "sync") ? { params: { id: domain.id } } : undefined,
    },
    record: { query: LookUpDomain, args: ({ props: { domain } }) => ({ params: { name: domain.name } }) },
    belongings: {
      query: GetBelongings,
      args: ({ props: { domain }, reads: { visit } }) =>
        Array.contains(domain.actions, "authCode") && visit.may(needs)
          ? { payload: { _tag: "Customer", id: domain.customer.id } as const }
          : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { handover, domain: own } = texts.sales;
      const { payMethods: link } = texts.customers;
      const { actions, codeLink, id, movableFrom, name, nextDue, recurring, status } = h.props.domain;
      const mayMove = visit.may(needs);
      const isLocked = Option.getOrNull(AsyncResult.value(h.queries.information))?.isLocked ?? null;
      const record = Option.getOrNull(AsyncResult.value(h.queries.record));

      const State = () => {
        if (status === "transferred_away") {
          return Status(h, "quiet", words.messages.vocabulary.domainStatus.transferred_away);
        }
        if (record !== null && isMoving(record)) return Status(h, "info", own.leaving.states.going);
        return codeLink === null
          ? Status(h, "quiet", own.leaving.states.idle)
          : Status(h, "info", own.leaving.states.sent);
      };

      /** Sends the code to somebody of the account, who need not sign in for it. */
      const Sending = () =>
        Loaded(h, words, h.queries.belongings, ({ people }) =>
          LinkForm(h, {
            props: { subject: id, initial: { to: { _tag: "Owner" }, days: 7 }, success: link.sent },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              const { days, to } = form.whole.value;
              return fields.form(
                fields.integer(fields.cell("days"), {
                  label: link.lasting,
                  unit: texts.setup.settings.units.days(words.format.count(days)),
                }),
                fields.select(
                  {
                    path: "to",
                    value: keyOf(to),
                    set: (key) => ({
                      ...form.whole.value,
                      to: Option.getOrElse(addresseeOf(people, key), () => to),
                    }),
                  },
                  { label: texts.logs.mails.to, options: peopleIn(texts, people) },
                ),
                fields.submit(own.leaving.send, "text"),
              );
            },
          }),
        );

      return h.div.class("stack stack-l").children(
        h.div.class("beside").children(
          Part(
            h,
            { title: own.leaving.title, more: State() },
            isLocked !== null && SettingLines(h, [lockLine(h, h.reads, { id, movableFrom, name }, isLocked)]),
            Array.contains(actions, "authCode") &&
              Facts(h, [
                [
                  own.authCode,
                  TransferCode(h, {
                    props: { id, label: own.showAuthCode, object: own.authCode, nothing: own.mailed },
                  }),
                ],
              ]),
            codeLink !== null &&
              Notice(
                h,
                "info",
                h.span(link.open(codeLink.recipient, words.format.day(codeLink.until))),
                WithdrawButton(h, {
                  props: { subject: id, label: link.withdraw, look: "text", success: link.withdrawn },
                }),
              ),
            Array.contains(actions, "authCode") && mayMove && Sending(),
            record !== null &&
              Match.valueTags(record, {
                Registered: (found) => {
                  const until = settlesUntil(found, words.today);
                  return Facts(h, [
                    [
                      own.leaving.restriction,
                      until === null ? own.leaving.none : own.leaving.until(words.format.day(until)),
                    ],
                    [
                      own.leaving.last,
                      found.transferredOn === null ? own.leaving.none : Day(h, words, found.transferredOn),
                    ],
                  ]);
                },
                Unregistered: () => null,
                Written: () => null,
                Unknown: () => null,
              }),
          ),
          h.div.class("stack stack-l").children(
            mayMove &&
              Part(
                h,
                { title: handover.link },
                Facts(h, [[handover.until, nextDue === null ? null : Day(h, words, nextDue)]]),
                LinkButton(h, {
                  label: handover.submit,
                  href: StaffRoute.Domain.href({ params: { id }, search: { form: "handover" } }),
                }),
              ),
            Array.contains(actions, "release") && Releasing(h, { props: { id, name } }),
            Array.contains(actions, "removal") && Removing(h, { props: { id, name, currency: recurring.currency } }),
          ),
        ),
        History(h, { props: { kind: "Domain", id } }),
      );
    },
  })
  .pipe(
    Component.provide([
      GetBelongings.layer,
      GetInformation.layer,
      LookUpDomain.layer,
      SendCodeLink.layer,
      ShowAuthCode.layer,
      WithdrawCodeLink.layer,
    ]),
  );
