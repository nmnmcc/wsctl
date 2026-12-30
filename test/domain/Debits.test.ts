import { assert, it } from "@effect/vitest";

import { isCreditorId, isDebitable, needsAddress } from "#domain/Debits";

it("are collected by whoever has an identifier with the right check digits, whatever its three characters for a branch are", () => {
  for (const id of ["DE98ZZZ09999999999", "de98 abc 09999999999", "FR72ZZZ123456"]) assert.isTrue(isCreditorId(id), id);
  for (const id of ["", "DE98", "DE98ZZZ", "DE98ZZZ09999999998", "DE89370400440532013000"]) {
    assert.isFalse(isCreditorId(id), id);
  }
});

it("are taken from accounts of banks within SEPA, and need an address if they are outside the European Economic Area", () => {
  assert.isTrue(isDebitable("DE02 1203 0000 0000 2020 51"));
  assert.isFalse(isDebitable("DE02 1203 0000 0000 2020 52"));
  assert.isTrue(isDebitable("GB82 WEST 1234 5698 7654 32"));
  // A bank in Turkey has an IBAN too, but no such debits.
  assert.isFalse(isDebitable("TR33 0006 1005 1978 6457 8413 26"));
  assert.isFalse(needsAddress("DE02 1203 0000 0000 2020 51"));
  assert.isTrue(needsAddress("GB82 WEST 1234 5698 7654 32"));
});
