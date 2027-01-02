/**
 * What a plugin can bring, each kind with what wsctl knows of it before it is
 * set up, and how it is opened with the settings of the operator.
 *
 * @since 0.1.0
 */
import { Effect, type Redacted, type Schema, type Stream } from "effect";
import type { Aead, Cipher, Digest, KeyWrap, Mac, SecureRandom, Signature } from "effect/crypto";
import type { RateLimiter } from "effect/persistence";

import type { CalendarDate } from "#domain/CalendarDate";
import type { Refused } from "#domain/Errors";
import type { AdminId, CustomerId, UserId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { SettingsSchema } from "#domain/Modules";
import type { Permission } from "#domain/Permission";
import type { HolderKind, PageArea } from "#domain/PluginPages";
import type { CellKind } from "#domain/Reports";
import type { SpanName } from "#domain/Spans";
import type { ContactPermission } from "#domain/Vocabulary";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import type { RegistryFieldWords } from "#localization/catalogs/en/registryFields";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import type { Messages, SharedMessages } from "#localization/Messages";
import type { Database, Failure } from "#server/database/Database";
import type { AccessPoint, AccessPointNature } from "#server/modules/AccessPoint";
import type { Assessor } from "#server/modules/Assessor";
import type { Authority, Nature as AuthorityNature } from "#server/modules/Authority";
import type { Bookkeeper, Nature as BookkeeperNature } from "#server/modules/Bookkeeper";
import type { CaptchaService, Nature as CaptchaNature } from "#server/modules/Captcha";
import type { CertificateSupplier } from "#server/modules/CertificateSupplier";
import type { Connector, Lent } from "#server/modules/Connector";
import type { Decider, Nature as DeciderNature } from "#server/modules/Decider";
import { settingsIn } from "#server/modules/Discretion";
import type { RateSource } from "#server/modules/ExchangeRates";
import type { Exporter } from "#server/modules/Exporter";
import type { FileStore, Nature as FileStoreNature } from "#server/modules/FileStore";
import type { Gateway, Nature as GatewayNature } from "#server/modules/Gateway";
import type { Http } from "#server/modules/Http";
import type { Taken } from "#server/modules/Importer";
import type { InvoiceSystem, Nature as InvoiceSystemNature } from "#server/modules/InvoiceSystem";
import type { Mailbox } from "#server/modules/Mailbox";
import type { MailingList } from "#server/modules/MailingList";
import type { ModuleError } from "#server/modules/ModuleError";
import type { Nature as PanelNature, PanelDriver } from "#server/modules/Panel";
import type { Nature as RegistrarNature, Registrar } from "#server/modules/Registrar";
import type { Relay } from "#server/modules/Relay";
import type { Nature as SecondStepNature, SecondStepService } from "#server/modules/SecondStep";
import type { Nature as TaxServiceNature, TaxService } from "#server/modules/TaxService";
import type { Nature as ThemeNature } from "#server/modules/Theme";
import type { Wires } from "#server/modules/Wires";

import type { Listens } from "./Activity.ts";
import type { Declined } from "./Deed.ts";
import type { Part } from "./Part.ts";

/**
 * What a module may use when it is opened: the clients of HTTP, mailboxes of
 * the operator, connections over TLS, the database of wsctl with the tables of
 * its plugin, cryptography, and the `RateLimiter` of Effect, for a system that
 * takes only so many calls. That one counts for all processes of wsctl, and
 * knows the algorithm `token-bucket` only. Begin a key with the name of your
 * plugin.
 *
 * @since 0.1.0
 */
export type Services =
  | Http
  | Mailbox
  | Wires
  | Database
  | Digest.Digest
  | Mac.Mac
  | Aead.Aead
  | Cipher.Cipher
  | KeyWrap.KeyWrap
  | Signature.Signature
  | SecureRandom.SecureRandom
  | RateLimiter.RateLimiter;

/**
 * What a reader of another system may use. The database is not among it, nor what is counted there, as
 * people can read before wsctl is set up.
 *
 * @since 0.1.0
 */
export type ReaderServices = Exclude<Services, Database | RateLimiter.RateLimiter>;

/**
 * The settings of a module: a struct of the shapes of `Setting`, which needs
 * no services to be read.
 *
 * @since 0.1.0
 */
export type Settings = SettingsSchema;

/**
 * A module that the operator has an account at. `open` takes the settings as they are stored, which
 * it reads with its schema.
 *
 * @since 0.1.0
 */
export interface Kind<S extends Settings, Opened> {
  readonly settings: S;
  readonly open: (settings: Schema.Json) => Effect.Effect<Opened, ModuleError, Services>;
}

/**
 * A payment provider.
 *
 * @since 0.1.0
 */
export interface GatewayKind<S extends Settings = Settings>
  extends Kind<S, Gateway>, Omit<GatewayNature, "notice" | "pay"> {}

/**
 * A tax authority.
 *
 * @since 0.1.0
 */
export interface AuthorityKind<S extends Settings = Settings> extends Kind<S, Authority>, AuthorityNature {}

/**
 * A company that registers domains.
 *
 * @since 0.1.0
 */
export interface RegistrarKind<S extends Settings = Settings> extends Kind<S, Registrar>, RegistrarNature {}

/**
 * An access point to Peppol.
 *
 * @since 0.1.0
 */
export interface AccessPointKind<S extends Settings = Settings> extends Kind<S, AccessPoint>, AccessPointNature {}

/**
 * A source of exchange rates.
 *
 * @since 0.1.0
 */
export interface RateSourceKind<S extends Settings = Settings> extends Kind<S, RateSource> {}

/**
 * A service that delivers emails.
 *
 * @since 0.1.0
 */
export interface RelayKind<S extends Settings = Settings> extends Kind<S, Relay> {}

/**
 * A service that says how likely an order is a fraud.
 *
 * @since 0.1.0
 */
export interface AssessorKind<S extends Settings = Settings> extends Kind<S, Assessor> {}

/**
 * A service that tells people from programs.
 *
 * @since 0.1.0
 */
export interface CaptchaKind<S extends Settings = Settings> extends Kind<S, CaptchaService>, CaptchaNature {}

/**
 * A service at which people show the second step of signing in.
 *
 * @since 0.1.0
 */
export interface SecondStepKind<S extends Settings = Settings> extends Kind<S, SecondStepService>, SecondStepNature {}

/**
 * A service that keeps files. The operator can have several stores at one, each with settings of its own.
 *
 * @since 0.1.0
 */
export interface FileStoreKind<S extends Settings = Settings> extends Kind<S, FileStore>, FileStoreNature {}

/**
 * A program for accounting.
 *
 * @since 0.1.0
 */
export interface BookkeeperKind<S extends Settings = Settings> extends Kind<S, Bookkeeper>, BookkeeperNature {}

/**
 * A system that is told of what happens in wsctl.
 *
 * @since 0.1.0
 */
export interface ConnectorKind<S extends Settings = Settings> extends Kind<S, Connector> {
  /** What it listens for. Only its own `open` knows what its listeners get beside the activity. */
  readonly listens: Listens<never>;
}

/**
 * Rules about what something costs somebody, what an affiliate earns and what waits.
 *
 * @since 0.1.0
 */
export interface DeciderKind<S extends Settings = Settings> extends Kind<S, Decider>, DeciderNature {}

/**
 * A service that knows the sales tax of each address.
 *
 * @since 0.1.0
 */
export interface TaxServiceKind<S extends Settings = Settings> extends Kind<S, TaxService>, TaxServiceNature {}

/**
 * A national system for invoices.
 *
 * @since 0.1.0
 */
export interface InvoiceSystemKind<S extends Settings = Settings> extends Kind<S, InvoiceSystem>, InvoiceSystemNature {}

/**
 * A program that sends mails to a list of people.
 *
 * @since 0.1.0
 */
export interface MailingListKind<S extends Settings = Settings> extends Kind<S, MailingList> {}

/**
 * A format in which a program for accounting reads documents from a file.
 *
 * @since 0.1.0
 */
export interface ExporterKind<S extends Settings = Settings> extends Kind<S, Exporter> {}

/**
 * A company that sells certificates for websites.
 *
 * @since 0.1.0
 */
export interface CertificateSupplierKind<S extends Settings = Settings> extends Kind<S, CertificateSupplier> {}

/**
 * With what a panel lets wsctl in: the name and the secret of a user, or a key
 * that belongs to nobody.
 *
 * @since 0.1.0
 */
export type Way = "key" | "user";

/**
 * A panel or hypervisor. The operator has no account at it, but servers, and
 * its settings are what a product tells it.
 *
 * @since 0.1.0
 */
export interface PanelKind<
  S extends Settings = Settings,
  Access extends Way = Way,
  Deed extends string = string,
  Kept extends string = string,
> extends PanelNature {
  readonly settings: S;
  readonly access: ReadonlyArray<Access>;
  /** What it does on request that no other panel knows, by names of small letters, digits and hyphens. */
  readonly deeds: ReadonlyArray<Deed>;
  /** What it keeps with each account that staff see and can put right, by its names in `data`. */
  readonly kept: ReadonlyArray<Kept>;
  readonly driver: Effect.Effect<PanelDriver, never, Services>;
}

/**
 * A reader of another billing system, for whoever moves to wsctl. Its settings
 * are where that system is and who asks. Nothing of them is stored.
 *
 * @since 0.1.0
 */
export interface ImporterKind<S extends Settings = Settings> {
  readonly settings: S;
  readonly read: (settings: Schema.Json) => Effect.Effect<Taken, ModuleError, ReaderServices>;
}

/**
 * How the pages for customers look. There is nothing to set up.
 *
 * @since 0.1.0
 */
export interface ThemeKind extends ThemeNature {
  readonly settings: Schema.Struct<{}>;
  /** The file of its typeface below the folder of the plugin, if it has one. */
  readonly typeface: string | null;
}

/**
 * The texts of the pages of a side, as the module exports them that browsers
 * load.
 *
 * @since 0.1.0
 */
export interface LanguagePages<Texts> {
  readonly shared: SharedMessages;
  readonly texts: Texts;
}

/**
 * What wsctl says in a language. There is nothing to set up.
 *
 * @since 0.1.0
 */
export interface LanguageKind {
  readonly settings: Schema.Struct<{}>;
  readonly messages: Messages;
  readonly registryFields: RegistryFieldWords;
  readonly customer: LanguagePages<CustomerTexts>;
  readonly staff: LanguagePages<StaffTexts> | null;
  /** The folder with its texts, below that of the plugin. */
  readonly folder: string;
}

/**
 * What a report is asked: the days that it is about, both included, and what
 * day it is where the operator is. A report about the present is asked for
 * days as well, which mean nothing to it.
 *
 * @since 0.1.0
 */
export interface Asked {
  readonly from: CalendarDate;
  readonly until: CalendarDate;
  readonly today: CalendarDate;
  /** The time zone of the operator, such as `Europe/Berlin`. */
  readonly timeZone: string;
}

/**
 * A report about the business.
 *
 * @since 0.1.0
 */
export interface ReportKind {
  readonly span: SpanName | null;
  /** What is in each column, in their order. */
  readonly columns: Readonly<Record<string, CellKind>>;
  readonly totals: ReadonlyArray<string>;
  readonly picture: { readonly by: string; readonly values: ReadonlyArray<string> } | null;
  readonly rows: (asked: Asked) => Stream.Stream<Readonly<Record<string, unknown>>, Failure, Database>;
}

/**
 * What a page of a plugin is told of whoever looks at it, and a deed of whoever does it.
 *
 * @since 0.1.0
 */
export interface Viewed {
  /** An administrator, who can also be in the account of a customer, or a person in that. */
  readonly who: { readonly _tag: "Admin"; readonly id: AdminId } | { readonly _tag: "User"; readonly id: UserId };
  /** In which somebody reads, for what is said in one language only. */
  readonly language: Language;
  readonly today: CalendarDate;
  /** The name of the time zone in which they read, such as `Europe/Berlin`. */
  readonly timeZone: string;
  /** The account that it is about, if it is about one. */
  readonly customerId: CustomerId | null;
  /** The record on whose page a section is. */
  readonly id: string | null;
}

/**
 * What a deed can answer with.
 *
 * @since 0.1.0
 */
export type DeedAnswer = "link" | "secret";

/**
 * Something that can be done on a page of a plugin.
 *
 * @since 0.1.0
 */
export interface DeedKind<Needs, Told = Viewed, R = Services | Lent> {
  readonly needs: Needs;
  /** The table whose rows it is for. Null if it is for the whole page. */
  readonly of: string | null;
  readonly asks: Settings;
  readonly isGrave: boolean;
  readonly answers: DeedAnswer | null;
  readonly does: (
    viewed: Told,
    row: string | null,
    filled: Schema.Json,
  ) => Effect.Effect<
    { readonly secret: Redacted.Redacted | null; readonly link: string | null },
    ModuleError | Declined | Refused | Failure,
    R
  >;
}

/** What a page and a section have alike. */
interface Sheet<Needs> {
  readonly needs: Needs;
  /** The connector of the plugin through which it speaks to another system. It is there only while that is in use. */
  readonly by: ConnectorKind | null;
  readonly parts: Readonly<Record<string, Part>>;
  readonly deeds: Readonly<Record<string, DeedKind<Needs>>>;
  readonly read: (
    viewed: Viewed,
  ) => Effect.Effect<Readonly<Record<string, unknown>> | null, ModuleError | Failure, Services | Lent>;
}

/**
 * A page of its own, for staff or for customers.
 *
 * @since 0.1.0
 */
export type PageKind =
  | (Sheet<Permission> & { readonly side: "staff" })
  | (Sheet<ContactPermission> & { readonly side: "customer"; readonly area: PageArea });

/**
 * A section at the end of the page of a record, for staff or for customers.
 *
 * @since 0.1.0
 */
export type SectionKind = { readonly on: HolderKind } & (
  | (Sheet<Permission> & { readonly side: "staff" })
  | (Sheet<ContactPermission> & { readonly side: "customer" })
);

/**
 * A command of the program.
 *
 * @since 0.1.0
 */
export interface CommandKind {
  readonly asks: Settings;
  readonly by: ConnectorKind | null;
  readonly does: (
    filled: Schema.Json,
  ) => Effect.Effect<ReadonlyArray<string>, ModuleError | Refused | Failure, Services | Lent>;
}

/**
 * Everything that a plugin brings, by kind and by the names of its modules.
 *
 * @since 0.1.0
 */
export interface Provides {
  readonly gateways?: Readonly<Record<string, GatewayKind>>;
  readonly authorities?: Readonly<Record<string, AuthorityKind>>;
  readonly panels?: Readonly<Record<string, PanelKind>>;
  readonly registrars?: Readonly<Record<string, RegistrarKind>>;
  readonly accessPoints?: Readonly<Record<string, AccessPointKind>>;
  readonly rateSources?: Readonly<Record<string, RateSourceKind>>;
  readonly relays?: Readonly<Record<string, RelayKind>>;
  readonly assessors?: Readonly<Record<string, AssessorKind>>;
  readonly captchas?: Readonly<Record<string, CaptchaKind>>;
  readonly secondSteps?: Readonly<Record<string, SecondStepKind>>;
  readonly fileStores?: Readonly<Record<string, FileStoreKind>>;
  readonly bookkeepers?: Readonly<Record<string, BookkeeperKind>>;
  readonly connectors?: Readonly<Record<string, ConnectorKind>>;
  readonly deciders?: Readonly<Record<string, DeciderKind>>;
  readonly importers?: Readonly<Record<string, ImporterKind>>;
  readonly taxServices?: Readonly<Record<string, TaxServiceKind>>;
  readonly invoiceSystems?: Readonly<Record<string, InvoiceSystemKind>>;
  readonly themes?: Readonly<Record<string, ThemeKind>>;
  readonly languages?: Readonly<Record<string, LanguageKind>>;
  readonly mailingLists?: Readonly<Record<string, MailingListKind>>;
  readonly exporters?: Readonly<Record<string, ExporterKind>>;
  readonly certificateSuppliers?: Readonly<Record<string, CertificateSupplierKind>>;
  readonly reports?: Readonly<Record<string, ReportKind>>;
  readonly pages?: Readonly<Record<string, PageKind>>;
  readonly sections?: Readonly<Record<string, SectionKind>>;
  readonly commands?: Readonly<Record<string, CommandKind>>;
}

/**
 * Reads stored settings with the schema of a module before it is opened with
 * them. What does not fit is refused, as the operator has to fill it in anew.
 *
 * @since 0.1.0
 */
export const opening =
  <S extends Settings, Opened, E, R>(settings: S, open: (settings: S["Type"]) => Effect.Effect<Opened, E, R>) =>
  (stored: Schema.Json): Effect.Effect<Opened, ModuleError | E, R> =>
    Effect.flatMap(settingsIn(settings, stored), open);
