/**
 * The names of time zones that have another one today. Browsers and Node.js tell many of them by the name that they had
 * once, and take both.
 */
import { DateTime, Option, Record } from "effect";

const names: Readonly<Record.ReadonlyRecord<string, string>> = {
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Coral_Harbour": "America/Atikokan",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

/**
 * What a time zone is called today.
 *
 * **Example** (A city by its own name)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { calledToday } from "#domain/Zones";
 *
 * deepStrictEqual(calledToday("Europe/Kiev"), "Europe/Kyiv");
 * deepStrictEqual(calledToday("Asia/Tokyo"), "Asia/Tokyo");
 * ```
 */
export const calledToday = (zone: string): string => Option.getOrElse(Record.get(names, zone), () => zone);

const utc = DateTime.zoneMakeNamedUnsafe("UTC");

/**
 * The clocks of a time zone by its name, or null where they are not known. A zone can be newer than the browser of
 * somebody, and that is no reason to show them nothing.
 */
export const clocksOf = (zone: string): DateTime.TimeZone | null => Option.getOrNull(DateTime.zoneMakeNamed(zone));

/** The clocks by which something is told that has some of its own only where these are known. */
export const orUtc = (clocks: DateTime.TimeZone | null): DateTime.TimeZone => clocks ?? utc;
