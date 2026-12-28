/** How single values are shown. */
import { assert, describe, it } from "@effect/vitest";

import { partsOf, wordsOf } from "#components/Show";

describe("A text in a narrow cell", () => {
  it("goes on in the next line before an amount, which stays whole", () => {
    assert.deepStrictEqual(partsOf("注文 2033435543、￥2,464"), ["注文 2033435543、", "￥2,464"]);
    assert.deepStrictEqual(partsOf("订单 2033435543，¥2,464，已支付"), ["订单 2033435543，", "¥2,464，已支付"]);
  });

  it("goes on in the next line before the ending of a file", () => {
    assert.deepStrictEqual(partsOf("各 20 MB まで：.jpg、.zip"), ["各 20 MB まで：", ".jpg、", ".zip"]);
  });

  it("keeps the space behind an address, which is no part of its box", () => {
    assert.deepStrictEqual(wordsOf("“ada@example.com” already in wsctl"), [
      "“ada@example.com”",
      " ",
      "already",
      " ",
      "in",
      " ",
      "wsctl",
    ]);
  });

  it("needs no help where the browser goes on by itself", () => {
    assert.deepStrictEqual(partsOf("Order 9246252439, €96.39, Lena Schmidt"), [
      "Order 9246252439, €96.39, Lena Schmidt",
    ]);
  });
});
