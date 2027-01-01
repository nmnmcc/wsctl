/** The domain extensions on sale, as staff edit them. */
import { Array, Number, Option, pipe, Record, Schema, SchemaTransformation, String, Struct } from "effect";
import punycode from "punycode/punycode.js";

import { Amount, Price, sum, times } from "./Amount.ts";
import { Nameservers, Years } from "./Cart.ts";
import { CustomerGroupId, ExtensionCategoryId } from "./Ids.ts";
import { RegistrarName } from "./Modules.ts";
import { OwnAmount } from "./OwnAmount.ts";
import { expects, fitting } from "./Problem.ts";
import { Taxable } from "./Tax.ts";
import { CurrencyCode, Email, Extension, HostName, Line, SecureAddress } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";
import { normalized } from "./Unicode.ts";
import { DomainExtra, DomainStatus, ExtensionLabel } from "./Vocabulary.ts";

const OptionalPrice = Schema.NullOr(Price);
const prices = { register: OptionalPrice, transfer: OptionalPrice, renew: OptionalPrice };

/** What a domain costs for a number of years. What has no price is not offered. */
export const DomainPrices = Schema.Struct({ years: Years, ...prices });
export type DomainPrices = typeof DomainPrices.Type;

/**
 * What domains cost for up to so many years where this is what one year costs:
 * a new domain is registered for the first year and renewed for the others. A
 * transfer comes with one year.
 */
export const overYears = (
  { register, renew, transfer }: Omit<DomainPrices, "years">,
  years: number,
): ReadonlyArray<DomainPrices> =>
  Array.makeBy(years, (more) => ({
    years: more + 1,
    register: more === 0 || register === null ? register : renew === null ? null : sum(register, times(renew, more)),
    transfer: more === 0 ? transfer : null,
    renew: renew === null ? null : times(renew, more + 1),
  }));

type OneYear = Omit<DomainPrices, "years">;

/**
 * Prices for up to so many years after those for one year have changed. What one year had made of them follows it. What
 * somebody has set by hand stays, and so does what is not offered.
 */
export const following = (
  before: ReadonlyArray<DomainPrices>,
  { from, to }: { readonly from: OneYear; readonly to: OneYear },
  years: number,
): ReadonlyArray<DomainPrices> =>
  Array.zipWith(overYears(from, years), overYears(to, years), (made, next): DomainPrices => {
    const now = Array.findFirst(before, (price) => price.years === next.years);
    const kept = (kind: keyof OneYear) => {
      const price = Option.getOrNull(Option.map(now, Struct.get(kind)));
      return price === made[kind] ? next[kind] : price;
    };
    return { years: next.years, register: kept("register"), transfer: kept("transfer"), renew: kept("renew") };
  });

/** What an expired domain goes through, as long as it can be renewed. */
export const LateStage = DomainStatus.pick(["grace", "redemption"]);
export type LateStage = typeof LateStage.Type;

/** How long a stage lasts, and what a renewal costs in it beside its price. */
export const LateTerm = Schema.Struct({ stage: LateStage, days: Schema.Int, fee: Amount });
export type LateTerm = typeof LateTerm.Type;

/** How long some stages last together. */
export const daysOf = (late: ReadonlyArray<LateTerm>): number => Number.sumAll(Array.map(late, Struct.get("days")));

/** The stage in which a domain is so many days after its expiry. There is none once it is too late for all. */
export const stageAfter = (late: ReadonlyArray<LateTerm>, days: number): Option.Option<LateTerm> =>
  Array.findFirst(late, (_, index) => days <= daysOf(Array.take(late, index + 1)));

/**
 * What is charged beside the years. Each extra costs so much a year, and
 * without a price it is not offered. Nothing is charged for the grace period
 * without a fee. Without one for the redemption, a domain cannot be renewed
 * any more once that has begun, as the registrar wants money for it.
 */
export const DomainFees = Schema.Struct({
  idProtection: OptionalPrice,
  records: OptionalPrice,
  forwards: OptionalPrice,
  grace: OptionalPrice,
  redemption: OptionalPrice,
});
export type DomainFees = typeof DomainFees.Type;

const Days = Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 365 })));

/** For whom prices are. A group can have prices of its own. Where it has none, it pays those for everyone. */
const payer = { currency: CurrencyCode, groupId: Schema.NullOr(CustomerGroupId) };

/** Refuses two prices for the same. */
const oneEach = <A>(keyOf: (price: A) => string) =>
  Schema.makeFilter((all: ReadonlyArray<A>) => new Set(Array.map(all, keyOf)).size === all.length, expects("unique"));

const Categories = Schema.UniqueArray(ExtensionCategoryId).check(Schema.isMaxLength(50));

/** Something that extensions have in common, such as a country, by which customers look for them. */
export const ExtensionCategoryInput = Schema.Struct({
  name: TranslatedLine,
  /** The extensions that are in it. Each can be in several. */
  extensions: Schema.UniqueArray(Extension).check(Schema.isMaxLength(2000)),
});
export type ExtensionCategoryInput = typeof ExtensionCategoryInput.Type;

export const ExtensionCategoryView = Schema.Struct({ id: ExtensionCategoryId, ...ExtensionCategoryInput.fields });
export type ExtensionCategoryView = typeof ExtensionCategoryView.Type;

/** How many characters a name may have before its extension. No registry allows more than 63. */
export const NameLength = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 63 }));

/** The characters of a name before its extension, as people write them: `bücher.example` has six. */
const charactersOf = (name: HostName): ReadonlyArray<string> =>
  pipe(String.split(name, "."), Array.headNonEmpty, punycode.toUnicode, Array.fromIterable);

export const lengthOf = (name: HostName): number => charactersOf(name).length;

/** Whether a name is as long as names of its extension may be. */
export const fits = (name: HostName, { longest, shortest }: { readonly shortest: number; readonly longest: number }) =>
  Number.between(lengthOf(name), { minimum: shortest, maximum: longest });

/** What belongs to each script. Some signs belong to several, such as the one for a long vowel in Japanese. */
const scripts = {
  Latn: /\p{Script_Extensions=Latin}/u,
  Grek: /\p{Script_Extensions=Greek}/u,
  Cyrl: /\p{Script_Extensions=Cyrillic}/u,
  Hani: /\p{Script_Extensions=Han}/u,
  Hira: /\p{Script_Extensions=Hiragana}/u,
  Kana: /\p{Script_Extensions=Katakana}/u,
  Hang: /\p{Script_Extensions=Hangul}/u,
  Arab: /\p{Script_Extensions=Arabic}/u,
  Hebr: /\p{Script_Extensions=Hebrew}/u,
  Deva: /\p{Script_Extensions=Devanagari}/u,
  Thai: /\p{Script_Extensions=Thai}/u,
} as const;

/** A script in which names are written, by its code of ISO 15924. */
export const Script = Schema.Literals(Struct.keys(scripts));
export type Script = typeof Script.Type;

/** What every name can have. */
const plain = /[a-z\d-]/u;

/** Letters one after the other, each once. Whoever writes them can part them as they like. */
const Letters = Schema.String.pipe(
  Schema.decode(
    SchemaTransformation.transform<string, string>({
      decode: (text) =>
        pipe(
          Array.fromIterable(String.toLowerCase(normalized("NFC")(text))),
          Array.filter((letter) => /[\p{L}\p{M}\p{N}]/u.test(letter) && !plain.test(letter)),
          Array.dedupe,
          Array.join(""),
        ),
      encode: (text) => text,
    }),
  ),
).check(Schema.isMaxLength(500));

/** What names of an extension can have beside the letters a to z, digits and hyphens. */
export const NameLetters = Schema.Struct({
  /** Single letters, such as `äöüß`. */
  single: Letters,
  /** Scripts of which it takes every letter. */
  scripts: Schema.UniqueArray(Script),
});
export type NameLetters = typeof NameLetters.Type;

/** Whether an extension takes all letters of a name. Nobody says which it takes if there is nothing. */
export const takes = (name: HostName, letters: NameLetters | null): boolean =>
  letters === null ||
  Array.every(
    charactersOf(name),
    (letter) =>
      plain.test(letter) ||
      String.includes(letter)(letters.single) ||
      Array.some(letters.scripts, (script) => scripts[script].test(letter)),
  );

/** The server of a registry that tells about the names of an extension. */
export const Lookup = Schema.Union([
  /** RDAP: what is below the address at `domain/<name>`. */
  Schema.TaggedStruct("rdap", { server: SecureAddress }),
  /** WHOIS on port 43, whose answers are text. Those about a free name say something that the others do not. */
  Schema.TaggedStruct("whois", { server: HostName, free: Line.check(Schema.isMaxLength(200)) }),
]);
export type Lookup = typeof Lookup.Type;

const lengths = fitting<{ readonly shortest: number; readonly longest: number }>(
  "longest",
  "maximum_after_minimum",
  ({ longest, shortest }) => shortest <= longest,
);

/** What is changed of an extension. */
export const ExtensionEdit = Schema.Struct({
  /** The registrar that its domains are registered at; staff register them if there is none. */
  registrar: Schema.NullOr(RegistrarName),
  /**
   * Who gets a mail with everything that is to be done for its domains that have no registrar here, and records by the link in it
   * what has come of that. Nobody if the staff do it.
   */
  ordersTo: Schema.NullOr(Email),
  /** Whether a transfer needs a code from the registrar before. */
  authCodeRequired: Schema.Boolean,
  /** Whether a domain is ordered at its registrar only once its order is accepted, beside being paid for. */
  acceptanceRequired: Schema.Boolean,
  label: Schema.NullOr(ExtensionLabel),
  categories: Categories,
  /** The tax class of its domains, if domains are taxed at all. */
  taxClassId: Taxable.fields.taxClassId,
  /** How long an expired domain can still be renewed, and after that be bought back. Empty ones are as usual. */
  graceDays: Days,
  redemptionDays: Days,
  /** From how many days before its expiry a domain can be renewed by its customer. Empty is as usual. */
  renewDaysBefore: Days,
  /** How many characters the names have that are registered here. Transfers bring names that exist already. */
  shortest: NameLength,
  longest: NameLength,
  /** Which letters beside a to z such names can have. Nothing if all are taken that the registrar takes. */
  letters: Schema.NullOr(NameLetters),
  /** Where wsctl asks about names itself, instead of the RDAP server that IANA lists for the extension. */
  lookup: Schema.NullOr(Lookup),
  /**
   * The name servers that its domains get, unless they are ordered with others or have hosting here already. Without any, they are
   * those of the settings.
   */
  nameservers: Nameservers,
  /** What a year costs the operator in the default currency, as long as no registrar says so. */
  cost: Schema.NullOr(OwnAmount),
  prices: Schema.Array(Schema.Struct({ ...payer, ...DomainPrices.fields })).check(
    Schema.isMaxLength(5000),
    oneEach(({ currency, groupId, years }) => `${currency} ${years} ${groupId}`),
  ),
  fees: Schema.Array(Schema.Struct({ ...payer, ...DomainFees.fields })).check(
    Schema.isMaxLength(500),
    oneEach(({ currency, groupId }) => `${currency} ${groupId}`),
  ),
}).check(lengths);
export type ExtensionEdit = typeof ExtensionEdit.Type;

export const ExtensionInput = Schema.Struct({ extension: Extension, ...ExtensionEdit.fields }).check(lengths);
export type ExtensionInput = typeof ExtensionInput.Type;

/** Whether customers can get domains with an extension. Those that they have are renewed either way. */
const isOnSale = Schema.Boolean;

export const ExtensionView = Schema.Struct({ ...ExtensionInput.fields, isOnSale });
export type ExtensionView = typeof ExtensionView.Type;

/** How many extensions are taken up at once by hand. A rule for prices takes up as many as a registrar has. */
const some = 50;

/** A further extension. Everything that is not said here is as usual until somebody changes it. */
export const ExtensionStart = Schema.Struct({
  extension: Extension,
  /** Where its domains are registered. Without this, it is the first registrar that is known to have it, or else staff register them. */
  registrar: Schema.optionalKey(ExtensionEdit.fields.registrar),
  /** What a year costs the operator in the default currency, as long as no registrar says so. */
  cost: Schema.optionalKey(ExtensionEdit.fields.cost),
  /**
   * What a year costs customers in the default currency. Others follow by their rates. Without this, the rule that most
   * extensions have makes the prices from the costs, and stays with the extension.
   */
  prices: Schema.optionalKey(Schema.Struct(prices)),
  categories: Schema.optionalKey(Categories),
});
export type ExtensionStart = typeof ExtensionStart.Type;

export const ExtensionStarts = Schema.Struct({
  extensions: Schema.Array(ExtensionStart).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(some),
    oneEach(({ extension }) => extension),
  ),
});
export type ExtensionStarts = typeof ExtensionStarts.Type;

/** Extensions that somebody thinks of taking up. */
export const WantedExtensions = Schema.Struct({
  extensions: Schema.UniqueArray(Extension).check(Schema.isMaxLength(some)),
});
export type WantedExtensions = typeof WantedExtensions.Type;

/** Extensions with which the same is done. */
export const SomeExtensions = Schema.UniqueArray(Extension).check(Schema.isMinLength(1), Schema.isMaxLength(2000));

/** What is changed of several extensions at once. What is left out stays as it is at each of them. */
export const ExtensionsChange = Schema.Struct({
  extensions: SomeExtensions,
  registrar: Schema.optionalKey(ExtensionEdit.fields.registrar),
  isOnSale: Schema.optionalKey(isOnSale),
  authCodeRequired: Schema.optionalKey(Schema.Boolean),
  acceptanceRequired: Schema.optionalKey(Schema.Boolean),
  label: Schema.optionalKey(ExtensionEdit.fields.label),
  taxClassId: Schema.optionalKey(ExtensionEdit.fields.taxClassId),
  nameservers: Schema.optionalKey(ExtensionEdit.fields.nameservers),
  /** The categories that they are in from then on, and no others. */
  categories: Schema.optionalKey(Categories),
  /** Offers them for up to so many years, at what `overYears` makes of the prices for one. */
  years: Schema.optionalKey(Years),
  /** What a year of an extra costs in the default currency. Others follow by their rates. Without a price it is not offered. */
  extras: Schema.optionalKey(
    Schema.Struct(Record.fromIterableWith(DomainExtra.literals, (extra) => [extra, Schema.optionalKey(OptionalPrice)])),
  ),
});
export type ExtensionsChange = typeof ExtensionsChange.Type;

interface Periods {
  readonly graceDays: number;
  readonly redemptionDays: number;
  /** Nothing if a domain can be renewed at any time. */
  readonly renewDaysBefore?: number;
}

/** What ICANN has agreed with the registries of generic extensions, at most of which registrars make use. */
const generic: Periods = { graceDays: 30, redemptionDays: 30 };

/** Countries whose registries have rules of their own. */
const national: Readonly<Record<string, Periods>> = {
  au: { graceDays: 30, redemptionDays: 0, renewDaysBefore: 90 },
  be: { graceDays: 0, redemptionDays: 40 },
  ca: { graceDays: 30, redemptionDays: 30 },
  ch: { graceDays: 0, redemptionDays: 40 },
  de: { graceDays: 0, redemptionDays: 30 },
  eu: { graceDays: 0, redemptionDays: 40 },
  fr: { graceDays: 0, redemptionDays: 30 },
  li: { graceDays: 0, redemptionDays: 40 },
  nl: { graceDays: 0, redemptionDays: 40 },
  uk: { graceDays: 90, redemptionDays: 0, renewDaysBefore: 180 },
};

/** When the domains of an extension can usually be renewed, before their expiry and after it. */
export const usualPeriods = (extension: string): Periods =>
  Option.getOrElse(
    Option.flatMap(Array.last(String.split(extension, ".")), (last) => Record.get(national, last)),
    () => generic,
  );
