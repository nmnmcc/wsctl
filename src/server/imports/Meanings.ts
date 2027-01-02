/**
 * What people and programs write in ways of their own, as far as it can mean one thing only: a word with other capitals,
 * spaces or hyphens, a few words that say the same, and countries and languages by their names. Nothing else is guessed.
 * The plan of an import has the first say, and says the rest.
 */
import { Array, Match, Option, pipe, Record, Result, String } from "effect";

import { choiceIn, columnsOf, type ImportColumn, type ImportFile } from "#domain/Imports";
import { endonymOf, type Language, OwnLanguage } from "#domain/Language";

import { countries } from "../Places.ts";

/** What of a text says what it means. */
const bare = (text: string): string => pipe(text, String.toLowerCase, String.replaceAll(/[^\p{L}\p{M}\p{N}]/gu, ""));

/** Other words for some that a column knows. */
const alsoWords: Readonly<Record<string, ReadonlyArray<string>>> = {
  free: ["Free account"],
  onetime: ["Once"],
  semiannually: ["Semiannual", "Half-yearly"],
  annually: ["Annual", "Yearly"],
  biennially: ["Biennial"],
  triennially: ["Triennial"],
  cancelled: ["Canceled"],
  customer: ["Client"],
  "pt-BR": ["Portuguese (BR)"],
};

/**
 * Other names for some columns, which mean the same in every file that has the column. Those of the programs that keep the
 * records of hosts are taken from what these say publicly of their interfaces.
 */
const alsoColumns: Readonly<Partial<Record<ImportColumn, ReadonlyArray<string>>>> = {
  customer: ["Client ID", "Customer ID", "User ID", "Client"],
  email: ["E-mail address"],
  company: ["Company name", "Organization"],
  address1: ["Address", "Address line 1", "Street", "Street address"],
  address2: ["Address line 2"],
  address3: ["Address line 3"],
  city: ["Town"],
  area: ["Province", "Region", "State", "State/Region", "State/Province"],
  postcode: ["Postal code", "ZIP", "ZIP code"],
  country: ["Country code"],
  phone: ["Phone number", "Telephone", "Telephone number"],
  taxId: ["VAT number", "VAT ID", "Tax number"],
  currency: ["Currency code"],
  gateway: ["Payment method", "Payment gateway"],
  cycle: ["Billing cycle"],
  firstAmount: ["First payment amount"],
  paidUntil: ["Next due date"],
  endedOn: ["Termination date"],
  notes: ["Admin notes"],
};

/** The same for names that mean something else in each file, such as a date. */
const alsoIn: Readonly<Partial<Record<ImportFile, Readonly<Partial<Record<ImportColumn, ReadonlyArray<string>>>>>>> = {
  products: { id: ["Product ID"], productGroup: ["Group", "Group name"], stock: ["Quantity available"] },
  options: { id: ["Option ID"] },
  fields: { id: ["Field ID"], name: ["Field name"], kind: ["Field type"], choices: ["Select options"] },
  extensions: { name: ["Extension", "TLD"] },
  customers: {
    id: ["Client ID", "Customer ID", "User ID"],
    name: ["Full name", "Client name", "Customer name"],
    group: ["Client group", "Customer group"],
    registeredOn: [
      "Creation date",
      "Date created",
      "Created",
      "Created at",
      "Created on",
      "Registration date",
      "Signup date",
    ],
    verified: ["Email verified"],
    credit: ["Credit balance"],
    gateway: ["Default gateway"],
  },
  contacts: { id: ["Contact ID"], name: ["Full name", "Contact name"] },
  taxes: { id: ["Tax ID"], name: ["Tax name"], taxRate: ["Rate"], area: ["State"] },
  categories: { id: ["Category ID"], within: ["Parent", "Parent ID"] },
  articles: { id: ["Article ID"], category: ["Category ID"], body: ["Article", "Content"], useful: ["Useful votes"] },
  downloads: { id: ["Download ID"], category: ["Category ID"], file: ["File name", "Location"] },
  affiliates: { id: ["Affiliate ID"], joinedOn: ["Date", "Signup date"], earned: ["Balance"] },
  quotes: {
    id: ["Quote ID"],
    number: ["Quote number"],
    guestName: ["Full name"],
    sentOn: ["Date sent"],
    validUntil: ["Expiry date", "Valid until"],
  },
  items: { quote: ["Quote ID"], price: ["Unit price"], quantity: ["Qty"] },
  attachments: { id: ["Attachment ID"], reply: ["Message ID", "Reply ID"], file: ["File name"] },
  methods: { id: ["Pay method ID"], gateway: ["Gateway", "Gateway name"], token: ["Gateway token", "Remote token"] },
  mandates: {
    id: ["Mandate ID"],
    reference: ["Mandate reference"],
    holder: ["Account holder"],
    number: ["Account number", "IBAN"],
    signedOn: ["Date of signature", "Signature date"],
    lastUsedOn: ["Last used"],
  },
  services: {
    id: ["Service ID"],
    product: ["Package", "Package name", "Product name", "Product/Service"],
    quantity: ["Qty"],
    domain: ["Domain name"],
    server: ["Server name"],
    ip: ["Dedicated IP", "IP address"],
    registeredOn: ["Creation date", "Date created", "Reg date", "Registration date", "Start date"],
    suspendedFor: ["Suspend reason", "Suspension reason"],
    subscription: ["Subscription ID"],
  },
  domains: {
    id: ["Domain ID"],
    name: ["Domain", "Domain name"],
    years: ["Reg period", "Registration period"],
    registeredOn: ["Creation date", "Date created", "Reg date", "Registration date"],
    expiresOn: ["Expiry date", "Expiration date"],
    nameservers: ["Name servers"],
  },
  invoices: {
    id: ["Invoice ID"],
    number: ["Invoice number", "Invoice num", "Invoice no."],
    issuedOn: ["Creation date", "Date", "Date created", "Invoice date", "Issue date"],
    dueOn: ["Due date"],
    paidOn: ["Date paid", "Payment date"],
    tax1Name: ["Tax name"],
    tax1Rate: ["Tax rate"],
    tax1: ["Tax", "Tax amount"],
    tax2Rate: ["Tax rate 2"],
  },
  lines: { invoice: ["Invoice ID"], service: ["Service ID"], domain: ["Domain ID"] },
  payments: {
    id: ["Payment ID"],
    invoice: ["Invoice ID"],
    reference: ["Transaction ID", "Trans ID", "Transaction number"],
    paidOn: ["Date", "Date paid", "Payment date"],
    amount: ["Amount in", "Amount paid"],
    refund: ["Amount out", "Amount refunded", "Refunded", "Refund amount"],
    fee: ["Fees", "Transaction fee"],
    refundOf: ["Refund ID"],
  },
  tickets: { id: ["Ticket ID"], number: ["Ticket number"], service: ["Service ID"] },
  messages: { id: ["Message ID", "Reply ID"], ticket: ["Ticket ID"], writtenAt: ["Date"] },
};

/** A name is one field here, and two in many programs. */
const halves = ["First name", "Last name"] as const;

/** What each name means. One that is told of two things means neither. */
const byName = <Meant extends string>(
  named: ReadonlyArray<readonly [name: string, meaning: Meant]>,
): ReadonlyMap<string, Meant> =>
  new Map(
    pipe(
      Array.groupBy(named, ([name]) => bare(name)),
      Record.toEntries,
      Array.filterMap(([name, all]) => {
        const [meaning, ...others] = Array.dedupe(Array.map(all, ([, each]) => each));
        return meaning === undefined || Array.isReadonlyArrayNonEmpty(others)
          ? Result.failVoid
          : Result.succeed([name, meaning] as const);
      }),
    ),
  );

const inEnglish = Array.map(
  ["dialect", "standard"] as const,
  (languageDisplay) => new Intl.DisplayNames("en", { type: "language", languageDisplay }),
);

const namesOf = (word: string): ReadonlyArray<string> => [
  word,
  ...Option.getOrElse(Record.get(alsoWords, word), () => []),
];

const languageNames = (language: Language): ReadonlyArray<string> => [
  ...namesOf(language),
  endonymOf(language),
  ...Array.flatMap(inEnglish, (names) => Array.fromNullishOr(names.of(language))),
];

/** What each of some words means, which goes by several names. */
const meant = <Word extends string>(words: ReadonlyArray<Word>, named: (word: Word) => ReadonlyArray<string>) =>
  byName(Array.flatMap(words, (word) => Array.map(named(word), (name) => [name, word] as const)));

/** Countries by their codes, and by their names in every language that comes with wsctl. */
const countryNames = (): ReadonlyMap<string, string> =>
  byName([
    ...Array.map(countries, (code) => [code, code] as const),
    ...Array.flatMap(OwnLanguage.literals, (language) => {
      const names = new Intl.DisplayNames(language, { type: "region" });
      return Array.map(countries, (code) => [names.of(code) ?? code, code] as const);
    }),
  ]);

type Meaning = (text: string) => Option.Option<string>;

/** What a text means in the columns of a file that have one of a few words, a country, or one of some languages. */
export const meaningsIn = (file: ImportFile, languages: ReadonlyArray<Language>): Readonly<Record<string, Meaning>> =>
  Record.fromEntries(
    Array.flatMap(columnsOf(file), (column) => {
      const known = Option.flatMap(
        choiceIn(file, column),
        Match.valueTags({
          Words: ({ words }) => Option.some(meant(words, namesOf)),
          Country: () => Option.some(countryNames()),
          Language: () => Option.some(meant(languages, languageNames)),
          // What is here by a name of its own is only looked for by that.
          Named: () => Option.none(),
        }),
      );
      return Array.map(Option.toArray(known), (names) => {
        const meaning: Meaning = (text) => Option.fromNullishOr(names.get(bare(text)));
        return [column, meaning] as const;
      });
    }),
  );

/** A column of a file by what the file calls it. */
interface Headed {
  readonly heading: string;
}

/**
 * What the headings of a file mean of which nobody knows the column yet, for the columns that no heading has. Where two
 * could be the same column, neither is. Only the halves of a name are one column together, in their order.
 */
export const columnsBehind = <A extends Headed>(
  file: ImportFile,
  headed: ReadonlyArray<A>,
  missing: ReadonlyArray<ImportColumn>,
): ReadonlyArray<A & { readonly column: ImportColumn }> => {
  const behind = byName(
    Array.flatMap(missing, (column) =>
      Array.map([...(alsoColumns[column] ?? []), ...(alsoIn[file]?.[column] ?? [])], (name) => [name, column] as const),
    ),
  );
  const found = Array.flatMap(headed, (one) =>
    Array.map(Array.fromNullishOr(behind.get(bare(one.heading))), (column) => ({ ...one, column })),
  );
  const single = Array.filter(found, ({ column }) => Array.countBy(found, (other) => other.column === column) === 1);
  if (!Array.contains(missing, "name") || Array.some(single, ({ column }) => column === "name")) return single;
  const parts = Array.map(halves, (half) => Array.filter(headed, ({ heading }) => bare(heading) === bare(half)));
  return Array.every(parts, ({ length }) => length === 1)
    ? [...single, ...Array.map(Array.flatten(parts), (one) => ({ ...one, column: "name" as const }))]
    : single;
};
