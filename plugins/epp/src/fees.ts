/**
 * What a registry charges, for names for which it wants more than for others (RFC 8748). A registry that has such names refuses
 * every order of one that does not say what it accepts to pay, so nobody gets one by mistake.
 */
import { Domain, Failure, type Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, BigDecimal, Effect, Option, pipe, Schema, String } from "effect";

import { childrenOf, type Element, element, having, rooted, textIn, textOf, within } from "./Elements.ts";
import { done, type Session } from "./Session.ts";

type Charged = "create" | "renew" | "restore";

const asking = (...names: ReadonlyArray<Charged>): Element =>
  rooted(
    "fee",
    "check",
    ...Array.map(names, (name) =>
      having(
        { name },
        element(
          "fee:command",
          // A year is asked for, as premium names are sold by the year. To get one back has no term.
          ...(name === "restore" ? [] : [having({ unit: "y" }, element("fee:period", "1"))]),
        ),
      ),
    ),
  );

/** What is asked beside the question which names are free. */
export const question = asking("create", "renew");

const isYes = (flag: string | undefined): boolean => flag === "1" || flag === "true";

/** What a command costs in a year, with what is given back at once, which stands there below zero. */
const costIn = (charged: Element, name: Charged, currency: Domain.CurrencyCode): Registrar.Cost | null =>
  pipe(
    childrenOf(charged, "fee", "command"),
    Array.findFirst(({ attributes }) => attributes["name"] === name),
    Option.map((command) => [...childrenOf(command, "fee", "fee"), ...childrenOf(command, "fee", "credit")]),
    Option.filter((amounts) => Array.isReadonlyArrayNonEmpty(amounts)),
    Option.flatMap((amounts) => Option.all(Array.map(amounts, (amount) => BigDecimal.fromString(textOf(amount))))),
    Option.match({ onNone: () => null, onSome: (amounts) => ({ amount: BigDecimal.sumAll(amounts), currency }) }),
  );

/** Whether a name has a price of its own. One of which the registry does not say so costs what all others do. */
const isPremium = (charged: Element): boolean => {
  const kind = textIn(charged, "fee", "class");
  if (kind !== undefined) return String.toLowerCase(kind) !== "standard";
  return pipe(
    childrenOf(charged, "fee", "command"),
    Array.some(({ attributes }) => attributes["standard"] !== undefined && !isYes(attributes["standard"])),
  );
};

interface Price {
  readonly name: string;
  readonly isPremium: boolean;
  readonly costOf: (command: Charged) => Registrar.Cost | null;
}

/** What is charged for names, as far as the registry says so. */
export const pricesIn = (extension: Option.Option<Element>): Effect.Effect<ReadonlyArray<Price>, Failure.ModuleError> =>
  Option.match(
    Option.flatMap(extension, (one) => within(one, "fee", "chkData")),
    {
      onNone: () => Effect.succeed([]),
      onSome: (data) =>
        Effect.map(
          Effect.catch(
            Schema.decodeUnknownEffect(Domain.CurrencyCode)(textIn(data, "fee", "currency")),
            () => Failure.undocumented,
          ),
          (currency) =>
            Array.map(childrenOf(data, "fee", "cd"), (charged) => ({
              name: String.toLowerCase(textIn(charged, "fee", "objID") ?? ""),
              isPremium: isPremium(charged),
              costOf: (command: Charged) => costIn(charged, command, currency),
            })),
        ),
    },
  );

/** Says what is accepted for a name, if it costs no more than that now. Nothing for a name that costs what all others do. */
export const accepting = Effect.fnUntraced(function* (
  { ask, knows }: Session,
  name: Registrar.HostName,
  command: Charged,
  accepted: Registrar.Cost | null,
) {
  if (accepted === null) return [];
  if (!knows("fee")) return yield* Failure.refused("The registry does not say what the name costs.");
  const { extension } = yield* Effect.flatMap(
    ask(element("check", rooted("domain", "check", element("domain:name", name))), asking(command)),
    done,
  );
  const cost = pipe(
    Array.findFirst(yield* pricesIn(extension), (price) => price.name === name),
    Option.flatMap(({ costOf }) => Option.fromNullOr(costOf(command))),
    Option.filter(
      ({ amount, currency }) => currency === accepted.currency && !BigDecimal.isGreaterThan(amount, accepted.amount),
    ),
  );
  if (Option.isNone(cost)) return yield* Failure.refused("The registry does not sell the name at this price.");
  const { amount, currency } = cost.value;
  return [
    rooted(
      "fee",
      // A domain is restored by a change of it.
      command === "restore" ? "update" : command,
      element("fee:currency", currency),
      element("fee:fee", BigDecimal.format(amount)),
    ),
  ];
});
