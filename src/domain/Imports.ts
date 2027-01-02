/**
 * Taking over what another system knows: what is on sale there and what it costs, customers with the passwords that they
 * have, what they buy, their invoices and payments, and their tickets.
 *
 * Every record comes as a line of a table, and every table is a CSV file: `customers.csv`, `contacts.csv` and so on.
 * Records name each other by the IDs that they have in the other system. wsctl keeps for each what became of it, so
 * that nothing comes twice when an import is done again. An import only adds: what is here already stays as it is.
 */
import {
  Array,
  DateTime,
  Option,
  pipe,
  Predicate,
  Record,
  Result,
  Schema,
  SchemaAST,
  SchemaTransformation,
  String,
  Struct,
} from "effect";

import { AffiliateCode } from "./Affiliates.ts";
import { CalendarDate, dayForm, ofInstant } from "./CalendarDate.ts";
import { Cycle } from "./Cycle.ts";
import { AccountHolder, DebitableAccount, MandateReference } from "./Debits.ts";
import { Rule } from "./Errors.ts";
import { FormerAddress, isComplete } from "./FormerAddresses.ts";
import { AdminId, CustomerId, FormerAddressId, ImportId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Money } from "./Money.ts";
import { NextNumber } from "./Numbering.ts";
import { inParts } from "./Page.ts";
import { PaidCycle } from "./Prices.ts";
import { expects, like, ofIssue, Problem } from "./Problem.ts";
import { PromotionCode } from "./Promotions.ts";
import * as Rate from "./Rate.ts";
import { GroupTerms, Terms } from "./Terms.ts";
import {
  Body,
  CountryCode,
  CurrencyCode,
  Email,
  Extension,
  HostName,
  Line,
  Notes,
  OptionalCode,
  OptionalLine,
  Reading,
  WebAddress,
} from "./Text.ts";
import { usually } from "./Usual.ts";
import {
  AccountMailKind,
  ContactPermission,
  CustomerStatus,
  DomainExtra,
  DomainStatus,
  ExtensionLabel,
  InvoiceStatus,
  NamedSet,
  OptionKind,
  PayType,
  QuoteStage,
  Readers,
  Priority,
  ProductKind,
  ProductStatus,
  Quantities,
  ReplyAuthor,
  ServiceStatus,
  TicketMeaning,
} from "./Vocabulary.ts";

/** The order of the parts of a day in the files. What separates them does not matter. */
export const DayOrder = Schema.Literals(["ymd", "dmy", "mdy"]);
export type DayOrder = typeof DayOrder.Type;

/** What separates the decimals of an amount in the files. */
export const DecimalMark = Schema.Literals([".", ","]);
export type DecimalMark = typeof DecimalMark.Type;

/** How the files write what can be written in several ways. */
export interface Writing {
  readonly days: DayOrder;
  readonly decimal: DecimalMark;
  /** Where the clock was that the times are of. */
  readonly zone: DateTime.TimeZone;
}

const unknown: Problem = { _tag: "Unknown" };

/** The last day of a year, as it can be written in each order. The first is the usual one. */
export const dayExamples: Readonly<Record<DayOrder, readonly [string, ...ReadonlyArray<string>]>> = {
  ymd: ["2026-12-31"],
  dmy: ["31.12.2026", "31/12/2026"],
  mdy: ["12/31/2026"],
};

/** An amount, as each mark writes its decimals. */
export const decimalExamples: Readonly<Record<DecimalMark, string>> = { ".": "1234.50", ",": "1234,50" };

/** What a record is called in the system that it comes from. */
const SourceId = Schema.String.pipe(Schema.decode(SchemaTransformation.trim())).check(
  Schema.isPattern(/^\P{Cc}{1,200}$/u, { expected: "an ID of at most 200 characters", problem: { _tag: "Unknown" } }),
);

/** A part that a record can do without. An empty field is the same as none. */
const maybe = Schema.optionalKey;

/** A text that is read in another form than it is written in. What cannot be read stays, and the schema behind it says so. */
const reading = (decode: (text: string) => string) =>
  Schema.String.pipe(Schema.decode(SchemaTransformation.transform<string, string>({ decode, encode: (text) => text })));

const answers: Readonly<Record<string, boolean>> = {
  yes: true,
  no: false,
  true: true,
  false: false,
  on: true,
  off: false,
  1: true,
  0: false,
};

/** Yes or no, in one of the ways in which programs say it. */
export const Answer = reading((text) => String.toLowerCase(String.trim(text)))
  .check(Schema.makeFilter((text) => Record.has(answers, text), { expected: "yes or no", problem: unknown }))
  .pipe(
    Schema.decodeTo(
      Schema.Boolean,
      SchemaTransformation.transform({ decode: (text) => answers[text] === true, encode: (is) => (is ? "yes" : "no") }),
    ),
  );

/** Several texts in one field, with something between them that none of them has. */
const partedBy =
  (between: RegExp, written: string) =>
  <All extends ReadonlyArray<unknown>>(parts: Schema.Codec<All, ReadonlyArray<string>>) =>
    Schema.String.pipe(
      Schema.decodeTo(
        parts,
        SchemaTransformation.transform<ReadonlyArray<string>, string>({
          decode: (text) => Array.filter(Array.map(String.split(text, between), String.trim), String.isNonEmpty),
          encode: (all) => Array.join(all, written),
        }),
      ),
    );

/** Several words in one field, with a space, a comma or a semicolon between them. */
const inOneField = partedBy(/[\s,;]+/, " ");

/** Several texts in one field that can have spaces, with a comma or a semicolon between them. */
const listed = partedBy(/[,;\n]/, ", ");

/** The names that something has at a payment provider. Other systems separate them in ways of their own. */
const providerNames = partedBy(/[\s,;|/]+/, " ")(Schema.NonEmptyArray(Schema.String.check(Schema.isMaxLength(200))));

/** A whole number from one to another. */
const whole = (minimum: number, maximum: number) =>
  Schema.String.check(Schema.isPattern(/^\s*-?\d{1,15}(?:\.0+)?\s*$/, like("25"))).pipe(
    Schema.decodeTo(
      Schema.Int.check(Schema.isBetween({ minimum, maximum })),
      SchemaTransformation.transform({ decode: Number, encode: (count) => `${count}` }),
    ),
  );

const two = String.padStart(2, "0");

const orders: Readonly<Record<DayOrder, (parts: readonly [string, string, string]) => ReadonlyArray<string>>> = {
  ymd: ([year, month, day]) => [year, month, day],
  dmy: ([day, month, year]) => [year, month, day],
  mdy: ([month, day, year]) => [year, month, day],
};

const ordered = /^(\d{1,4})\D(\d{1,2})\D(\d{1,4})\D*$/;

/** A day as wsctl writes it, if that is what a text means. */
const isoDay = (text: string, days: DayOrder): string => {
  const [, first = "", second = "", third = ""] = ordered.exec(String.trim(text)) ?? [];
  // A day that begins with its year means the same everywhere.
  const [year = "", month = "", day = ""] = orders[first.length === 4 ? "ymd" : days]([first, second, third]);
  return year.length === 4 ? `${year}-${two(month)}-${two(day)}` : text;
};

const clock = /^(\S+)[\sT]+(\d{1,2}:\d{2}(?::\d{2})?)$/;
/** A moment that says by itself how far its clock is from UTC means the same everywhere. */
const withOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** A time of the day with its seconds, such as `09:00:00`. */
const wholeTime = (time: string): string => {
  const [hour, ...rest] = String.split(time, ":");
  return Array.join(Array.take([two(hour), ...rest, "00"], 3), ":");
};

/** Nothing is guessed: what is not written as the plan says is no moment, as another reading would be a wrong one. */
const momentOf = (text: string, { days, zone }: Writing): Option.Option<DateTime.Utc> => {
  const found = String.trim(text);
  if (withOffset.test(found)) return DateTime.make(found);
  const [, day = found, time = "00:00"] = clock.exec(found) ?? [];
  const date = isoDay(day, days);
  return Schema.is(CalendarDate)(date)
    ? pipe(
        DateTime.makeZoned(`${date}T${wholeTime(time)}`, { timeZone: zone, adjustForTimeZone: true }),
        Option.map(DateTime.toUtc),
      )
    : Option.none();
};

/**
 * The day of a text that has one. Whether a time stands behind it changes nothing about that, unless the time says that it
 * is of another clock: then it is the day on the clock there.
 */
const dayOf = (text: string, writing: Writing): string => {
  const found = String.trim(text);
  const [, written] = clock.exec(found) ?? [];
  const day = isoDay(written ?? found, writing.days);
  if (written === undefined && !withOffset.test(found)) return day;
  return Option.match(momentOf(text, writing), {
    // Without such a day there is no such time, and otherwise it is the time that is wrong.
    onNone: () => (Schema.is(CalendarDate)(day) ? text : day),
    onSome: (moment) => ofInstant(DateTime.setZone(moment, writing.zone)),
  });
};

/** Whether a text is written as a day is in the files, and that day is one that there is. */
const daysIn = (writing: Writing, example: string) =>
  [
    Schema.makeFilter((text: string) => dayForm.test(dayOf(text, writing)), like(example)).abort(),
    Schema.makeFilter((text: string) => Schema.is(CalendarDate)(dayOf(text, writing)), expects("no_such_day")).abort(),
  ] as const;

const noDay = /^(?:0000\D00\D00|00\D00\D0000)(?:[\sT]+00:00(?::00)?)?$/;

/** Whether nothing stands in a field. Some databases write a day that is none in zeros. */
export const isEmpty = (cell: string): boolean => String.isEmpty(cell) || noDay.test(String.trim(cell));

/**
 * What can separate thousands beside either mark for decimals. Groups have three digits, and in India two before the last
 * one. So `4.99` is no number where a comma stands before the decimals, and never `499`.
 */
const numbers: Readonly<Record<DecimalMark, RegExp>> = {
  ",": /^-?(?:\d+|\d{1,3}(?:[\s.'’]\d{2,3})*[\s.'’]\d{3})(?:,\d+)?$/,
  ".": /^-?(?:\d+|\d{1,3}(?:[\s,'’]\d{2,3})*[\s,'’]\d{3})(?:\.\d+)?$/,
};

/** A number without what separates its thousands, with a point before its decimals, and without zeros behind them. */
const plain = (text: string, decimal: DecimalMark): Option.Option<string> => {
  const found = String.trim(text);
  if (!numbers[decimal].test(found)) return Option.none();
  return Option.some(
    pipe(
      decimal === ","
        ? pipe(found, String.replaceAll(/[\s.'’]/g, ""), String.replace(",", "."))
        : String.replaceAll(/[\s,'’]/g, "")(found),
      String.replace(/\.0*$|(\.\d*[1-9])0+$/, "$1"),
    ),
  );
};

/** An amount in the currency of its customer, which is known once all records are read. */
const Decimal = Schema.String.check(Schema.isPattern(/^-?\d{1,15}(?:\.\d{1,8})?$/, like(decimalExamples["."])));

const address = {
  address1: maybe(Line),
  address2: maybe(Line),
  address3: maybe(Line),
  district: maybe(OptionalLine),
  city: maybe(OptionalLine),
  /** The state, province or the like, by its code or its name. */
  area: maybe(OptionalLine),
  postcode: maybe(OptionalCode),
  country: maybe(CountryCode),
};

/** What is filled in for a custom field. */
export const FieldKind = Schema.Literals(["line", "lines", "link", "password", "choice", "tick", "country"]);
export type FieldKind = typeof FieldKind.Type;

/** How many there are of something that is counted. */
export const HowMany = whole(0, 1_000_000);

/** The columns of each file, with what may stand in them. */
export const columnsFor = (writing: Writing) => {
  const Day = Schema.String.check(...daysIn(writing, dayExamples[writing.days][0])).pipe(
    Schema.decodeTo(
      CalendarDate,
      SchemaTransformation.transform<string, string>({
        decode: (text) => dayOf(text, writing),
        encode: (text) => text,
      }),
    ),
  );
  const Figure = Schema.String.check(
    Schema.makeFilter((text) => Option.isSome(plain(text, writing.decimal)), like(decimalExamples[writing.decimal])),
  );
  const Sum = Figure.pipe(
    Schema.decodeTo(
      Decimal,
      SchemaTransformation.transform<string, string>({
        decode: (text) => Option.getOrElse(plain(text, writing.decimal), () => text),
        encode: (amount) => amount,
      }),
    ),
  );
  const Percent = Figure.pipe(
    Schema.decodeTo(
      Rate.Share,
      SchemaTransformation.transform({
        decode: (text) =>
          pipe(
            plain(text, writing.decimal),
            Option.flatMap(Rate.parse),
            // No rate is so high, so that the schema behind it refuses it.
            Option.getOrElse(() => Infinity),
          ),
        encode: (rate) => `${rate}`,
      }),
    ),
  );
  const momentExample = `${dayExamples[writing.days][0]} 13:45`;
  const Moment = Schema.String.check(
    ...daysIn(writing, momentExample),
    Schema.makeFilter((text) => Option.isSome(momentOf(text, writing)), like(momentExample)),
  ).pipe(
    Schema.decodeTo(
      Schema.DateTimeUtc,
      SchemaTransformation.transform({
        decode: (text) => Option.getOrElse(momentOf(text, writing), () => DateTime.makeUnsafe(0)),
        encode: DateTime.formatIso,
      }),
    ),
  );
  /** Whom the prices of an extension are for: everyone who pays in the currency, or a group of them. */
  const payer = {
    extension: Extension,
    /** Without one, it is the currency in which the operator thinks. */
    currency: maybe(CurrencyCode),
    /** The name of a group of customers. */
    group: maybe(Line),
  };
  return {
    currencies: Schema.Struct({
      code: CurrencyCode,
      /** What one unit of the currency in which the operator thought there is worth in it. */
      rate: Sum,
    }),
    groups: Schema.Struct({
      /** By which customers and prices name it. */
      name: Line,
      /** What it takes off everything. */
      discount: maybe(Percent),
      ...Record.map(GroupTerms.fields, () => maybe(Answer)),
    }),
    departments: Schema.Struct({
      /** By which tickets and fields name it. */
      name: Line,
      /** Whether customers can choose it for a new ticket. Without a word they cannot before staff have looked at it. */
      offered: maybe(Answer),
    }),
    statuses: Schema.Struct({
      /** By which tickets name it. */
      name: Line,
      /** What it says of a ticket. Without a word, somebody has to answer it. */
      meaning: maybe(TicketMeaning),
    }),
    /** Of two that are for the same, only one can be here. */
    taxes: Schema.Struct({
      id: SourceId,
      name: Line,
      taxRate: Percent,
      /** Where customers pay it. Without a country everyone does, and without an area the whole country. */
      country: maybe(CountryCode),
      area: maybe(Line),
      /** Whether it is charged beside another tax of the same place. */
      second: maybe(Answer),
    }),
    products: Schema.Struct({
      id: SourceId,
      /** Where it stands in the store: the name of a group of products here, or of a new one. What has none is an add-on. */
      productGroup: maybe(Line),
      /** The products that an add-on can be had with. */
      parents: maybe(inOneField(Schema.Array(SourceId))),
      name: Line,
      description: maybe(Notes),
      kind: maybe(ProductKind),
      /** Without one it is a draft, which nobody can order before staff have looked at it. */
      status: maybe(ProductStatus),
      /** Without a word, as its prices say. */
      paid: maybe(PayType),
      /** What sets it up, if staff do not: the name of a panel here, and of the package that it is there. */
      panel: maybe(Line),
      package: maybe(Line),
      quantities: maybe(Quantities),
      needsDomain: maybe(Answer),
      taxed: maybe(Answer),
      /** How many are left, if there is a limit. */
      stock: maybe(whole(0, 1_000_000_000)),
    }),
    options: Schema.Struct({
      id: SourceId,
      products: inOneField(Schema.NonEmptyArray(SourceId)),
      /** What staff call the options that some products share. Those of the same products and the same name stand together. */
      optionGroup: maybe(Line),
      name: Line,
      /** The name under which the panel is told of the choice. */
      key: maybe(OptionalLine),
      kind: OptionKind,
      /** How many there can be, if it is a quantity. */
      minimum: maybe(HowMany),
      maximum: maybe(HowMany),
      hidden: maybe(Answer),
    }),
    values: Schema.Struct({
      option: SourceId,
      /** By which prices and choices name it, if they do not do that by its name. */
      id: maybe(SourceId),
      name: Line,
      /** What the panel is told when it is chosen. */
      key: maybe(OptionalLine),
      /** Whether nobody can choose it any more. Who has it keeps it. */
      hidden: maybe(Answer),
    }),
    prices: Schema.Struct({
      /** What it is the price of: a product, or an option. */
      product: maybe(SourceId),
      option: maybe(SourceId),
      /** Which of its values, by the ID or the name, if there are several to choose from. */
      value: maybe(Line),
      /** Without one, it is the currency in which the operator thinks. */
      currency: maybe(CurrencyCode),
      cycle: PaidCycle,
      price: Sum,
      setupFee: maybe(Sum),
    }),
    fields: Schema.Struct({
      id: SourceId,
      /** What it is asked for: the order of a product, or a ticket of a department by its name. Without either, every customer has it. */
      product: maybe(SourceId),
      department: maybe(Line),
      name: Line,
      description: maybe(Notes),
      kind: maybe(FieldKind),
      /** What there is to choose from, if it is a choice. */
      choices: maybe(listed(Schema.NonEmptyArray(Line))),
      /** Whether only staff see it. Without a word they do, as nobody else has been told of it. */
      internal: maybe(Answer),
      required: maybe(Answer),
      /** Whether customers are asked for it when they order or sign up. */
      atOrder: maybe(Answer),
      onInvoice: maybe(Answer),
    }),
    extensions: Schema.Struct({
      /** With the names of which domains end, such as `.com`. */
      name: Extension,
      /** The registrar here, by its name. Without one, staff register its domains. */
      registrar: maybe(Line),
      /**
       * Whether customers can get domains with it. Without a word they cannot before staff have looked at it. Those that
       * they have are renewed either way.
       */
      onSale: maybe(Answer),
      /** Whether a transfer needs a code from the registrar before. */
      authCode: maybe(Answer),
      label: maybe(ExtensionLabel),
      /** How long an expired domain can still be renewed, and after that be bought back. */
      graceDays: maybe(whole(0, 365)),
      redemptionDays: maybe(whole(0, 365)),
    }),
    terms: Schema.Struct({
      ...payer,
      /** For how many years the prices are. What has no price is not offered for so long. */
      term: whole(1, 10),
      register: maybe(Sum),
      transfer: maybe(Sum),
      renew: maybe(Sum),
    }),
    fees: Schema.Struct({
      ...payer,
      /** What a year of each extra costs. One without a price is not offered. */
      idProtection: maybe(Sum),
      records: maybe(Sum),
      forwards: maybe(Sum),
      /** What a renewal costs beside its price once the domain has expired, and what it costs to buy it back. */
      grace: maybe(Sum),
      redemption: maybe(Sum),
    }),
    promotions: Schema.Struct({
      /** What customers enter to get it. */
      code: PromotionCode,
      /** What it takes off: a share in percent, an amount, whatever is above another price, or the setup fee. */
      kind: Schema.Literals(["percent", "amount", "price", "setup"]),
      /** The share, the amount or the other price. */
      value: maybe(Sum),
      /** Without one, it is the currency in which the operator thinks. In the others it is as much by their rates. */
      currency: maybe(CurrencyCode),
      /** Whether renewals cost less too, and how many if not all of them. */
      recurring: maybe(Answer),
      renewals: maybe(whole(1, 1_000_000)),
      /** What it is for. Without any it is for all. One for extensions is for domains, and for no products. */
      cycles: maybe(inOneField(Schema.UniqueArray(Cycle))),
      products: maybe(inOneField(Schema.Array(SourceId))),
      extensions: maybe(inOneField(Schema.UniqueArray(Extension))),
      startsOn: maybe(Day),
      endsOn: maybe(Day),
      /** How often it can still be used. */
      maxUses: maybe(whole(1, 1_000_000_000)),
      oncePerCustomer: maybe(Answer),
      newCustomersOnly: maybe(Answer),
      presentCustomersOnly: maybe(Answer),
      /** Whether it can be used at once. Without a word it is stopped until staff have looked at it. */
      running: maybe(Answer),
      notes: maybe(Notes),
    }),
    replies: Schema.Struct({
      name: Line,
      category: maybe(OptionalLine),
      message: Body,
    }),
    announcements: Schema.Struct({
      id: SourceId,
      title: Line,
      body: Body,
      /** Without a time it is a draft. */
      publishedAt: maybe(Moment),
    }),
    categories: Schema.Struct({
      id: SourceId,
      /** The category that it is in. */
      within: maybe(SourceId),
      name: Line,
      /** Without a word it is for everyone. Nobody sees more of what is in it. */
      readers: maybe(Readers),
    }),
    articles: Schema.Struct({
      id: SourceId,
      category: SourceId,
      title: Line,
      /** What its address ended with. It does here as well, unless another article has that. */
      slug: maybe(Line),
      body: Body,
      readers: maybe(Readers),
      /** Without a time it is a draft. */
      publishedAt: maybe(Moment),
      views: maybe(whole(0, 1_000_000_000)),
      useful: maybe(whole(0, 1_000_000_000)),
      useless: maybe(whole(0, 1_000_000_000)),
    }),
    downloads: Schema.Struct({
      id: SourceId,
      category: SourceId,
      title: Line,
      description: maybe(Notes),
      /** What the file is called that comes along. Customers save it under this name. */
      file: maybe(Line),
      /** Where it is, if it does not come along. */
      url: maybe(WebAddress),
      version: maybe(Line),
      publishedOn: maybe(Day),
      readers: maybe(Readers),
      /** The products that somebody has to have for it. */
      products: maybe(inOneField(Schema.Array(SourceId))),
    }),
    customers: Schema.Struct({
      id: SourceId,
      /** Where everything about the account is sent. */
      email: Email,
      name: Line,
      /** How the name is read, for customers in Japan. */
      reading: maybe(Reading),
      company: maybe(OptionalLine),
      ...address,
      phone: maybe(OptionalLine),
      taxId: maybe(OptionalLine),
      currency: maybe(CurrencyCode),
      language: maybe(Language),
      /** The name of a group of customers here. */
      group: maybe(Line),
      status: maybe(CustomerStatus),
      registeredOn: maybe(Day),
      /** The address with which its owner signs in, if that is another one. Who owns several accounts has it in each. */
      ownerEmail: maybe(Email),
      ownerName: maybe(Line),
      /** What the other system made of the password: bcrypt, Argon2id or PBKDF2. With another one, its owner chooses a new password. */
      passwordHash: maybe(Schema.String),
      /** Whether the owner has shown that the address is theirs. */
      verified: maybe(Answer),
      /** What the customer has paid in advance. */
      credit: maybe(Sum),
      gateway: maybe(OptionalLine),
      ...Record.map(Terms.fields, () => maybe(Answer)),
      marketing: maybe(Answer),
      notes: maybe(Notes),
    }),
    contacts: Schema.Struct({
      id: SourceId,
      customer: SourceId,
      email: Email,
      name: Line,
      company: maybe(OptionalLine),
      ...address,
      phone: maybe(OptionalLine),
      language: maybe(Language),
      /** The kinds of mail that are copied to them. */
      copies: maybe(inOneField(Schema.Array(AccountMailKind))),
      /** What they may do in the account, one by one or all that goes together. Without any they do not sign in. */
      permissions: maybe(
        inOneField(Schema.Array(Schema.Literals([...NamedSet.literals, ...ContactPermission.literals]))),
      ),
      /** What the other system made of their password, as for an owner. */
      passwordHash: maybe(Schema.String),
      /** Whether they have shown that the address is theirs. */
      verified: maybe(Answer),
    }),
    /** What a payment provider has kept to charge. Those of one customer are charged in the order of their lines. */
    methods: Schema.Struct({
      id: SourceId,
      customer: SourceId,
      /** The payment provider here, by its name. */
      gateway: Line,
      /**
       * What the payment provider calls it: after the customer there to whom it belongs, if it knows customers, such as
       * `cus_… pm_…`.
       */
      token: Schema.RedactedFromValue(providerNames),
    }),
    /** The mandates for debits that the operator collects through their own bank. */
    mandates: Schema.Struct({
      id: SourceId,
      customer: SourceId,
      /** The way to pay here for which it is, by its name. */
      gateway: Line,
      /** What the bank of the customer knows it by. */
      reference: MandateReference,
      /** Whose account it is, and its IBAN. */
      holder: AccountHolder,
      number: Schema.RedactedFromValue(DebitableAccount),
      signedOn: Day,
      /** The last day on which something was taken with it. Banks end a mandate that was not used for 36 months. */
      lastUsedOn: maybe(Day),
      /** Where the holder lives, for an account outside the European Economic Area. */
      ...address,
    }),
    affiliates: Schema.Struct({
      id: SourceId,
      customer: SourceId,
      /** What their link ends with. */
      code: maybe(AffiliateCode),
      joinedOn: maybe(Day),
      /** What was agreed with them, as a share or as an amount. Without either they earn what all others do. */
      commissionRate: maybe(Percent),
      commissionAmount: maybe(Sum),
      /** Whether renewals bring it too. */
      recurring: maybe(Answer),
      /** What they have earned there and were not paid, in the currency of their account. */
      earned: maybe(Sum),
    }),
    services: Schema.Struct({
      id: SourceId,
      customer: SourceId,
      /** The service that it is an add-on for. */
      parent: maybe(SourceId),
      /** The product, by the ID that it has in the files, or here by its name or by the last part of its address. */
      product: maybe(Line),
      /** What it is, if it is none of the products. */
      name: maybe(Line),
      /** Whether taxes are charged on it, if it is none of the products. */
      taxed: maybe(Answer),
      quantity: maybe(whole(1, 1_000_000)),
      status: ServiceStatus,
      domain: maybe(HostName),
      username: maybe(OptionalLine),
      password: maybe(Schema.RedactedFromValue(Schema.String)),
      /** The server here, by its name or its host. */
      server: maybe(Line),
      ip: maybe(OptionalLine),
      cycle: Cycle,
      /** What the first period costs, if that is not what each costs. */
      firstAmount: maybe(Sum),
      recurringAmount: maybe(Sum),
      registeredOn: Day,
      /** The first day that is not paid for. */
      paidUntil: maybe(Day),
      endedOn: maybe(Day),
      /** The first day on which it is not there any more, if its end is asked for, and why in the words of whoever asked. */
      endsOn: maybe(Day),
      endsFor: maybe(Notes),
      /** Why it is suspended, for its customer to read. Without a reason, it is because nobody has paid. */
      suspendedFor: maybe(Line),
      overdueExempt: maybe(Answer),
      /** Who has brought the customer to it, and earns with it. */
      affiliate: maybe(SourceId),
      gateway: maybe(OptionalLine),
      /** The number of its subscription at the payment provider. */
      subscription: maybe(OptionalLine),
      notes: maybe(Notes),
    }),
    choices: Schema.Struct({
      service: SourceId,
      option: SourceId,
      /** One of its values by the ID or the name, how many of a quantity there are, or whether it is switched on. */
      value: Line,
    }),
    domains: Schema.Struct({
      id: SourceId,
      customer: SourceId,
      name: HostName,
      /** The registrar here, by its name. */
      registrar: maybe(Line),
      status: DomainStatus,
      /** For how many years it is renewed. */
      years: maybe(whole(1, 10)),
      firstAmount: maybe(Sum),
      recurringAmount: Sum,
      registeredOn: Day,
      expiresOn: maybe(Day),
      /** The first day that is not paid for. Without it, that is when it expires. */
      paidUntil: maybe(Day),
      endedOn: maybe(Day),
      autoRenew: maybe(Answer),
      nameservers: maybe(inOneField(Schema.Array(HostName))),
      /** What it has besides, whose price is a part of what it costs. */
      extras: maybe(inOneField(Schema.Array(DomainExtra))),
      gateway: maybe(OptionalLine),
      notes: maybe(Notes),
    }),
    invoices: Schema.Struct({
      id: SourceId,
      customer: SourceId,
      /** The number by which the books know it. It stays, and is in no sequence of wsctl. */
      number: maybe(Line),
      /** The number of a request for payment that is no invoice yet. It becomes one here when it is paid. */
      proforma: maybe(Line),
      status: InvoiceStatus.pick(["unpaid", "paid", "cancelled", "refunded"]),
      issuedOn: Day,
      dueOn: maybe(Day),
      paidOn: maybe(Day),
      /** With all taxes, and before anything is paid. */
      total: Sum,
      tax1Name: maybe(Line),
      tax1Rate: maybe(Percent),
      tax1: maybe(Sum),
      tax2Name: maybe(Line),
      tax2Rate: maybe(Percent),
      tax2: maybe(Sum),
      /** What of it was paid with what the customer had paid in advance. */
      credit: maybe(Sum),
      gateway: maybe(OptionalLine),
      notes: maybe(Notes),
    }),
    lines: Schema.Struct({
      invoice: SourceId,
      description: Body,
      amount: Sum,
      taxed: maybe(Answer),
      /** The service or the domain that this renews, if the invoice is unpaid. Paying it moves the day until which that is paid. */
      service: maybe(SourceId),
      domain: maybe(SourceId),
    }),
    payments: Schema.Struct({
      id: SourceId,
      customer: SourceId,
      invoice: maybe(SourceId),
      /** The payment provider here, by its name, or any other word for the way it was paid. */
      gateway: maybe(OptionalLine),
      /** What the payment provider or the bank calls it. */
      reference: maybe(OptionalLine),
      paidOn: Day,
      /** Negative if it was paid back. */
      amount: Sum,
      /** What was paid back, for files that have a column of its own for that. */
      refund: maybe(Sum),
      /** What the payment provider kept of it. */
      fee: maybe(Sum),
      /** The payment that is paid back. Without it, one of the same invoice that is large enough. */
      refundOf: maybe(SourceId),
      note: maybe(Notes),
    }),
    /** What was offered and not accepted. Of what was accepted there are invoices. */
    quotes: Schema.Struct({
      id: SourceId,
      customer: maybe(SourceId),
      /** For whom it is, if that is nobody with an account. */
      guestName: maybe(Line),
      guestEmail: maybe(Email),
      company: maybe(OptionalLine),
      ...address,
      taxId: maybe(OptionalLine),
      language: maybe(Language),
      /** The one of the account, if it is for a customer. */
      currency: maybe(CurrencyCode),
      number: maybe(Line),
      subject: Line,
      stage: QuoteStage.pick(["draft", "delivered", "on_hold", "lost", "withdrawn"]),
      sentOn: maybe(Day),
      /** The last day on which it can be accepted. */
      validUntil: Day,
      /** What stands above and below its lines. */
      introduction: maybe(Notes),
      closing: maybe(Notes),
      /** For the staff. */
      notes: maybe(Notes),
    }),
    items: Schema.Struct({
      quote: SourceId,
      description: Line,
      details: maybe(Notes),
      quantity: maybe(whole(1, 100_000)),
      /** What one of them costs, before the discount. */
      price: Sum,
      discount: maybe(Percent),
      taxed: maybe(Answer),
    }),
    tickets: Schema.Struct({
      id: SourceId,
      customer: maybe(SourceId),
      /** Who asked, if it was nobody with an account. */
      guestName: maybe(Line),
      guestEmail: maybe(Email),
      /** By which people name it. */
      number: maybe(Line),
      /** The department here, by its name or its address. */
      department: Line,
      subject: Line,
      /** The status here, by its ID or its name. */
      status: Line,
      priority: maybe(Priority),
      service: maybe(SourceId),
      language: maybe(Language),
    }),
    messages: Schema.Struct({
      id: SourceId,
      ticket: SourceId,
      author: ReplyAuthor,
      /** The administrator here who wrote it, by their name or address. Without one, it is of the company. */
      admin: maybe(Line),
      writtenAt: Moment,
      message: Body,
      /** Whether only staff read it. */
      internal: maybe(Answer),
      /** Whether its marks are those of Markdown. */
      markdown: maybe(Answer),
    }),
    attachments: Schema.Struct({
      id: SourceId,
      /** The message with which it was sent. */
      reply: SourceId,
      /** What the file is called that comes along. */
      file: Line,
      /** What its sender called it, if that is something else. */
      name: maybe(Line),
    }),
    answers: Schema.Struct({
      field: SourceId,
      /** Who has filled it in, or for what: a customer, a service or a ticket, as the field is one of these. */
      customer: maybe(SourceId),
      service: maybe(SourceId),
      ticket: maybe(SourceId),
      value: Schema.String.check(Schema.isMaxLength(20_000)),
    }),
  };
};
type Columns = ReturnType<typeof columnsFor>;

/** The columns of one file. */
export type ColumnsOf<File extends ImportFile> = Columns[File];

/** What a column of any of the files is called. */
export type ImportColumn = { readonly [File in ImportFile]: keyof Columns[File]["fields"] }[ImportFile];

/** The files of an import, in the order in which their records need each other. */
export const ImportFile = Schema.Literals([
  "currencies",
  "groups",
  "departments",
  "statuses",
  "taxes",
  "products",
  "options",
  "values",
  "prices",
  "fields",
  "extensions",
  "terms",
  "fees",
  "promotions",
  "replies",
  "announcements",
  "categories",
  "articles",
  "downloads",
  "customers",
  "contacts",
  "methods",
  "mandates",
  "affiliates",
  "services",
  "choices",
  "domains",
  "invoices",
  "lines",
  "payments",
  "quotes",
  "items",
  "tickets",
  "messages",
  "attachments",
  "answers",
]);
export type ImportFile = typeof ImportFile.Type;

/** A line of a file, as its columns say it. */
export type RowOf<File extends ImportFile> = Columns[File]["Type"];

const usual = columnsFor({ days: "ymd", decimal: ".", zone: DateTime.zoneMakeOffset(0) });

/** The columns that a file can have, in their order. */
export const columnsOf = (file: ImportFile): ReadonlyArray<ImportColumn> => Struct.keys(usual[file].fields);

/** The columns that a file must have, as a record without what stands there is none. */
export const neededIn = (file: ImportFile): ReadonlyArray<string> =>
  Result.match(Schema.decodeUnknownResult(usual[file], { errors: "all" })({}), {
    onFailure: ({ issue }) => Array.fromIterable(ofIssue(issue).keys()),
    onSuccess: () => [],
  });

const Names = Schema.Array(Schema.String);

/** What is here and can be named in the files, each by a name that nothing else of its kind has. */
export const ImportNames = Schema.Struct({
  group: Names,
  currency: Names,
  gateway: Names,
  product: Names,
  panel: Names,
  server: Names,
  registrar: Names,
  department: Names,
  status: Names,
  admin: Names,
});
export type ImportNames = typeof ImportNames.Type;

const naming: Readonly<Partial<Record<ImportFile, Readonly<Record<string, keyof ImportNames>>>>> = {
  products: { panel: "panel" },
  prices: { currency: "currency" },
  fields: { department: "department" },
  extensions: { registrar: "registrar" },
  terms: { currency: "currency", group: "group" },
  fees: { currency: "currency", group: "group" },
  promotions: { currency: "currency" },
  customers: { group: "group", currency: "currency", gateway: "gateway" },
  methods: { gateway: "gateway" },
  mandates: { gateway: "gateway" },
  services: { product: "product", server: "server", gateway: "gateway" },
  domains: { registrar: "registrar", gateway: "gateway" },
  invoices: { gateway: "gateway" },
  payments: { gateway: "gateway" },
  quotes: { currency: "currency" },
  tickets: { department: "department", status: "status" },
  messages: { admin: "admin" },
};

/** The words of which a column has one, if it knows so few. */
const wordsOf = (schema: Schema.Top): ReadonlyArray<string> => {
  const { ast } = Schema.toType(schema);
  if (SchemaAST.isBoolean(ast)) return ["yes", "no"];
  if (!SchemaAST.isUnion(ast)) return [];
  const words = Array.filterMap(ast.types, (type) =>
    SchemaAST.isLiteral(type) && Predicate.isString(type.literal) ? Result.succeed(type.literal) : Result.failVoid,
  );
  return words.length === ast.types.length ? words : [];
};

/** What a column says, if it is one of a few words, and neither a text or a name nor a language. */
type Word<Said> = [Said] extends [string]
  ? Partial<Record<Said, unknown>> extends Record<Said, unknown>
    ? never
    : Exclude<Said, Language>
  : never;

/** The columns of a file that have one of a few words, with what a language calls each of these. */
type WordsOf<Row> = {
  readonly [Column in keyof Row as [Word<NonNullable<Row[Column]>>] extends [never] ? never : Column]-?: Readonly<
    Record<Word<NonNullable<Row[Column]>>, string>
  >;
};

/** All words that the files know, by the file and the column in which they stand. */
export type ImportWords = {
  readonly [File in ImportFile as [keyof WordsOf<RowOf<File>>] extends [never] ? never : File]: WordsOf<RowOf<File>>;
};

/** What a column has one of: a few words, the countries, the languages, or what is here by its name. */
export type ColumnChoice =
  | { readonly _tag: "Words"; readonly words: Array.NonEmptyReadonlyArray<string> }
  | { readonly _tag: "Country" }
  | { readonly _tag: "Language" }
  | { readonly _tag: "Named"; readonly what: keyof ImportNames };

/** What a column has one of, unless anything can stand in it. The plan can say of other words which of these they mean. */
export const choiceIn = (file: ImportFile, column: string): Option.Option<ColumnChoice> => {
  const fields: Readonly<Record<string, Schema.Top>> = usual[file].fields;
  const what = naming[file]?.[column];
  if (what !== undefined) return Option.some({ _tag: "Named", what });
  if (column === "country") return Option.some({ _tag: "Country" });
  if (column === "language") return Option.some({ _tag: "Language" });
  return Record.get(fields, column).pipe(
    Option.map(wordsOf),
    Option.filter(Array.isReadonlyArrayNonEmpty),
    Option.map((words) => ({ _tag: "Words", words })),
  );
};

/** What has an entry of its own in the report of an import. */
export const ImportKind = ImportFile.pick([
  "currencies",
  "groups",
  "departments",
  "statuses",
  "taxes",
  "products",
  "options",
  "fields",
  "extensions",
  "promotions",
  "replies",
  "announcements",
  "categories",
  "articles",
  "downloads",
  "customers",
  "contacts",
  "methods",
  "mandates",
  "affiliates",
  "services",
  "domains",
  "invoices",
  "payments",
  "quotes",
  "tickets",
  "messages",
  "attachments",
]);
export type ImportKind = typeof ImportKind.Type;

/** What is known by its name wherever it is, with the column that has it. Of the same name there is only one here. */
const named = {
  currencies: "code",
  groups: "name",
  departments: "name",
  statuses: "name",
  extensions: "name",
  promotions: "code",
  replies: "name",
} as const;
export type NamedKind = keyof typeof named;

/** The column by which others name the records of a file. */
export const keyIn = (kind: ImportKind): string =>
  Record.get<string, string>(named, kind).pipe(Option.getOrElse(() => "id"));

/** What is remembered by the ID that it had, as its name says nothing or can be another one here. */
export const OriginKind = ImportKind.pick([
  "taxes",
  "products",
  "options",
  "fields",
  "announcements",
  "categories",
  "articles",
  "downloads",
  "customers",
  "contacts",
  "methods",
  "mandates",
  "affiliates",
  "services",
  "domains",
  "invoices",
  "payments",
  "quotes",
  "tickets",
  "messages",
  "attachments",
]);
export type OriginKind = typeof OriginKind.Type;

/**
 * The files whose lines are parts of records in others, and come and go with these, by the columns that name them. A line
 * is a part of the first of them that it names.
 */
export const partsOf = {
  values: { option: "options" },
  prices: { product: "products", option: "options" },
  terms: { extension: "extensions" },
  fees: { extension: "extensions" },
  choices: { service: "services" },
  lines: { invoice: "invoices" },
  items: { quote: "quotes" },
  answers: { customer: "customers", service: "services", ticket: "tickets" },
} as const satisfies Partial<Record<ImportFile, Readonly<Record<string, ImportKind>>>>;
export type PartFile = keyof typeof partsOf;
export const isPartFile = (file: ImportFile): file is PartFile => Record.has<string, unknown>(partsOf, file);

/** The system that records come from. IDs are only told apart within one. */
export const ImportSource = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,39}$/, {
    expected: "a word of small letters, digits and hyphens, such as old-panel",
    problem: { _tag: "Misshapen", shape: "slug" },
  }),
);

/** How the files are read. Without any of it, they have to be as wsctl writes the sample. */
export const ImportPlan = Schema.Struct({
  source: ImportSource,
  days: DayOrder.pipe(usually("ymd")),
  decimal: DecimalMark.pipe(usually(".")),
  /** The time zone that the times are of. Without one, it is that of the company. */
  timeZone: Schema.optionalKey(Schema.TimeZoneNamedFromString),
  /** The day on which the other system was read. A comparison of both systems begins with that day, or ends with it. */
  readOn: Schema.optionalKey(CalendarDate),
  /**
   * What the columns are called in the files, by their names here: `{"customers": {"email": "E-Mail"}}`. Several that make
   * one are named in their order, and get a space between them: `{"customers": {"name": ["First name", "Last name"]}}`.
   */
  columns: Schema.Record(
    Schema.String,
    Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.NonEmptyArray(Schema.String)])),
  ).pipe(usually({})),
  /** The columns that are not read although their names say what they are: `{"customers": ["Balance"]}`. */
  unread: Schema.Record(Schema.String, Schema.Array(Schema.String)).pipe(usually({})),
  /** What stands in a column is replaced by what it means here: `{"services": {"product": {"Basic 5 GB": "starter"}}}`. */
  values: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String))).pipe(
    usually({}),
  ),
  /**
   * The customers, by their IDs in the other system, who are the same as those here with their address: `["1042"]`. What
   * they have there is added to the account here, which stays as it is otherwise.
   */
  same: Schema.Array(Schema.String).pipe(usually([])),
  /**
   * The addresses that pages have in the other system, and where they lead here:
   * `{"from": "/viewinvoice.php?id={id}", "to": {"_tag": "Record", "kind": "invoices"}}`. They are kept with the import,
   * and staff can change them later.
   */
  addresses: Schema.Array(FormerAddress).pipe(usually([])),
});
export type ImportPlan = typeof ImportPlan.Type;

/** What is wrong with a line. */
export const ImportFault = Schema.TaggedUnion({
  /** The file is not written in UTF-8. */
  NotUtf8: {},
  /** The file cannot be read from this line on, as its quotes or its fields are not right. */
  Unreadable: {},
  /** The file lacks a column that its records need. */
  NoColumn: {},
  /** Two columns of the file have this name. */
  TwoColumns: {},
  /** What stands in a column is not what belongs there. The value is told unless it is a secret, or none. */
  Field: { problem: Problem, value: Schema.optionalKey(Schema.String) },
  /** There is nothing here of that name. The plan can say what it means. */
  Unassigned: { value: Schema.String },
  /** Another line of the files has the same. */
  Twice: { value: Schema.String },
  /** Something here has it already that did not come from there. */
  Taken: { value: Schema.String },
  /** It names a record that is neither in the files nor came with an import before. */
  NoRecord: { kind: ImportKind, id: Schema.String },
  /** It belongs to a record that is not taken over. */
  Dependent: { kind: ImportKind, id: Schema.String },
  /** It belongs to an account that was erased or deleted here. */
  Gone: { id: Schema.String },
  /** It belongs to another customer than what it names. */
  OfAnother: { kind: ImportKind, id: Schema.String },
  /** Amounts that have to be the same are not. */
  Sum: { expected: Money, found: Money },
  /** It is not paid, though nothing is left to pay for it. */
  Settled: {},
  /** The ticket has no message that both sides see. */
  Silent: {},
  /** The option has nothing to choose from. */
  NoValues: {},
  /** It has a price for a cycle in which the product is not paid, such as once for what is paid every month. */
  OtherCycle: {},
  /** No file of this name came along. */
  NoFile: { value: Schema.String },
  /** The payment provider here cannot charge what another system has kept there, or takes no such mandates. */
  NotKept: {},
  /** Its customer has no address or no telephone number, which whoever a domain is for must have. */
  NoRegistrant: {},
  /** wsctl does not allow it. */
  Rule: { rule: Rule },
});
export type ImportFault = typeof ImportFault.Type;

/** Where something is wrong. A line is counted as a text editor counts it. */
export const ImportProblem = Schema.Struct({
  file: ImportFile,
  line: Schema.Int,
  column: Schema.NullOr(Schema.String),
  fault: ImportFault,
});
export type ImportProblem = typeof ImportProblem.Type;

/** What somebody should know of a record that is taken over all the same. */
export const ImportRemark = Schema.TaggedUnion({
  /** What stood in a column can be used for nothing here, and was left out. */
  LeftOut: { column: Schema.String },
  /** The address lacks its country or its first line, and was left out. */
  NoAddress: {},
  /** So much of an invoice was settled in a way of which the files say nothing. */
  Unexplained: { amount: Money },
  /** So much of a payment went to no invoice. What the customer has in advance says whether it is still theirs. */
  Unallotted: { amount: Money },
  /** The invoice has no lines, so one was made with its total. */
  NoLines: {},
  /**
   * The ticket is closed here, as whoever asked has not answered for as long as the operator lets them. Nobody is told, who
   * would not know why.
   */
  Quiet: {},
  /** It goes to the account that is here already, as the plan says that both are the same customer. */
  Joined: {},
  /** Something here has its name and is taken for it. That stays as it is. */
  Met: {},
  /** There is a tax rule here for the same, which stays as it is. */
  Present: {},
  /** Its panel is known, but not the package that it is there. Staff set it up until somebody says which. */
  NoPackage: { panel: Schema.String },
  /** Nothing says what it costs, so nobody can order it. */
  Unpriced: {},
  /** It is for something that was here already, and might be on sale. Customers cannot choose it until staff show it. */
  Hidden: {},
  /** Nobody has paid since this day, and there is no invoice. The daily work will invoice the time since. */
  Unbilled: { since: CalendarDate },
});
export type ImportRemark = typeof ImportRemark.Type;

/**
 * - `added`: it is here now, or would be.
 * - `known`: it came with an import before, and is there as it was then.
 * - `changed`: it came with an import before, and is different there now. What is here stayed as it is.
 * - `refused`: something is wrong with it.
 */
export const ImportOutcome = Schema.Literals(["added", "known", "changed", "refused"]);
export type ImportOutcome = typeof ImportOutcome.Type;

/** What became of a record. */
export const ImportEntry = Schema.Struct({
  kind: ImportKind,
  /** The ID that it has in the other system. */
  id: Schema.String,
  /** Its line in the file of its kind. A record of which only parts are there has none. */
  line: Schema.NullOr(Schema.Int),
  outcome: ImportOutcome,
  problems: Schema.Array(ImportProblem),
  remarks: Schema.Array(ImportRemark),
});
export type ImportEntry = typeof ImportEntry.Type;

export const ImportCount = Schema.Struct({
  kind: ImportKind,
  added: Schema.Int,
  known: Schema.Int,
  changed: Schema.Int,
  refused: Schema.Int,
});
export type ImportCount = typeof ImportCount.Type;

/** Money that has to be the same there and here, once everything is taken over. */
export const ImportSum = Schema.Struct({
  /**
   * What invoices ask for that were not cancelled, what customers have paid less what they got back, what is still to be
   * paid, what they have in advance, and what all services and domains that go on cost in a year, before taxes.
   */
  of: Schema.Literals(["invoiced", "paid", "open", "credit", "recurring"]),
  there: Money,
  here: Money,
});
export type ImportSum = typeof ImportSum.Type;

/** A customer of the files with the address of an account that is here and did not come from there. */
export const ImportMeeting = Schema.Struct({
  /** The ID that the customer has in the other system. */
  id: Schema.String,
  name: Schema.String,
  email: Email,
  here: Schema.Struct({ id: CustomerId, name: Schema.String }),
  /**
   * Whether whoever has the account here has shown that the address is theirs. Only then can both be the same customer, as
   * anybody could have signed up with the address of somebody else.
   */
  isProven: Schema.Boolean,
});
export type ImportMeeting = typeof ImportMeeting.Type;

/** What an import does. */
export const ImportMode = Schema.Struct({
  /** Whether it is only tried: everything is done as in earnest and then undone. */
  isTrial: Schema.Boolean,
  /** Whether what cannot be taken over is left out, with all that belongs to it. Otherwise nothing at all is taken over. */
  isPartial: Schema.Boolean,
});
export type ImportMode = typeof ImportMode.Type;

/** What came of an import, or would come of it. */
export const ImportReport = Schema.Struct({
  source: ImportSource,
  ...ImportMode.fields,
  /** Whether anything was written. */
  isDone: Schema.Boolean,
  /** The import as it is kept, if it was done. */
  id: Schema.NullOr(ImportId),
  /** What is wrong with the files themselves. As long as there is anything, no record is looked at. */
  faults: Schema.Array(ImportProblem),
  /** The columns that no record has, by their file. Nothing is read from them. */
  ignored: Schema.Array(Schema.Struct({ file: ImportFile, column: Schema.String })),
  /**
   * The columns that are read by another name than here, as theirs can mean one thing only, with what that is called here.
   * The plan can say otherwise with `columns`, or leave them out with `unread`.
   */
  guessed: Schema.Array(Schema.Struct({ file: ImportFile, column: Schema.String, here: Schema.String })),
  /**
   * What stands in the files where one of a few words or the name of something here belongs, and is none, each once. The
   * plan can say with `values` what it means.
   */
  unassigned: Schema.Array(Schema.Struct({ file: ImportFile, column: Schema.String, value: Schema.String })),
  /** The customers whose address an account here has. The plan can say with `same` that both are one customer. */
  met: Schema.Array(ImportMeeting),
  counts: Schema.Array(ImportCount),
  sums: Schema.Array(ImportSum),
  /** The sequences that go on from a higher number, as an invoice from there has the ones before. */
  numbers: Schema.Array(NextNumber),
  entries: Schema.Array(ImportEntry),
});
export type ImportReport = typeof ImportReport.Type;

/** An import that was done. */
export const ImportView = Schema.Struct({
  id: ImportId,
  source: ImportSource,
  doneAt: Schema.DateTimeUtc,
  /** Who did it, if it was not done at the command line. */
  admin: Schema.NullOr(Schema.Struct({ id: AdminId, name: Schema.String })),
  counts: Schema.Array(ImportCount),
  sums: Schema.Array(ImportSum),
});
export type ImportView = typeof ImportView.Type;

/** A record here that came from elsewhere, by its ID. */
export const OriginRecord = Schema.String.check(Schema.isUUID());

/** Where a record here came from. What goes by its name has no origin. */
export const OriginView = Schema.Struct({
  source: ImportSource,
  kind: OriginKind,
  id: Schema.String,
  /** Its ID here. */
  record: OriginRecord,
  importId: ImportId,
});
export type OriginView = typeof OriginView.Type;

/** An address of another system that leads on here. */
export const FormerAddressInput = Schema.Struct({
  /** The system whose records it is about, as its imports call it. */
  source: ImportSource,
  ...FormerAddress.fields,
}).check(isComplete);
export type FormerAddressInput = typeof FormerAddressInput.Type;

export const FormerAddressView = Schema.Struct({ ...FormerAddressInput.fields, id: FormerAddressId });
export type FormerAddressView = typeof FormerAddressView.Type;

/** Which origins are asked for: those of one import, of one kind, or that of a record here. */
export const OriginSearch = Schema.Struct({
  importId: Schema.optionalKey(ImportId),
  kind: Schema.optionalKey(OriginKind),
  record: Schema.optionalKey(OriginRecord),
  ...inParts(OriginRecord),
});
export type OriginSearch = typeof OriginSearch.Type;
