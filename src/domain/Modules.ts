/**
 * The outside systems wsctl speaks to: panels, registrars, payment providers,
 * tax authorities and access points to Peppol. Modules of plugins speak to
 * them, those that come with wsctl like all others, so nothing here names one.
 * What a module has to be told is a schema of its own. Forms are drawn from
 * that, and what is stored is checked by it.
 */
import { Array, Match, Option, pipe, Record, Redacted, Schema, SchemaAST, String, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { isMarked, markOf } from "./Marks.ts";
import { secretly } from "./Problem.ts";
import { CurrencyCode, WebAddress } from "./Text.ts";
import { inEach, TranslatedNotes } from "./Translated.ts";
import type { DomainExtra } from "./Vocabulary.ts";

/** A secret of the operator at another system. It is stored sealed and never shown again. */
export const Secret = Schema.Redacted(Schema.String).check(
  secretly((text) => text !== "", { expected: "a secret", problem: { _tag: "Missing" } }),
);

/**
 * What an option can limit at a panel besides the plan, and in which unit an
 * option tells it: gigabytes, a number, or whether it is allowed. An option
 * that tells `unlimited` lifts the limit.
 */
export const limits = {
  disk: "gigabytes",
  traffic: "gigabytes",
  domains: "count",
  subdomains: "count",
  parkedDomains: "count",
  mailboxes: "count",
  forwarders: "count",
  mailingLists: "count",
  autoresponders: "count",
  databases: "count",
  ftpAccounts: "count",
  anonymousFtp: "switch",
  cgi: "switch",
  php: "switch",
  shell: "switch",
  cron: "switch",
  ssl: "switch",
  spamFilter: "switch",
  dnsControl: "switch",
  systemInfo: "switch",
  /** Addresses of the operator beyond those that the product gives a machine. */
  moreIpv4: "count",
  moreIpv6: "count",
} as const;
export type Limit = keyof typeof limits;

/** What can be done to a virtual machine besides making, changing and ending it. */
export const MachineAction = Schema.Literals(["start", "shutdown", "reboot", "reinstall"]);
export type MachineAction = typeof MachineAction.Type;

/**
 * The connections of a virtual machine that can be let through or stopped outside of it: those that it makes to others,
 * those of others to its port 22, which is that of SSH, and those of others to all its other ports.
 */
export const MachineConnection = Schema.Literals(["outgoing", "ssh", "incoming"]);
export type MachineConnection = typeof MachineConnection.Type;

/** A part of a panel that customers can be signed in to directly, instead of its first page. */
export const Shortcut = Schema.Literals(["mail", "webmail", "files", "databases", "backups", "domains"]);
export type Shortcut = typeof Shortcut.Type;

/** The name under which options give a panel its add-on plans: every option whose name at the panel begins with it. */
export const addonPrefix = "addon";

/** Where a processor sends them. */
export const notificationsPath = (gateway: string): `/${string}` => `/api/gateways/${gateway}/notifications`;

/**
 * The name of a plugin, or of a module that one brings, such as a payment
 * provider. It becomes a part of addresses and of keys of settings.
 */
export const ModuleName = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9-]{1,30}$/, {
    expected: "2 to 31 lower-case letters, digits and hyphens that begin with a letter",
    problem: { _tag: "Unknown" },
  }),
);
export type ModuleName = typeof ModuleName.Type;

/** Who hears of what happens: a plugin by itself, or a connector of one with the settings that staff gave it. */
export const Listener = Schema.Struct({ as: Schema.Literals(["plugin", "connector"]), name: ModuleName });
export type Listener = typeof Listener.Type;

/** A payment provider, by the name that its plugin gives it. */
export const GatewayName = ModuleName;
export type GatewayName = ModuleName;

/** A tax authority, by the name that its plugin gives it. */
export const AuthorityName = ModuleName;
export type AuthorityName = ModuleName;

/** A panel or hypervisor, by the name that its plugin gives it. */
export const PanelName = ModuleName;
export type PanelName = ModuleName;

/** A company that registers domains, by the name that its plugin gives it. */
export const RegistrarName = ModuleName;
export type RegistrarName = ModuleName;

/** An access point to Peppol, by the name that its plugin gives it. */
export const AccessPointName = ModuleName;
export type AccessPointName = ModuleName;

/** A program for accounting, by the name that its plugin gives it. */
export const BookkeeperName = ModuleName;
export type BookkeeperName = ModuleName;

/** What some registrars can do and others cannot. */
export const Ability = Schema.Literals([
  /** Tells the code for a transfer to another registrar, or mails it to the registrant. */
  "authCode",
  /** Tells and changes the contacts that the registry has. */
  "contacts",
  /** Asks registrants to confirm their email address, and tells whether they did. */
  "verification",
  /** Answers for the names below a domain. */
  "records",
  /** Forwards mail. */
  "forwards",
  /** Hides who the registrant is, or ends that, while the domain runs. */
  "idProtection",
  /** Registers name servers below a domain. */
  "hosts",
  /** Has the registry know the keys with which a domain is signed (DNSSEC). */
  "signing",
  /** Gives a domain of the United Kingdom to another registrar. */
  "release",
  /** Stops the transfer of a domain that is still under way to it. */
  "recall",
  /** Deletes a domain before it expires. */
  "removal",
  /** Gets a domain back that the registry is about to delete. */
  "restore",
  /** Tells which domains the operator has there. */
  "inventory",
  /** Tells what the operator pays. */
  "prices",
  /** Tells what is left of what the operator has paid in there. */
  "balance",
  /** Sells names for which the registry wants more, and tells how much. */
  "premium",
  /** Proposes names. */
  "suggestions",
  /** Registers names with letters other than those of ASCII. */
  "idn",
  /** Is told what only the operator asks for an extension, by what its API calls it. */
  "parameters",
]);
export type Ability = typeof Ability.Type;

/**
 * Whether a domain can have an extra, by what its registrar can do. Hiding the
 * registrant is the one that staff can order by hand where there is no registrar.
 */
export const canHave = (abilities: ReadonlyArray<Ability> | null, extra: DomainExtra): boolean =>
  abilities === null ? extra === "idProtection" : Array.contains<Ability>(abilities, extra);

/** Whether a panel does something with an option that it is given under this name. */
export const understands = (options: ReadonlyArray<string>, name: string): boolean =>
  Array.contains(options, name) || (String.startsWith(addonPrefix)(name) && Array.contains(options, addonPrefix));

export const isLimit = (name: string): name is Limit => Array.contains(Struct.keys(limits), name);

/** How a setting is entered. Steps are text with a line for each, a number and the percentage from there on. Text and secrets of several lines, such as keys in PEM, are entered into a box. */
export const Input = Schema.Union([
  Schema.TaggedStruct("Address", {}),
  Schema.TaggedStruct("Choice", { choices: Schema.Array(Schema.String) }),
  Schema.TaggedStruct("Flag", {}),
  Schema.TaggedStruct("Host", {}),
  Schema.TaggedStruct("Number", {}),
  Schema.TaggedStruct("Translated", {}),
  Schema.TaggedStruct("Steps", {}),
  Schema.TaggedStruct("Text", { lines: Schema.Boolean }),
  Schema.TaggedStruct("Secret", { lines: Schema.Boolean }),
]);
export type Input = typeof Input.Type;

/** Marks a setting of several lines, which a form shows as a box. */
export const severalLines = { "wsctl/lines": true } as const;

/** Marks a setting of percentages that depend on a number, which a form shows as a line of fields for each. */
export const steps = { "wsctl/steps": true } as const;

/** Marks a setting that says where the module connects to, and so where its secrets go. */
export const place = { "wsctl/place": true } as const;

/** The same for one that is only the name of a server, as mail servers have it. */
export const host = { "wsctl/host": true } as const;

/** Whether the secrets of a module go to where a setting of this kind says. */
export const isPlace = ({ _tag }: Input): boolean => _tag === "Address" || _tag === "Host";

const linesOf = (ast: SchemaAST.AST): boolean => isMarked(ast, "wsctl/lines");

const inputOf = (ast: SchemaAST.AST): Input => {
  if (isMarked(ast, "wsctl/place")) return { _tag: "Address" };
  if (isMarked(ast, "wsctl/host")) return { _tag: "Host" };
  if (isMarked(ast, "wsctl/steps")) return { _tag: "Steps" };
  if (SchemaAST.isBoolean(ast)) return { _tag: "Flag" };
  if (SchemaAST.isNumber(ast)) return { _tag: "Number" };
  if (SchemaAST.isDeclaration(ast)) return { _tag: "Secret", lines: linesOf(ast) };
  if (SchemaAST.isObjects(ast)) return { _tag: "Translated" };
  if (!SchemaAST.isUnion(ast)) return { _tag: "Text", lines: linesOf(ast) };
  const choices = Array.filter(ast.types, SchemaAST.isLiteral);
  if (choices.length > 0) return { _tag: "Choice", choices: Array.map(choices, ({ literal }) => `${literal}`) };
  return pipe(
    Array.findFirst(ast.types, (member) => !SchemaAST.isNull(member)),
    Option.match({ onNone: (): Input => ({ _tag: "Text", lines: false }), onSome: inputOf }),
  );
};

/**
 * On which occasion a setting is asked for: when another one, a choice or a
 * flag, has this value. Then it may also have to be filled in.
 */
export const Occasion = Schema.Struct({
  setting: Schema.String,
  is: Schema.Union([Schema.String, Schema.Boolean]),
  isDemanded: Schema.Boolean,
});
export type Occasion = typeof Occasion.Type;

/** Marks a setting that is asked for on an occasion only. */
export const occasionally = (occasion: Occasion) => ({ "wsctl/occasion": occasion });

const occasionOf = (ast: SchemaAST.AST): Occasion | null =>
  Option.getOrNull(Schema.decodeUnknownOption(Occasion)(markOf(ast, "wsctl/occasion")));

const plain = [Schema.String, Schema.Finite, Schema.Boolean, Schema.Null] as const;
const Notes = Schema.toEncoded(TranslatedNotes);

/** The settings of any module as they are shown, without its secrets. */
export const OpenSettings = Schema.Record(Schema.String, Schema.Union([...plain, Notes]));
export type OpenSettings = typeof OpenSettings.Type;

/**
 * What a setting can be in a form, whichever module it belongs to. The schema of the module says what is right. A secret
 * stands before the notes, as it would pass for some that are not written in any language yet.
 */
const SettingValue = Schema.Union([...plain, Schema.Redacted(Schema.String), Notes]);

/** The settings of any module, as a form holds and sends them. */
export const ModuleSettings = Schema.Record(Schema.String, SettingValue);
export type ModuleSettings = typeof ModuleSettings.Type;

/**
 * What of the settings may be shown. A view whose type could hold a secret is not handed to the browser with its page,
 * which then asks for it once more and shows nothing meanwhile.
 */
export const openOf = (settings: ModuleSettings): OpenSettings =>
  Record.filter(settings, (setting): setting is OpenSettings[string] => !Redacted.isRedacted(setting));

/** What a setting is before anyone has filled it in. Nobody has typed a secret yet. */
const blankOf = (input: Input): Option.Option<OpenSettings[string]> =>
  Match.valueTags(input, {
    Address: () => Option.some(""),
    Choice: ({ choices }) => Array.head(choices),
    Flag: () => Option.some(false),
    Host: () => Option.some(""),
    Number: () => Option.some(null),
    Secret: () => Option.none(),
    Steps: () => Option.some(""),
    Text: () => Option.some(""),
    Translated: () => Option.some({}),
  });

/** The settings of a module by their names. They need no services to be read. */
export type SettingFields = Readonly<Record<string, Schema.Top & { readonly DecodingServices: never }>>;

/** Whether a setting is refused when nothing is entered. A choice begins with its first value, so there is always one. */
const refusesBlank = (setting: SettingFields[string], input: Input): boolean =>
  Option.match(blankOf(input), {
    onNone: () => !SchemaAST.isOptional(setting.ast),
    onSome: (blank) => Option.isNone(Schema.decodeOption(setting)(blank)),
  });

/** The settings of a module in the order of its form. */
export const fieldsOf = <F extends SettingFields>({ fields }: { readonly fields: F }) =>
  Array.map(Struct.keys(fields), (name) => {
    const setting = Struct.get(fields, name);
    const input = inputOf(setting.ast);
    const occasion = occasionOf(setting.ast);
    return { name, input, isRequired: occasion?.isDemanded === true || refusesBlank(setting, input), occasion };
  });

/** What a module is told before anyone has filled in anything. */
export const blankSettings = (fields: ReadonlyArray<Pick<Field, "input" | "name">>): OpenSettings =>
  pipe(
    fields,
    Array.map(({ input, name }) => Option.map(blankOf(input), (blank) => [name, blank] as const)),
    Array.getSomes,
    Record.fromEntries,
  );

/**
 * The settings of a module of a plugin: a struct of the shapes of its API,
 * which needs no services to be read.
 */
export type SettingsSchema = Schema.Top & {
  readonly fields: SettingFields;
  readonly DecodingServices: never;
  readonly EncodingServices: never;
};

/** Words of a plugin, which it has in every language. */
export const Words = inEach(Schema.String);
export type Words = typeof Words.Type;

/**
 * What a panel does with a service on request that other panels do not know, such as to start a machine from the image of
 * a disc. All that wsctl knows of it are the words of its plugin.
 */
export const Deed = Schema.Struct({
  name: ModuleName,
  label: Words,
  /** What comes of it, for whoever is about to have it done. */
  hint: Schema.NullOr(Words),
  /** What is chosen for it, such as the image. Nothing if there is no choice. */
  choice: Schema.NullOr(Words),
  /** What the panel tells once it is done, such as the password of the system that it has started. */
  secret: Schema.NullOr(Words),
});
export type Deed = typeof Deed.Type;

/** One of several things that can be chosen for a deed, by the ID that its panel knows it by. */
export const DeedChoice = Schema.Struct({ id: Schema.NonEmptyString, name: Schema.String });
export type DeedChoice = typeof DeedChoice.Type;

/** What was chosen for a deed, or nothing if there is no choice. */
export const DeedOrder = Schema.Struct({ choice: Schema.NullOr(Schema.NonEmptyString) });
export type DeedOrder = typeof DeedOrder.Type;

/** What its panel has told of a deed that is done. It is told once, and not kept. */
export const DeedDone = Schema.Struct({ secret: Schema.NullOr(Schema.Redacted(Schema.String)) });
export type DeedDone = typeof DeedDone.Type;

/** A deed by the name of its panel and its own, such as `hetzner:rescue`. */
export const DeedName = Schema.TemplateLiteral([Schema.String, ":", Schema.String]).check(
  Schema.isPattern(/^[a-z][a-z0-9-]{1,30}:[a-z][a-z0-9-]{1,30}$/, {
    expected: "the name of a panel and of a deed with a colon between them",
    problem: { _tag: "Unknown" },
  }),
);
export type DeedName = typeof DeedName.Type;

/** What the operator can let customers do to their machines: what wsctl knows of every panel, and the deeds of each. */
export const AllowedAction = Schema.Union([MachineAction, DeedName]);
export type AllowedAction = typeof AllowedAction.Type;

/** A value that a panel keeps with each account, by which it finds the account again, such as the number of a machine. */
export const KeptValue = Schema.Struct({ name: Schema.String, label: Words, hint: Schema.NullOr(Words) });
export type KeptValue = typeof KeptValue.Type;

/**
 * How a customer pays through a provider, as invoices name it to whoever reads
 * them: by transfer to the account of the operator, through a service on the
 * internet, with a card, or by a debit from their account.
 */
export const Means = Schema.Literals(["transfer", "online", "card", "debit"]);
export type Means = typeof Means.Type;

/** The kinds of whose modules nobody has to know more than what they are called. */
export const PlainKind = Schema.Literals([
  "authority",
  "accessPoint",
  "taxService",
  "invoiceSystem",
  "rateSource",
  "relay",
  "assessor",
  "bookkeeper",
  "connector",
  "decider",
  "captcha",
  "secondStep",
  "mailingList",
  "exporter",
  "certificateSupplier",
]);
export type PlainKind = typeof PlainKind.Type;

/** The kinds at which the operator has an account, whose settings are kept. */
export const AccountKind = Schema.Literals(["gateway", "registrar", ...PlainKind.literals]);
export type AccountKind = typeof AccountKind.Type;

/**
 * What serves while wsctl runs. The operator has no account at a panel, but servers, and as many stores at a service for
 * files as they like. A theme is worn or not, and a language is there to be chosen.
 */
export const ServingKind = Schema.Literals([...AccountKind.literals, "panel", "fileStore", "theme", "language"]);
export type ServingKind = typeof ServingKind.Type;

/** What a plugin brings. An importer reads another system once and for all, so nothing here ever needs it again. */
export const ModuleKind = Schema.Literals([...ServingKind.literals, "importer"]);
export type ModuleKind = typeof ModuleKind.Type;

/** A module of a plugin as pages name it: what it is, and what it is called in every language. */
export const Named = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("gateway"),
    label: Words,
    means: Means,
    /** What it wants to be said where customers choose it. */
    notice: Schema.NullOr(Words),
  }),
  Schema.Struct({ kind: Schema.Literal("registrar"), label: Words, abilities: Schema.Array(Ability) }),
  Schema.Struct({
    kind: Schema.Literal("panel"),
    label: Words,
    /** What it does on request beside what every panel may do. */
    deeds: Schema.Array(Schema.Struct({ name: ModuleName, label: Words })),
  }),
  Schema.Struct({
    kind: Schema.Literals([...PlainKind.literals, "fileStore", "theme", "language"]),
    label: Words,
  }),
]);
export type Named = typeof Named.Type;

/** The modules of plugins by their names. */
export const NamedModules = Schema.Record(Schema.String, Named);
export type NamedModules = typeof NamedModules.Type;

/** What the registrar of a domain or an extension can do, as `canHave` asks for it. */
export const abilitiesIn = (modules: NamedModules, registrar: ModuleName | null): ReadonlyArray<Ability> | null => {
  if (registrar === null) return null;
  const named = modules[registrar];
  return named?.kind === "registrar" ? named.abilities : [];
};

export const Field = Schema.Struct({
  name: Schema.String,
  input: Input,
  label: Words,
  /** What helps to fill it in, such as where the provider shows a key. */
  hint: Schema.NullOr(Words),
  /** The names of the choices that have any, by their values. */
  choices: Schema.Record(Schema.String, Words),
  /** Whether it has to be filled in wherever it is asked for. A choice does not, as it begins with its first value. */
  isRequired: Schema.Boolean,
  /** When it is asked for, if not always. */
  occasion: Schema.NullOr(Occasion),
});
export type Field = typeof Field.Type;

/** What every module of a plugin is. */
const described = {
  name: ModuleName,
  /** The plugin that brings it. */
  plugin: ModuleName,
  label: Words,
  /** One line for whoever does not know it. */
  about: Words,
  /** Where one reads how it is set up. */
  manual: Schema.NullOr(WebAddress),
  fields: Schema.Array(Field),
};

/** A service that keeps files, which the operator can have stores at. */
export const FileStoreView = Schema.Struct({
  ...described,
  /** The settings that say where there the files lie. They stay as they are once there is a store. */
  where: Schema.Array(Schema.String),
  /** Whether its plugin is on. One that is off keeps what it has and takes no new store. */
  enabled: Schema.Boolean,
});
export type FileStoreView = typeof FileStoreView.Type;

/** A module with the settings of the account of the operator there. */
export const ModuleView = Schema.Struct({
  ...described,
  enabled: Schema.Boolean,
  /**
   * Whether no other system is behind it, as when staff enter what has come to an account at a bank, or with rules and
   * formats of files. There is nothing to test.
   */
  isMute: Schema.Boolean,
  /** Nothing if it was never set up. */
  settings: Schema.NullOr(OpenSettings),
  /** Which of its secrets are stored. */
  secrets: Schema.Array(Schema.String),
});
export type ModuleView = typeof ModuleView.Type;

/** Something at which the operator can have an account, with the settings of the one that there may be. */
export const AccountOffer = Schema.Struct({ ...ModuleView.fields, kind: AccountKind });
export type AccountOffer = typeof AccountOffer.Type;

/** What a provider sends notifications about, which the operator switches on there, and above which setting that is said. */
export const Told = Schema.Struct({ events: Schema.Array(Schema.String), before: Schema.String });
export type Told = typeof Told.Type;

/** The same with whether wsctl does so by itself where the operator leaves that setting empty. */
export const Subscribing = Schema.Struct({ ...Told.fields, isArranged: Schema.Boolean });
export type Subscribing = typeof Subscribing.Type;

export const GatewayView = Schema.Struct({
  ...ModuleView.fields,
  notifications: Schema.NullOr(Subscribing),
  /** What the account takes, where it does not take any currency. Only one that opens says. */
  currencies: Schema.NullOr(Schema.Array(CurrencyCode)),
  /** Whether customers can keep payment methods with the account, which are charged by themselves. */
  keeps: Schema.Boolean,
  /** Whether that is possible with an account there at all, however it is set up. */
  charges: Schema.Boolean,
  /** Whether it is an account for tests, where nothing is paid or registered in truth. Only one that says so is known. */
  isTest: Schema.NullOr(Schema.Boolean),
});
export type GatewayView = typeof GatewayView.Type;

/** An account at a payment provider: what it is known by there, which never changes, and what people call it. */
export const Merchant = Schema.Struct({ id: Schema.String, name: Schema.String });
export type Merchant = typeof Merchant.Type;

/** A module of any kind with the account there. What only payment providers have is `null` for the others. */
export const AccountView = Schema.Struct({
  ...GatewayView.fields,
  /** What the account is called at the payment provider, if that has said so. */
  merchant: Schema.NullOr(Schema.String),
});
export type AccountView = typeof AccountView.Type;

/** What wsctl asks of a server to be let in, in the words of its panel. */
const Entry = Schema.Struct({ label: Words, hint: Schema.NullOr(Words) });

/**
 * With what a panel lets wsctl in: with the name and the secret of a user,
 * with a key that belongs to nobody, or with either of them.
 */
export const PanelAccess = Schema.Struct({
  user: Schema.NullOr(Schema.Struct({ name: Entry, secret: Entry })),
  key: Schema.NullOr(Entry),
});
export type PanelAccess = typeof PanelAccess.Type;

/** A panel or hypervisor. Its fields are what a product tells it about the accounts of its services. */
export const PanelView = Schema.Struct({
  ...described,
  access: PanelAccess,
  /** The port on which it answers unless a server names another. */
  port: Schema.Int,
  /** The setting that names the plan of an account, at panels where the operator sets up plans. */
  plan: Schema.NullOr(Schema.String),
  /**
   * What options of a product may set: some of its settings, which they
   * override, limits, and with `addon` its add-on plans.
   */
  options: Schema.Array(Schema.String),
  /** Whether all accounts of a server can be read, and compared with the services. */
  lists: Schema.Boolean,
  /** Whether the packages that a server has can be read, and become products. */
  tellsPackages: Schema.Boolean,
  /** Whether staff can be signed in to the panel itself as the user of wsctl there. */
  signsIn: Schema.Boolean,
  /** Whether its plugin is on. One that is off gets no new servers, products and accounts. */
  enabled: Schema.Boolean,
});
export type PanelView = typeof PanelView.Type;

/**
 * The panel that sets up a product, with what it is told about its accounts, which its plugin checks. Each panel has settings of
 * its own, which `GET /api/staff/panels` lists as its `fields`. One that is left out is blank, and one that the panel does not
 * have is refused.
 */
export const PanelPlan = Schema.Struct({ name: ModuleName, settings: OpenSettings });
export type PanelPlan = typeof PanelPlan.Type;

/** What a product tells a panel whose accounts have a plan and nothing else, where a plan has a name. */
export const planNamed = ({ fields, name, plan }: Pick<PanelView, "fields" | "name" | "plan">, called: string) =>
  plan === null ? null : ({ name, settings: { ...blankSettings(fields), [plan]: called } } satisfies PanelPlan);

/** The settings of an account as a form sends them. The plugin checks them, and secrets that are left out stay. */
export const AccountInput = Schema.Struct({ enabled: Schema.Boolean, settings: ModuleSettings });
export type AccountInput = typeof AccountInput.Type;

/** Accounts at several payment providers, by the names of these. */
export const GatewayAccounts = Schema.Record(GatewayName, AccountInput);
export type GatewayAccounts = typeof GatewayAccounts.Type;

/** The same with the module that it is for. */
export const ModuleInput = Schema.Struct({ name: ModuleName, ...AccountInput.fields });
export type ModuleInput = typeof ModuleInput.Type;

/**
 * For how long notices that were signed with a former secret are still taken. One that others may know ends now.
 */
export const FormerFor = Schema.Literals(["now", "hour", "day"]);
export type FormerFor = typeof FormerFor.Type;

/** A new secret for one that is stored. */
export const SecretInput = Schema.Struct({
  value: Secret,
  former: FormerFor,
  /** The last day on which the system takes it, if it ends some day. wsctl says so two weeks before. */
  endsOn: Schema.NullOr(CalendarDate),
});
export type SecretInput = typeof SecretInput.Type;
