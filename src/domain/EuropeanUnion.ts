/** The European Union, as far as taxes and the rights of consumers go. */
import { Array } from "effect";

import { CountryCode } from "./Text.ts";

/** All of it, by the code that ISO 3166 keeps free for that. CLDR has its name in every language. */
export const union = CountryCode.make("EU");

export const memberStates: ReadonlyArray<CountryCode> = Array.map(
  [
    "AT",
    "BE",
    "BG",
    "CY",
    "CZ",
    "DE",
    "DK",
    "EE",
    "ES",
    "FI",
    "FR",
    "GR",
    "HR",
    "HU",
    "IE",
    "IT",
    "LT",
    "LU",
    "LV",
    "MT",
    "NL",
    "PL",
    "PT",
    "RO",
    "SE",
    "SI",
    "SK",
  ],
  (code) => CountryCode.make(code),
);

/** Whether something for some countries is for one of them, which it can also be as a member of the Union. */
export const covers = (countries: ReadonlyArray<CountryCode>, country: CountryCode): boolean =>
  Array.contains(countries, country) || (Array.contains(countries, union) && Array.contains(memberStates, country));

/** Areas of member states where their value added tax is not charged: the Canary Islands, Ceuta and Melilla. */
export const untaxedAreas = Array.map(["GC", "TF", "CE", "ML"], (area) => ({ country: CountryCode.make("ES"), area }));

/** The database in which the European Commission publishes the rates. The log of calls has it under this name. */
export const database = "TEDB";
