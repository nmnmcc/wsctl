/** What an order costs later is said with how often, and from which day on or for which time. */
import { assert, it } from "@effect/vitest";
import { Array } from "effect";

import { returningText } from "#components/Renewals";
import { wordingOf } from "#components/Words";
import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";

import { reader } from "../support/reader.ts";

const from = CalendarDate.make("2027-01-29");
const until = CalendarDate.make("2027-06-28");
const amount = Amount.make(5_50);

it("says how often something is paid, also for years that no billing cycle has, and when that begins and ends", () => {
  const texts = Array.map(
    [
      { months: 1, from, until: null, amount, isEstimate: false },
      { months: 1, from, until, amount, isEstimate: false },
      { months: 12, from: null, until: null, amount, isEstimate: false },
      { months: 60, from, until: null, amount, isEstimate: false },
    ],
    (each) => returningText(wordingOf(reader), each),
  );
  assert.deepStrictEqual(texts, [
    "Monatlich ab 29.01.2027",
    "Monatlich, 29.01.\u2009–\u200928.06.2027",
    "Jährlich ab dem Ablauf",
    "Alle 5 Jahre ab 29.01.2027",
  ]);
});
