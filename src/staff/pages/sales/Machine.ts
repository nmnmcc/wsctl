/**
 * The virtual machine of a service: whether it is on, what it is, how much of it is in use, and what can be done to it
 * now. While its service is suspended it is off, and can only be made anew. That deletes everything on it, so it is asked
 * for once more. Where its provider can do that, staff stop some of its connections, such as after a break-in.
 */
import { Array, Option, Record, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Part } from "#components/Record";
import { Facts, Status } from "#components/Show";
import * as Toggle from "#components/Toggle";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { isUseful } from "#domain/Machines";
import { MachineAction, MachineConnection } from "#domain/Modules";
import { PanelAbilities, StaffServiceView } from "#domain/Services";

import { commands, outside } from "../../Client.ts";
import { ServerLink } from "../../Links.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetUsage } from "./GetService.ts";

/** It does something else every minute. */
class GetMachine extends UiHttpApi.QueryService<GetMachine>()("staff/GetMachine", {
  ...outside,
  group: "staffServices",
  endpoint: "machine",
  staleTime: "50 seconds",
  refetchInterval: "1 minute",
}) {}
class ActOnMachine extends UiHttpApi.CommandService<ActOnMachine>()("staff/ActOnMachine", {
  ...commands,
  group: "staffServices",
  endpoint: "act",
}) {}

class LetThrough extends UiHttpApi.CommandService<LetThrough>()("staff/LetThrough", {
  ...commands,
  group: "staffServices",
  endpoint: "letThrough",
}) {}

const ConnectionSwitch = Toggle.make(
  "ConnectionSwitch",
  Schema.Struct({ id: ServiceId, connection: MachineConnection }),
  (params, isOpen) => LetThrough.make({ params, payload: { isOpen } }),
  "services.commands",
);

const ActButton = Action.make("ActButton", Schema.Struct({ id: ServiceId, action: MachineAction }), {
  command: ActOnMachine,
  needs: "services.commands",
  args: (params) => ({ params }),
});

export const Machine = Html.component({
  name: "Machine",
  props: Schema.Struct({
    service: StaffServiceView,
    abilities: PanelAbilities,
    /** What the service is called, where reinstalling is asked for once more. */
    title: Schema.String,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    machine: {
      query: GetMachine,
      args: ({ props: { abilities, service } }) => (abilities.machine ? { params: { id: service.id } } : undefined),
    },
    usage: {
      query: GetUsage,
      args: ({ props: { abilities, service } }) =>
        abilities.machine && abilities.usage ? { params: { id: service.id } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, translate } = words;
      const { machine: own, vocabulary } = messages;
      const { sales, setup, titles } = texts;
      const { abilities, service, title } = h.props;
      const { actions, domain, id, ip, system } = service;
      const told = AsyncResult.value(h.queries.machine);
      const machine = Option.getOrNull(told);
      const usage = Option.getOrNull(AsyncResult.value(h.queries.usage));

      const size = (megabytes: number) => format.fileSize(megabytes * 2 ** 20);
      /** What is used, if that is told, of what there is. */
      const share = (used: number | null, most: number | null) =>
        used === null
          ? most === null
            ? null
            : size(most)
          : most === null
            ? size(used)
            : sales.service.ofLimit(size(used), size(most));
      const addresses = Array.map(machine?.addresses ?? [], ({ address }) => address);
      const known = Array.isReadonlyArrayEmpty(addresses) && ip !== "" ? [ip] : addresses;

      const itself = Part(
        h,
        {
          title: own.title,
          more: Option.isNone(told)
            ? null
            : machine === null
              ? Status(h, "warn", sales.service.machineSilent)
              : machine.isRunning
                ? Status(h, "good", own.on)
                : Status(h, "quiet", own.off),
        },
        h.div.class("row").children(
          ...Array.map(abilities.actions, (action) =>
            ActButton(h, {
              key: action,
              props: {
                subject: { id, action },
                label: vocabulary.machineAction[action],
                success: vocabulary.machineActed[action],
                isOff: !Array.contains(actions, action) || !isUseful(action, machine),
                ...(action === "reinstall"
                  ? {
                      look: "bad",
                      doubt: { question: own.reinstallQuestion(title), consequence: own.reinstallConsequence },
                    }
                  : {}),
              },
            }),
          ),
        ),
        abilities.machine &&
          h.div.class("columns").children(
            Facts(h, [
              [titles.Server, ServerLink(h, visit, service)],
              [setup.servers.hostname, domain === null ? null : h.code(format.host(domain))],
              [
                sales.ip,
                Array.isReadonlyArrayEmpty(known)
                  ? null
                  : h.div(...Array.map(known, (address) => h.div.key(address).children(h.code(address)))),
              ],
              [own.system, system === null ? null : translate(system.value)],
            ]),
            Facts(h, [
              [own.processors, machine === null || machine.cores === null ? null : format.number(machine.cores)],
              [own.memory, machine === null ? null : share(machine.memoryMegabytes, machine.memoryLimit)],
              [own.disk, machine === null ? null : share(machine.diskMegabytes, machine.diskLimit)],
              [
                messages.vocabulary.metric.traffic,
                usage?.traffic === undefined ? null : share(usage.traffic.used, usage.traffic.limit),
              ],
            ]),
          ),
      );
      return machine === null || machine.connections === null
        ? itself
        : h.div.class("stack").children(
            itself,
            Part(
              h,
              { title: own.network },
              h.div.class("stack").children(
                ...Array.map(Record.toEntries(machine.connections), ([connection, isOpen]) =>
                  ConnectionSwitch(h, {
                    key: connection,
                    props: {
                      subject: { id, connection },
                      id: `${connection}-${id}`,
                      isOn: isOpen,
                      label: vocabulary.machineConnection[connection],
                      told: { on: own.allowed, off: own.blocked },
                    },
                  }),
                ),
              ),
            ),
          );
    },
  })
  .pipe(Component.provide([GetMachine.layer, GetUsage.layer, ActOnMachine.layer, LetThrough.layer]));
