import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { filledIn, settled } from "#domain/Dense";

const around = (name: string) => settled(`加入 ${filledIn(name)} 账户的邀请`);

describe("Names between Chinese and Japanese words", () => {
  it("have a space beside Latin letters and digits, and else none", () => {
    assert.deepStrictEqual(Array.map(["陈晓", "Ada", "Ada 陈晓", "陈晓 3", "山田 太郎"], around), [
      "加入陈晓账户的邀请",
      "加入 Ada 账户的邀请",
      "加入 Ada 陈晓账户的邀请",
      "加入陈晓 3 账户的邀请",
      "加入山田 太郎账户的邀请",
    ]);
  });

  it("stand close beside signs that have room of their own, and long vowels", () => {
    assert.deepStrictEqual(Array.map(["サーバー", "例子（上海）", "「例子」"], around), [
      "加入サーバー账户的邀请",
      "加入例子（上海）账户的邀请",
      "加入「例子」账户的邀请",
    ]);
    assert.strictEqual(settled(`${filledIn("产品")} · ${filledIn("域名")}`), "产品 · 域名");
  });

  it("are found by their keys, and leave no mark behind", () => {
    assert.strictEqual(filledIn("company"), "company");
    assert.strictEqual(filledIn(""), "");
    assert.strictEqual(settled(filledIn("陈\u0001晓")), "陈晓");
    assert.strictEqual(settled(filledIn(filledIn("陈晓"))), "陈晓");
  });

  it("change nothing between words in Latin letters", () => {
    assert.strictEqual(
      settled(`Invitation from ${filledIn("陈晓")} to the account`),
      "Invitation from 陈晓 to the account",
    );
  });
});
