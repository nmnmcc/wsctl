/** What a registrar holds, what is to be paid from that soon, and what it asks for the extensions that go to it. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { Part, PartLink } from "#components/Record";
import { Breaking, Day, Status } from "#components/Show";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { RegistrarFunds } from "#domain/Funds";
import { RegistrarName } from "#domain/Modules";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { StaffRoute } from "../../routes.ts";

const dueIn = ({ format }: Wording, renewals: RegistrarFunds["renewals"]): string =>
  format.list(Array.map(renewals, format.money));

/** What is left there and what the next renewals cost, which it should be enough for. */
export const fundsFigures = <M>(
  h: Html.H<M>,
  words: Wording,
  { connections: { funds: own } }: StaffTexts,
  { balance, renewals, unknown }: RegistrarFunds,
) => {
  const { format } = words;
  const isShort =
    balance !== null &&
    Array.some(renewals, ({ amount, currency }) => currency.code === balance.currency.code && amount > balance.amount);
  return [
    ...(balance === null
      ? []
      : [
          [
            `${own.balance} · ${format.dayInShort(format.dayOf(balance.readAt))}`,
            isShort ? Status(h, "bad", format.money(balance)) : format.money(balance),
          ] as const,
        ]),
    [own.renewals, Array.isReadonlyArrayEmpty(renewals) ? "–" : dueIn(words, renewals)] as const,
    [own.unknown, unknown === 0 ? null : format.number(unknown)] as const,
  ];
};

export const FundsParts = <M>(
  h: Html.H<M>,
  words: Wording,
  { catalog, connections: { funds: own }, titles }: StaffTexts,
  { domains, extensions, renewals }: RegistrarFunds,
  name: string,
) => {
  const { format, messages } = words;
  const { common } = messages;
  const beyond = ({ count, first }: { readonly count: number; readonly first: ReadonlyArray<unknown> }) =>
    count > first.length && h.p.class("faint").children(common.moreEffects(format.number(count - first.length)));
  return h.div.class("columns columns-l").children(
    domains !== null &&
      domains.count > 0 &&
      Part(
        h,
        {
          title: own.renewals,
          more: PartLink(h, words, {
            href: StaffRoute.Domains.href({ search: { registrar: RegistrarName.make(name), status: "expiring" } }),
            label: common.seeAll,
            of: own.renewals,
          }),
        },
        Table(h, words, {
          rows: domains.first,
          key: ({ id }) => id,
          empty: { add: null },
          columns: [
            {
              name: titles.Domain,
              cell: ({ id, name: domain }) =>
                h.a.attr("href", StaffRoute.Domain.href({ params: { id } })).children(Breaking(h, domain)),
            },
            { name: own.expiresOn, cell: ({ expiresOn }) => Day(h, words, expiresOn) },
            { name: own.autoRenew, cell: ({ autoRenew }) => (autoRenew ? common.yes : common.no) },
            { name: own.cost, isNumber: true, cell: ({ cost }) => (cost === null ? "–" : format.money(cost)) },
          ],
          sums: Array.isReadonlyArrayEmpty(renewals)
            ? []
            : [{ label: common.total, value: dueIn(words, renewals), isTotal: false }],
        }),
        beyond(domains),
      ),
    extensions !== null &&
      extensions.count > 0 &&
      Part(
        h,
        {
          title: titles.Extensions,
          more: PartLink(h, words, { href: StaffRoute.Extensions.href(), label: common.seeAll, of: titles.Extensions }),
        },
        Table(h, words, {
          rows: extensions.first,
          key: ({ extension }) => extension,
          empty: { add: null },
          columns: [
            { name: catalog.extensions.extension, cell: ({ extension }) => extension },
            { name: own.yearly, isNumber: true, cell: ({ cost }) => (cost === null ? "–" : format.money(cost)) },
          ],
        }),
        beyond(extensions),
      ),
  );
};
