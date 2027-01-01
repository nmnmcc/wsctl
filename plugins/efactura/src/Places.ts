/**
 * The counties of Romania and the sectors of Bucharest, which RO e-Factura wants by their codes. An address in wsctl has them
 * as somebody has written them, or not at all: then the postcode knows them.
 */
import type { Domain } from "@nmnmcc/wsctl/plugin";
import { Array, Option, pipe, Predicate, Record, String } from "effect";

/** Each county with its name, without the marks of its letters, and the digits with which the postcodes there begin. */
const counties: Readonly<Record<string, { readonly name: string; readonly postcodes: ReadonlyArray<string> }>> = {
  AB: { name: "ALBA", postcodes: ["51"] },
  AG: { name: "ARGES", postcodes: ["11"] },
  AR: { name: "ARAD", postcodes: ["31"] },
  B: { name: "BUCURESTI", postcodes: ["01", "02", "03", "04", "05", "06"] },
  BC: { name: "BACAU", postcodes: ["60"] },
  BH: { name: "BIHOR", postcodes: ["41"] },
  BN: { name: "BISTRITANASAUD", postcodes: ["42"] },
  BR: { name: "BRAILA", postcodes: ["81"] },
  BT: { name: "BOTOSANI", postcodes: ["71"] },
  BV: { name: "BRASOV", postcodes: ["50"] },
  BZ: { name: "BUZAU", postcodes: ["12"] },
  CJ: { name: "CLUJ", postcodes: ["40"] },
  CL: { name: "CALARASI", postcodes: ["91"] },
  CS: { name: "CARASSEVERIN", postcodes: ["32"] },
  CT: { name: "CONSTANTA", postcodes: ["90"] },
  CV: { name: "COVASNA", postcodes: ["52"] },
  DB: { name: "DAMBOVITA", postcodes: ["13"] },
  DJ: { name: "DOLJ", postcodes: ["20"] },
  GJ: { name: "GORJ", postcodes: ["21"] },
  GL: { name: "GALATI", postcodes: ["80"] },
  GR: { name: "GIURGIU", postcodes: ["08"] },
  HD: { name: "HUNEDOARA", postcodes: ["33"] },
  HR: { name: "HARGHITA", postcodes: ["53"] },
  IF: { name: "ILFOV", postcodes: ["07"] },
  IL: { name: "IALOMITA", postcodes: ["92"] },
  IS: { name: "IASI", postcodes: ["70"] },
  MH: { name: "MEHEDINTI", postcodes: ["22"] },
  MM: { name: "MARAMURES", postcodes: ["43"] },
  MS: { name: "MURES", postcodes: ["54"] },
  NT: { name: "NEAMT", postcodes: ["61"] },
  OT: { name: "OLT", postcodes: ["23"] },
  PH: { name: "PRAHOVA", postcodes: ["10"] },
  SB: { name: "SIBIU", postcodes: ["55"] },
  SJ: { name: "SALAJ", postcodes: ["45"] },
  SM: { name: "SATUMARE", postcodes: ["44"] },
  SV: { name: "SUCEAVA", postcodes: ["72"] },
  TL: { name: "TULCEA", postcodes: ["82"] },
  TM: { name: "TIMIS", postcodes: ["30"] },
  TR: { name: "TELEORMAN", postcodes: ["14"] },
  VL: { name: "VALCEA", postcodes: ["24"] },
  VN: { name: "VRANCEA", postcodes: ["62"] },
  VS: { name: "VASLUI", postcodes: ["73"] },
};

export const codes = Record.keys(counties);

/** The capital, by its name here and elsewhere, and with whatever stands after it, such as a sector. */
const capital = /^BU(?:CURESTI|CHAREST|CAREST|KAREST).*$/u;

/** The letters of a name alone, in capitals, without what stands before or after a county. */
const lettersOf = (name: string): string =>
  pipe(
    name,
    String.toUpperCase,
    String.replace(/[ĂÂ]/gu, "A"),
    String.replace(/Î/gu, "I"),
    String.replace(/[ȘŞ]/gu, "S"),
    String.replace(/[ȚŢ]/gu, "T"),
    String.replace(/[^A-Z]/gu, ""),
    String.replace(/^(?:JUDETUL|JUDET|JUD|MUNICIPIUL)|COUNTY$/gu, ""),
    String.replace(capital, "BUCURESTI"),
  );

type Whole = Pick<Domain.Address, "area" | "district" | "lines" | "locality" | "postcode">;

/** A postcode has six digits. The first two are those of the county, and in Bucharest the second is the sector. */
const digitsOf = (postcode: string): string =>
  pipe(postcode, String.replace(/\D/gu, ""), (digits) => (digits.length === 6 ? digits : ""));

/** The code of the county of an address, without the "RO-" that stands before it in the file. */
export const countyOf = ({ area, locality, postcode }: Whole): Option.Option<string> => {
  const code = pipe(area, String.toUpperCase, String.trim, String.replace(/^RO-/u, ""));
  const first = String.slice(0, 2)(digitsOf(postcode));
  return pipe(
    [
      Record.findFirst(counties, (_, name) => name === code),
      Record.findFirst(counties, ({ name }) => name === lettersOf(area)),
      Record.findFirst(counties, ({ postcodes }) => Array.contains(postcodes, first)),
      Record.findFirst(counties, ({ name }, own) => own === "B" && name === lettersOf(locality)),
    ],
    Option.firstSomeOf,
    Option.map(([found]) => found),
  );
};

const sector = /\bSECT(?:OR(?:UL)?)?[\s.:-]*([1-6])\b/iu;

/** The sector of an address in Bucharest, from one to six. */
export const sectorOf = ({ area, district, lines, locality, postcode }: Whole): Option.Option<string> =>
  pipe(
    Array.findFirst(
      Array.map([district, locality, area, ...lines], (text) => sector.exec(text)?.[1]),
      Predicate.isNotUndefined,
    ),
    Option.orElse(() => Option.fromNullishOr(/^0([1-6])/u.exec(digitsOf(postcode))?.[1])),
  );
