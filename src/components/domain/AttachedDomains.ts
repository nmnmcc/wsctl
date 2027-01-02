/** What the domains of a service cost, where something is about to change for them. */
import { Array } from "effect";

import type { AttachedDomain } from "#domain/IncludedDomains";
import type { TranslatedLine } from "#domain/Translated";

import type { Wording } from "../Words.ts";

/** What the renewals of each are called and when they begin to cost something else, and what that is with a product. */
export const renewalsOf = (
  { format, messages, translate }: Wording,
  {
    domains,
    product,
  }: { readonly domains: ReadonlyArray<AttachedDomain>; readonly product: typeof TranslatedLine.Type },
) =>
  Array.map(
    domains,
    ({ from, isIncluded, name, usual, years }) =>
      [
        messages.common.returning.from(
          messages.invoice.renewal(format.host(name), format.count(years)),
          format.day(from),
        ),
        isIncluded ? messages.invoice.includedWith(translate(product)) : format.money(usual),
      ] as const,
  );
