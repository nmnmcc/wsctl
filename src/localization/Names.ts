/** Long lists of names in the language of the reader. They are the same each time, so each is made once. */
import { Array, DateTime, Duration, Option, Order, Predicate } from "effect";

import type { CountryCode } from "#domain/Text";

import type { Format } from "./Format.ts";
import { kept } from "./Kept.ts";

export interface Named<A> {
  readonly value: A;
  readonly label: string;
}

/** Of each list there are so many at most, for readers in as many places. */
const most = 200;

const once = <A>(make: (format: Format, list: ReadonlyArray<A>) => ReadonlyArray<Named<A>>) => {
  const made = new WeakMap<ReadonlyArray<A>, (format: Format) => ReadonlyArray<Named<A>>>();
  return (format: Format, list: ReadonlyArray<A>): ReadonlyArray<Named<A>> => {
    const named =
      made.get(list) ??
      kept(
        most,
        ({ locale }: Format) => locale,
        (one) => make(one, list),
      );
    made.set(list, named);
    return named(format);
  };
};

/** Countries and regions, in the order in which a dictionary of the language has them. */
export const countries = once<CountryCode>((format, codes) => {
  const { compare } = new Intl.Collator(format.locale);
  const byLabel = Order.make<Named<CountryCode>>((one, other) => {
    const order = compare(one.label, other.label);
    return order < 0 ? -1 : order > 0 ? 1 : 0;
  });
  const named = Array.map(codes, (value) => ({ value, label: format.country(value) }));
  return Array.sort(named, byLabel);
});

/** What is said of a moment in a time zone, in one of the ways that `Intl` knows. */
const told = (
  locale: string,
  timeZone: string,
  timeZoneName: "longGeneric" | "longOffset",
  at: number,
): string | null =>
  Option.match(
    Array.findFirst(
      new Intl.DateTimeFormat(locale, { timeZone, timeZoneName }).formatToParts(at),
      ({ type }) => type === "timeZoneName",
    ),
    { onNone: () => null, onSome: ({ value }) => value },
  );

interface Clocks {
  readonly locale: string;
  readonly zones: ReadonlyArray<string>;
  readonly at: number;
}

const zoneNames = kept(
  most,
  // Clocks change on some days of the year.
  ({ at, locale, zones }: Clocks) =>
    Array.join([locale, `${Math.floor(at / Duration.toMillis("1 day"))}`, `${zones.length}`, zones[0] ?? ""], " "),
  ({ at, locale, zones }) =>
    Array.map(zones, (value): Named<string> => {
      // Some have no name of their own, but are called by how far they are from Greenwich. Of one that is newer than the
      // browser, nothing is known but its technical name.
      const said = Option.match(DateTime.zoneMakeNamed(value), {
        onNone: () => [],
        onSome: () =>
          Array.dedupe(
            Array.filter(
              [told(locale, value, "longGeneric", at), told(locale, value, "longOffset", at)],
              Predicate.isNotNull,
            ),
          ),
      });
      return { value, label: Array.isReadonlyArrayEmpty(said) ? value : `${value} (${Array.join(said, ", ")})` };
    }),
);

/** Time zones by their technical names, with what people call the time there now, and how far it is from that of Greenwich. */
export const timeZones = (
  { locale }: Format,
  zones: ReadonlyArray<string>,
  now: DateTime.Utc,
): ReadonlyArray<Named<string>> => zoneNames({ locale, zones, at: DateTime.toEpochMillis(now) });
