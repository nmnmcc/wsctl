/** The way that the mails of wsctl take, whether they get away on it, and the switch that stops them all. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Icon } from "#components/Icon";
import { Lines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Figures } from "#components/Record";
import { Rights } from "#components/Rights";
import { BareNotice, Breaking, Notice } from "#components/Show";
import * as Toggle from "#components/Toggle";
import { Words } from "#components/Words";
import { MailWay } from "#domain/MailAccounts";
import { moduleName } from "#localization/Cells";

import { commands, queries } from "../../Client.ts";
import { connectionsOf, modulePlace } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { serviceLabel } from "./MailAccountForm.ts";

export class GetMailSending extends UiHttpApi.QueryService<GetMailSending>()("staff/GetMailSending", {
  ...queries,
  group: "setup",
  endpoint: "mailSending",
}) {}
class SwitchMails extends UiHttpApi.CommandService<SwitchMails>()("staff/SwitchMails", {
  ...commands,
  group: "setup",
  endpoint: "switchMails",
}) {}
class TestMails extends UiHttpApi.CommandService<TestMails>()("staff/TestMails", {
  ...commands,
  group: "setup",
  endpoint: "testMails",
  invalidates: () => [],
}) {}

const TestButton = Action.make("TestButton", Schema.Null, { command: TestMails, args: () => ({}) });

/** Stops all mails or lets them go out. */
const MailSwitch = Toggle.make("MailSwitch", Schema.Null, (_, on) => SwitchMails.make({ payload: { on } }));

export const MailSending = Html.component({
  name: "MailSending",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit, rights: Rights },
  queries: { sending: { query: GetMailSending, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { rights, texts, visit, words } = h.reads;
      const { health, setup } = texts;
      const { sending: own, mailAccounts } = setup;
      return h.section.class("card stack").children(
        h.h2(own.title),
        Loaded(h, words, h.queries.sending, ({ failed, on, returned, sentAt, today, way }) => {
          const failures = {
            about: failed === 0 ? own.noneFailed : health.health.MailsNotSent(words.format.count(failed)),
            href: StaffRoute.Log.href({ search: { kind: "Mail", only: "failed" } }),
          };
          return h.div.class("stack").children(
            MailWay.match(way, {
              Account: ({ address, id, isOpen }) =>
                !isOpen &&
                BareNotice(h, "warn")
                  .class("stack")
                  .children(
                    h.p.class("with-icon").children(Icon(h, "key"), h.strong(mailAccounts.waits)),
                    h.p(
                      h.a.attr("href", StaffRoute.MailAccount.href({ params: { id } })).children(Breaking(h, address)),
                    ),
                  ),
              Relay: ({ address }) => address === null && Notice(h, "bad", setup.modules.unset),
              Server: () => null,
              Nowhere: () => Notice(h, "warn", health.health.MailsOnlyLogged),
            }),
            way._tag !== "Nowhere" &&
              Figures(h, [
                [own.today, words.format.number(today)],
                [
                  own.returned,
                  returned > 0 && visit.sees("Log")
                    ? h.a.attr("href", failures.href).children(words.format.number(returned))
                    : words.format.number(returned),
                ],
              ]),
            Lines(h, own.title, [
              ...MailWay.match(way, {
                Account: ({ address, service }) => [
                  { key: "way", icon: "send" as const, name: own.from(address), about: serviceLabel(texts, service) },
                ],
                Relay: ({ address, name }) => [
                  {
                    key: "way",
                    icon: "send" as const,
                    name: address === null ? moduleName(name, words.naming) : own.from(address),
                    about: address === null ? undefined : moduleName(name, words.naming),
                    href: modulePlace.relay(name).href,
                  },
                ],
                Server: ({ address, from }) => [
                  { key: "way", icon: "send" as const, name: own.from(from), about: own.through(address) },
                ],
                Nowhere: () => [],
              }),
              // What is only logged counts as sent, but nobody has got it.
              ...(way._tag === "Nowhere"
                ? []
                : [
                    {
                      key: "history",
                      icon: failed === 0 ? ("schedule" as const) : ("warning" as const),
                      name: sentAt === null ? own.never : own.sentAt(words.format.instant(sentAt)),
                      about: failures.about,
                      href: failed > 0 && visit.sees("Log") ? failures.href : undefined,
                    },
                  ]),
            ]),
            MailSwitch(h, {
              props: {
                subject: null,
                id: "mails",
                isOn: on,
                isOff: !rights.may("settings.change"),
                label: own.label,
                about: own.hint,
                told: { on: own.resumed, off: own.stopped },
              },
            }),
            h.div.class("row").children(
              way._tag !== "Nowhere" &&
                TestButton(h, { props: { subject: null, label: own.test, success: own.tested } }),
              way._tag !== "Nowhere" &&
                Opening(h, {
                  key: "domains",
                  props: { label: texts.titles.MailDomains, href: StaffRoute.MailDomains.href() },
                }),
              Opening(h, {
                key: "accounts",
                props:
                  way._tag === "Nowhere"
                    ? {
                        label: texts.titles.NewMailAccount,
                        href: StaffRoute.NewMailAccount.href(),
                        needs: "all",
                      }
                    : { label: texts.titles.Connections, href: connectionsOf("mail") },
              }),
            ),
          );
        }),
      );
    },
  })
  .pipe(Component.provide([GetMailSending.layer, SwitchMails.layer, TestMails.layer]));
