/** Whom a program for newsletters knows, and which addresses it did not take. */
import { Array } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Part } from "#components/Record";
import { Moment, Status } from "#components/Show";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { ListStanding } from "#domain/MailingLists";
import { ModuleName } from "#domain/Modules";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";
import { CustomerLink } from "../../Links.ts";

export class CompareList extends UiHttpApi.CommandService<CompareList>()("staff/CompareList", {
  ...commands,
  group: "connections",
  endpoint: "compareList",
}) {}

export const CompareButton = Action.make("CompareButton", ModuleName, {
  command: CompareList,
  needs: "settings.change",
  args: (name) => ({ params: { name } }),
});

export const subscriberFigures = <M>(
  h: Html.H<M>,
  words: Wording,
  { connections: { subscribers: own } }: StaffTexts,
  { comparedAt, left, refused, subscribed }: ListStanding,
) => {
  const { format } = words;
  return [
    [own.subscribed, format.number(subscribed)],
    [own.left, format.number(left)],
    [own.refused, refused > 0 ? Status(h, "bad", format.number(refused)) : format.number(refused)],
    [own.comparedAt, comparedAt === null ? "–" : h.span(Moment(h, words, comparedAt))],
  ] as const;
};

export const RefusalsPart = <M>(
  h: Html.H<M>,
  words: Wording,
  { connections: { address, subscribers: own }, titles }: StaffTexts,
  reader: Parameters<typeof CustomerLink>[2],
  { refusals }: ListStanding,
) =>
  Array.isReadonlyArrayNonEmpty(refusals) &&
  Part(
    h,
    { title: own.refusals },
    Table(h, words, {
      rows: refusals,
      key: ({ email }) => email,
      empty: { add: null },
      columns: [
        { name: address, cell: ({ email }) => email },
        {
          name: titles.Customer,
          cell: ({ customer }) => (customer === null ? null : CustomerLink(h, words, reader, customer)),
        },
        { name: own.reason, cell: ({ trouble }) => trouble },
      ],
    }),
  );
