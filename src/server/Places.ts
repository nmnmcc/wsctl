/**
 * The places of countries, by the data that Google's libaddressinput maintains. Only the data of the package is used:
 * its own formatter refuses addresses that it thinks are wrong, and people know their address better.
 */
import countryToCurrency from "country-to-currency";
import { Array, Brand, Effect, Equal, Function, Option, pipe, Record, Result, Schema, String } from "effect";

import { Address, addressIn, type Whereabouts } from "#domain/Address";
import { closedCountry } from "#domain/CompanyCountries";
import { Refused } from "#domain/Errors";
import type { Language } from "#domain/Language";
import {
  addressLines,
  hasUsualParts,
  isInLatin,
  isPostcodeOf,
  PartName,
  type Place,
  type Recipient,
  speaks,
} from "#domain/Places";
import type { Registrant } from "#domain/Registrant";
import type { Settings } from "#domain/Settings";
import { CountryCode, CurrencyCode, OptionalLine } from "#domain/Text";

import { library } from "./Countries.ts";

/** The codes of all currencies that people pay with, as far as Node.js knows them. */
export const everyCurrency: ReadonlyArray<CurrencyCode> = Array.filterMap(Intl.supportedValuesOf("currency"), (code) =>
  Result.fromOption(Schema.decodeOption(CurrencyCode)(code), Function.constVoid),
);

/** Refuses a code that is none of a currency, such as one that was mistyped. */
export const expectCurrency = (code: CurrencyCode): Effect.Effect<void, Refused> =>
  Array.contains(everyCurrency, code)
    ? Effect.void
    : Effect.fail(new Refused({ rule: "currency_unknown", detail: code }));

/** The codes of the countries and regions whose addresses are known. */
export const countries: ReadonlyArray<CountryCode> = pipe(
  library.getRegisteredCountries(),
  Array.map(({ value }) => value),
  Array.filter((code) => code !== "ZZ"),
  Array.filterMap((code) => Result.fromOption(Schema.decodeOption(CountryCode)(code), Function.constVoid)),
);

/** What is paid with in a country, by the codes of both. */
export const currencies: Readonly<Record<string, CurrencyCode>> = Record.filterMap(countryToCurrency, (code) =>
  Result.fromOption(Schema.decodeOption(CurrencyCode)(code), Function.constVoid),
);

const dataOf = (country: CountryCode) =>
  library.isValidCountryCode(country) ? library.getCountryData(country) : undefined;

/** The format of places whose data are missing. */
const usual = "%N%n%O%n%A%n%D%n%C%n%S%n%Z";

const nameOf = (type: string | undefined, usualName: PartName): PartName =>
  Option.getOrElse(Schema.decodeUnknownOption(PartName)(type), () => usualName);

/** What people call the postcode where the data have a name for it that nobody there uses. */
const postcodes: Readonly<Record<string, PartName>> = { BR: "cep" };

/**
 * How people write an address where the data have it otherwise: in Japan the prefecture and the rest stand together, and in
 * Brazil the state has room on both sides of the stroke before it.
 */
const formats: Readonly<Record<string, string>> = {
  BR: "%O%n%N%n%A%n%D%n%C - %S%n%Z",
  JP: "〒%Z%n%S%A%n%O%n%N",
};

/** How the addresses of a country are written, as the data of the package have it. */
export const placeOf = (country: CountryCode): Place => {
  const data = dataOf(country);
  return {
    language: data?.lang ?? null,
    format: formats[country] ?? data?.fmt ?? usual,
    latinFormat: data?.lfmt ?? null,
    required: data?.require ?? "",
    names: {
      area: nameOf(data?.state_name_type, "province"),
      locality: nameOf(data?.locality_name_type, "city"),
      district: nameOf(data?.sublocality_name_type, "suburb"),
      postcode: postcodes[country] ?? nameOf(data?.zip_name_type, "postal"),
    },
    postcodes: data?.zip ?? null,
    areas: Array.map(data?.sub_regions ?? [], ({ key, name }) => ({
      code: key,
      name: name.default ?? key,
      latinName: name.latin ?? null,
    })),
  };
};

/** What a state or province is called in Latin letters, by its code. */
export const areaName = (country: CountryCode, code: string): string =>
  Option.match(
    Array.findFirst(placeOf(country).areas, (area) => area.code === code),
    { onNone: () => code, onSome: ({ latinName, name }) => latinName ?? name },
  );

/** The lines of an address in the order of its country, without the country. */
export const linesOf = (address: Address, recipient?: Recipient): ReadonlyArray<string> =>
  addressLines(address, placeOf(address.country), recipient);

/** The same of a customer, of whom no more than the country may be known. */
export const postalOf = (where: Whereabouts | null): ReadonlyArray<string> => {
  const address = addressIn(where);
  return address === null ? [] : linesOf(address);
};

/** Whether the post of a country reads below the lines of an address whom it is for, as in China, Japan and Korea. */
export const isNameBelow = (country: CountryCode, lines: ReadonlyArray<string>): boolean => {
  const { format, latinFormat } = placeOf(country);
  const written = (isInLatin({ lines, locality: "" }) ? latinFormat : null) ?? format;
  return /%A.*%N/su.test(written);
};

/**
 * The address of the company as lines, in the order of its country. Whoever reads another language than people there gets
 * the one in Latin letters, if the operator has written it.
 */
export const companyLines = (
  { companyAddress, companyAddressAbroad }: Pick<Settings, "companyAddress" | "companyAddressAbroad">,
  reader: Language,
): ReadonlyArray<string> => {
  if (companyAddress === null) return [];
  const isLocal = speaks(reader, placeOf(companyAddress.country).language);
  return linesOf(isLocal ? companyAddress : (companyAddressAbroad ?? companyAddress));
};

/** The postcode of a country at the beginning of a line, after the sign of the country that some put before it. */
const townLine = (country: CountryCode): Option.Option<RegExp> =>
  Option.map(
    Option.fromNullishOr(dataOf(country)?.zip),
    (postcode) => new RegExp(`^(?:[A-Z]{1,2}-)?(?<postcode>${postcode})[\\s–-]+(?<town>\\S.*)$`, "u"),
  );

/** A town with the area behind it, by its code. */
const townWithArea = /^(.+) ([A-Z]{2,3})$/u;

/**
 * An address that others wrote in a few lines, such as a tax authority. The line with the postcode has the town, and what
 * stands above it is the street. Nothing if there is no such line, as half an address is worse than none.
 */
export const readAddress = (country: CountryCode, text: string): Option.Option<Address> => {
  const readFrom = (separator: string) =>
    Option.gen(function* () {
      const pattern = yield* townLine(country);
      const lines = pipe(String.split(separator)(text), Array.map(String.trim), Array.filter(String.isNonEmpty));
      const [index, { postcode = "", town = "" }] = yield* Array.findFirst(lines, (line, at) =>
        Option.map(String.match(pattern)(line), ({ groups = {} }) => [at, groups] as const),
      );
      const [, name = "", code = ""] = Option.getOrElse(String.match(townWithArea)(town), () => []);
      const hasArea = Array.some(dataOf(country)?.sub_regions ?? [], ({ key }) => key === code);
      const locality = hasArea ? name : town;
      return yield* Schema.decodeOption(Address)({
        country,
        area: hasArea ? code : "",
        locality,
        district: "",
        postcode,
        sortingCode: "",
        lines: Array.filter(Array.take(lines, index), (line) => line !== locality),
      });
    });
  return Option.orElse(readFrom("\n"), () => readFrom(","));
};

/** Where something is: in a country, and in an area of it, if it is told. */
interface Located {
  readonly country: CountryCode;
  readonly area: string;
}

/**
 * An area that is one of those of the country beside it, by its code, where the country has a list of them. Elsewhere
 * it is written freely, and it may be left out. Only `verifyPlace` makes one of what somebody sends.
 */
export type KnownArea = Brand.Branded<string, "KnownArea">;
const knownArea = Brand.nominal<KnownArea>();

/** A country that `verifyPlace` saw with the area beside it, so that neither of them changes alone. */
export type KnownCountry = Brand.Branded<CountryCode, "KnownCountry">;
const knownCountry = Brand.nominal<KnownCountry>();

/** A country in which the company can be. Only `verifyCompany` makes one of what somebody sends. */
export type OpenCountry = Brand.Branded<KnownCountry, "OpenCountry">;
const openCountry = Brand.nominal<OpenCountry>();

/** An area as it was saved. The database gives it back as `verifyPlace` made it, so it is not checked again. */
export const KeptArea = OptionalLine.pipe(Schema.brand("KnownArea"));

/** A country as it was saved, beside its area. */
export const KeptCountry = CountryCode.pipe(Schema.brand("KnownCountry"));

/** The country of the company as it was saved. */
export const KeptOpenCountry = KeptCountry.pipe(Schema.brand("OpenCountry"));

/** Something whose area is one of its country, as whatever keeps an address or hands it on takes it. */
export type Placed<A extends Located> = A & { readonly country: KnownCountry; readonly area: KnownArea };

/** Whoever a domain is for, with an address whose area is one of its country. */
export type PlacedRegistrant = Registrant & { readonly address: Placed<Address> };

const isKnown = ({ area, country }: Located): boolean => {
  const areas = dataOf(country)?.sub_regions ?? [];
  return area === "" || Array.isReadonlyArrayEmpty(areas) || Array.some(areas, ({ key }) => key === area);
};

const hasFormat = ({ country, postcode = "" }: Located & Partial<Pick<Address, "postcode">>): boolean =>
  isPostcodeOf(postcode, dataOf(country)?.zip ?? null);

/** Answers a place whose area and postcode can be of its country, or refuses what its country does not have. */
export function verifyPlace<A extends Located>(place: A): Effect.Effect<Placed<A>, Refused>;
export function verifyPlace<A extends Located>(place: A | null): Effect.Effect<Placed<A> | null, Refused>;
export function verifyPlace<A extends Located>(place: A | null): Effect.Effect<Placed<A> | null, Refused> {
  if (place === null) return Effect.succeed(null);
  if (!hasFormat(place)) return Effect.fail(new Refused({ rule: "address_postcode_unknown" }));
  return isKnown(place)
    ? Effect.succeed({ ...place, country: knownCountry(place.country), area: knownArea(place.area) })
    : Effect.fail(new Refused({ rule: "address_area_unknown" }));
}

/** The same for the address of the company, which is refused where no company can use wsctl. */
export const verifyCompany = (
  address: Address,
): Effect.Effect<Placed<Address> & { readonly country: OpenCountry }, Refused> =>
  Option.match(closedCountry(address.country), {
    onSome: (country) => Effect.fail(new Refused({ rule: "company_country_refused", country })),
    onNone: () => Effect.map(verifyPlace(address), (place) => ({ ...place, country: openCountry(place.country) })),
  });

/**
 * The same for what takes the place of an address. The one that was there before stays if nobody has changed it, also if
 * it came from another system and would be refused by now: it is in the way of no other change.
 */
export const verifyChange = <A extends Located>(
  place: A | null,
  before: Placed<A> | null,
): Effect.Effect<Placed<A> | null, Refused> =>
  Equal.equals(place, before) ? Effect.succeed(before) : verifyPlace(place);

const folded = (name: string): string => String.toLowerCase(String.trim(name));

/**
 * An address with its area by the code that its country has for it, whichever of the names of the area was written. What
 * is none of its areas is left out.
 */
export const located = <A extends Located>(place: A): Placed<A> => {
  const { areas } = placeOf(place.country);
  const found = Array.findFirst(areas, ({ code, latinName, name }) =>
    Array.some([code, name, latinName ?? name], (each) => folded(each) === folded(place.area)),
  );
  const area = Array.isReadonlyArrayEmpty(areas)
    ? place.area
    : Option.getOrElse(
        Option.map(found, ({ code }) => code),
        () => "",
      );
  return { ...place, country: knownCountry(place.country), area: knownArea(area) };
};

/** Whether an address is whole, as far as others need it: with all that addresses of its country usually have. */
export const isWhole = (address: Address): boolean => hasUsualParts(address, placeOf(address.country));

/**
 * Answers whoever a domain is for, with an address whose area is one of its country. Registries want it whole. People know
 * their address better than any list, so nobody else refuses one for what it lacks.
 */
export const verifyRegistrant = (registrant: Registrant): Effect.Effect<PlacedRegistrant, Refused> =>
  isWhole(registrant.address)
    ? Effect.map(verifyPlace(registrant.address), (address) => ({ ...registrant, address }))
    : Effect.fail(new Refused({ rule: "address_part_missing" }));
