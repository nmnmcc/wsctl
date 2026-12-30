import { assert, it } from "@effect/vitest";

import { inBankLetters } from "#domain/BankLetters";

it("are those that all banks within SEPA know", () => {
  for (const [name, written] of [
    ["Žaneta Ødegård", "Zaneta Oedegard"],
    ["JÜRGEN GROẞ", "JUeRGEN GROSs"],
    ["Łukasz Żółć", "Lukasz Zolc"],
    ["Þóra Æsa Sigurðardóttir", "Thora Aesa Sigurdardottir"],
    // The same letters, with their marks beside them.
    ["Ju\u0308rgen Mu\u0308ller", "Juergen Mueller"],
    ["ΝΙΚΟΣ ΠΑΠΑΔΟΠΟΥΛΟΣ", "NIKOS PAPADOPOULOS"],
    ["Йордан Щерев", "Yordan Shterev"],
    ["Љубомир Ђорђевић", "Ljubomir Djordjevic"],
  ] as const) {
    assert.strictEqual(inBankLetters(name), written);
  }
});

it("leave out what is none of them, and what they do not take at an end or twice", () => {
  assert.strictEqual(inBankLetters("//INV-1// «paid» — 49 €/"), "INV-1/ paid 49");
  assert.strictEqual(inBankLetters("Lee & Sons <Ltd>"), "Lee + Sons Ltd");
  assert.strictEqual(inBankLetters("株式会社"), "");
});
