/** In which countries the company that runs wsctl can be. Where its customers are has nothing to do with that. */
import { Array, type Option } from "effect";

import { CountryCode } from "./Text.ts";

/**
 * There the law lets businesses invoice only with software that is certified, whose producer declares that it complies, or
 * that registers each invoice with the tax authority. wsctl has none of that. The manual says the same in `docs/index.md`.
 */
const closed: ReadonlyArray<CountryCode> = Array.map(
  [
    // Spain: Real Decreto 1007/2023 wants a declaration of compliance from the producer of the software.
    "ES",
    // Portugal: programs for invoices are certified by the tax authority.
    "PT",
    // Croatia and Slovenia: each invoice is registered with the tax authority, which is called fiscalisation.
    "HR",
    "SI",
    // Hungary: software for invoices reports the data of each one to the tax authority by itself.
    "HU",
  ],
  (code) => CountryCode.make(code),
);

/** The country that a code stands for, if no company there can use wsctl. */
export const closedCountry = (code: string): Option.Option<CountryCode> =>
  Array.findFirst(closed, (country) => country === code);
