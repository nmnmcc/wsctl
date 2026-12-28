/** What the lines of invoices are about, as far as records of wsctl say it. */
import { Array } from "effect";

import type { CustomerId, ProductId, ServiceId } from "#domain/Ids";
import { type Named, type Purchase, purchasesOf } from "#domain/Purchases";
import type { DomainName, ServiceName } from "#domain/Reference";
import type { Translated } from "#domain/Translated";
import type { Standing } from "#domain/Vocabulary";

import { itemName, serviceName } from "./Reference.ts";

/** A service or a domain with whose it is now, as it can have been given to somebody else since. */
export const ofOwnService = { columns: { id: true, customerId: true } } as const;
export const ofOwnDomain = { columns: { id: true, name: true, customerId: true } } as const;

/** What a service is now, to be written down with an order or a line. */
export const namedNow = ({
  domain,
  product,
  quantity,
  ...item
}: Pick<Parameters<typeof serviceName>[0], "custom" | "domain"> & {
  readonly quantity: number;
  readonly product: { readonly id: ProductId; readonly name: Translated } | null;
}): Named => ({ productId: product?.id ?? null, product: itemName({ ...item, product }), quantity, domain });

/** What a list reads of the lines of an invoice to name what they are about. */
export const ofPurchase = {
  columns: { description: true, about: true },
  where: { standing: "billed" },
  orderBy: { id: "asc" },
  with: {
    service: ofOwnService,
    upgrade: { columns: { id: true }, with: { service: ofOwnService } },
    meter: { columns: { id: true }, with: { service: ofOwnService } },
    domain: ofOwnDomain,
    domainExtra: { columns: { id: true }, with: { domain: ofOwnDomain } },
  },
} as const;

type Domain = typeof DomainName.Type;
interface Owned {
  readonly customerId: CustomerId;
}
type Service = Owned & { readonly id: ServiceId };

interface Line {
  readonly description: string;
  /** What the service was when the line was written. */
  readonly about: Named | null;
  readonly service: Service | null;
  readonly upgrade: { readonly service: Service } | null;
  readonly meter: { readonly service: Service } | null;
  readonly domain: (Domain & Owned) | null;
  readonly domainExtra: { readonly domain: Domain & Owned } | null;
}

export const aboutService = ({
  quantity,
  ...service
}: Parameters<typeof serviceName>[0] & { readonly quantity: number }): Purchase => ({
  _tag: "Service",
  ...serviceName(service),
  quantity,
});
/** What a service was called when that was written down. */
export const nameOf = ({ id }: Pick<Service, "id">, { domain, product }: Named): typeof ServiceName.Type => ({
  id,
  domain,
  product,
});
export const aboutNamed = (service: Pick<Service, "id">, named: Named): Purchase => ({
  _tag: "Service",
  ...nameOf(service, named),
  quantity: named.quantity,
});
export const aboutDomain = ({ id, name }: Domain): Purchase => ({ _tag: "Domain", id, name });

/** What a line is about for its customer, or what it says where that is nothing of theirs. */
export const purchaseOf =
  (customerId: CustomerId) =>
  ({ about, description, domain, domainExtra, meter, service, upgrade }: Line): Purchase => {
    const ofLine = service ?? upgrade?.service ?? meter?.service;
    if (ofLine?.customerId === customerId && about !== null) return aboutNamed(ofLine, about);
    const named = domain ?? domainExtra?.domain;
    return named?.customerId === customerId ? aboutDomain(named) : { _tag: "Words", text: description };
  };

/** What some lines of a customer are about, after what is known already. What is no longer theirs is told as the line has it. */
export const purchasesIn = (customerId: CustomerId, lines: ReadonlyArray<Line>, known: ReadonlyArray<Purchase> = []) =>
  purchasesOf([...known, ...Array.map(lines, purchaseOf(customerId))]);

/** What an invoice is for. One that was cancelled has no other lines than those that were taken back. */
export const purchasesBilled = (
  customerId: CustomerId,
  lines: ReadonlyArray<Line & { readonly standing: Standing }>,
) => {
  const billed = Array.filter(lines, ({ standing }) => standing === "billed");
  return purchasesIn(customerId, Array.isReadonlyArrayNonEmpty(billed) ? billed : lines);
};
