/**
 * The rates that a service for sales taxes has told of one address, such as in the United States, where a city or a
 * district adds to the tax of its state. They count for this address alone, and change on the first of a month.
 */
import { Array, Option, Order, pipe, Schema, String } from "effect";

import { type Address, addressIn, type Whereabouts } from "./Address.ts";
import { CalendarDate, startOfMonth } from "./CalendarDate.ts";
import { TaxClassId } from "./Ids.ts";
import { ModuleName } from "./Modules.ts";
import { Rate } from "./Rate.ts";

export const LocalRates = Schema.Struct({
  /** Who has told them. */
  service: ModuleName,
  /** The address that they are for, as `textOf` writes it. */
  place: Schema.String,
  askedOn: CalendarDate,
  /** The taxes of the state, the city and everything else there together, for each tax class and for what is of none. */
  rates: Schema.Array(
    Schema.Struct({
      taxClassId: Schema.NullOr(TaxClassId),
      /** By what the service knew such things when it was asked. */
      code: Schema.String,
      rate: Rate,
    }),
  ),
});
export type LocalRates = typeof LocalRates.Type;

/** An address as one text, so that the same is not asked about twice. */
export const textOf = ({ area, country, lines, locality, postcode }: Address): string =>
  Array.join(
    Array.map([country, area, postcode, locality, ...lines], (part) =>
      pipe(part, String.toLowerCase, String.trim, String.replaceAll(/\s+/gu, " ")),
    ),
    "\n",
  );

/** What a service is asked about an address: the code of each tax class, and of what is of none. */
export interface Question {
  readonly service: ModuleName;
  readonly to: Address;
  readonly on: CalendarDate;
  readonly codes: ReadonlyArray<{ readonly taxClassId: TaxClassId | null; readonly code: string }>;
}

const ofClass = (known: LocalRates, taxClassId: TaxClassId | null) =>
  Array.findFirst(known.rates, (one) => one.taxClassId === taxClassId);

/**
 * The rate for a tax class at an address, if one has been told. An old one counts until there is another, and a class that
 * nobody was asked about yet is taxed as what is of none. There is none where only the country or the state is known.
 */
export const rateAt = (
  known: LocalRates | null,
  where: Whereabouts | null,
  taxClassId: TaxClassId | null,
): Option.Option<Rate> => {
  const address = addressIn(where);
  return known === null || address === null || known.place !== textOf(address)
    ? Option.none()
    : pipe(
        ofClass(known, taxClassId),
        Option.orElse(() => ofClass(known, null)),
        Option.map(({ rate }) => rate),
      );
};

/** Whether the service has to be asked, as it was not since rates could have changed, or about something else. */
export const isOpen = (known: LocalRates | null, { codes, on, service, to }: Question): boolean =>
  known === null ||
  known.service !== service ||
  known.place !== textOf(to) ||
  Order.isLessThan(Order.String)(known.askedOn, startOfMonth(on)) ||
  Array.some(codes, ({ code, taxClassId }) => !Option.exists(ofClass(known, taxClassId), (one) => one.code === code));
