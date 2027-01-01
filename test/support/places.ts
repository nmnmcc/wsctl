/** Places for tests, as wsctl keeps them. */
import { Effect } from "effect";

import type { Address } from "#domain/Address";
import type { Registrant } from "#domain/Registrant";
import { CountryCode } from "#domain/Text";
import { type KnownCountry, type Placed, type PlacedRegistrant, verifyPlace } from "#server/Places";

/** Postcodes as some countries have them. */
const postcodes: Readonly<Record<string, string>> = { AT: "1010", BR: "01310-100", DE: "10115", FR: "75001" };
/** One of a country, or none where none is needed. */
export const postcodeIn = (country: string): string => postcodes[country] ?? "";

/** An address in a country, without an area. */
export const addressIn = (country: string): Address => ({
  country: CountryCode.make(country),
  area: "",
  locality: "Town",
  district: "",
  postcode: postcodeIn(country),
  sortingCode: "",
  lines: ["Main street 1"],
});

/** Where the company cannot be. */
export const closedCountries = ["ES", "PT", "HR", "SI", "HU"];

/** An address as it is kept. One whose area its country does not have stops the test. */
export const placed = (address: Address): Placed<Address> => Effect.runSync(verifyPlace(address));

export const placedRegistrant = (registrant: Registrant): PlacedRegistrant => ({
  ...registrant,
  address: placed(registrant.address),
});

/** A country as a tax rule for all of it keeps it. */
export const wholeCountry = (country: string): KnownCountry =>
  placed({ ...addressIn(country), area: "", postcode: "" }).country;
