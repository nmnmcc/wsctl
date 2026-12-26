/** What the products of a customer are called, and those of them that are renewed. */
import { Array } from "effect";

import type { Wording } from "#components/Words";
import type { Renewing } from "#domain/Renewals";
import type { OwnServiceEntry } from "#domain/Services";
import type { HostName } from "#domain/Text";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { counted } from "#localization/Counted";

import { CustomerRoute } from "../../routes.ts";

type Named =
  | { readonly _tag: "Domain"; readonly name: HostName }
  | ({ readonly _tag: "Service" } & Pick<OwnServiceEntry, "domain" | "product" | "quantity">);

/** A service that has a domain is called by it, as its customer knows it by that. */
export const nameOf = (words: Wording, what: Named): string =>
  what._tag === "Domain"
    ? words.format.host(what.name)
    : what.domain === null
      ? counted(words, words.translate(what.product), what.quantity)
      : words.format.host(what.domain);

/** What it is, below its name: a domain, or the plan of a service with its add-ons. */
export const kindOf = (words: Wording, { renewals: own }: CustomerTexts, what: Renewing): string => {
  if (what._tag === "Domain") return own.domain;
  const parts = what.domain === null ? what.addons : [what, ...what.addons];
  return words.format.list(
    Array.map(parts, ({ product, quantity }) => counted(words, words.translate(product), quantity)),
  );
};

export const pageOf = (what: Renewing): string =>
  what._tag === "Domain"
    ? CustomerRoute.Domain.href({ params: { name: what.name } })
    : CustomerRoute.Service.href({ params: { id: what.id } });
