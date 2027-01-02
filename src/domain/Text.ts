/**
 * Text as people enter it, with the shape that storing and comparing it needs.
 *
 * Characters that can be written in two ways are stored in one, so that equal
 * texts are equal. What is a code rather than prose, such as an address of a
 * mailbox or a postcode, may be typed with full-width characters, as keyboards
 * of East Asia do, and means the same.
 */
import { Array, DateTime, Option, pipe, Schema, SchemaTransformation, String } from "effect";
import punycode from "punycode/punycode.js";

import { isOwn, type Language, type OwnLanguage } from "./Language.ts";
import { expects } from "./Problem.ts";
import { normalized } from "./Unicode.ts";

const cleaned = SchemaTransformation.transform<string, string>({
  decode: (text) => String.trim(normalized("NFC")(text)),
  encode: (text) => text,
});

/** The database stores every character but the one with the number zero. */
const wellFormed = Schema.makeFilter(
  (text: string) => text.isWellFormed() && !String.includes("\0")(text),
  expects("readable"),
);
const single = Schema.isPattern(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u, expects("single_line"));

/** A text in one line. The spaces that keep a number and its unit together stay what they are. */
export const unfolded = (text: string): string =>
  pipe(text, String.replaceAll(/[^\S\u00a0\u202f]+/gu, " "), String.trim);

/** One line that may be left empty. */
export const OptionalLine = Schema.String.pipe(Schema.decode(cleaned)).check(
  wellFormed,
  Schema.isMaxLength(500),
  single,
);

const half = (text: string): string => String.trim(normalized("NFKC")(text));

/** Each letter of hiragana stands as far before the same one of katakana in Unicode. */
const kanaApart = 0x60;
const inKatakana = (text: string): string =>
  Array.join(
    Array.map(Array.fromIterable(text), (letter) =>
      /[ぁ-ゖ]/u.test(letter)
        ? Option.match(String.codePointAt(0)(letter), {
            onNone: () => letter,
            onSome: (code) => globalThis.String.fromCodePoint(code + kanaApart),
          })
        : letter,
    ),
    "",
  );

/**
 * How a name is read, as people in Japan write it beside the name, whose characters do not tell it. It is kept in katakana,
 * and may be typed in hiragana or in half its width.
 */
export const Reading = Schema.String.pipe(
  Schema.decode(
    SchemaTransformation.transform<string, string>({
      decode: (text) => inKatakana(half(text)),
      encode: (text) => text,
    }),
  ),
).check(wellFormed, Schema.isMaxLength(200), single);

/** One line that is not empty, such as a name or a subject. */
export const Line = OptionalLine.check(Schema.isNonEmpty());

/** A hyphen before a word that a list is narrowed down by leaves out what has it (see `AllBut`), so none begins with one. */
const unsigned = SchemaTransformation.transform<string, string>({
  decode: String.replace(/^[-\s]+/, ""),
  encode: (text) => text,
});

/** What people call one of several things, in a line that is not empty. A list can be narrowed down to it. */
export const Label = Schema.String.pipe(
  Schema.decode(SchemaTransformation.composeTransformation(cleaned, unsigned)),
).check(wellFormed, Schema.isMaxLength(500), single, Schema.isPattern(/^[^-]/, expects("some_text")));

/** What is a code rather than prose, however wide its characters were typed. */
export const Code = Schema.String.pipe(
  Schema.decode(SchemaTransformation.transform<string, string>({ decode: half, encode: (text) => text })),
);

/** A code such as a postcode or a tax number, which may be left empty. */
export const OptionalCode = Code.check(wellFormed, Schema.isMaxLength(100), single);

const folded = SchemaTransformation.transform<string, string>({
  decode: (text) => String.toLowerCase(half(text)),
  encode: (text) => text,
});

/** Text of several lines that may be left empty. */
export const Notes = Schema.String.check(wellFormed, Schema.isMaxLength(100_000));

/** Text of several lines that is not empty. */
export const Body = Notes.check(Schema.isPattern(/\S/, expects("some_text")));

/** What a line of an invoice is for. The options of a service stand below its name, each in a line of its own. */
export const Description = Body.check(Schema.isMaxLength(5000));

/** Some words exactly as they stand in one line of a text. */
export const Excerpt = Schema.String.check(
  wellFormed,
  Schema.isMaxLength(100_000),
  Schema.isPattern(/^\S(.*\S)?$/u, expects("some_text")),
);

/** An e-mail address in lower case. */
export const Email = Schema.String.pipe(Schema.decode(folded))
  .check(Schema.isMaxLength(254), Schema.isPattern(/^[^\s@<>",;:\\()[\]]+@[^\s@.]+(\.[^\s@.]+)+$/, expects("email")))
  .pipe(Schema.brand("Email"));
export type Email = typeof Email.Type;

/** The domain of an address. */
export const mailDomainOf = (address: string): string => Array.lastNonEmpty(String.split(address, "@"));

/** A word by which people find things again, in any script. */
export const Tag = Schema.String.pipe(Schema.decode(SchemaTransformation.composeTransformation(folded, unsigned)))
  .check(Schema.isMaxLength(40), Schema.isPattern(/^[^-\s,;、][^\s,;、]*$/, expects("word")))
  .pipe(Schema.brand("Tag"));
export type Tag = typeof Tag.Type;

/** How many words something can be found by. */
const maxTags = 20;

export const Tags = Schema.Array(Tag).check(Schema.isMaxLength(maxTags), Schema.isUnique());

/** The same with others, as far as there is room. */
export const withTags = (tags: ReadonlyArray<Tag>, more: ReadonlyArray<Tag>): ReadonlyArray<Tag> =>
  Array.take(Array.dedupe([...tags, ...more]), maxTags);

/** The last part of a page's address, in any script. */
export const Slug = Schema.String.pipe(Schema.decode(folded))
  .check(Schema.isMaxLength(100), Schema.isPattern(/^[\p{L}\p{M}\p{N}]+(-[\p{L}\p{M}\p{N}]+)*$/u, expects("slug")))
  .pipe(Schema.brand("Slug"));
export type Slug = typeof Slug.Type;

/** What a name makes of the address of its page, in which only letters and digits can stand. */
export const slugOf = (name: string): string =>
  pipe(
    String.toLowerCase(half(name)),
    String.replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, "-"),
    String.slice(0, 100),
    String.replaceAll(/^-|-$/g, ""),
  );

const isOnWeb = (text: string): boolean => /^https?:\/\//i.test(text) && URL.canParse(text);

/**
 * An address as people write it, which is often without what a browser puts in front: `example.com/help` is a page just as
 * well. What looks like something else, such as half a name or an address for mail, stays as it is.
 */
export const wholeAddress = (text: string): string =>
  /^[^\s/?#:@]+\.[^\s/?#:@]+(?::\d+)?(?:[/?#]\S*)?$/u.test(String.trim(text)) ? `https://${String.trim(text)}` : text;

/** The address of a page that people follow. Only the web is meant, as an address can also hold a script. */
export const WebAddress = Schema.String.check(Schema.makeFilter(isOnWeb, expects("web_address"))).pipe(
  Schema.decodeTo(Schema.URLFromString),
);

/** Whether an address is the path of a page here. With two slashes it would be that of another site. */
export const isPageHere = (text: string): boolean => /^\/(?![/\\])[^\s\\]*$/u.test(text);

/**
 * A page that the operator leads to: one anywhere on the web, or one of the pages here for customers by its path, such as
 * `/help/terms`, which everybody reads in their own language.
 */
export const PageAddress = Schema.String.check(
  Schema.makeFilter((text) => isOnWeb(text) || isPageHere(text), expects("page_address")),
);

/** What something of a plugin leads to: a page of wsctl by its path, or an address of the web over HTTPS, and nothing else. */
export const LinkAddress = Schema.String.check(
  Schema.makeFilter(
    (text) => /^\/(?![/\\])[^\s\\]*$/u.test(text) || (/^https:\/\//i.test(text) && URL.canParse(text)),
    expects("page_address"),
  ),
);

/** The address of a server that wsctl speaks to over HTTPS only, so that nobody between can change what it says. */
export const SecureAddress = Schema.String.check(
  Schema.makeFilter((text) => /^https:\/\//i.test(text) && URL.canParse(text), expects("secure_address")),
).pipe(Schema.decodeTo(Schema.URLFromString));

/** An ISO 3166 code of a country or region. */
export const CountryCode = Schema.String.check(Schema.isPattern(/^[A-Z]{2}$/, expects("country"))).pipe(
  Schema.brand("CountryCode"),
);
export type CountryCode = typeof CountryCode.Type;

/** An ISO 4217 currency code. */
export const CurrencyCode = Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/, expects("currency"))).pipe(
  Schema.brand("CurrencyCode"),
);
export type CurrencyCode = typeof CurrencyCode.Type;

const label = "[a-z0-9_]([a-z0-9-]{0,61}[a-z0-9])?";

/**
 * The form in which the domain name system knows a name, which may have been
 * typed in any script: `bücher.example` is `xn--bcher-kva.example`.
 */
export const toAscii = (text: string): string => {
  const name = pipe(half(text), String.replace(/[。｡]/g, "."));
  return /^[\p{ASCII}]*$/u.test(name) ? String.toLowerCase(name) : (URL.parse(`http://${name}`)?.hostname ?? name);
};

/** A name as people write it, unless it only begins as if it were in ASCII form. */
export const toLetters: (name: string) => Option.Option<string> = Option.liftThrowable(punycode.toUnicode);

/** Whoever has such a name can be shown it in its own letters. */
const isReadable = (name: string): boolean => Option.isSome(toLetters(name));

/** A host or domain name in lower case, in ASCII form. */
export const HostName = Schema.String.pipe(
  Schema.decode(SchemaTransformation.transform<string, string>({ decode: toAscii, encode: (text) => text })),
)
  .check(
    Schema.isMaxLength(253),
    Schema.isPattern(new RegExp(`^${label}(\\.${label})+$`), expects("host")),
    Schema.makeFilter(isReadable, expects("host")),
  )
  .pipe(Schema.brand("HostName"));
export type HostName = typeof HostName.Type;

/** A name and all those above it that can be somebody's, the nearest first. */
export const upwards = (name: string): ReadonlyArray<HostName> => {
  const labels = String.split(name, ".");
  return Array.getSomes(
    Array.map(labels, (_, above) => Schema.decodeOption(HostName)(Array.join(Array.drop(labels, above), "."))),
  );
};

/** Whether a name has letters other than a to z, digits and hyphens, as it is written in ASCII then. */
export const isInternational = (name: HostName): boolean =>
  Array.some(String.split(name, "."), String.startsWith("xn--"));

/**
 * The languages that registries know for names in other letters than a to z,
 * by the two letters of ISO 639-1, or by three of ISO 639-2 where there are no two.
 */
export const NameLanguage = Schema.Literals([
  "ae",
  "af",
  "an",
  "ar",
  "as",
  "az",
  "ba",
  "be",
  "bg",
  "bn",
  "bo",
  "bs",
  "ca",
  "ce",
  "co",
  "cs",
  "cv",
  "cy",
  "da",
  "de",
  "dv",
  "el",
  "en",
  "es",
  "et",
  "eu",
  "fa",
  "fi",
  "fj",
  "fo",
  "fr",
  "fy",
  "ga",
  "gd",
  "gu",
  "he",
  "hi",
  "hr",
  "hu",
  "hy",
  "id",
  "is",
  "it",
  "ja",
  "jv",
  "ka",
  "kk",
  "km",
  "ko",
  "ks",
  "ku",
  "ky",
  "lb",
  "lo",
  "lt",
  "lv",
  "mi",
  "mk",
  "ml",
  "mn",
  "ms",
  "mt",
  "my",
  "ne",
  "nl",
  "no",
  "or",
  "os",
  "pa",
  "pl",
  "ps",
  "pt",
  "ro",
  "ru",
  "sa",
  "sc",
  "sd",
  "si",
  "sk",
  "sl",
  "sm",
  "so",
  "sq",
  "sr",
  "sv",
  "sw",
  "ta",
  "te",
  "tg",
  "th",
  "tr",
  "uk",
  "ur",
  "uz",
  "vi",
  "yi",
  "zh",
  "ast",
  "awa",
  "bal",
  "ban",
  "bas",
  "bho",
  "car",
  "cop",
  "doi",
  "gon",
  "inh",
  "raj",
  "syr",
]);
export type NameLanguage = typeof NameLanguage.Type;

/** Scripts that mostly one language is written in, and letters that only some languages have. */
const scripts: ReadonlyArray<readonly [RegExp, NameLanguage]> = [
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, "ja"],
  [/\p{Script=Han}/u, "zh"],
  [/\p{Script=Hangul}/u, "ko"],
  [/\p{Script=Cyrillic}/u, "ru"],
  [/\p{Script=Greek}/u, "el"],
  [/\p{Script=Arabic}/u, "ar"],
  [/\p{Script=Hebrew}/u, "he"],
  [/\p{Script=Thai}/u, "th"],
  [/\p{Script=Devanagari}/u, "hi"],
  [/[äöüß]/u, "de"],
  [/ñ/u, "es"],
  [/[ãõ]/u, "pt"],
  [/[çéèêëàâîïôûœ]/u, "fr"],
];

/** What each language of wsctl is written with beside the letters a to z. Several of them share letters. */
const letters: Readonly<Record<OwnLanguage, readonly [RegExp, NameLanguage]>> = {
  en: [/[^\s\S]/u, "en"],
  de: [/[äöüß]/u, "de"],
  fr: [/[àâæçéèêëîïôœùû]/u, "fr"],
  "pt-BR": [/[áàâãçéêíóôõú]/u, "pt"],
  ja: [/[\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script_Extensions=Han}]/u, "ja"],
  "zh-Hans": [/\p{Script_Extensions=Han}/u, "zh"],
  "zh-Hant": [/\p{Script_Extensions=Han}/u, "zh"],
};

/**
 * The language that a name is most likely in, for people to correct: that of
 * whoever asks if it is written with all of its letters, as 日本語 is Japanese
 * for one reader and Chinese for another. Nothing for a name in letters a to z,
 * or if nothing tells.
 */
export const likelyLanguage = (name: HostName, reader: Language): NameLanguage | null => {
  if (!isInternational(name)) return null;
  const written = punycode.toUnicode(name);
  const beyond = Array.fromIterable(String.replaceAll(/[a-z\d.-]/gu, "")(written));
  const [own, language] = isOwn(reader) ? letters[reader] : letters.en;
  return Array.every(beyond, (letter) => own.test(letter))
    ? language
    : pipe(
        Array.findFirst(scripts, ([some]) => some.test(written)),
        Option.map(([, one]) => one),
        Option.getOrNull,
      );
};

/** A domain extension with its dot, such as `.co.uk`, in ASCII form. It may be typed without the dot. */
export const Extension = Schema.String.pipe(
  Schema.decode(
    SchemaTransformation.transform<string, string>({
      decode: (text) => `.${toAscii(pipe(half(text), String.replace(/^[.。｡]/, "")))}`,
      encode: (text) => text,
    }),
  ),
)
  .check(
    Schema.isPattern(new RegExp(`^(\\.${label})+$`), expects("extension")),
    Schema.makeFilter(isReadable, expects("extension")),
  )
  .pipe(Schema.brand("Extension"));
export type Extension = typeof Extension.Type;

/** The extension of a name that can be registered: what follows its first label. */
export const extensionOf = (name: HostName): Option.Option<Extension> =>
  pipe(
    String.indexOf(".")(name),
    Option.map((dot) => String.slice(dot)(name)),
    Option.flatMap(Schema.decodeOption(Extension)),
  );

/**
 * Whether the rules for generic domains hold for a name, which are the same everywhere. The registries of countries, whose
 * extensions have two letters, have their own. Which are those of countries among the others in their own letters, the name does
 * not say.
 */
export const isGeneric = (name: HostName): boolean => {
  const top = Array.lastNonEmpty(String.split(name, "."));
  return top.length > 2 && !String.startsWith("xn--")(top);
};

/** A long code in groups of four, as people read it and type it over. */
export const inFours = (code: string): string => pipe(code, String.replace(/.{4}/gu, "$& "), String.trim);

/** A time zone by its name in the IANA database, such as `Asia/Kolkata`. */
export const ZoneName = Schema.String.check(
  Schema.makeFilter((name) => Option.isSome(DateTime.zoneMakeNamed(name)), expects("zone")),
);
