/**
 * The goods and services tax of India. It is one tax for the buyer and goes to two: within a state, half of it to the
 * union as CGST and half to the state as SGST, or as UTGST to a territory without a parliament of its own. From one state
 * to another all of it is IGST. A tax invoice names the state of supply with its number, with which every GSTIN begins.
 */
import { Array, Option, Record } from "effect";

import type { Party } from "./Party.ts";
import * as Rate from "./Rate.ts";
import { type Levels, none } from "./Tax.ts";
import { CountryCode } from "./Text.ts";

export const india = CountryCode.make("IN");

/** The numbers of the states and territories in the tax, by their codes in an address. */
const numbers: Readonly<Record<string, string>> = {
  JK: "01",
  HP: "02",
  PB: "03",
  CH: "04",
  UT: "05",
  HR: "06",
  DL: "07",
  RJ: "08",
  UP: "09",
  BR: "10",
  SK: "11",
  AR: "12",
  NL: "13",
  MN: "14",
  MZ: "15",
  TR: "16",
  ML: "17",
  AS: "18",
  WB: "19",
  JH: "20",
  OR: "21",
  CT: "22",
  MP: "23",
  GJ: "24",
  DH: "26",
  MH: "27",
  KA: "29",
  GA: "30",
  LD: "31",
  KL: "32",
  TN: "33",
  PY: "34",
  AN: "35",
  TG: "36",
  AP: "37",
  LA: "38",
};

/** The number of a state, by its code in an address. */
export const numberOf = (state: string): Option.Option<string> => Record.get(numbers, state);

type Place = Pick<Party, "area" | "country">;

/**
 * The state in which something counts as supplied, by its code in an address and its number, which a tax invoice has to
 * name. There is none for a buyer abroad, and whoever is not registered for the tax writes no such invoice.
 */
export const supplyOf = (
  seller: Place & Pick<Party, "taxId">,
  buyer: Place,
): Option.Option<{ readonly state: string; readonly number: string }> => {
  if (seller.country !== india || seller.taxId === "" || (buyer.country ?? india) !== india) return Option.none();
  const state = buyer.area === "" ? seller.area : buyer.area;
  return Option.map(numberOf(state), (number) => ({ state, number }));
};

/** The territories without a parliament, whose half of the tax is called otherwise. */
const territories: ReadonlyArray<string> = ["AN", "CH", "DH", "LA", "LD"];

/** What each part is called in every language, as the law does. */
const named = (name: string, rate: Rate.Rate) => ({ name: { en: name }, rate });

/**
 * How the tax is divided between the state of the seller, who has none abroad, and that of the buyer. Whoever does not
 * say where they are is with the seller.
 */
export const dividedBetween = (seller: string | null, buyer: string, rate: Rate.Rate): Levels => {
  if (seller === null || (buyer !== "" && buyer !== seller)) return { tax1: named("IGST", rate), tax2: none };
  const half = Rate.Rate.make(Math.round(rate / 2));
  return {
    tax1: named("CGST", half),
    tax2: named(Array.contains(territories, seller) ? "UTGST" : "SGST", half),
  };
};
