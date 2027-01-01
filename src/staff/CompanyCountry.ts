/** Where the company is, as the forms ask for it. */
import { Option } from "effect";

import type { Wording } from "#components/Words";
import { closedCountry } from "#domain/CompanyCountries";
import { companyCountryText } from "#localization/Refusals";

/** Why the company cannot be in the country that is chosen for it, if that is so. */
export const companyRefused = (words: Wording, country: string): string | undefined =>
  Option.getOrUndefined(Option.map(closedCountry(country), (closed) => companyCountryText(closed, words)));
