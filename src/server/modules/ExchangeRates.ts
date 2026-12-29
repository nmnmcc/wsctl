/** What currencies are worth, as a central bank or another service publishes it. */
import { Array, Context, type Effect, HashMap, Option, Order, pipe } from "effect";

import type { CalendarDate } from "#domain/CalendarDate";
import { CurrencyCode } from "#domain/Text";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

export interface Published {
  /** The day that they are of, which is the last one on which any were published. */
  readonly day: CalendarDate;
  /** What one and the same amount is in each currency, such as one euro, which is among them at 1 then. */
  readonly rates: HashMap.HashMap<CurrencyCode, number>;
}

/** The European Central Bank, which everybody may ask. */
export class ExchangeRates extends Context.Service<
  ExchangeRates,
  {
    readonly latest: Effect.Effect<Published, ModuleError>;
  }
>()("wsctl/server/modules/ExchangeRates") {}

/** The log of calls has them under its name. */
export const bank = "ECB";

/** A source of rates that a plugin brings, opened with the settings of the operator. */
export interface RateSource {
  /** Finds out whether the settings work, if that is another question than the one for the rates. */
  readonly trial?: Effect.Effect<void, ModuleError>;
  readonly latest: Effect.Effect<Published, ModuleError>;
}

export type RateSourceModule = AccountModule<null, RateSource>;

/** The rate of a currency, with the day that it is of and who has published it. */
export interface Quote<By> {
  readonly rate: number;
  readonly day: CalendarDate;
  readonly by: By;
}

const euro = CurrencyCode.make("EUR");

/** Whether a number says what something is worth, which nothing, less than that and what is no amount do not. */
const isWorth = (rate: number) => Number.isFinite(rate) && rate > 0;

/**
 * Rates with those of another source for the currencies that they lack. Both meet in a currency that both know: the one that
 * is preferred, or the euro, or else any. Where there is none, nothing says how the ones stand to the others. What a
 * source says that is no worth is left out, whoever the source is, so that no price is made from it.
 */
export const joinedBy =
  <By>(by: By, { day, rates }: Published, preferred: CurrencyCode) =>
  (known: HashMap.HashMap<CurrencyCode, Quote<By>>): HashMap.HashMap<CurrencyCode, Quote<By>> => {
    const scale = HashMap.isEmpty(known)
      ? Option.some(1)
      : pipe(
          Array.sort(HashMap.keys(known), Order.String),
          (codes) => [preferred, euro, ...codes],
          Array.findFirst((code) =>
            Option.filter(
              Option.zipWith(HashMap.get(known, code), HashMap.get(rates, code), (here, there) => here.rate / there),
              isWorth,
            ),
          ),
        );
    return Option.match(scale, {
      onNone: () => known,
      onSome: (factor) =>
        HashMap.reduce(rates, known, (all, rate, code) =>
          HashMap.has(all, code) || !isWorth(rate * factor)
            ? all
            : HashMap.set(all, code, { rate: rate * factor, day, by }),
        ),
    });
  };
