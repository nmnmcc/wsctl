/**
 * Plugins as wsctl loads them. Each is checked as a whole before anything of
 * it is used: that it is one, its name, its English words, the settings of its
 * modules, and where its migrations are. Whatever another language lacks is
 * said in English. wsctl does not start when a plugin that it is to load
 * cannot be, as it would not with a part of its own broken, and says why.
 */
import {
  Array,
  Context,
  Data,
  Effect,
  Equal,
  Function,
  Layer,
  MutableRef,
  Number,
  Option,
  Predicate,
  Record,
  Result,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";

import * as CustomerTexts from "#customer/Texts";
import type { Refused } from "#domain/Errors";
import { EventName } from "#domain/Hooks";
import { broughtAs } from "#domain/Language";
import { Color, Corners, Palette } from "#domain/Look";
import {
  type AccountKind,
  addonPrefix,
  type Field,
  fieldsOf,
  limits,
  ModuleKind,
  ModuleName,
  type ServingKind,
  type PanelAccess,
  type SettingsSchema,
  type Words,
} from "#domain/Modules";
import type { PluginReport } from "#domain/PluginReports";
import type { PluginSource } from "#domain/Plugins";
import { RegistryField } from "#domain/RegistryFields";
import { Cell, CellKind } from "#domain/Reports";
import { Audience } from "#domain/SecondSteps";
import { SpanName } from "#domain/Spans";
import { CountryCode, CurrencyCode, Extension } from "#domain/Text";
import { languagesOf } from "#domain/Translated";
import { catalogs, inEachLanguage } from "#localization/Catalogs";
import { registryFields as registryFieldsInEnglish } from "#localization/catalogs/en/registryFields";
import { completed } from "#localization/Filling";
import { type Heard, type Listens, tell } from "#plugin/Activity";
import type { Holds } from "#plugin/Customers";
import type * as Kinds from "#plugin/Kinds";
import { isPlugin, type Plugin } from "#plugin/Plugin";
import { isDemanding, isSetting } from "#plugin/Setting";
import * as StaffTexts from "#staff/Texts";
import { leastContrast } from "#style/Colors";
import { contrastOf } from "#style/Shade";

import { Database, type Failure, type Writer } from "../database/Database.ts";
import { type Holder, Holders } from "../Holders.ts";
import { isOn } from "../Modules.ts";
import type { AccessPointModule } from "../modules/AccessPoint.ts";
import type { Assessor } from "../modules/Assessor.ts";
import type { AuthorityModule } from "../modules/Authority.ts";
import type { BookkeeperModule } from "../modules/Bookkeeper.ts";
import type { CaptchaModule } from "../modules/Captcha.ts";
import type { CertificateSupplier } from "../modules/CertificateSupplier.ts";
import type { ConnectorModule } from "../modules/Connector.ts";
import type { DeciderModule } from "../modules/Decider.ts";
import { discreet, settingsIn } from "../modules/Discretion.ts";
import type { RateSource } from "../modules/ExchangeRates.ts";
import type { Exporter } from "../modules/Exporter.ts";
import type { FileStoreModule } from "../modules/FileStore.ts";
import type { GatewayModule } from "../modules/Gateway.ts";
import type { ImporterModule } from "../modules/Importer.ts";
import type { InvoiceSystemModule } from "../modules/InvoiceSystem.ts";
import type { LanguageModule } from "../modules/Language.ts";
import type { MailingList } from "../modules/MailingList.ts";
import type { ModuleError } from "../modules/ModuleError.ts";
import type { PanelDriver, PanelModule } from "../modules/Panel.ts";
import type { RegistrarModule } from "../modules/Registrar.ts";
import type { Relay } from "../modules/Relay.ts";
import type { SecondStepModule } from "../modules/SecondStep.ts";
import type { TaxServiceModule } from "../modules/TaxService.ts";
import type { ThemeModule } from "../modules/Theme.ts";
import { BroughtCatalogs } from "../Wording.ts";
import type { AccountModule, Module } from "./Module.ts";
import { type AccountModules, type ModuleOf, type Modules, type OpenedOf, Registry } from "./Registry.ts";

/** A plugin to be loaded: where it comes from, and its default export, or why it has none. */
export interface Candidate {
  readonly source: PluginSource;
  /** Its package, or its directory. */
  readonly origin: string;
  readonly version: string;
  /** Where it lies, which its migrations are below. The demo, which has no files, has none. */
  readonly directory: string | null;
  readonly exported: Result.Result<unknown, string>;
}

/** A plugin as wsctl found it: with its modules, or with what keeps it from loading. */
export interface Found extends Omit<Candidate, "exported" | "directory"> {
  readonly name: string;
  readonly about: Words | null;
  readonly modules: ReadonlyArray<Brought>;
  readonly problems: ReadonlyArray<string>;
}

/** What a plugin brings, as others name it. */
export interface Brought {
  readonly kind: ModuleKind;
  readonly name: ModuleName;
  readonly label: Words;
}

/** A plugin that is loaded. */
export type Loaded = Omit<Found, "problems" | "about"> & { readonly about: Words };

/** Every plugin that the installation names, in the order in which they were loaded. */
export class Plugins extends Context.Service<Plugins, ReadonlyArray<Loaded>>()("wsctl/server/plugins/Plugins") {}

/** Plugins that are named and cannot be loaded, without which wsctl does not start. */
export class Unloadable extends Data.TaggedError("Unloadable")<{ readonly message: string }> {}

/** A plugin that listens for what happens. */
export interface Listener {
  /** What it listens for. */
  readonly hears: ReadonlyArray<EventName>;
  readonly hear: (heard: Heard) => Effect.Effect<void, ModuleError | Refused | Failure>;
}

/** The plugins that listen by themselves, by their names, in the order in which they were loaded. Connectors are among the modules. */
export class Listeners extends Context.Service<Listeners, ReadonlyMap<ModuleName, Listener>>()(
  "wsctl/server/plugins/Listeners",
) {}

/** A report that a plugin brings, with what gives its rows. */
export interface BroughtReport {
  readonly plugin: ModuleName;
  readonly view: PluginReport;
  /** Cells in the order of the columns. */
  readonly rows: (asked: Kinds.Asked) => Stream.Stream<ReadonlyArray<Cell>, Failure, Database>;
}

/** The reports of the plugins, in the order in which these were loaded. */
export class BroughtReports extends Context.Service<BroughtReports, ReadonlyArray<BroughtReport>>()(
  "wsctl/server/plugins/BroughtReports",
) {}

const Text = Schema.NonEmptyString;

const SettingWords = Schema.Struct({
  label: Text,
  hint: Schema.optionalKey(Text),
  choices: Schema.optionalKey(Schema.Record(Schema.String, Text)),
});

const ModuleWords = Schema.Struct({
  label: Text,
  about: Text,
  settings: Schema.Record(Schema.String, SettingWords),
});

/** There is nothing to set up. */
const PlainWords = Schema.Struct(Struct.omit(ModuleWords.fields, ["settings"]));

/** What a service wants to be said where it is used, if it wants that. */
const noticed = { notice: Schema.optionalKey(Text) };

const GatewayWords = Schema.Struct({ ...ModuleWords.fields, ...noticed, pay: Text });

const CaptchaWords = Schema.Struct({ ...ModuleWords.fields, ...noticed });

const EntryWords = Schema.Struct({ label: Text, hint: Schema.optionalKey(Text) });

const PanelWords = Schema.Struct({
  ...ModuleWords.fields,
  access: Schema.Struct({
    user: Schema.optionalKey(Schema.Struct({ name: EntryWords, secret: EntryWords })),
    key: Schema.optionalKey(EntryWords),
  }),
  deeds: Schema.optionalKey(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        ...EntryWords.fields,
        choice: Schema.optionalKey(Text),
        secret: Schema.optionalKey(Text),
      }),
    ),
  ),
  kept: Schema.optionalKey(Schema.Record(Schema.String, EntryWords)),
});

const ReportWords = Schema.Struct({ label: Text, about: Text, columns: Schema.Record(Schema.String, Text) });

const isModuleName = Schema.is(ModuleName);

const wordsOf = <S extends Schema.Constraint>(words: S) => Schema.optionalKey(Schema.Record(Schema.String, words));

/** The words that wsctl itself reads of a plugin, which it has in English. */
const Needed = Schema.Struct({
  about: Text,
  gateways: wordsOf(GatewayWords),
  authorities: wordsOf(ModuleWords),
  panels: wordsOf(PanelWords),
  registrars: wordsOf(ModuleWords),
  accessPoints: wordsOf(ModuleWords),
  rateSources: wordsOf(ModuleWords),
  relays: wordsOf(ModuleWords),
  assessors: wordsOf(ModuleWords),
  captchas: wordsOf(CaptchaWords),
  secondSteps: wordsOf(ModuleWords),
  fileStores: wordsOf(ModuleWords),
  bookkeepers: wordsOf(ModuleWords),
  connectors: wordsOf(ModuleWords),
  deciders: wordsOf(ModuleWords),
  importers: wordsOf(ModuleWords),
  taxServices: wordsOf(ModuleWords),
  invoiceSystems: wordsOf(ModuleWords),
  themes: wordsOf(PlainWords),
  languages: wordsOf(PlainWords),
  mailingLists: wordsOf(ModuleWords),
  exporters: wordsOf(ModuleWords),
  certificateSuppliers: wordsOf(ModuleWords),
  reports: wordsOf(ReportWords),
});

/** A text of the plugin in a language, if the words of that language have it where English does. */
const textAt = (words: unknown, path: ReadonlyArray<string>): Option.Option<string> =>
  Array.reduce(path, Option.some(words), (at, key) =>
    Option.flatMap(at, (value) => (Predicate.hasProperty(value, key) ? Option.some(value[key]) : Option.none())),
  ).pipe(Option.filter(Predicate.isString), Option.filter(String.isNonEmpty));

/** A text of the plugin in every language that has it. English always does. */
const inEvery = (texts: Plugin["texts"], english: string, path: ReadonlyArray<string>): Words => ({
  ...Record.fromEntries(
    Array.flatMap(languagesOf(texts), (language) =>
      Option.match(textAt(texts[language], path), { onNone: () => [], onSome: (text) => [[language, text] as const] }),
    ),
  ),
  en: english,
});

/** A text of a module in every language, which is this one in English and stands there among its words. */
type Say = (english: string, ...path: ReadonlyArray<string>) => Words;

const noticeOf = ({ notice }: { readonly notice?: string }, say: Say): Words | null =>
  notice === undefined ? null : say(notice, "notice");

/** What every module of a plugin is. */
type Described = Omit<Module, "nature">;

/** A kind of modules, and how one of it is loaded. */
interface Family<Kind, Said, M, Shared = Context.Context<Kinds.Services>> {
  /** Where its modules are among what a plugin provides, and among its words. */
  readonly shelf: Exclude<keyof Kinds.Provides, "reports">;
  /** What it is called in problems. */
  readonly called: string;
  /** What is wrong with a module of the kind, or with its words, beside what may be with any. */
  readonly wrong: (
    kind: Kind,
    fields: ReadonlyArray<ReturnType<typeof fieldsOf>[number]>,
    said: Option.Option<Said>,
    name: string,
  ) => ReadonlyArray<string>;
  /** The settings that every module of the kind has, for which wsctl has the words. */
  readonly ours?: Readonly<Record<string, Pick<Field, "choices" | "hint" | "label">>>;
  readonly load: (
    kind: Kind,
    module: Described,
    words: { readonly said: Said; readonly say: Say },
    shared: Shared,
  ) => Effect.Effect<M>;
}

/** A module that has been checked, and loads once there are services for it. */
interface Loadable<M, Shared = Context.Context<Kinds.Services>> {
  readonly name: ModuleName;
  readonly label: Words;
  readonly load: (shared: Shared) => Effect.Effect<M>;
}

/** What makes a module at which the operator has an account out of its kind. */
const account = <Opened extends object>(
  kind: Kinds.Kind<SettingsSchema, Opened>,
  module: Described,
  shared: Context.Context<Kinds.Services>,
) => ({
  ...module,
  secrets: Array.filterMap(module.fields, ({ input, name }) =>
    input._tag === "Secret" ? Result.succeed(name) : Result.failVoid,
  ),
  open: keptOpen(kind, shared),
});

const gateways: Family<Kinds.GatewayKind, typeof GatewayWords.Type, GatewayModule> = {
  shelf: "gateways",
  called: "payment provider",
  wrong: ({ notifications }, fields) =>
    notifications === null || Array.some(fields, ({ name }) => name === notifications.before)
      ? []
      : [`The notice about notifications stands before ${notifications.before}, which is no setting.`],
  load: (kind, module, { said, say }, shared) => {
    const { charges, means, notifications, taken } = kind;
    const nature = { charges, means, notifications, taken, pay: say(said.pay, "pay"), notice: noticeOf(said, say) };
    return Effect.succeed({ ...account(kind, module, shared), nature });
  },
};

const authorities: Family<Kinds.AuthorityKind, typeof ModuleWords.Type, AuthorityModule> = {
  shelf: "authorities",
  called: "tax authority",
  wrong: () => [],
  load: (kind, module, _, shared) =>
    Effect.succeed({ ...account(kind, module, shared), nature: { prefixes: kind.prefixes } }),
};

/** A kind of which nothing is known before a module of it is set up. */
const alike = <Opened extends object>({
  called,
  shelf,
}: Pick<Family<never, never, never>, "called" | "shelf">): Family<
  Kinds.Kind<SettingsSchema, Opened>,
  typeof ModuleWords.Type,
  AccountModule<null, Opened>
> => ({
  shelf,
  called,
  wrong: () => [],
  load: (kind, module, _, shared) => Effect.succeed({ ...account(kind, module, shared), nature: null }),
});

const accessPoints: Family<Kinds.AccessPointKind, typeof ModuleWords.Type, AccessPointModule> = {
  shelf: "accessPoints",
  called: "access point",
  wrong: () => [],
  load: (kind, module, _, shared) =>
    Effect.succeed({ ...account(kind, module, shared), nature: { variants: kind.variants } }),
};
const rateSources = alike<RateSource>({ shelf: "rateSources", called: "source of exchange rates" });
const relays = alike<Relay>({ shelf: "relays", called: "service that delivers emails" });
const assessors = alike<Assessor>({ shelf: "assessors", called: "service that assesses orders" });
const mailingLists = alike<MailingList>({ shelf: "mailingLists", called: "program with a mailing list" });
const exporters = alike<Exporter>({ shelf: "exporters", called: "format of files for accounting" });
const certificateSuppliers = alike<CertificateSupplier>({
  shelf: "certificateSuppliers",
  called: "supplier of certificates",
});

/** What a policy of a page lets in: one host, or all below one, and nothing that ends the list that it stands in. */
const letIn = /^https:\/\/(?:\*\.)?[a-z\d-]+(?:\.[a-z\d-]+)+$/;

/** Whether something comes from one of the hosts that a page lets in. */
const isFrom = (address: string, hosts: ReadonlyArray<string>): boolean => {
  const origin = URL.canParse(address) ? new URL(address).origin : "";
  return Array.some(
    hosts,
    (host) =>
      host === origin ||
      (String.startsWith("https://*.")(host) && String.endsWith(String.replace("https://*", "")(host))(origin)),
  );
};

const captchas: Family<Kinds.CaptchaKind, typeof CaptchaWords.Type, CaptchaModule> = {
  shelf: "captchas",
  called: "service that tells people from programs",
  wrong: ({ hosts, script }) => [
    ...Array.map(
      Array.filter(hosts, (host) => !letIn.test(host)),
      (host) => `Its widget comes from ${host}, which is no host with https:// before it.`,
    ),
    ...(isFrom(script, hosts) ? [] : [`The script ${script} is from none of the hosts of its widget.`]),
  ],
  load: (kind, module, { said, say }, shared) => {
    const { hosts, name, opens, options, script } = kind;
    const nature = { hosts, name, opens, options, script, notice: noticeOf(said, say) };
    return Effect.succeed({ ...account(kind, module, shared), nature });
  },
};

const secondSteps: Family<Kinds.SecondStepKind, typeof ModuleWords.Type, SecondStepModule> = {
  shelf: "secondSteps",
  called: "service for second steps",
  ours: {
    audience: {
      label: inEachLanguage(({ vocabulary }) => vocabulary.stepAudience.label),
      hint: null,
      choices: Record.fromEntries(
        Array.map(Audience.literals, (one) => [
          one,
          inEachLanguage(({ vocabulary }) => vocabulary.stepAudience.choices[one]),
        ]),
      ),
    },
  },
  wrong: () => [],
  load: (kind, module, _, shared) =>
    Effect.succeed({ ...account(kind, module, shared), nature: { shape: kind.shape } }),
};

const bookkeepers: Family<Kinds.BookkeeperKind, typeof ModuleWords.Type, BookkeeperModule> = {
  shelf: "bookkeepers",
  called: "program for accounting",
  wrong: () => [],
  load: (kind, module, _, shared) =>
    Effect.succeed({ ...account(kind, module, shared), nature: { currencies: kind.currencies } }),
};

/** What is wrong with what something listens for. */
const wrongEars = (listens: object): ReadonlyArray<string> =>
  Array.flatMap(Record.toEntries<string, unknown>({ ...listens }), ([tag, listener]) =>
    !Schema.is(EventName)(tag)
      ? [`It listens for ${tag}, which is nothing that a plugin hears of.`]
      : Predicate.isFunction(listener)
        ? []
        : [`What it does when it hears of ${tag} is no function.`],
  );

/** What something listens for. */
const heardBy = (listens: { readonly [Name in EventName]?: unknown }) =>
  Array.filter(EventName.literals, (name) => listens[name] !== undefined);

const connectors: Family<Kinds.ConnectorKind, typeof ModuleWords.Type, ConnectorModule> = {
  shelf: "connectors",
  called: "connector",
  wrong: ({ listens }) => wrongEars(listens),
  load: (kind, module, _, shared) =>
    Effect.succeed({ ...account(kind, module, shared), nature: { hears: heardBy(kind.listens) } }),
};

const deciders: Family<Kinds.DeciderKind, typeof ModuleWords.Type, DeciderModule> = {
  shelf: "deciders",
  called: "decider",
  wrong: ({ decides }) => (Array.isReadonlyArrayEmpty(decides) ? ["It decides nothing that wsctl asks about."] : []),
  load: (kind, module, _, shared) =>
    Effect.succeed({ ...account(kind, module, shared), nature: { decides: kind.decides } }),
};

/** What is wrong with the countries that something is said to be for. */
const wrongCountries = (countries: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.isReadonlyArrayEmpty(countries)
    ? ["It is for no country."]
    : Array.map(
        Array.filter(countries, (code) => !Schema.is(CountryCode)(code)),
        (code) => `It is for ${code}, which is no country.`,
      );

const taxServices: Family<Kinds.TaxServiceKind, typeof ModuleWords.Type, TaxServiceModule> = {
  shelf: "taxServices",
  called: "service for sales taxes",
  wrong: ({ countries }) => wrongCountries(countries),
  load: (kind, module, _, shared) =>
    Effect.succeed({ ...account(kind, module, shared), nature: { countries: kind.countries } }),
};

const invoiceSystems: Family<Kinds.InvoiceSystemKind, typeof ModuleWords.Type, InvoiceSystemModule> = {
  shelf: "invoiceSystems",
  called: "national system for invoices",
  wrong: ({ country, currency, most }) => [
    ...wrongCountries([country]),
    ...(Schema.is(CurrencyCode)(currency) ? [] : [`It counts in ${String.String(currency)}, which is no currency.`]),
    ...(Schema.is(Schema.Int.check(Schema.isGreaterThan(0)))(most) ? [] : ["It takes no documents at once."]),
  ],
  load: (kind, module, _, shared) =>
    Effect.succeed({
      ...account(kind, module, shared),
      nature: Struct.pick(kind, ["country", "currency", "isAddressed", "isAwaited", "isChained", "most"]),
    }),
};

const fileStores: Family<Kinds.FileStoreKind, typeof ModuleWords.Type, FileStoreModule> = {
  shelf: "fileStores",
  called: "service that keeps files",
  wrong: ({ where }, fields) =>
    Array.map(
      Array.filter(where, (setting) => !Array.some(fields, ({ name }) => name === setting)),
      (setting) => `Where its files lie is said by ${setting}, which is no setting.`,
    ),
  load: (kind, module, _, shared) =>
    Effect.succeed({ ...account(kind, module, shared), nature: { where: kind.where } }),
};

const RegistryFields = Schema.Record(Extension, Schema.Array(RegistryField));

/** What a registry is said to ask is data, so it is checked as what comes from outside. */
const wrongQuestions = (fields: Kinds.RegistrarKind["fields"]): ReadonlyArray<string> =>
  Result.match(Schema.decodeResult(Schema.toType(RegistryFields))(fields), {
    onFailure: ({ message }) => [`What the registries ask: ${message}`],
    onSuccess: (asked) =>
      Array.flatMap(Record.toEntries(asked), ([extension, questions]) => {
        const keys = Array.map(questions, Struct.get("key"));
        const missing = Array.flatMap(questions, ({ key, required }) =>
          Predicate.isObject(required) && !Array.contains(keys, required.when)
            ? [`${extension} asks for ${key} depending on ${required.when}, for which it does not ask.`]
            : [],
        );
        return Array.dedupe(keys).length === keys.length
          ? missing
          : [...missing, `${extension} asks for something twice under one key.`];
      }),
  });

const registrars: Family<Kinds.RegistrarKind, typeof ModuleWords.Type, RegistrarModule> = {
  shelf: "registrars",
  called: "registrar",
  wrong: ({ fields }) => wrongQuestions(fields),
  load: (kind, module, _, shared) => {
    const { abilities, fields, onNewRegistrant, recordKinds } = kind;
    return Effect.succeed({
      ...account(kind, module, shared),
      nature: { abilities, fields, onNewRegistrant, recordKinds },
    });
  },
};

const panels: Family<Kinds.PanelKind, typeof PanelWords.Type, PanelModule> = {
  shelf: "panels",
  called: "panel",
  wrong: ({ access, deeds, kept, options, plan }, fields, said) => {
    const untold = Array.filter(access, (way) => Option.exists(said, (words) => words.access[way] === undefined));
    const wordless = [
      ...Array.filter(deeds, (name) => Option.exists(said, (words) => words.deeds?.[name] === undefined)),
      ...Array.filter(kept, (name) => Option.exists(said, (words) => words.kept?.[name] === undefined)),
    ];
    const names = [...Array.map(fields, Struct.get("name")), ...Struct.keys(limits), addonPrefix];
    return [
      ...(Array.isReadonlyArrayEmpty(access) ? ["Nothing lets wsctl in."] : []),
      ...Array.map(untold, (way) => `The English words of its access by ${way} are missing.`),
      ...Array.map(wordless, (name) => `The English words of ${name} are missing.`),
      ...Array.map(
        Array.filter(deeds, (name) => !isModuleName(name)),
        (name) =>
          `What it does is called ${globalThis.String(name)}, which is no name of small letters, digits and hyphens.`,
      ),
      ...(plan === null || Array.contains(names, plan) ? [] : [`The plan is named by ${plan}, which is no setting.`]),
      ...Array.map(
        Array.filter(options, (option) => !Array.contains(names, option)),
        (option) => `Options may set ${option}, which is neither a setting nor a limit.`,
      ),
      // What a product says is stored in the open and shown to everyone on the staff.
      ...Array.flatMap(fields, ({ input, name }) =>
        input._tag === "Secret" ? [`The setting ${name} is a secret, which is none in a product.`] : [],
      ),
    ];
  },
  load: (kind, module, { said, say }, shared) => {
    const { actions, consoleHosts, hasOwnAddress, languages, oneUser, options, plan, port, reservedPrefixes } = kind;
    const { shortcuts, systems, takesKey, usernameLength } = kind;
    const entry = ({ hint, label }: typeof EntryWords.Type, ...path: ReadonlyArray<string>) => ({
      label: say(label, ...path, "label"),
      hint: hint === undefined ? null : say(hint, ...path, "hint"),
    });
    const { key, user } = said.access;
    const access: PanelAccess = {
      user:
        user === undefined || !Array.contains(kind.access, "user")
          ? null
          : {
              name: entry(user.name, "access", "user", "name"),
              secret: entry(user.secret, "access", "user", "secret"),
            },
      key: key === undefined || !Array.contains(kind.access, "key") ? null : entry(key, "access", "key"),
    };
    const nature = {
      access,
      actions,
      consoleHosts,
      deeds: Array.flatMap(kind.deeds, (name) => {
        const words = said.deeds?.[name];
        if (words === undefined || !isModuleName(name)) return [];
        const { choice, secret } = words;
        return [
          {
            name,
            ...entry(words, "deeds", name),
            choice: choice === undefined ? null : say(choice, "deeds", name, "choice"),
            secret: secret === undefined ? null : say(secret, "deeds", name, "secret"),
          },
        ];
      }),
      kept: Array.flatMap(kind.kept, (name) => {
        const words = said.kept?.[name];
        return words === undefined ? [] : [{ name, ...entry(words, "kept", name) }];
      }),
      hasOwnAddress,
      languages,
      oneUser,
      options,
      plan,
      port,
      reservedPrefixes,
      shortcuts,
      systems,
      takesKey,
      usernameLength,
    };
    return Effect.map(Effect.provideContext(kind.driver, shared), (driver) => ({ ...module, nature, driver }));
  },
};

/** What a theme has to be before any page is drawn with it. */
const isColor = Schema.is(Color);
const isPalette = Schema.is(Palette);
const isCorners = Schema.is(Corners);

/** Where the files of a plugin are, and of which version. */
type Home = Pick<Candidate, "directory" | "version">;

const themesAt = ({ directory, version }: Home): Family<Kinds.ThemeKind, typeof PlainWords.Type, ThemeModule> => ({
  shelf: "themes",
  called: "theme",
  wrong: ({ color, corners, grounds, palette, typeface }) => [
    ...(isColor(color) ? [] : [`${globalThis.String(color)} is no colour such as #7a3e1d.`]),
    ...(isPalette(palette) ? [] : [`${globalThis.String(palette)} is not how strong a colour can be drawn.`]),
    ...(isCorners(corners) ? [] : [`${globalThis.String(corners)} is not how round corners can be.`]),
    ...(typeface === null || /^[\w-]+(?:\/[\w-]+)*\.woff2$/u.test(typeface)
      ? []
      : [
          `Its typeface is to be a file in the format WOFF2 in the folder of the plugin or below, and not "${typeface}".`,
        ]),
    ...Array.flatMap(["light", "dark"] as const, (mode) => {
      const { base, ink, surface } = grounds[mode];
      const strange = Array.filter([base, surface, ink], (one) => !isColor(one));
      if (Array.isReadonlyArrayNonEmpty(strange)) {
        return [`On ${mode} pages, ${Array.join(strange, " and ")} is no colour such as #7a3e1d.`];
      }
      return Array.filterMap([base, surface], (ground) => {
        const contrast = contrastOf(ink, ground);
        return contrast >= leastContrast
          ? Result.failVoid
          : Result.succeed(
              `On ${mode} pages, the text ${ink} has a contrast of ${Number.round(contrast, 1)} to 1 to ${ground}. It needs ${leastContrast} to 1.`,
            );
      });
    }),
  ],
  load: ({ color, corners, grounds, palette, styles, typeface }, module) =>
    Effect.succeed({
      ...module,
      nature: { color, corners, grounds, palette, styles },
      typeface: typeface === null || directory === null ? null : { path: `${directory}/${typeface}`, version },
    }),
});
const themes = themesAt({ directory: null, version: "" });

const languagesAt = ({
  directory,
}: Pick<Home, "directory">): Family<Kinds.LanguageKind, typeof PlainWords.Type, LanguageModule> => ({
  shelf: "languages",
  called: "language",
  wrong: ({ customer, folder: texts, messages, registryFields, staff }, _, __, name) => [
    ...(Option.isNone(broughtAs(name))
      ? ["It is no language that wsctl lacks, by its name in small letters such as es or sr-latn."]
      : Array.isReadonlyArrayEmpty(Intl.PluralRules.supportedLocalesOf(name))
        ? ["Node.js does not know how numbers and days are written in it."]
        : []),
    ...(folder.test(texts) ? [] : [`Its texts are to be in a folder below that of the plugin, and not in "${texts}".`]),
    ...Array.flatMap(
      [messages, registryFields, customer.shared, customer.texts, ...(staff === null ? [] : [staff.texts])],
      (given) => (Predicate.isObject(given) ? [] : ["Something that it gives as its texts is none."]),
    ),
  ],
  load: (kind, module) =>
    Effect.gen(function* () {
      const language = yield* Effect.orDie(Effect.fromOption(broughtAs(module.name)));
      const messages = completed(catalogs.en, kind.messages, "messages");
      const registryFields = completed(registryFieldsInEnglish, kind.registryFields, "registryFields");
      const customer = completed(yield* Effect.promise(CustomerTexts.load.en), kind.customer, "customer");
      const staff =
        kind.staff === null ? null : completed(yield* Effect.promise(StaffTexts.load.en), kind.staff, "staff");
      const lacks = Array.flatMap(
        [messages, registryFields, customer, ...Array.fromNullishOr(staff)],
        Struct.get("lacks"),
      );
      if (Array.isReadonlyArrayNonEmpty(lacks)) {
        yield* Effect.logWarning(
          `The language ${language} lacks ${lacks.length} texts, which are said in English: ${Array.join(Array.take(lacks, 20), ", ")}`,
        );
      }
      return {
        ...module,
        nature: {
          language,
          lacks,
          catalog: {
            messages: messages.catalog,
            registryFields: registryFields.catalog,
            customer: customer.catalog,
            staff: staff?.catalog ?? null,
          },
        },
        folder: directory === null ? null : `${directory}/${kind.folder}`,
      };
    }),
});
const languages = languagesAt({ directory: null });

/** They are loaded before anything is set up here, and get what they use from whoever reads. */
const importers: Family<Kinds.ImporterKind, typeof ModuleWords.Type, ImporterModule<Kinds.ReaderServices>, unknown> = {
  shelf: "importers",
  called: "reader of another system",
  wrong: () => [],
  load: (kind, module) =>
    Effect.succeed({
      ...module,
      nature: null,
      read: (settings) =>
        Effect.flatMap(settingsIn(kind.settings, settings), (own) => discreet({ all: kind.read(settings) }, own).all),
    }),
};

const families = {
  gateway: gateways,
  registrar: registrars,
  authority: authorities,
  accessPoint: accessPoints,
  rateSource: rateSources,
  relay: relays,
  assessor: assessors,
  captcha: captchas,
  secondStep: secondSteps,
  bookkeeper: bookkeepers,
  connector: connectors,
  decider: deciders,
  taxService: taxServices,
  invoiceSystem: invoiceSystems,
  mailingList: mailingLists,
  exporter: exporters,
  certificateSupplier: certificateSuppliers,
  panel: panels,
  fileStore: fileStores,
  theme: themes,
  language: languages,
  importer: importers,
} satisfies Record<ModuleKind, unknown>;

/** What a module of each kind is called where an operator reads of it. */
export const called: Readonly<Record<ModuleKind, string>> = Record.map(families, Struct.get("called"));

/** What is wrong with a setting that is asked for on an occasion only. */
const wrongOccasion = (
  { occasion }: ReturnType<typeof fieldsOf>[number],
  fields: ReadonlyArray<ReturnType<typeof fieldsOf>[number]>,
  settings: SettingsSchema,
): ReadonlyArray<string> => {
  if (occasion === null) return [];
  const other = Array.findFirst(fields, ({ name }) => name === occasion.setting);
  const canBe = Option.exists(other, ({ input }) =>
    Predicate.isBoolean(occasion.is)
      ? input._tag === "Flag"
      : input._tag === "Choice" && Array.contains(input.choices, occasion.is),
  );
  return [
    ...(canBe ? [] : [`is asked for when ${occasion.setting} is ${occasion.is}, which nobody can choose.`]),
    ...(!occasion.isDemanded || isDemanding(settings)
      ? []
      : ["is demanded on an occasion, which only settings made with Setting.Struct do."]),
  ];
};

/** Describes the modules of a kind with their words, or says what is wrong with them. */
const describe = <
  Kind extends { readonly settings: SettingsSchema },
  Said extends typeof PlainWords.Type & Partial<Pick<typeof ModuleWords.Type, "settings">>,
  M,
  Shared = Context.Context<Kinds.Services>,
>(
  { called: kind, load, ours = {}, shelf, wrong }: Family<Kind, Said, M, Shared>,
  { name: plugin, texts }: Plugin,
  modules: Readonly<Record<string, Kind>> = {},
  english: Readonly<Record<string, Said>> = {},
): Result.Result<ReadonlyArray<Loadable<M, Shared>>, ReadonlyArray<string>> => {
  const found = Array.map(Record.toEntries(modules), ([name, module]) => {
    const problems: Array<string> = [];
    const named = Schema.decodeOption(ModuleName)(name);
    if (Option.isNone(named)) problems.push(`The ${kind} "${name}" has a name that cannot be used.`);
    const fields = fieldsOf(module.settings);
    const said = Record.get(english, name);
    problems.push(...Array.map(wrong(module, fields, said, name), (problem) => `${name}: ${problem}`));
    for (const field of fields) {
      if (!isSetting(Struct.get(module.settings.fields, field.name))) {
        problems.push(`The setting ${field.name} of ${name} is no shape of Setting, so no form can draw it.`);
      }
      problems.push(
        ...Array.map(
          wrongOccasion(field, fields, module.settings),
          (problem) => `The setting ${field.name} of ${name} ${problem}`,
        ),
      );
    }
    if (Option.isNone(said)) return Result.fail([...problems, `The English words of the ${kind} ${name} are missing.`]);
    const own = said.value;
    const say: Say = (text, ...path) => inEvery(texts, text, [shelf, name, ...path]);
    const described = Array.map(fields, ({ name: field, ...shape }): Field => {
      const words = ours[field];
      if (words !== undefined) return { name: field, ...shape, ...words };
      const setting = Record.get(own.settings ?? {}, field);
      if (Option.isNone(setting)) {
        problems.push(`The English words of the setting ${field} of ${name} are missing.`);
      }
      const {
        choices = {},
        hint,
        label,
      } = Option.getOrElse(setting, (): typeof SettingWords.Type => ({ label: field }));
      return {
        name: field,
        ...shape,
        label: say(label, "settings", field, "label"),
        hint: hint === undefined ? null : say(hint, "settings", field, "hint"),
        choices: Record.map(choices, (text, value) => say(text, "settings", field, "choices", value)),
      };
    });
    if (Option.isNone(named) || Array.isReadonlyArrayNonEmpty(problems)) return Result.fail(problems);
    const label = say(own.label, "label");
    const about = say(own.about, "about");
    const base = { name: named.value, plugin, label, about, fields: described, settings: module.settings };
    return Result.succeed<Loadable<M, Shared>>({
      name: named.value,
      label,
      load: (shared) => load(module, base, { said: own, say }, shared),
    });
  });
  const problems = Array.flatten(Array.getFailures(found));
  return Array.isReadonlyArrayNonEmpty(problems) ? Result.fail(problems) : Result.succeed(Array.getSuccesses(found));
};

/** Kinds that are added up and drawn. */
const addable: ReadonlyArray<unknown> = ["Count", "Decimal", "Money"];

const decodeCells = Schema.decodeUnknownEffect(Schema.toType(Schema.Array(Cell)));

/** Describes the reports with their words, or says what is wrong with them. */
const describeReports = (
  { name: plugin, provides: { reports = {} }, texts }: Plugin,
  english: Readonly<Record<string, typeof ReportWords.Type>> = {},
): Result.Result<ReadonlyArray<BroughtReport>, ReadonlyArray<string>> => {
  const found = Array.map(Record.toEntries(reports), ([name, { columns, picture, rows, span, totals }]) => {
    const said = Record.get(english, name);
    if (Option.isNone(said)) return Result.fail([`The English words of the report ${name} are missing.`]);
    const { about, columns: labels, label } = said.value;
    const kinds = Record.toEntries(columns);
    const problems = [
      ...(Schema.is(ModuleName)(name) ? [] : ["It has a name that cannot be used."]),
      ...(Schema.is(Schema.NullOr(SpanName))(span)
        ? []
        : [`It is about ${globalThis.String(span)}, which is no time that wsctl knows.`]),
      ...(Array.isReadonlyArrayEmpty(kinds) ? ["It has no columns."] : []),
      ...Array.flatMap(kinds, ([column, kind]) => [
        ...(Schema.is(CellKind)(kind)
          ? []
          : [`${column} holds ${globalThis.String(kind)}, which is no kind of value.`]),
        ...(Record.has(labels, column) ? [] : [`The English word of ${column} is missing.`]),
      ]),
      ...Array.map(
        Array.filter([...totals, ...(picture?.values ?? [])], (column) => !Array.contains(addable, columns[column])),
        (column) => `It adds up or draws ${column}, which is no column with numbers.`,
      ),
      ...(picture === null || Record.has(columns, picture.by)
        ? []
        : [`Its picture is by ${picture.by}, which is no column.`]),
    ];
    if (Array.isReadonlyArrayNonEmpty(problems)) {
      return Result.fail(Array.map(problems, (problem) => `The report ${name}: ${problem}`));
    }
    const say: Say = (text, ...path) => inEvery(texts, text, ["reports", name, ...path]);
    return Result.succeed<BroughtReport>({
      plugin,
      view: {
        name: `${plugin}:${name}`,
        title: say(label, "label"),
        about: say(about, "about"),
        span,
        columns: Array.map(kinds, ([column, kind]) => ({
          name: column,
          kind,
          label: say(labels[column] ?? column, "columns", column),
        })),
        totals,
        picture,
      },
      // What a plugin throws before it gives rows is a defect as any other, and so is a value of another kind.
      rows: (asked) =>
        Stream.suspend(() => rows(asked)).pipe(
          Stream.mapEffect((row) =>
            Effect.orDie(
              decodeCells(
                Array.map(kinds, ([column, _tag]) => {
                  const value = row[column];
                  return Predicate.isNullish(value) ? { _tag: "Nothing" } : { _tag, value };
                }),
              ),
            ),
          ),
          Stream.withSpan("Plugin.report", { attributes: { plugin, report: name } }),
        ),
    });
  });
  const problems = Array.flatten(Array.getFailures(found));
  return Array.isReadonlyArrayNonEmpty(problems) ? Result.fail(problems) : Result.succeed(Array.getSuccesses(found));
};

export interface Checked {
  readonly plugin: Plugin;
  /** Where it comes from. */
  readonly candidate: Omit<Candidate, "exported">;
  readonly about: Words;
  readonly modules: { readonly [Kind in ServingKind]: ReadonlyArray<Loadable<ModuleOf[Kind]>> };
  readonly importers: ReadonlyArray<Loadable<ImporterModule<Kinds.ReaderServices>, unknown>>;
  readonly reports: ReadonlyArray<BroughtReport>;
}

/** What a plugin brings, of every kind. */
const broughtBy = ({ importers: readers, modules }: Pick<Checked, "importers" | "modules">): ReadonlyArray<Brought> =>
  Array.flatMap(ModuleKind.literals, (kind) =>
    Array.map(kind === "importer" ? readers : modules[kind], ({ label, name }) => ({ kind, name, label })),
  );

/** Checks a plugin as a whole. Anything that it throws while it is read is a problem of its own. */
const check = (
  exported: unknown,
  home: Home,
  taken: ReadonlySet<string>,
): Result.Result<Omit<Checked, "candidate">, ReadonlyArray<string>> => {
  if (!isPlugin(exported)) return Result.fail(["Its default export is not made by Plugin.make."]);
  if (Option.isNone(Schema.decodeOption(ModuleName)(exported.name))) {
    return Result.fail([`Its name "${exported.name}" is not of lower-case letters, digits and hyphens.`]);
  }
  if (taken.has(exported.name)) return Result.fail([`The name ${exported.name} is taken by a plugin loaded before.`]);
  if (exported.migrations !== undefined && !folder.test(exported.migrations)) {
    return Result.fail([`Its migrations are to be in a folder below its own, and not in "${exported.migrations}".`]);
  }
  const english = Result.mapError(Schema.decodeUnknownResult(Needed)(exported.texts.en), ({ message }) => [
    `The English words: ${message}`,
  ]);
  return Result.flatMap(english, (words) => {
    const { provides } = exported;
    const modules = {
      gateway: describe(gateways, exported, provides.gateways, words.gateways),
      authority: describe(authorities, exported, provides.authorities, words.authorities),
      panel: describe(panels, exported, provides.panels, words.panels),
      fileStore: describe(fileStores, exported, provides.fileStores, words.fileStores),
      theme: describe(themesAt(home), exported, provides.themes, words.themes),
      language: describe(languagesAt(home), exported, provides.languages, words.languages),
      registrar: describe(registrars, exported, provides.registrars, words.registrars),
      accessPoint: describe(accessPoints, exported, provides.accessPoints, words.accessPoints),
      rateSource: describe(rateSources, exported, provides.rateSources, words.rateSources),
      relay: describe(relays, exported, provides.relays, words.relays),
      assessor: describe(assessors, exported, provides.assessors, words.assessors),
      captcha: describe(captchas, exported, provides.captchas, words.captchas),
      secondStep: describe(secondSteps, exported, provides.secondSteps, words.secondSteps),
      bookkeeper: describe(bookkeepers, exported, provides.bookkeepers, words.bookkeepers),
      connector: describe(connectors, exported, provides.connectors, words.connectors),
      decider: describe(deciders, exported, provides.deciders, words.deciders),
      taxService: describe(taxServices, exported, provides.taxServices, words.taxServices),
      invoiceSystem: describe(invoiceSystems, exported, provides.invoiceSystems, words.invoiceSystems),
      mailingList: describe(mailingLists, exported, provides.mailingLists, words.mailingLists),
      exporter: describe(exporters, exported, provides.exporters, words.exporters),
      certificateSupplier: describe(
        certificateSuppliers,
        exported,
        provides.certificateSuppliers,
        words.certificateSuppliers,
      ),
    };
    const readers = describe(importers, exported, provides.importers, words.importers);
    const reports = describeReports(exported, words.reports);
    const { holds } = exported;
    const holding =
      holds === undefined || (Predicate.isFunction(holds.erase) && Predicate.isFunction(holds.merge))
        ? []
        : ["What it does when a customer is erased or merged is no function."];
    // The log of calls and every record name a module by its name alone.
    const names = Array.flatMap(
      Array.map(Record.values(families), ({ shelf }) => provides[shelf] ?? {}),
      Struct.keys,
    );
    const clashes = [
      ...Array.map(
        Array.filter(names, (name) => taken.has(name)),
        (name) => `The name ${name} is taken by a plugin loaded before.`,
      ),
      ...Array.map(
        Array.filter(names, (name, index) => Array.contains(Array.take(names, index), name)),
        (name) => `The name ${name} is that of two of its modules.`,
      ),
    ];
    const problems = [
      ...Array.flatten(Array.getFailures([...Record.values(modules), readers, reports])),
      ...wrongEars(exported.listens ?? {}),
      ...holding,
      ...clashes,
    ];
    return Array.isReadonlyArrayNonEmpty(problems)
      ? Result.fail(problems)
      : Result.map(Result.all({ modules: Result.all(modules), importers: readers, reports }), (all) => ({
          plugin: exported,
          about: inEvery(exported.texts, words.about, ["about"]),
          ...all,
        }));
  });
};

/** A folder below that of a plugin, which nothing leads out of. */
const folder = /^[\w-]+(?:\/[\w-]+)*$/u;

/** What something that was thrown says, with the file and line where it was thrown if it is an error. */
export const told = (cause: unknown): string =>
  Predicate.isError(cause) ? (cause.stack ?? cause.message) : globalThis.String(cause);

/** The name of a plugin that was not loaded, if it has one, or what named it. */
const nameOf = (exported: unknown, origin: string): string =>
  isPlugin(exported) && Predicate.isString(exported.name) ? exported.name : origin;

/** Every plugin, checked one after the other, as names that one has taken are taken for those after it. */
const checkAll = (candidates: ReadonlyArray<Candidate>) =>
  Array.reduce(
    candidates,
    { found: Array.empty<Found>(), checked: Array.empty<Checked>(), taken: new Set<string>() },
    (sum, { exported, ...candidate }) => {
      const result = Result.flatMap(Result.mapError(exported, Array.of), (value) =>
        Result.try({
          try: () => check(value, candidate, sum.taken),
          catch: (cause) => [`Reading it failed: ${told(cause)}`],
        }).pipe(Result.flatMap(Function.identity)),
      );
      return Result.match(result, {
        onFailure: (problems): typeof sum => ({
          ...sum,
          found: [
            ...sum.found,
            {
              ...Struct.omit(candidate, ["directory"]),
              name: nameOf(Result.getOrUndefined(exported), candidate.origin),
              about: null,
              modules: [],
              problems,
            },
          ],
        }),
        onSuccess: (checked): typeof sum => {
          const modules = broughtBy(checked);
          return {
            found: [
              ...sum.found,
              {
                ...Struct.omit(candidate, ["directory"]),
                name: checked.plugin.name,
                about: checked.about,
                modules,
                problems: [],
              },
            ],
            checked: [...sum.checked, { ...checked, candidate }],
            taken: new Set([...sum.taken, checked.plugin.name, ...Array.map(modules, Struct.get("name"))]),
          };
        },
      });
    },
  );

/** Every plugin, with what keeps one from loading. */
export const found = (candidates: ReadonlyArray<Candidate>): ReadonlyArray<Found> => checkAll(candidates).found;

/** Those of the plugins that are given which can be loaded, checked. */
export const fitting = (candidates: ReadonlyArray<Candidate>): ReadonlyArray<Checked> => checkAll(candidates).checked;

/** The plugins that are given, checked, if every one of them can be loaded. */
export const loadable = (candidates: ReadonlyArray<Candidate>) => {
  const { checked, found: listed } = checkAll(candidates);
  const unloadable = Array.filter(listed, ({ problems: kept }) => Array.isReadonlyArrayNonEmpty(kept));
  return Array.isReadonlyArrayNonEmpty(unloadable)
    ? Effect.die(
        new Unloadable({
          message: Array.join(
            Array.map(unloadable, ({ name, problems: kept }) =>
              Array.join([`The plugin ${name} cannot be loaded:`, ...Array.map(kept, (one) => `  ${one}`)], "\n"),
            ),
            "\n",
          ),
        }),
      )
    : Effect.succeed(checked);
};

/** The readers of other systems that plugins bring. They need nothing of the installation. */
export const readers = Effect.fnUntraced(function* (candidates: ReadonlyArray<Candidate>) {
  const checked = yield* loadable(candidates);
  return yield* Effect.forEach(
    Array.flatMap(checked, (one) => one.importers),
    ({ load }) => load(undefined),
  );
});

/** What plugins bring, with the name of each in every language, such as for a page that names them. */
export const brought = (candidates: ReadonlyArray<Candidate>): ReadonlyArray<Brought> =>
  Array.flatMap(checkAll(candidates).checked, broughtBy);

/** What keeps a plugin from loading by itself, if anything. */
export const problems = (exported: unknown): ReadonlyArray<string> =>
  Array.flatMap(
    checkAll([{ source: "bundled", origin: "", version: "", directory: null, exported: Result.succeed(exported) }])
      .found,
    Struct.get("problems"),
  );

/** The modules, with some of them as `instead` has them. */
const over = <M>(modules: ReadonlyMap<ModuleName, M>, instead: (module: M, name: ModuleName) => M) =>
  new Map(Array.map([...modules], ([name, module]) => [name, instead(module, name)] as const));

/** The modules, with those that `opened` names opened as it gives them. */
const opened = <Opened, M extends { readonly open: (stored: Schema.Json) => Effect.Effect<Opened, ModuleError> }>(
  modules: ReadonlyMap<ModuleName, M>,
  played: Readonly<Record<string, Opened>> = {},
) =>
  over(modules, (module, name) => {
    const instead = played[name];
    return instead === undefined ? module : { ...module, open: () => Effect.succeed(instead) };
  });

/** What stands in for some modules, by their names. A panel is given to `panel`, which answers with its driver. */
export type Played = PlayedAccounts & { readonly panel?: (module: PanelModule) => PanelDriver };
type PlayedAccounts = { readonly [Kind in AccountKind]?: Readonly<Record<string, OpenedOf<Kind>>> };

/**
 * The plugins that are given, with some of their modules played: those that
 * `played` names are opened as it gives them, whatever their settings, as the
 * demo and tests do where the systems below them are not there.
 */
export const playing = <E, R, E2, R2>(
  candidates: Effect.Effect<ReadonlyArray<Candidate>, E, R>,
  played: Effect.Effect<Played, E2, R2>,
) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const { panel = Struct.get("driver"), ...given } = yield* played;
      const accounts: PlayedAccounts = given;
      const modules = yield* Registry;
      const real: AccountModules = modules;
      const playedAs = <Kind extends AccountKind>(
        kind: Kind,
      ): ReadonlyMap<ModuleName, AccountModule<ModuleOf[Kind]["nature"], OpenedOf<Kind>>> =>
        opened(real[kind], accounts[kind]);
      // Only what the plugins give, and none of the services that they were given.
      return Context.make(Plugins, yield* Plugins).pipe(
        Context.add(Registry, {
          gateway: playedAs("gateway"),
          registrar: playedAs("registrar"),
          authority: playedAs("authority"),
          accessPoint: playedAs("accessPoint"),
          rateSource: playedAs("rateSource"),
          relay: playedAs("relay"),
          assessor: playedAs("assessor"),
          captcha: playedAs("captcha"),
          secondStep: playedAs("secondStep"),
          bookkeeper: playedAs("bookkeeper"),
          connector: playedAs("connector"),
          decider: playedAs("decider"),
          taxService: playedAs("taxService"),
          invoiceSystem: playedAs("invoiceSystem"),
          mailingList: playedAs("mailingList"),
          exporter: playedAs("exporter"),
          certificateSupplier: playedAs("certificateSupplier"),
          panel: over(modules.panel, (module) => ({ ...module, driver: panel(module) })),
          fileStore: modules.fileStore,
          theme: modules.theme,
          language: modules.language,
        }),
        Context.add(BroughtReports, yield* BroughtReports),
        Context.add(Listeners, yield* Listeners),
        Context.add(Holders, yield* Holders),
        Context.add(BroughtCatalogs, yield* BroughtCatalogs),
      );
    }),
  ).pipe(Layer.provide(layer(candidates)));

/** So many are kept open of one module. There is one account at it as a rule, and there can be some stores. */
const keptOnes = 10;

/**
 * Opens a module once for each of its settings: what it keeps, such as a token
 * that serves for hours, lasts until its settings change. A failure is not
 * kept, so the next use tries again. Whatever fails, then or later, says
 * nothing secret of the settings.
 */
const keptOpen = <Opened extends object>(
  kind: Kinds.Kind<SettingsSchema, Opened>,
  shared: Context.Context<Kinds.Services>,
): ((settings: Schema.Json) => Effect.Effect<Opened, ModuleError>) => {
  const open = Effect.fnUntraced(function* (stored: Schema.Json) {
    const own = yield* settingsIn(kind.settings, stored);
    return discreet(yield* discreet({ first: kind.open(stored) }, own).first, own);
  }, Effect.provideContext(shared));
  const kept = MutableRef.make<ReadonlyArray<{ readonly settings: Schema.Json; readonly opened: Opened }>>([]);
  return (settings) =>
    Option.match(
      Array.findFirst(MutableRef.get(kept), (one) => Equal.equals(one.settings, settings)),
      {
        onSome: (one) => Effect.succeed(one.opened),
        onNone: () =>
          Effect.tap(open(settings), (fresh) =>
            Effect.sync(() =>
              MutableRef.update(kept, (before) => Array.take([{ settings, opened: fresh }, ...before], keptOnes)),
            ),
          ),
      },
    );
};

const listenerOf = (listens: Listens, shared: Context.Context<Kinds.Services>): Listener => ({
  hears: heardBy(listens),
  // What a plugin throws before it gives an effect is a defect as any other.
  hear: (heard) =>
    Effect.suspend(() => tell(listens, heard.activity._tag, heard, undefined)).pipe(Effect.provideContext(shared)),
});

/** Takes part for a plugin in erasing and joining accounts. */
const holderOf = (plugin: ModuleName, { erase, merge }: Holds, database: Database["Service"]): Holder => {
  const inside = (
    what: "erase" | "merge",
    does: () => Effect.Effect<unknown, ModuleError | Refused | Failure, Database | Writer>,
  ) =>
    Effect.suspend(does).pipe(
      Effect.provideService(Database, database),
      Effect.withSpan(`Plugin.${what}`, { attributes: { plugin } }),
    );
  return {
    name: plugin,
    erase: (customer) => inside("erase", () => erase(customer)),
    merge: (merged, remaining) => inside("merge", () => merge(merged, remaining)),
  };
};

/**
 * What is said in the languages of those plugins that are on. Whoever asks within a transaction reads in that, and so
 * waits for no other connection. A browser loads the texts of its pages from files, and a wsctl without files, as the
 * demo is, has none of these languages.
 */
const catalogsOf = (modules: Modules["language"], database: Database["Service"]) =>
  Effect.gen(function* () {
    const near = yield* Effect.serviceOption(Database);
    const there = Array.filter([...modules.values()], ({ folder: texts }) => texts !== null);
    const on = yield* Effect.filter(there, ({ plugin }) => isOn(plugin)).pipe(
      Effect.provideService(
        Database,
        Option.getOrElse(near, () => database),
      ),
    );
    return new Map(Array.map(on, ({ nature: { catalog, language } }) => [language, catalog] as const));
  });

/**
 * The plugins and their modules, from the plugins that are given in their
 * order. Each module is opened with the services that wsctl gives every
 * module, and what it does is done as by a part of wsctl.
 */
export const layer = <E, R>(candidates: Effect.Effect<ReadonlyArray<Candidate>, E, R>) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const checked = yield* Effect.flatMap(candidates, loadable);
      const loaded = Array.map(checked, (one): Loaded => ({
        ...Struct.omit(one.candidate, ["directory"]),
        name: one.plugin.name,
        about: one.about,
        modules: broughtBy(one),
      }));
      const shared = yield* Effect.context<Kinds.Services>();
      const loadedAs = <Kind extends ServingKind>(kind: Kind) =>
        Effect.map(
          Effect.forEach(
            Array.flatMap(checked, ({ modules }) => modules[kind]),
            ({ load, name }) => Effect.map(load(shared), (module) => [name, module] as const),
          ),
          (entries): ReadonlyMap<ModuleName, ModuleOf[Kind]> => new Map(entries),
        );
      const registry: Modules = yield* Effect.all({
        gateway: loadedAs("gateway"),
        authority: loadedAs("authority"),
        panel: loadedAs("panel"),
        fileStore: loadedAs("fileStore"),
        theme: loadedAs("theme"),
        language: loadedAs("language"),
        registrar: loadedAs("registrar"),
        accessPoint: loadedAs("accessPoint"),
        rateSource: loadedAs("rateSource"),
        relay: loadedAs("relay"),
        assessor: loadedAs("assessor"),
        captcha: loadedAs("captcha"),
        secondStep: loadedAs("secondStep"),
        bookkeeper: loadedAs("bookkeeper"),
        connector: loadedAs("connector"),
        decider: loadedAs("decider"),
        taxService: loadedAs("taxService"),
        invoiceSystem: loadedAs("invoiceSystem"),
        mailingList: loadedAs("mailingList"),
        exporter: loadedAs("exporter"),
        certificateSupplier: loadedAs("certificateSupplier"),
      });
      const listeners = new Map(
        Array.flatMap(checked, ({ plugin: { listens, name } }) =>
          listens === undefined ? [] : [[name, listenerOf(listens, shared)] as const],
        ),
      );
      const holders = Array.flatMap(checked, ({ plugin: { holds, name } }) =>
        holds === undefined ? [] : [holderOf(name, holds, Context.get(shared, Database))],
      );
      return Context.make(Plugins, loaded).pipe(
        Context.add(Registry, registry),
        Context.add(BroughtReports, Array.flatMap(checked, Struct.get("reports"))),
        Context.add(Listeners, listeners),
        Context.add(Holders, holders),
        Context.add(BroughtCatalogs, catalogsOf(registry.language, Context.get(shared, Database))),
      );
    }),
  );
