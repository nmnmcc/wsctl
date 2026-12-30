import { assert, describe, it } from "@effect/vitest";

import type { InvoiceContent } from "#domain/InvoiceContents";
import { HostName } from "#domain/Text";
import { together } from "#server/Together";

const several = (product: string, quantity = 1): InvoiceContent => ({
  _tag: "Service",
  product: { en: product },
  quantity,
});
const domain: InvoiceContent = { _tag: "Domain", name: HostName.make("ada.example") };

describe("What is alike in an order or an invoice", () => {
  it("is told once, with how many of a product there are in all", () => {
    assert.deepStrictEqual(together<InvoiceContent>([several("VPS S"), domain, several("Business"), domain]), [
      several("VPS S"),
      domain,
      several("Business"),
    ]);
    // Each of these is a service with a page of its own, and all of them are what was bought.
    assert.deepStrictEqual(together<InvoiceContent>([several("VPS S"), several("Business"), several("VPS S", 2)]), [
      several("VPS S", 3),
      several("Business"),
    ]);
  });
});
