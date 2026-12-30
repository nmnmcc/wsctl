/** What the domains of a service cost, where something is about to change for them. */
import { Array } from "effect";

import * as Amount from "#domain/Amount";
import type { AttachedDomain } from "#domain/IncludedDomains";

import type { Wording } from "../Words.ts";

/** What each renewal is called, and what it costs. */
export const renewalsOf = ({ format, messages }: Wording, domains: ReadonlyArray<AttachedDomain>) =>
  Array.map(
    domains,
    ({ isIncluded, name, usual, years }) =>
      [
        messages.invoice.renewal(format.host(name), format.count(years)),
        format.money(isIncluded ? { ...usual, amount: Amount.zero } : usual),
      ] as const,
  );
