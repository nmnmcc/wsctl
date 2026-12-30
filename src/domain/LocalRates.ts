/**
 * The rates that a service for sales taxes has told of one address, such as in the United States, where a city or a
 * district adds to the tax of its state. They count for this address alone, and change on the first of a month.
 */
import { Array, Option, Order, pipe, Schema, String } from "effect";

import { addressIn, type Whereabouts } from "./Address.ts";
import { CalendarDate, startOfMonth } from "./CalendarDate.ts";
import { TaxClassId } from "./Ids.ts";
import { ModuleName } from "./Modules.ts";
import { Rate } from "./Rate.ts";

export const LocalRates = Schema.Struct({
  /** Who has told them. */
  service: ModuleName,
  /** The address that they are for, as `placeOf` writes it. */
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

/** An address as one text, so that the same is not asked about twice. Nothing if only its country or state is known. */
export const placeOf = (where: Whereabouts | null): string | null => {
  const address = addressIn(where);
  return address === null
    ? null
    : Array.join(
        Array.map([address.country, address.area, address.postcode, address.locality, ...address.lines], (part) =>
          pipe(part, String.toLowerCase, String.trim, String.replaceAll(/\s+/gu, " ")),
        ),
        "\n",
      );
};

/** What a service is asked about an address: the code of each tax class, and of what is of none. */
export interface Question {
  readonly service: ModuleName;
  readonly where: Whereabouts | null;
  readonly codes: ReadonlyArray<{ readonly taxClassId: TaxClassId | null; readonly code: string }>;
}

const ofClass = (known: LocalRates, taxClassId: TaxClassId | null) =>
  Array.findFirst(known.rates, (one) => one.taxClassId === taxClassId);

/**
 * The rate for a tax class at an address, if one has been told. An old one counts until there is another, and a class that
 * nobody was asked about yet is taxed as what is of none.
 */
export const rateAt = (
  known: LocalRates | null,
  where: Whereabouts | null,
  taxClassId: TaxClassId | null,
): Option.Option<Rate> =>
  known === null || known.place !== placeOf(where)
    ? Option.none()
    : pipe(
        ofClass(known, taxClassId),
        Option.orElse(() => ofClass(known, null)),
        Option.map(({ rate }) => rate),
      );

/** Whether the service has to be asked, as it was not since rates could have changed, or about something else. */
export const isOpen = (known: LocalRates | null, { codes, service, where }: Question, today: CalendarDate): boolean => {
  const place = placeOf(where);
  if (place === null) return false;
  return (
    known === null ||
    known.service !== service ||
    known.place !== place ||
    Order.isLessThan(Order.String)(known.askedOn, startOfMonth(today)) ||
    Array.some(codes, ({ code, taxClassId }) => !Option.exists(ofClass(known, taxClassId), (one) => one.code === code))
  );
};
