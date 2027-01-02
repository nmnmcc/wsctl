/** Looking for records by what someone types, and by what they have filled in of a filter. */
import { type AnyColumn, and, EmptyFilter, or, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { Array, pipe, Record, String } from "effect";
import { IpNetwork } from "effect/net";

import type { CalendarDate } from "#domain/CalendarDate";
import { dialled } from "#domain/Phone";
import { sumsIn } from "#domain/Search";
import { toAscii } from "#domain/Text";
import { normalized } from "#domain/Unicode";

/** A pattern for `like` that finds a text anywhere, in which `%` and `_` mean themselves. */
export const containing = (text: string): string => `%${String.replace(/[\\%_]/g, "\\$&")(text)}%`;

/**
 * What texts are compared by: without capitals, without accents, without the
 * widths that letters have in East Asia, and with hiragana as katakana. It is a function of the
 * database, so that its indexes know it too.
 */
export const folded = (text: SQLWrapper | string) => sql`folded(${text})`;

/** What several texts say together. */
export const joined = (...columns: ReadonlyArray<SQLWrapper>) =>
  folded(
    sql.join(
      Array.map(columns, (column) => sql`coalesce(${column}, '')`),
      sql` || ' ' || `,
    ),
  );

/** A text of the operator in all its languages. */
export const inAnyLanguage = (translated: SQLWrapper): SQL =>
  folded(sql`jsonb_path_query_array(${translated}, '$.*')::text`);

type Columns<Name extends string> = Readonly<Record<Name, AnyColumn>>;

/** What each kind of record is found by. The table has an index of the same, in which the database finds parts of words. */
export const searchable = {
  /** All that an entry of the log says, without what its parts are called. */
  activity: ({ activity }: Columns<"activity">) =>
    folded(sql`jsonb_path_query_array(${activity}, 'strict $.** ? (@.type() == "string")')::text`),
  affiliate: ({ code }: Columns<"code">) => joined(code),
  /** Its texts stand together in one column, as readers of the help search in them as well. */
  article: ({ searchable: text }: Columns<"searchable">) => folded(text),
  bankEntry: ({ party, partyAccount, text }: Columns<"party" | "partyAccount" | "text">) =>
    joined(party, partyAccount, text),
  billable: ({ description }: Columns<"description">) => joined(description),
  contact: ({ email, name, phone }: Columns<"email" | "name" | "phone">) => joined(name, email, phone),
  customer: ({
    company,
    email,
    name,
    number,
    phone,
    reading,
    taxId,
  }: Columns<"company" | "email" | "name" | "number" | "phone" | "reading" | "taxId">) =>
    joined(name, reading, company, email, phone, taxId, sql`${number}::text`),
  /** The same people by where they live, together with their name, as somebody says both on the telephone. */
  resident: ({ address, company, name }: Columns<"address" | "company" | "name">) =>
    joined(
      name,
      company,
      sql`jsonb_path_query_array(${address}, '$.lines[*]')::text`,
      ...Array.map(["postcode", "locality", "district"], (part) => sql`${address} ->> ${sql.raw(`'${part}'`)}`),
    ),
  /** The provider writes it in a mail about the dispute. */
  dispute: ({ reference }: Columns<"reference">) => joined(reference),
  domain: ({ name }: Columns<"name">) => joined(name),
  expense: ({ description, reference, supplier }: Columns<"description" | "reference" | "supplier">) =>
    joined(supplier, description, reference),
  invoice: ({ number }: Columns<"number">) => joined(number),
  /** A mail that went out. */
  mail: ({ recipient, subject }: Columns<"recipient" | "subject">) => joined(subject, recipient),
  /** A mail that came in. */
  incoming: ({ recipient, sender, senderName, subject }: Columns<"recipient" | "sender" | "senderName" | "subject">) =>
    joined(subject, sender, senderName, recipient),
  mistake: ({ trace }: Columns<"trace">) => joined(trace),
  order: ({ number }: Columns<"number">) => joined(number),
  /** Whoever looks for a project knows what it is called. */
  project: ({ title }: Columns<"title">) => joined(title),
  payMethod: ({ label }: Columns<"label">) => joined(label),
  promotion: ({ code, notes }: Columns<"code" | "notes">) => joined(code, notes),
  bundle: ({ name, slug }: Columns<"name" | "slug">) => joined(sql`jsonb_path_query_array(${name}, '$.*')::text`, slug),
  trackingLink: ({ name, slug }: Columns<"name" | "slug">) => joined(name, slug),
  quote: ({ number, prospect, subject }: Columns<"number" | "prospect" | "subject">) =>
    joined(number, subject, sql`${prospect} ->> 'name'`, sql`${prospect} ->> 'email'`),
  server: ({ hostname, ip, name }: Columns<"hostname" | "ip" | "name">) => joined(name, hostname, ip),
  service: ({ domain, ip, username }: Columns<"domain" | "ip" | "username">) => joined(domain, username, ip),
  /** Customers write it to the support, as the program shows it. */
  license: ({ key }: Columns<"key">) => joined(key),
  staffNote: ({ text, title }: Columns<"text" | "title">) => joined(title, text),
  todo: ({ text, title }: Columns<"text" | "title">) => joined(title, text),
  ticket: ({ guestEmail, guestName, number, subject }: Columns<"guestEmail" | "guestName" | "number" | "subject">) =>
    joined(number, subject, guestName, guestEmail),
  /** A number that a ticket had before it became a part of another one. It still stands in the mails about it. */
  formerTicket: ({ number }: Columns<"number">) => joined(number),
  transaction: ({ reference }: Columns<"reference">) => joined(reference),
};

/** How umlauts and their like are written where a keyboard lacks them. What is folded has the first three without their dots. */
const spellings = [
  ["ä", "ae"],
  ["ö", "oe"],
  ["ü", "ue"],
  ["å", "aa"],
  ["æ", "ae"],
  ["ø", "oe"],
] as const;

/**
 * The other ways to write a word: Mueller is Müller, and Soeren is Søren. Whoever looks for one of them means either. Two
 * letters stand for one only before a consonant and in words that are not short, as Joe is no Jo.
 */
const otherwise = (word: string): ReadonlyArray<string> => {
  const lower: string = String.toLowerCase(word);
  const plain = Array.reduce(spellings, lower, (text, [letter, two]) => String.replaceAll(letter, two)(text));
  const short = (letters: ReadonlyArray<(typeof spellings)[number]>) =>
    Array.reduce(letters, lower, (text, [letter, two]) =>
      String.replace(new RegExp(`${two}(?=[b-df-hj-np-tv-z])`, "gu"), letter)(text),
    );
  // An `oe` may be either, and the last ones in the list are not the same letters once they are folded.
  return String.length(word) < 5 ? [plain] : [plain, short(spellings), short(Array.reverse(spellings))];
};

/** What each of the words is that someone looks for. Names of domains are stored in ASCII form. */
const wanted = (search: string) =>
  pipe(
    normalized("NFKC")(search),
    String.split(/\s+/),
    Array.filter(String.isNonEmpty),
    Array.map((word) => Array.dedupe([word, toAscii(word), ...otherwise(word)])),
  );

/**
 * Whether each word that someone looks for is in a text, or the number of the telephone that they dial. Nothing is said if
 * they look for nothing.
 */
export const matching = (search: string | undefined, text: SQL): SQL | undefined => {
  const has = (part: string) => sql`${text} like ${folded(containing(part))}`;
  return or(
    and(...Array.map(wanted(search ?? ""), (forms) => or(...Array.map(forms, has)))),
    // The index finds the digits. The calling code before them says whether it is that number, and not a longer one.
    ...Array.map(Record.toEntries(dialled(search ?? "")), ([digits, numbers]) =>
      and(has(digits), or(...Array.map(numbers, has))),
    ),
  );
};

/** What someone looks for, as one text. */
const whole = (search: string) => folded(String.trim(normalized("NFKC")(search)));

/** Whether a text is all of what someone looks for. */
export const being = (search: string, text: SQL): SQL => sql`${text} = ${whole(search)}`;

/**
 * How well a text fits: the same, the same at its beginning, at the beginning of a word, or only somewhere. Of people every
 * word is a beginning, as they are called by any of their names.
 */
export const closeness = (search: string, text: SQL, isOfPeople = false): SQL => {
  const sought = whole(search);
  return sql`case
    when ${text} = ${sought} then 0
    when starts_with(${text}, ${sought}) then 1
    when position(' ' || ${sought} in ${text}) > 0 then ${sql.raw(isOfPeople ? "1" : "2")}
    else 3 end`;
};

/** Whether one of some amounts, in a currency with so many decimals, is what somebody has typed. */
export const comingTo = (search: string, amounts: ReadonlyArray<SQLWrapper>, decimals: SQLWrapper): SQL | undefined => {
  const sums = Array.map(sumsIn(search), (sum) => sql`(${sum.decimals}::int, ${sum.amount}::bigint)`);
  return Array.isReadonlyArrayNonEmpty(sums)
    ? or(...Array.map(amounts, (amount) => sql`(${decimals}, ${amount}) in (${sql.join(sums, sql`, `)})`))
    : undefined;
};

/** Whether an address is in a network. */
export const isFrom = (ip: SQLWrapper, network: IpNetwork.IpNetwork): SQL =>
  sql`${ip} <<= ${IpNetwork.format(network)}::inet`;

/**
 * Whether a moment is on one of some days, on the clocks of a zone. Without a
 * first or a last one there is no end on that side. Written so that an index
 * on the column is of use.
 */
export const within = (
  moment: SQLWrapper,
  { from, until, zone }: { readonly from?: CalendarDate; readonly until?: CalendarDate; readonly zone: string },
): SQL =>
  sql`(${moment} >= ${from ?? "-infinity"}::date::timestamp at time zone ${zone}
    and ${moment} < (${until ?? "infinity"}::date + 1)::timestamp at time zone ${zone})`;

/** Whether something names one of some records. */
export const naming = (names: SQLWrapper, ids: ReadonlyArray<string>): SQL =>
  sql`${names} ?| ${sql.param([...ids])}::text[]`;

/** A part of a filter, which lets everything through if it was left out. */
export const given = <A>(part: A | undefined) => (part === undefined ? EmptyFilter : part);

/** What comes after an entry of a list that begins with the newest. */
export const after = <Id>(before: Id | undefined) => given(before === undefined ? undefined : { lt: before });

/** The same in a log, where the ID of an entry tells its age, whichever log it is from. */
export const since = <Id>(ids: { readonly make: (id: string) => Id }, before: string | undefined) =>
  after(before === undefined ? undefined : ids.make(before));
