/** The ways to pay that a customer has: what is kept for them, and the providers. */
import { Array, Option, pipe } from "effect";

import type { IconName } from "#components/Icon";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { PayMethodId } from "#domain/Ids";
import type { GatewayName } from "#domain/Modules";
import { convert, type Money } from "#domain/Money";
import { hasEnded, type OfferedWay, type WaysToPay } from "#domain/Payments";
import { gatewayNotice, ownWayName } from "#localization/Cells";

import { methodName } from "./Charged.ts";

/** One way to pay among the others, each with the ID of what is kept or the name of its provider. */
export interface Choice {
  readonly value: string;
  readonly label: string;
  readonly about: string;
  /** What its provider wants to be said beside it, or nothing. */
  readonly notice: string;
  readonly icon: IconName;
  readonly by: { readonly payMethodId: PayMethodId } | { readonly gateway: GatewayName };
  readonly converts: OfferedWay["converts"];
  readonly keeps: OfferedWay["keeps"];
  /** How soon the money is there, if that is known. */
  readonly end: string;
  /** Whether it can be chosen for someone who chose nothing. */
  readonly isFit: boolean;
}

/** How soon the money is there that is paid in some way, or nothing if nobody has said that. */
export const arrivalOf = ({ format, messages }: Wording, days: number | null): string => {
  const { arrives } = messages.common.payMethods;
  return days === null ? "" : days === 0 ? arrives.atOnce : arrives.within(format.count(days));
};

/** Whoever makes a transfer stays here and sends the money themselves. Any other provider may lead to a page of its own. */
const iconOf = (gateway: GatewayName, { modules }: Wording["naming"]): IconName => {
  const named = modules[gateway];
  return named?.kind === "gateway" && named.means === "transfer" ? "send" : "external";
};

/** What is kept comes first, as it takes the least work. */
export const waysIn = (words: Wording, { gateways, payMethods }: WaysToPay): ReadonlyArray<Choice> => {
  const { payMethods: common } = words.messages.common;
  const offeredBy = (name: GatewayName) =>
    Option.getOrNull(Array.findFirst(gateways, ({ gateway }) => gateway === name));
  return [
    ...pipe(
      payMethods,
      // Those of a provider that is no longer used are not charged.
      Array.filter(({ isUsable }) => isUsable),
      Array.map((method) => {
        const { expires, gateway, id } = method;
        const isOver = hasEnded(method, words.today);
        return {
          value: id,
          label: methodName(method),
          about: isOver
            ? common.expired
            : expires === null
              ? ""
              : words.format.month(CalendarDate.CalendarDate.make(`${expires}-01`)),
          notice: "",
          icon: "payment" as const,
          by: { payMethodId: id },
          converts: offeredBy(gateway)?.converts ?? null,
          keeps: "nothing" as const,
          end: arrivalOf(words, offeredBy(gateway)?.arrivesIn ?? null),
          isFit: !isOver,
        };
      }),
    ),
    ...Array.map(gateways, (way) => ({
      value: way.gateway,
      label: ownWayName(way, words) ?? words.translate(way.pay),
      about: "",
      notice: gatewayNotice(way.gateway, words.naming),
      icon: iconOf(way.gateway, words.naming),
      by: { gateway: way.gateway },
      converts: way.converts,
      keeps: way.keeps,
      end: arrivalOf(words, way.arrivesIn),
      isFit: true,
    })),
  ];
};

/** The one that was chosen, or else the first that is fit. */
export const wayAmong = (offered: ReadonlyArray<Choice>, chosen: string | null): Option.Option<Choice> =>
  pipe(
    Array.findFirst(offered, ({ value }) => value === chosen),
    Option.orElse(() => Array.findFirst(offered, ({ isFit }) => isFit)),
    Option.orElse(() => Array.head(offered)),
  );

/** What a way takes for an amount, which may be in another currency. */
export const takenBy = (way: Choice | null, amount: Money): Money => {
  const converts = way?.converts ?? null;
  return converts === null
    ? amount
    : {
        amount: convert(amount.amount, { ...amount.currency, rate: 1 }, { ...converts.currency, rate: converts.rate }),
        currency: converts.currency,
      };
};

/** Among what comes of a payment: what is taken, and from where. */
export const taking = (way: Choice, amount: Money, { format }: Pick<Wording, "format">) => {
  const taken = takenBy(way, amount);
  return { icon: way.icon, name: way.label, end: format.money({ ...taken, amount: Amount.negate(taken.amount) }) };
};
