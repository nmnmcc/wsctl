/** What wsctl and the registrar know of a domain, side by side, and what the domain is set to there. */
import { Array, Equal, HashSet, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { GetSigning, signingLine } from "#components/domain/Signing";
import { SettingLines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Breaking, Day, Moment, Status } from "#components/Show";
import { DomainBadge } from "#components/Status";
import { Table } from "#components/Table";
import * as Toggle from "#components/Toggle";
import { Words } from "#components/Words";
import { StaffDomainView } from "#domain/Domains";
import { DomainId } from "#domain/Ids";
import { isLiveDomain } from "#domain/Vocabulary";
import { moduleName } from "#localization/Cells";

import { commands, outside } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

export class GetInformation extends UiHttpApi.QueryService<GetInformation>()("staff/GetInformation", {
  ...outside,
  group: "staffDomains",
  endpoint: "information",
}) {}
class SetLock extends UiHttpApi.CommandService<SetLock>()("staff/SetLock", {
  ...commands,
  group: "staffDomains",
  endpoint: "setLock",
}) {}
class SetAutoRenew extends UiHttpApi.CommandService<SetAutoRenew>()("staff/SetAutoRenew", {
  ...commands,
  group: "staffDomains",
  endpoint: "setAutoRenew",
}) {}

const LockSwitch = Toggle.make(
  "LockSwitch",
  DomainId,
  (id, isLocked) => SetLock.make({ params: { id }, payload: { isLocked } }),
  "services.commands",
).pipe(Component.provide(SetLock.layer));

const RenewalSwitch = Toggle.make("RenewalSwitch", DomainId, (id, isAutomatic) =>
  SetAutoRenew.make({ params: { id }, payload: { isAutomatic } }),
).pipe(Component.provide(SetAutoRenew.layer));

/** The switch that keeps a domain where it is, for a list of settings. */
export const lockLine = <M>(
  h: Html.H<M>,
  {
    texts,
    words,
  }: { readonly texts: Component.Shared.Value<typeof Texts>; readonly words: Component.Shared.Value<typeof Words> },
  { id, movableFrom, name }: Pick<StaffDomainView, "id" | "movableFrom" | "name">,
  isLocked: boolean,
) => {
  const { domain: own } = texts.sales;
  const host = words.format.host(name);
  return {
    key: "lock",
    name: own.lock,
    about:
      movableFrom !== null
        ? words.messages.registry.transferable(words.format.day(movableFrom))
        : isLocked
          ? ""
          : own.unlockConsequence,
    end: LockSwitch(h, {
      props: {
        subject: id,
        id: `lock-${id}`,
        isOn: isLocked,
        label: own.lock,
        isBare: true,
        told: { on: own.locked(host), off: own.unlocked(host) },
      },
    }),
  };
};

const known = {
  query: GetInformation,
  args: ({ props: { actions, id } }: { readonly props: Pick<StaffDomainView, "actions" | "id"> }) =>
    Array.contains(actions, "sync") ? { params: { id } } : undefined,
};

/** The switches of a domain, which act at once. */
export const DomainSettings = Html.component({
  name: "DomainSettings",
  props: Schema.Struct(
    Struct.pick(StaffDomainView.fields, ["actions", "autoRenew", "id", "movableFrom", "name", "status"]),
  ),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    information: known,
    signing: {
      query: GetSigning,
      args: ({ props: { actions, id } }) => (Array.contains(actions, "sign") ? { params: { id } } : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { domain: own } = texts.sales;
      const { actions, autoRenew, id, movableFrom, name, status } = h.props;
      const host = words.format.host(name);
      const isLocked = Option.getOrNull(AsyncResult.value(h.queries.information))?.isLocked ?? null;
      const canSign = Array.contains(actions, "sign");
      // One that waits, or is over, has nothing to switch as long as no registrar has it.
      if (!isLiveDomain(status) && isLocked === null && !canSign) return h.span.attr("hidden", "");
      return Part(
        h,
        { title: texts.titles.Settings },
        SettingLines(h, [
          isLiveDomain(status) && {
            key: "renewal",
            name: own.autoRenew,
            about: autoRenew ? "" : own.turnOffConsequence,
            end: RenewalSwitch(h, {
              props: {
                subject: id,
                id: `renewal-${id}`,
                isOn: autoRenew,
                label: own.autoRenew,
                isBare: true,
                told: { on: own.renews(host), off: own.expires(host) },
              },
            }),
          },
          isLocked !== null && lockLine(h, h.reads, { id, movableFrom, name }, isLocked),
          canSign && signingLine(h, words, { id, name }, h.queries.signing),
        ]),
      );
    },
  })
  .pipe(Component.provide([GetInformation.layer, GetSigning.layer]));

/** What both sides know. */
const fields = ["status", "expiresOn", "nameservers"] as const;
type Field = (typeof fields)[number];

/** What of it is not the same on both sides is marked, as one of them is wrong then. */
export const DomainRegistry = Html.component({
  name: "DomainRegistry",
  props: Schema.Struct(
    Struct.pick(StaffDomainView.fields, [
      "actions",
      "expiresOn",
      "id",
      "nameservers",
      "registrar",
      "status",
      "syncedAt",
    ]),
  ),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { information: known },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { domain: own, domains, state } = texts.sales;
      const { expiresOn, nameservers, registrar, status, syncedAt } = h.props;
      const hosts = (all: ReadonlyArray<string>) =>
        Array.isReadonlyArrayNonEmpty(all) &&
        h.div(...Array.map(all, (host) => h.div.key(host).children(Breaking(h, host))));
      const day = (on: typeof expiresOn) => on !== null && Day(h, words, on);
      return Part(
        h,
        {
          title: own.registry.title,
          more: syncedAt !== null && h.span.class("faint small").children(Moment(h, words, syncedAt)),
        },
        Loaded(h, words, h.queries.information, (there) => {
          const rows = {
            status: [state, DomainBadge(h, words, status), DomainBadge(h, words, there.status)],
            expiresOn: [domains.expiresOn, day(expiresOn), day(there.expiresOn)],
            nameservers: [own.nameservers, hosts(nameservers), hosts(there.nameservers)],
          } as const;
          const isSame = {
            status: status === there.status,
            expiresOn: expiresOn === there.expiresOn,
            // Which of them comes first says nothing.
            nameservers: Equal.equals(HashSet.fromIterable(nameservers), HashSet.fromIterable(there.nameservers)),
          };
          return Table(h, words, {
            rows: fields,
            key: (field: Field) => field,
            columns: [
              { name: own.comparison.field, cell: (field: Field) => rows[field][0] },
              { name: own.comparison.here, cell: (field: Field) => rows[field][1] },
              {
                name: registrar === null ? domains.registrar : moduleName(registrar, words.naming),
                cell: (field: Field) => rows[field][2],
              },
              {
                name: texts.logs.calls.result,
                isShort: true,
                cell: (field: Field) =>
                  Status(h, isSame[field] ? "good" : "bad", isSame[field] ? own.comparison.same : domains.differs),
              },
            ],
          });
        }),
      );
    },
  })
  .pipe(Component.provide(GetInformation.layer));
