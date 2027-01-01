import { assert, describe, it } from "@effect/vitest";
import { Array, Result, Schema, String } from "effect";

import { FormerAddress, leading } from "#domain/FormerAddresses";

const record = (from: string, kind: string) => ({ from, to: { _tag: "Record", kind } });
const page = (from: string, path: string) => ({ from, to: { _tag: "Page", page: path } });

// oxlint-disable-next-line effecttsgo/schema-sync -- What tests write here are addresses.
const all = Schema.decodeUnknownSync(Schema.Array(FormerAddress))([
  record("/viewinvoice.php?id={id}", "invoices"),
  record("/viewticket.php?tid={name}", "tickets"),
  record("/clientarea.php?action=productdetails&id={id}", "services"),
  page("/clientarea.php", "/"),
  record("/knowledgebase/{id}/*", "articles"),
  record("/index.php?rp=/knowledgebase/{id}/*", "articles"),
  page("/knowledgebase/*", "/help"),
  record("/support/kb/*/{name}", "articles"),
  record("/cart/*?id={id}", "products"),
]);

/** What is read of an address, each time with the one of the list that says it. */
const read = (address: string) =>
  Array.map(leading(all, new URL(address, "https://my.example.com")), ({ address: { from }, record: said }) => [
    from,
    said,
  ]);

const isRight = (address: unknown) => Result.isSuccess(Schema.decodeUnknownResult(FormerAddress)(address));

describe("An address of another system", () => {
  it("says which record it is about, in whichever folder the system was", () => {
    const invoice = [["/viewinvoice.php?id={id}", { id: "1042" }]];
    assert.deepStrictEqual(read("/viewinvoice.php?id=1042"), invoice);
    assert.deepStrictEqual(read("/billing/whmcs/viewinvoice.php?utm_source=mail&id=1042"), invoice);
    assert.deepStrictEqual(read("/viewticket.php?tid=ABC-123456&c=x1y2"), [
      ["/viewticket.php?tid={name}", { name: "ABC-123456" }],
    ]);
    assert.deepStrictEqual(read("/support/kb/mail/add-a-mailbox/"), [
      ["/support/kb/*/{name}", { name: "add-a-mailbox" }],
    ]);
  });

  it("is read as the one that says the most", () => {
    assert.deepStrictEqual(read("/clientarea.php?action=productdetails&id=7"), [
      ["/clientarea.php?action=productdetails&id={id}", { id: "7" }],
    ]);
    assert.deepStrictEqual(read("/clientarea.php?action=emails"), [["/clientarea.php", null]]);
    assert.deepStrictEqual(read("/knowledgebase/12/How-to-add-a-mailbox.html"), [
      ["/knowledgebase/{id}/*", { id: "12" }],
    ]);
    assert.deepStrictEqual(read("/knowledgebase"), [["/knowledgebase/*", null]]);
  });

  it("is read where its path stands behind the question mark", () => {
    assert.deepStrictEqual(read("/index.php?rp=/knowledgebase/12/Mail.html"), [
      ["/index.php?rp=/knowledgebase/{id}/*", { id: "12" }],
    ]);
    const product = [["/cart/*?id={id}", { id: "5" }]];
    assert.deepStrictEqual(read("/index.php?/cart/web-hosting/&id=5&cycle=m"), product);
    assert.deepStrictEqual(read("/?/cart/web-hosting/&id=5"), product);
  });

  it("is none if it lacks a part, has another end or is longer than any", () => {
    assert.deepStrictEqual(read("/viewinvoice.php"), []);
    assert.deepStrictEqual(read("/viewinvoice.php?id="), []);
    assert.deepStrictEqual(read("/viewinvoice.php?id=1/2"), []);
    assert.deepStrictEqual(read("/viewinvoice.php/more?id=1"), []);
    assert.deepStrictEqual(read("/notviewinvoice.php?id=1"), []);
    assert.deepStrictEqual(read("/viewinvoicexphp?id=1"), []);
    assert.deepStrictEqual(read(`/viewinvoice.php?id=1&x=${String.repeat(2000)("x")}`), []);
    assert.deepStrictEqual(read("/%E0%A4%A/viewinvoice.php?id=1"), [["/viewinvoice.php?id={id}", { id: "1" }]]);
  });

  it("names its record once, and by a name only where it has one", () => {
    assert.isTrue(isRight(record("/invoice/{name}", "invoices")));
    assert.isFalse(isRight(record("/invoice", "invoices")));
    assert.isFalse(isRight(record("/invoice/{id}/{id}", "invoices")));
    assert.isFalse(isRight(record("/service/{name}", "services")));
    assert.isFalse(isRight(record("/invoice/{number}", "invoices")));
    assert.isFalse(isRight(record("invoice/{id}", "invoices")));
    assert.isFalse(isRight(record("/invoice/*{id}*", "invoices")));
    assert.isTrue(isRight(page("/cart.php", "https://shop.example.com")));
    assert.isFalse(isRight(page("/cart.php", "//shop.example.com")));
  });
});
