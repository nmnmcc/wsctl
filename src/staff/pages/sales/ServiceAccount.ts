/**
 * The account of a service at its server: how one gets in, where its domain leads, and how much of its space and traffic
 * is used. The panel tells the latter, which may take a while or fail.
 */
import { Array, Option, Order, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Meter } from "#components/Control";
import { lookFacts, LookWarnings } from "#components/HostedLook";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import * as Revealed from "#components/Revealed";
import { Facts, Status } from "#components/Show";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { measures } from "#domain/Metering";
import { PanelAbilities, type Reading, StaffServiceView } from "#domain/Services";
import { Metric } from "#domain/Vocabulary";
import { toldText } from "#localization/Measures";

import { commands, queries } from "../../Client.ts";
import { ServerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetUsage } from "./GetService.ts";
import { AgainButton } from "./ServiceMenu.ts";

class GetUsageDays extends UiHttpApi.QueryService<GetUsageDays>()("staff/GetUsageDays", {
  ...queries,
  group: "staffServices",
  endpoint: "usageDays",
}) {}
class GetLook extends UiHttpApi.QueryService<GetLook>()("staff/GetLook", {
  ...queries,
  group: "staffHosted",
  endpoint: "look",
}) {}
class ShowPassword extends UiHttpApi.CommandService<ShowPassword>()("staff/ShowPassword", {
  ...commands,
  group: "staffServices",
  endpoint: "showPassword",
}) {}

const StoredPassword = Revealed.make("StoredPassword", ServiceId, {
  command: ShowPassword,
  needs: "services.passwords",
  args: (id) => ({ params: { id } }),
  secretOf: ({ password }) => password,
});

/** What is used up is red from here on. */
const nearlyAll = 0.9;

export const ServiceAccount = Html.component({
  name: "ServiceAccount",
  props: Schema.Struct({ service: StaffServiceView, abilities: PanelAbilities }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    usage: {
      query: GetUsage,
      args: ({ props: { abilities, service } }) =>
        abilities.usage && !abilities.machine ? { params: { id: service.id } } : undefined,
    },
    days: {
      query: GetUsageDays,
      args: ({ props: { abilities, service } }) => (abilities.usage ? { params: { id: service.id } } : undefined),
    },
    look: {
      query: GetLook,
      // Only the domains of services that run are looked at.
      args: ({ props: { service }, reads: { visit } }) =>
        service.status === "active" && service.domain !== null && visit.site.looksAtDomains
          ? { params: { id: service.id } }
          : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { catalog, sales, titles } = texts;
      const own = sales.service;
      const { abilities, service } = h.props;
      const { account, hasPassword, id, ip, isPasswordLost, panel, server, sshKey, username } = service;
      // What a machine is and uses now is told with what can be done to it.
      const isMachine = abilities.machine;
      const look = Option.getOrNull(AsyncResult.value(h.queries.look));
      const isEmpty =
        server === null && ip === "" && username === "" && !hasPassword && sshKey === null && look === null;

      const isApplicable =
        panel !== null && visit.may("services.commands") && Array.contains(service.actions, "change");
      if (isEmpty && !isApplicable && !abilities.usage) return h.span.attr("hidden", "");

      const { metric: names } = words.messages.vocabulary;
      const meter = (metric: Metric, { limit, used }: Reading) => {
        const told = toldText(words, metric, used);
        return h.div.key(metric).children(
          Meter(h, {
            label: names[metric],
            end: limit === null ? own.unlimited(told) : own.ofLimit(told, toldText(words, metric, limit)),
            value: used,
            most: limit,
            isBad: measures[metric].isSize && limit !== null && used >= limit * nearlyAll,
          }),
        );
      };
      const days = Option.getOrElse(AsyncResult.value(h.queries.days), () => []);
      const most = (metric: Metric) =>
        pipe(
          Array.flatMap(days, ({ [metric]: told }) => (told === undefined ? [] : [told.used])),
          Array.match({
            onEmpty: () => null,
            onNonEmpty: (all) => toldText(words, metric, Array.max(all, Order.Number)),
          }),
        );

      return Part(
        h,
        {
          title: own.account,
          more:
            isApplicable &&
            AgainButton(h, { props: { subject: id, label: own.change, look: "text", success: own.changed } }),
        },
        look !== null && LookWarnings(h, words, look),
        h.div.class("columns").children(
          Facts(h, [
            [titles.Server, isMachine ? null : ServerLink(h, visit, service)],
            [catalog.packages.package, account === null ? null : (account.packageName ?? account.usualPackage) || null],
            [sales.username, username === "" ? null : h.code(username)],
            [
              own.storedPassword,
              !hasPassword
                ? null
                : isPasswordLost
                  ? h.div.children(
                      Status(h, "bad", words.messages.rule.secret_lost),
                      abilities.password !== null &&
                        visit.may("services.passwords") &&
                        h.div(
                          h.a
                            .attr("href", StaffRoute.Service.href({ params: { id }, search: { form: "password" } }))
                            .children(own.password),
                        ),
                    )
                  : StoredPassword(h, { props: { id, label: own.showPassword, object: own.storedPassword } }),
            ],
            ...Array.map(service.kept, ({ label, name }) => {
              const value = service.values[name] ?? "";
              return [words.translate(label), value === "" ? null : h.code(value)] as const;
            }),
            [words.messages.machine.sshKey, sshKey === null ? null : h.code(sshKey.key)],
            [sales.ip, isMachine || ip === "" ? null : h.code(ip)],
          ]),
          look !== null && Facts(h, lookFacts(h, words, look)),
        ),
        abilities.usage &&
          !isMachine &&
          Loaded(h, words, h.queries.usage, (usage) =>
            h.div.class("columns").children(
              ...Array.flatMap(Metric.literals, (metric) => {
                const reading = usage[metric];
                return reading === undefined ? [] : [meter(metric, reading)];
              }),
            ),
          ),
        // What was kept day by day is known even while the panel does not answer.
        Array.isReadonlyArrayNonEmpty(days) &&
          Facts(
            h,
            Array.map(
              Array.filter(Metric.literals, (metric) => measures[metric].isSize),
              (metric) => [own.mostOf(names[metric]), most(metric)],
            ),
          ),
        panel === null && h.p.class("faint").children(own.noPanel),
      );
    },
  })
  .pipe(Component.provide([GetUsage.layer, GetUsageDays.layer, GetLook.layer, ShowPassword.layer]));
