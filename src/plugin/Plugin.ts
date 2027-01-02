/**
 * A plugin: a package whose default export is made by `make`. It has a name,
 * its words in English and in as many other languages of wsctl as it likes,
 * and what it brings. Its version and
 * the versions of wsctl that it works with are those of its `package.json`.
 *
 * @since 0.1.0
 */
import { Array, Option, pipe, Predicate, Record, Result, String } from "effect";

import { type InEach, languagesOf } from "#domain/Translated";

import type { Listens } from "./Activity.ts";
import type { Holds } from "./Customers.ts";
import type { Provides, Settings, Way } from "./Kinds.ts";
import type { Worded } from "./Page.ts";

type Fn = (...values: never) => unknown;

/**
 * Words with the shape of the English ones, of which any may be missing.
 *
 * @since 0.1.0
 */
export type Partly<T> = { readonly [K in keyof T]?: T[K] extends string | Fn ? T[K] : Partly<T[K]> };

/**
 * The words of a plugin: all of them in English, and in any other language,
 * such as `de` or `es`, as many as it has. Whoever reads a language that lacks
 * some finds them in that of the company, or in English.
 *
 * @since 0.1.0
 */
export type Texts<T> = { readonly en: T } & { readonly [language: string]: Partly<T> };

/**
 * The words of a setting: its label, what helps to fill it in, and the names
 * of its choices where it has any.
 *
 * @since 0.1.0
 */
export interface SettingWords {
  readonly label: string;
  readonly hint?: string;
  readonly choices?: Readonly<Record<string, string>>;
}

/**
 * The words of a module: its name, one line for whoever does not know it, and
 * those of each of its settings.
 *
 * @since 0.1.0
 */
export interface ModuleWords<Fields> {
  readonly label: string;
  readonly about: string;
  readonly settings: { readonly [Name in keyof Fields]: SettingWords };
}

/**
 * The words of a payment provider, which customers read too: what the button
 * says with which they pay through it, such as "Pay by card", and the `notice`
 * that the provider wants to be beside it, if it wants one.
 *
 * @since 0.1.0
 */
export interface GatewayWords<Fields> extends ModuleWords<Fields> {
  readonly pay: string;
  readonly notice?: string;
}

/**
 * The words of a service that tells people from programs, with the `notice`
 * that it wants to be on every page where its widget runs, if it wants one. A
 * link in it is written as in Markdown.
 *
 * @since 0.1.0
 */
export interface CaptchaWords<Fields> extends ModuleWords<Fields> {
  readonly notice?: string;
}

/**
 * The words of what a panel asks of whoever adds a server: what it is, and
 * what helps to fill it in.
 *
 * @since 0.1.0
 */
export type EntryWords = Pick<SettingWords, "hint" | "label">;

/**
 * The words of something that only this panel does: what its button says, what
 * comes of it, what is chosen for it, and what the panel tells afterwards, such
 * as a password.
 *
 * @since 0.1.0
 */
export interface DeedWords {
  readonly label: string;
  readonly hint?: string;
  readonly choice?: string;
  readonly secret?: string;
}

/**
 * The words of a panel, with what a server is asked for: the name and the
 * secret of a user, a key, or both where the panel takes either. Those of what
 * only this panel does stand in `deeds`, and those of what it keeps with each
 * account in `kept`.
 *
 * @since 0.1.0
 */
export type PanelWords<
  Fields,
  Access extends Way,
  Deed extends string = never,
  Kept extends string = never,
> = ModuleWords<Fields> & {
  readonly access: {
    readonly [W in Access]: W extends "user" ? { readonly name: EntryWords; readonly secret: EntryWords } : EntryWords;
  };
} & ([Deed] extends [never] ? {} : { readonly deeds: { readonly [D in Deed]: DeedWords } }) &
  ([Kept] extends [never] ? {} : { readonly kept: { readonly [K in Kept]: EntryWords } });

/**
 * The words of a report: its name, one line about it, and what its columns are
 * called.
 *
 * @since 0.1.0
 */
export interface ReportWords<Columns> {
  readonly label: string;
  readonly about: string;
  readonly columns: { readonly [Name in keyof Columns]: string };
}

/**
 * The words of something that can be done on a page: what its button says,
 * what comes of it, what it asks for, and what the secret is called if it
 * answers with one. wsctl asks by itself whether somebody means what cannot be
 * taken back.
 *
 * @since 0.1.0
 */
export type PageDeedWords<D> = {
  readonly label: string;
  readonly hint?: string;
} & (D extends { readonly asks: { readonly fields: infer Fields } }
  ? {} extends Fields
    ? { readonly settings?: {} }
    : { readonly settings: { readonly [Name in keyof Fields]: SettingWords } }
  : {}) &
  (D extends { readonly answers: "secret" | null }
    ? [D["answers"]] extends [null]
      ? {}
      : { readonly answer: string }
    : {});

/** Of the parts of a page, those with names for what is in them. */
type WithColumns<Parts> = {
  readonly [Name in keyof Parts as Parts[Name] extends { readonly columns: unknown } ? Name : never]: Parts[Name];
};

/** Nothing has to be said where there is nothing. */
type Where<Key extends string, All> = {} extends All ? { readonly [K in Key]?: All } : { readonly [K in Key]: All };

/**
 * The words of a page or a section: its title, one line about it, and those of
 * its parts and of what can be done there. A part can have a title of its own.
 *
 * @since 0.1.0
 */
export type PageWords<Parts, Deeds> = { readonly label: string; readonly about: string } & Where<
  "parts",
  {
    readonly [Name in keyof WithColumns<Parts>]: {
      readonly label?: string;
      readonly columns: {
        readonly [Column in keyof (Parts[Name] extends { readonly columns: infer C } ? C : never)]: string;
      };
    };
  } & { readonly [Name in Exclude<keyof Parts, keyof WithColumns<Parts>>]?: { readonly label?: string } }
> &
  Where<"deeds", { readonly [Name in keyof Deeds]: PageDeedWords<Deeds[Name]> }>;

/**
 * The words of a command: one line about it, and what it is told.
 *
 * @since 0.1.0
 */
export type CommandWords<Fields> = { readonly about: string } & Where<
  "settings",
  { readonly [Name in keyof Fields]: SettingWords }
>;

/**
 * The words of what is not set up, such as a theme: its name, and one line for whoever does not know it.
 *
 * @since 0.1.0
 */
export type PlainWords = Omit<ModuleWords<never>, "settings">;

/** The words of the modules of a kind that needs none of its own. */
type UsualWords<Kinds> = {
  readonly [Name in keyof Kinds]: Kinds[Name] extends { readonly settings: infer S extends Settings }
    ? ModuleWords<S["fields"]>
    : never;
};

/** The words of pages or sections. */
type PagesWords<Kinds> = {
  readonly [Name in keyof Kinds]: Kinds[Name] extends Worded<infer Parts, infer Deeds>
    ? PageWords<Parts, Deeds>
    : never;
};

/** The words of the modules of each kind. */
interface WordsOf<Kinds> {
  readonly gateways: {
    readonly [Name in keyof Kinds]: Kinds[Name] extends { readonly settings: infer S extends Settings }
      ? GatewayWords<S["fields"]>
      : never;
  };
  readonly authorities: UsualWords<Kinds>;
  readonly panels: {
    readonly [Name in keyof Kinds]: Kinds[Name] extends {
      readonly settings: infer S extends Settings;
      readonly access: ReadonlyArray<infer Access extends Way>;
      readonly deeds: ReadonlyArray<infer Deed extends string>;
      readonly kept: ReadonlyArray<infer Kept extends string>;
    }
      ? PanelWords<S["fields"], Access, Deed, Kept>
      : never;
  };
  readonly registrars: UsualWords<Kinds>;
  readonly accessPoints: UsualWords<Kinds>;
  readonly rateSources: UsualWords<Kinds>;
  readonly relays: UsualWords<Kinds>;
  readonly assessors: UsualWords<Kinds>;
  readonly captchas: {
    readonly [Name in keyof Kinds]: Kinds[Name] extends { readonly settings: infer S extends Settings }
      ? CaptchaWords<S["fields"]>
      : never;
  };
  /** wsctl itself has the words for the setting `audience`. */
  readonly secondSteps: {
    readonly [Name in keyof Kinds]: Kinds[Name] extends { readonly settings: infer S extends Settings }
      ? ModuleWords<Omit<S["fields"], "audience">>
      : never;
  };
  readonly fileStores: UsualWords<Kinds>;
  readonly bookkeepers: UsualWords<Kinds>;
  readonly connectors: UsualWords<Kinds>;
  readonly deciders: UsualWords<Kinds>;
  readonly importers: UsualWords<Kinds>;
  readonly taxServices: UsualWords<Kinds>;
  readonly invoiceSystems: UsualWords<Kinds>;
  readonly themes: { readonly [Name in keyof Kinds]: PlainWords };
  readonly languages: { readonly [Name in keyof Kinds]: PlainWords };
  readonly mailingLists: UsualWords<Kinds>;
  readonly exporters: UsualWords<Kinds>;
  readonly certificateSuppliers: UsualWords<Kinds>;
  readonly reports: {
    readonly [Name in keyof Kinds]: Kinds[Name] extends { readonly columns: infer Columns }
      ? ReportWords<Columns>
      : never;
  };
  readonly pages: PagesWords<Kinds>;
  readonly sections: PagesWords<Kinds>;
  readonly commands: {
    readonly [Name in keyof Kinds]: Kinds[Name] extends { readonly asks: infer S extends Settings }
      ? CommandWords<S["fields"]>
      : never;
  };
}

/**
 * The words that a plugin must have in English for what it brings: one line
 * about itself, and those of each module and each report. Anything else that it
 * says to people stands beside them.
 *
 * @since 0.1.0
 */
export type Needed<P extends Provides> = { readonly about: string } & {
  readonly [Kind in keyof P & keyof Provides]: WordsOf<P[Kind]>[Kind];
};

/**
 * Words in English, and in other languages with the shape of the English
 * ones, so that a text that English does not have does not compile.
 *
 * **Example** (Words in English and in some other languages)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Plugin } from "@nmnmcc/wsctl/plugin"
 *
 * const texts = Plugin.texts({
 *   en: { scan: "Scan the code with Alipay.", wait: "We are waiting for the payment." },
 *   "zh-Hans": { scan: "请用支付宝扫码。", wait: "正在等待付款。" },
 *   de: { scan: "Scannen Sie den Code mit Alipay." }
 * })
 *
 * deepStrictEqual(Plugin.translated(texts, ({ wait }) => wait), {
 *   en: "We are waiting for the payment.",
 *   "zh-Hans": "正在等待付款。"
 * })
 * ```
 *
 * @since 0.1.0
 */
export const texts = <T>(all: { readonly en: T } & { readonly [language: string]: Partly<NoInfer<T>> }): Texts<T> =>
  all;

/**
 * One text of a plugin in every language that has it, such as the
 * instructions of a way to pay, which wsctl shows in the language of the
 * reader. Who reads another one gets it in that of the company, or in English.
 *
 * @since 0.1.0
 */
export const translated = <T>(all: Texts<T>, pick: (words: Partly<T>) => string | undefined): InEach<string> =>
  Record.fromEntries(
    Array.filterMap(languagesOf(all), (language) =>
      pipe(
        Option.fromNullishOr(all[language]),
        Option.flatMap((words) => Option.fromNullishOr(pick(words))),
        Option.filter(String.isNonEmpty),
        Option.match({
          onNone: () => Result.failVoid,
          onSome: (text) => Result.succeed([language, text] as const),
        }),
      ),
    ),
  );

const TypeId = "~@nmnmcc/wsctl/plugin/Plugin";

/**
 * A plugin, as `make` makes it.
 *
 * @since 0.1.0
 */
export interface Plugin {
  readonly [TypeId]: typeof TypeId;
  readonly name: string;
  readonly texts: Texts<unknown>;
  readonly provides: Provides;
  /** Where one reads how it is set up. */
  readonly manual?: string;
  /** What it does when it hears of what happens in wsctl. */
  readonly listens?: Listens;
  /** What becomes of what it keeps of customers when an account is erased, or joined with another. */
  readonly holds?: Holds;
  /** The folder of the migrations of its tables, beside its `package.json`, if it has tables. */
  readonly migrations?: string;
}

/**
 * Makes a plugin. Its name becomes part of addresses and keys: lower-case
 * letters, digits and hyphens, beginning with a letter. A plugin with tables
 * names the folder of their migrations, such as `drizzle`, beside its
 * `package.json`. The address in `manual` is where one reads how it is set up,
 * such as `https://example.com/docs`: the forms for its settings lead there.
 *
 * @since 0.1.0
 */
export const make = <const P extends Provides, T extends Needed<P>>(plugin: {
  readonly name: string;
  readonly texts: Texts<T>;
  readonly provides: P;
  readonly manual?: string;
  readonly listens?: Listens;
  readonly holds?: Holds;
  readonly migrations?: string;
}): Plugin => ({ [TypeId]: TypeId, ...plugin });

/**
 * Whether something is a plugin, such as the default export of a package that
 * is named as one.
 *
 * @since 0.1.0
 */
export const isPlugin = (value: unknown): value is Plugin => Predicate.hasProperty(value, TypeId);
