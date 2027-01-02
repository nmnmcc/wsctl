/**
 * A whole installation for one test: an empty database, a clock that stands
 * still, and a panel, a registrar and a payment processor that are played in
 * memory. Jobs wait until the test has them done.
 */
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { assert } from "@effect/vitest";
import { eq, sql } from "drizzle-orm";
import {
  Array,
  Cause,
  Config,
  ConfigProvider,
  Context,
  DateTime,
  type Duration,
  Effect,
  Equal,
  FileSystem,
  HashMap,
  HashSet,
  Layer,
  Logger,
  Option,
  Predicate,
  Record,
  Redacted,
  Ref,
  Result,
  Schema,
  String,
  Stream,
  Struct,
} from "effect";
import { Kdf } from "effect/crypto";
import { Headers, HttpClient, HttpClientResponse } from "effect/http";
import { RateLimiter } from "effect/persistence";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";

import * as Internet from "#demo/Internet";
import type { Websites } from "#demo/Internet";
import { dollars as cost, play, priceList, type RegisteredDomain, registrarsOf, registriesOf } from "#demo/Registry";
import type { CustomerSession, Realm } from "#domain/Access";
import type { Registration as SigningUp } from "#domain/Accounts";
import type { Whereabouts } from "#domain/Address";
import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Cart, CartDomain, CartProduct } from "#domain/Cart";
import type { Closure } from "#domain/Closing";
import type { Composition } from "#domain/Composing";
import { allRights, type Rights } from "#domain/ContactRights";
import type { Cost } from "#domain/Costs";
import type { SignIn } from "#domain/Credentials";
import { type FieldInput, FieldKey, type FieldOwner } from "#domain/CustomFields";
import type { Recurring } from "#domain/Cycle";
import type { DailyEntryFilter } from "#domain/DailyWork";
import { agree } from "#domain/Discount";
import { WantedDomain } from "#domain/DomainIdeas";
import type { NewDownload } from "#domain/Downloads";
import type { DomainFees, ExtensionEdit } from "#domain/Extensions";
import type { Handover } from "#domain/Holdings";
import {
  type AdminId,
  ContactId,
  CustomerId,
  type DomainId,
  type InvoiceId,
  PayableId,
  type OccasionId,
  type ProductId,
  type RoleId,
  type ServerId,
  type ServiceId,
  UserId,
} from "#domain/Ids";
import { type Job, taskOf } from "#domain/Job";
import type { Language } from "#domain/Language";
import type { MachineState } from "#domain/Machines";
import type { Message } from "#domain/Message";
import type { UsagePrices } from "#domain/Metering";
import { type GatewayName, type MachineAction, notificationsPath } from "#domain/Modules";
import type { Money } from "#domain/Money";
import { Kept, MoneyMoved } from "#domain/MoneyMoved";
import type { Placement } from "#domain/Orders";
import type { PanelPackage } from "#domain/Packages";
import type { MoneyIn } from "#domain/Payments";
import type { Person } from "#domain/Person";
import { Phone } from "#domain/Phone";
import { PaidCycle } from "#domain/Prices";
import type { TraitInput } from "#domain/ProductGroups";
import * as Rate from "#domain/Rate";
import { inRoles, onlyRegistrant } from "#domain/Registrant";
import type { ArrivalCheck } from "#domain/Relocations";
import { Fingerprint, type ShownCertificate } from "#domain/Servers";
import { PanelWork, type PasswordChange, type StaffSuspension, type Usage } from "#domain/Services";
import { deviceOf } from "#domain/Sessions";
import type { Settings } from "#domain/Settings";
import type { SiteBackup } from "#domain/SiteBackups";
import type { SiteMail } from "#domain/SiteMail";
import type { SiteRedirect } from "#domain/SiteRedirects";
import type { FtpAccount, SiteDatabase, SiteTask, WordPressSite } from "#domain/SiteTools";
import { type Policy, taxesOf, type Totals } from "#domain/Tax";
import { CountryCode, CurrencyCode, Email, Extension, HostName, Slug } from "#domain/Text";
import type { Translated } from "#domain/Translated";
import type { ContactPermission, ExchangeBy } from "#domain/Vocabulary";
import { shortly } from "#domain/Zone";
import type { Plugin } from "#plugin/Plugin";
import * as Accounts from "#server/Accounts";
import { Actor, inPerson, system } from "#server/Actor";
import { Arrival } from "#server/Arrivals";
import * as Blocks from "#server/Blocks";
import * as Composing from "#server/Composing";
import * as CustomFields from "#server/CustomFields";
import * as Daily from "#server/Daily";
import * as DailyHistory from "#server/DailyHistory";
import { leaving } from "#server/database/Changes";
import { Database, Writer } from "#server/database/Database";
import * as PgDump from "#server/database/PgDump";
import * as tables from "#server/database/schema/index";
import { Printer } from "#server/documents/Printer";
import { Printable } from "#server/documents/Sheet";
import * as Domains from "#server/Domains";
import * as Entrance from "#server/Entrance";
import { Footing } from "#server/Footing";
import * as Fulfilment from "#server/Fulfilment";
import * as Holdings from "#server/Holdings";
import * as Herald from "#server/hooks/Herald";
import * as Installations from "#server/Installations";
import { Jobs, make as makeJobs } from "#server/Jobs";
import * as JobStore from "#server/JobStore";
import * as Ledger from "#server/Ledger";
import * as Machines from "#server/Machines";
import { Mailboxes } from "#server/mail/Mailboxes";
import { type Letter, Mailer, type Route } from "#server/mail/Mailer";
import { fileOf } from "#server/mail/Mime";
import * as Modules from "#server/Modules";
import type * as AccessPoint from "#server/modules/AccessPoint";
import type * as Assessor from "#server/modules/Assessor";
import * as Authority from "#server/modules/Authority";
import type { Bill, Buyer, Payment as BilledPayment } from "#server/modules/Bookkeeper";
import type { CaptchaService } from "#server/modules/Captcha";
import type { CertificateSupplier, WantedCertificate } from "#server/modules/CertificateSupplier";
import { ExchangeRates } from "#server/modules/ExchangeRates";
import type * as Gateway from "#server/modules/Gateway";
import { Http } from "#server/modules/Http";
import type { Received } from "#server/modules/Inbox";
import * as Mailbox from "#server/modules/Mailbox";
import { ModuleError, refused } from "#server/modules/ModuleError";
import type * as Panel from "#server/modules/Panel";
import { type Knocked, Probe } from "#server/modules/Probe";
import type { ExtensionCosts } from "#server/modules/Registrar";
import { Registries } from "#server/modules/Registries";
import { Scanner } from "#server/modules/Scanner";
import type { ByCode, ByVisit } from "#server/modules/SecondStep";
import { StandardRates } from "#server/modules/StandardRates";
import type { Sale, TaxService } from "#server/modules/TaxService";
import * as Wires from "#server/modules/Wires";
import { Occasion } from "#server/Occasion";
import { customerOf, known, first, inquiry, operation, withAccount } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as Payments from "#server/Payments";
import { verifyPlace } from "#server/Places";
import { PluginReleases } from "#server/PluginReleases";
import { bundled } from "#server/plugins/Bundled";
import * as Enrolment from "#server/plugins/Enrolment";
import * as Loader from "#server/plugins/Loader";
import { Registry } from "#server/plugins/Registry";
import { Postman } from "#server/Postman";
import * as PriceSpans from "#server/PriceSpans";
import * as Registration from "#server/Registration";
import { Releases } from "#server/Releases";
import { Leaks } from "#server/security/Leaks";
import { OpenId } from "#server/security/OpenId";
import { Passwords } from "#server/security/Passwords";
import * as PaymentTokens from "#server/security/PaymentTokens";
import { Reach } from "#server/security/Reach";
import { Vault } from "#server/security/Vault";
import * as Sessions from "#server/Sessions";
import { keep as keepVersion } from "#server/Settings";
import { Site } from "#server/Site";
import * as SiteClosings from "#server/SiteClosings";
import * as Staff from "#server/Staff";
import * as Ssh from "#server/stores/Ssh";
import { Storage } from "#server/stores/Storage";
import { Tallies } from "#server/Tallies";
import * as TaxIds from "#server/TaxIds";
import * as TaxRules from "#server/TaxRules";
import * as TaxServices from "#server/TaxServices";
import * as UsagePricing from "#server/UsagePrices";
import * as Users from "#server/Users";
import * as Worker from "#server/Worker";

import * as Certificates from "./certificates.ts";
import * as TestDatabase from "./database.ts";
import { simulate } from "./http.ts";
import { placedRegistrant } from "./places.ts";
import * as S3 from "./s3.ts";

export const usd = CurrencyCode.make("USD");

/** When a link or a code in a mail ends, for those that nobody follows. */
export const soon = DateTime.makeUnsafe("2025-01-15T18:00:00Z");
/** The settings of payment by bank transfer. */
export const bankAccount = {
  holder: "Example Hosting",
  account: "DE02 1203 0000 0000 2020 51",
  bank: "",
  bic: "",
  instructions: { en: "One transfer for each invoice." },
};

export const dollars = (cents: number): Money => ({
  amount: Amount.Amount.make(cents),
  currency: { code: usd, decimals: 2 },
});

export interface PanelAccount {
  readonly domain: string | null;
  readonly package: string;
  readonly quantity: number;
  /** What was chosen, and what add-ons set. */
  readonly options: Panel.Account["options"];
  readonly password: string;
  readonly sshKey?: string | null;
  readonly language?: Language;
  /** What was filled into the custom fields of the service. */
  readonly fields?: Readonly<Record<string, string>>;
  readonly isSuspended: boolean;
  /** What only accounts have that wsctl did not make. */
  readonly email?: Email;
  readonly since?: CalendarDate;
  readonly reseller?: string;
  readonly links: ReadonlyArray<Panel.Link>;
  /** What a panel of machines says of its use, or why it says nothing. */
  readonly usage?: Usage | ModuleError;
  /** The same of what it does at the moment. */
  readonly machine?: MachineState | ModuleError;
}

interface Waiting {
  readonly id: string | undefined;
  /** How long it waits before it is done. */
  readonly delay: Duration.Duration | undefined;
  readonly occasion: OccasionId | null;
  readonly job: Job;
}

interface Told {
  readonly url: string;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: string;
}

interface MailboxContent {
  readonly validity: bigint;
  readonly mails: ReadonlyArray<{ readonly uid: number; readonly bytes: Uint8Array }>;
  /** Whether nothing can be deleted there. */
  readonly keeps: boolean;
  /** The mails that the server neither gives out nor deletes. */
  readonly held?: ReadonlyArray<number>;
  /** Whether it hangs up when it is asked for one of them. */
  readonly hangsUp?: boolean;
}

/** What is outside of wsctl, as a test sees and changes it. */
/** What a server shows whose certificate an authority has issued. */
export const validCertificate: ShownCertificate = {
  issuer: "Let’s Encrypt",
  validFrom: DateTime.makeUnsafe("2025-01-01T00:00:00Z"),
  validUntil: DateTime.makeUnsafe("2025-04-01T00:00:00Z"),
  fingerprint: Fingerprint.make(Array.join(Array.replicate("0C", 32), ":")),
  problem: null,
};

/** What a service says of an order that nobody has to look at. */
export const harmless: Assessor.Assessment = { score: 1.5, reasons: [], reference: "r-1", isSuspicious: false };

interface SiteThings {
  readonly wordpress: ReadonlyArray<WordPressSite>;
  readonly databases: ReadonlyArray<SiteDatabase>;
  readonly ftp: ReadonlyArray<FtpAccount>;
  readonly php: string;
  readonly tasks: ReadonlyArray<SiteTask>;
}

export class Outside extends Context.Service<
  Outside,
  {
    readonly accounts: Ref.Ref<HashMap.HashMap<string, PanelAccount>>;
    /** The mail of those accounts in which something of it was changed. */
    readonly siteMails: Ref.Ref<HashMap.HashMap<string, SiteMail>>;
    /** Where the addresses of the website of every account there lead on to. */
    readonly redirects: Ref.Ref<ReadonlyArray<SiteRedirect>>;
    /** The SSH keys of every account there, or nothing where the plan has no SSH. */
    readonly sshKeys: Ref.Ref<ReadonlyArray<Panel.AccountKey> | null>;
    /** What the websites there are made of. */
    readonly tools: Ref.Ref<SiteThings>;
    /** The backups of every account there, how many are kept, and what has become of the one that was gone back to. */
    readonly backups: Ref.Ref<{
      readonly backups: ReadonlyArray<SiteBackup>;
      readonly most: number | null;
      readonly restored: Panel.RestoreState;
    }>;
    /**
     * The servers of the panel between which accounts go: what the one lacks that is to get one, how far it is, and how the
     * one that is left has the account.
     */
    readonly relocation: Ref.Ref<{
      readonly checks: Array.NonEmptyReadonlyArray<ArrivalCheck>;
      /** The host name of the server that does not answer, while the other one does. */
      readonly silent: string | null;
      readonly fetched: Panel.Fetched;
      /** How each has it, by the name of the server. */
      readonly presence: Readonly<Record<string, Panel.Presence["state"]>>;
    }>;
    /** The packages of the server. */
    readonly packages: Ref.Ref<ReadonlyArray<PanelPackage>>;
    readonly domains: Ref.Ref<HashMap.HashMap<HostName, RegisteredDomain>>;
    /** What the registrar asks for each extension. */
    readonly costs: Ref.Ref<ReadonlyArray<ExtensionCosts>>;
    /** What the operator has left there. */
    readonly balance: Ref.Ref<Cost>;
    /** What a service says of every order about which it is asked. */
    readonly verdict: Ref.Ref<Assessor.Assessment>;
    /** The buyers whom the program for accounting knows, by the IDs that it gives them, and what it has in its books. */
    readonly buyers: Ref.Ref<HashMap.HashMap<string, Buyer>>;
    readonly bills: Ref.Ref<ReadonlyArray<{ readonly bill: Bill; readonly buyer: string }>>;
    /** What a program for accounting was told of payments, with by what it knows the bill of each. */
    readonly paid: Ref.Ref<ReadonlyArray<{ readonly payment: BilledPayment; readonly bill: string }>>;
    /** The sales tax of an address, by its postcode and the code of what is sold, or by the postcode alone. */
    readonly salesTaxes: Ref.Ref<Readonly<Record<string, number>>>;
    /** What the service for sales taxes was told, with the reference of what a credit note gives something back of. */
    readonly sales: Ref.Ref<ReadonlyArray<{ readonly sale: Sale; readonly of: string | null }>>;
    /** The tax numbers that the authority knows. */
    readonly taxIds: Ref.Ref<HashSet.HashSet<string>>;
    /** The tax rates that are published. */
    readonly rates: Ref.Ref<HashMap.HashMap<CountryCode, Rate.Rate>>;
    /** What one euro is worth in the currencies that the central bank publishes. */
    readonly exchangeRates: Ref.Ref<HashMap.HashMap<CurrencyCode, number>>;
    /** What one dollar is worth in the currencies that a service knows which the operator can set up. */
    readonly otherRates: Ref.Ref<HashMap.HashMap<CurrencyCode, number>>;
    /** What every other system answers as long as it is set. */
    readonly trouble: Ref.Ref<ModuleError | undefined>;
    /** The calls that cost money or change something, in their order. */
    readonly calls: Ref.Ref<ReadonlyArray<string>>;
    /** Where the provider of a machine lets somebody to its screen. */
    readonly console: Ref.Ref<URL>;
    /** The questions that change nothing, by which wsctl finds out whether a connection works or a name is free. */
    readonly questions: Ref.Ref<ReadonlyArray<string>>;
    readonly waiting: Ref.Ref<ReadonlyArray<Waiting>>;
    /** When it is the turn of some jobs that are tried again, by the names that the queue has for them. */
    readonly due: Ref.Ref<ReadonlyArray<{ readonly id: string; readonly at: DateTime.Utc }>>;
    /** The jobs that were to be done before their next try. */
    readonly hurried: Ref.Ref<ReadonlyArray<string>>;
    /** Why jobs did not succeed, as the log has it. A test sees nothing else of one that would be tried again later. */
    readonly mishaps: Ref.Ref<ReadonlyArray<string>>;
    readonly mails: Ref.Ref<ReadonlyArray<Message>>;
    /** What programs and chats were told. */
    readonly told: Ref.Ref<ReadonlyArray<Told>>;
    /** What the mail server took. */
    readonly letters: Ref.Ref<ReadonlyArray<Letter>>;
    /** The ways on which they went there, and those that were tried. Without one it is that of the environment. */
    readonly routes: Ref.Ref<ReadonlyArray<Route | null>>;
    /** What the mail server answers to letters for some addresses. */
    readonly returned: Ref.Ref<HashMap.HashMap<string, ModuleError>>;
    /** Websites other than those on the server of the world. */
    readonly websites: Ref.Ref<Websites>;
    readonly mailbox: Ref.Ref<MailboxContent>;
    /** How far one comes with any server before one signs in there. */
    readonly knocked: Ref.Ref<Knocked>;
    /** What the access point to Peppol was given, and what it says has become of each. */
    readonly peppol: Ref.Ref<ReadonlyArray<Handed>>;
    /** What suppliers have sent there, by its name. */
    readonly suppliers: Ref.Ref<HashMap.HashMap<string, Received>>;
    /** The certificates that were bought, by what their supplier calls each order. */
    readonly certificates: Ref.Ref<HashMap.HashMap<string, Certificates.Bought>>;
    /** Whether that supplier does what it is asked, while its answers are lost. */
    readonly isUnheard: Ref.Ref<boolean>;
    /** What the websites at the panel show that were given a certificate. */
    readonly installed: Ref.Ref<HashMap.HashMap<string, Panel.WebsiteCertificate>>;
  }
>()("wsctl/test/Outside") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      accounts: Ref.make(HashMap.empty<string, PanelAccount>()),
      siteMails: Ref.make(HashMap.empty<string, SiteMail>()),
      redirects: Ref.make<ReadonlyArray<SiteRedirect>>([]),
      sshKeys: Ref.make<ReadonlyArray<Panel.AccountKey> | null>([]),
      tools: Ref.make<SiteThings>({ wordpress: [], databases: [], ftp: [], php: "8.3", tasks: [] }),
      backups: Ref.make<{
        readonly backups: ReadonlyArray<SiteBackup>;
        readonly most: number | null;
        readonly restored: Panel.RestoreState;
      }>({ backups: [], most: null, restored: "running" }),
      relocation: Ref.make<{
        readonly checks: Array.NonEmptyReadonlyArray<ArrivalCheck>;
        /** The host name of the server that does not answer, while the other one does. */
        readonly silent: string | null;
        readonly fetched: Panel.Fetched;
        readonly presence: Readonly<Record<string, Panel.Presence["state"]>>;
      }>({
        checks: [{ _tag: "Key", name: "wsctl", isMet: true }],
        fetched: { _tag: "Running" },
        presence: {},
        silent: null,
      }),
      packages: Ref.make<ReadonlyArray<PanelPackage>>([]),
      domains: Ref.make(HashMap.empty<HostName, RegisteredDomain>()),
      costs: Ref.make<ReadonlyArray<ExtensionCosts>>(priceList),
      balance: Ref.make(cost("100.00")),
      verdict: Ref.make<Assessor.Assessment>(harmless),
      buyers: Ref.make(HashMap.empty<string, Buyer>()),
      bills: Ref.make<ReadonlyArray<{ readonly bill: Bill; readonly buyer: string }>>([]),
      paid: Ref.make<ReadonlyArray<{ readonly payment: BilledPayment; readonly bill: string }>>([]),
      salesTaxes: Ref.make<Readonly<Record<string, number>>>({}),
      sales: Ref.make<ReadonlyArray<{ readonly sale: Sale; readonly of: string | null }>>([]),
      taxIds: Ref.make(HashSet.empty<string>()),
      rates: Ref.make(HashMap.empty<CountryCode, Rate.Rate>()),
      exchangeRates: Ref.make(HashMap.make([CurrencyCode.make("EUR"), 1])),
      otherRates: Ref.make(HashMap.make([usd, 1])),
      trouble: Ref.make<ModuleError | undefined>(undefined),
      calls: Ref.make<ReadonlyArray<string>>([]),
      console: Ref.make(new URL("wss://console.hetzner.cloud/?token=one")),
      questions: Ref.make<ReadonlyArray<string>>([]),
      knocked: Ref.make<Knocked>({ address: "192.0.2.2", took: 12, certificate: validCertificate, trouble: null }),
      waiting: Ref.make<ReadonlyArray<Waiting>>([]),
      due: Ref.make<ReadonlyArray<{ readonly id: string; readonly at: DateTime.Utc }>>([]),
      hurried: Ref.make<ReadonlyArray<string>>([]),
      mishaps: Ref.make<ReadonlyArray<string>>([]),
      mails: Ref.make<ReadonlyArray<Message>>([]),
      told: Ref.make<ReadonlyArray<Told>>([]),
      letters: Ref.make<ReadonlyArray<Letter>>([]),
      routes: Ref.make<ReadonlyArray<Route | null>>([]),
      returned: Ref.make(HashMap.empty<string, ModuleError>()),
      websites: Ref.make<Websites>({}),
      mailbox: Ref.make<MailboxContent>({ validity: 1n, mails: [], keeps: false }),
      peppol: Ref.make<ReadonlyArray<Handed>>([]),
      suppliers: Ref.make(HashMap.empty<string, Received>()),
      certificates: Ref.make(HashMap.empty<string, Certificates.Bought>()),
      isUnheard: Ref.make(false),
      installed: Ref.make(HashMap.empty<string, Panel.WebsiteCertificate>()),
    }),
  );
}

/** A document at the access point. It is on its way once it is sent, until a test says what became of it. */
export interface Handed {
  readonly reference: string;
  readonly ubl: string;
  readonly route: AccessPoint.Route | null;
  readonly progress: AccessPoint.Progress;
}

type Outer = Outside["Service"];

/** What is asked of another system, which no transaction may do. Fails if there is trouble. */
const answering = ({ trouble }: Outer) =>
  Effect.andThen(
    leaving,
    Effect.flatMap(Ref.get(trouble), (error) => (error === undefined ? Effect.void : Effect.fail(error))),
  );

/** Notes a call, which fails if there is trouble. */
const called = (outside: Outer, call: string) =>
  Effect.andThen(answering(outside), Ref.update(outside.calls, Array.append(call)));

/** The same for a question that changes nothing. */
const asked = (outside: Outer, question: string) =>
  Effect.andThen(answering(outside), Ref.update(outside.questions, Array.append(question)));

/** A service whose widget gives good tokens, and others. */
const captcha = (outside: Outer, name: string): CaptchaService => ({
  siteKey: "site",
  trial: asked(outside, `trial ${name}`),
  verify: ({ ip, token }) => Effect.as(called(outside, `verify ${name} ${token} ${ip}`), token === "good"),
});

/** A service that knows the codes of keys: `first good` is one of the key `first`. */
const codesOfKeys = (outside: Outer): ByCode => ({
  shape: "code",
  audience: "everyone",
  trial: asked(outside, "trial yubikey"),
  whose: ({ code }) =>
    Effect.as(
      called(outside, `code ${Redacted.value(code)}`),
      Option.getOrNull(Option.map(String.match(/^(\w+) good$/)(Redacted.value(code)), ([, key]) => key ?? null)),
    ),
});

/** A service with pages of its own, for the staff alone. Whoever comes back with a good code was there. */
const approvals = (outside: Outer): ByVisit => ({
  shape: "visit",
  audience: "staff",
  trial: asked(outside, "trial duo"),
  depart: ({ back, holder, state }) => {
    const url = new URL("https://duo.example/approve");
    url.search = `${new URLSearchParams({ state, back: back.href })}`;
    return Effect.as(called(outside, `depart ${holder}`), { url, kept: Redacted.make(`kept for ${holder}`) });
  },
  arrive: ({ answer, holder, kept }) =>
    Effect.as(
      called(outside, `arrive ${holder}`),
      answer["code"] === "good" && Redacted.value(kept) === `kept for ${holder}`,
    ),
});

const putAccount = ({ accounts }: Outer, username: string, account: PanelAccount) =>
  Ref.update(accounts, HashMap.set(username, account));

const changeAccount = Effect.fnUntraced(function* (
  outside: Outer,
  call: string,
  account: Pick<Panel.Account, "domain" | "username">,
  values: Partial<PanelAccount>,
) {
  yield* called(outside, `${call} ${account.domain}`);
  const before = HashMap.get(yield* Ref.get(outside.accounts), account.username);
  if (Option.isNone(before)) return yield* refused("There is no such account.");
  return yield* putAccount(outside, account.username, { ...before.value, ...values });
});

/** What a panel makes of an account for a plan. */
const limitsOf = ({ options, quantity }: Panel.Account, plan: string) => ({
  package: options["package"] ?? plan,
  quantity,
  options,
});

/** The mail of an account there. Each starts with one mailbox. */
const mailAt = (outside: Outer, { domain, username }: Panel.Held) =>
  Effect.map(Effect.andThen(answering(outside), Ref.get(outside.siteMails)), (all) =>
    Option.getOrElse(HashMap.get(all, username), (): SiteMail => ({
      mailboxes: [{ address: `info@${domain}`, usedMegabytes: 12.5, quotaMegabytes: 500, suspended: false }],
      forwards: [],
      unmatched: { _tag: "Refused" },
      fates: ["Refused", "Kept"],
    })),
  );

const changeMail = (outside: Outer, call: string, account: Panel.Held, how: (mail: SiteMail) => SiteMail) =>
  Effect.gen(function* () {
    const mail = yield* mailAt(outside, account);
    yield* called(outside, call);
    yield* Ref.update(outside.siteMails, HashMap.set(account.username, how(mail)));
  });

/** What a panel tells of the tools of a website, and what it was told to do with them. */
const toolsAt = (outside: Outside["Service"]): Panel.PanelTools => {
  const told = (call: string, change: (all: SiteThings) => SiteThings) =>
    Effect.andThen(called(outside, call), Ref.update(outside.tools, change));
  const all = <A>(read: (things: SiteThings) => A) =>
    Effect.andThen(asked(outside, "tools"), Effect.map(Ref.get(outside.tools), read));
  return {
    wordpress: {
      all: () => all(({ wordpress }) => wordpress),
      install: ({ domain }, { folder }) =>
        told(`wordpress ${domain}/${folder}`, (things) => ({
          ...things,
          wordpress: [
            ...things.wordpress,
            {
              id: folder || "first",
              url: new URL(`https://${domain}/${folder}`),
              title: domain,
              version: "6.8",
              newest: "6.9",
            },
          ],
        })),
      signIn: (_, id) => Effect.succeed(new URL(`https://panel.example.net/wordpress/${id}?once`)),
      update: (_, id) =>
        told(`wordpress ${id} updated`, (things) => ({
          ...things,
          wordpress: Array.map(things.wordpress, (one) => (one.id === id ? { ...one, version: "6.9" } : one)),
        })),
    },
    databases: {
      all: () => all(({ databases }) => ({ databases, naming: { before: "kim_", after: "" }, host: "localhost" })),
      add: (_, { name }) =>
        told(`database kim_${name}`, (things) => ({
          ...things,
          databases: [...things.databases, { name: `kim_${name}`, users: [`kim_${name}`], usedMegabytes: 0 }],
        })),
      remove: (_, name, users) =>
        told(`database ${name} removed with ${Array.join(users, ", ")}`, (things) => ({
          ...things,
          databases: Array.filter(things.databases, (one) => one.name !== name),
        })),
      setPassword: (_, user) => called(outside, `password of ${user}`),
    },
    ftp: {
      all: () => all(({ ftp }) => ({ accounts: ftp, naming: { before: "", after: "@example.com" } })),
      add: (_, { folder, name }) =>
        told(`ftp ${name} in /${folder}`, (things) => ({
          ...things,
          ftp: [...things.ftp, { username: `${name}@example.com`, folder: `/${folder}` }],
        })),
      remove: (_, username) =>
        told(`ftp ${username} removed`, (things) => ({
          ...things,
          ftp: Array.filter(things.ftp, (one) => one.username !== username),
        })),
      setPassword: (_, username) => called(outside, `password of ${username}`),
    },
    php: {
      read: () =>
        all(({ php }) => ({
          current: php,
          versions: [
            { id: "8.3", name: "PHP 8.3" },
            { id: "8.4", name: "PHP 8.4" },
          ],
        })),
      choose: (_, php) => told(`php ${php}`, (things) => ({ ...things, php })),
    },
    schedule: {
      all: () => all(({ tasks }) => tasks),
      add: (_, { command, schedule }) =>
        told(`task ${schedule}`, (things) => ({
          ...things,
          tasks: [...things.tasks, { id: `${things.tasks.length + 1}`, schedule, command: Redacted.value(command) }],
        })),
      remove: (_, id) =>
        told(`task ${id} removed`, (things) => ({
          ...things,
          tasks: Array.filter(things.tasks, (one) => one.id !== id),
        })),
    },
  };
};

/** What an account of the panel goes back to. It makes backups and brings them back only when a test says so. */
const backupsAt = (outside: Outer): Panel.PanelBackups => ({
  all: () => Effect.andThen(asked(outside, "backups"), Ref.get(outside.backups)),
  schedule: () => Effect.as(asked(outside, "schedule"), [{ _tag: "Daily", weekdays: [1, 3, 5], kept: 5 }]),
  download: ({ domain }, id) =>
    Effect.as(called(outside, `download ${domain} ${id}`), {
      name: `../${id} of ${domain}.tar.gz`,
      content: Stream.make(new TextEncoder().encode(`${id} of ${domain}`)),
    }),
  pack: ({ domain }, content) =>
    Effect.as(called(outside, `pack ${domain} ${content}`), {
      name: `${content}.tar.gz`,
      content: Stream.make(new TextEncoder().encode(`${content} of ${domain}`)),
    }),
  make: ({ domain }) => called(outside, `backup ${domain}`),
  snapshots: {
    outlast: true,
    make: ({ domain }) => called(outside, `snapshot ${domain}`),
    remove: (_, id) =>
      Effect.andThen(
        called(outside, `forget ${id}`),
        Ref.update(outside.backups, (all) => ({ ...all, backups: Array.filter(all.backups, (one) => one.id !== id) })),
      ),
  },
  restoring: {
    always: ["databases"],
    passwords: ["mail"],
    restore: ({ domain }, id, parts) => called(outside, `restore ${domain} ${id} ${Array.join(parts, ",")}`),
    restored: () =>
      Effect.map(Effect.andThen(asked(outside, "restored"), Ref.get(outside.backups)), Struct.get("restored")),
  },
});

/** A panel that keeps its accounts outside, with the plan of the product unless an option chooses another. */
const played = (outside: Outer, plan: string): Panel.Panel => ({
  create: (account) =>
    Effect.gen(function* () {
      yield* called(outside, `create ${account.domain}`);
      yield* putAccount(outside, account.username, {
        domain: account.domain,
        ...limitsOf(account, plan),
        password: Redacted.value(account.password),
        sshKey: account.sshKey,
        language: account.owner.language,
        fields: Record.map(account.fields, Redacted.value),
        isSuspended: false,
        links: [],
      });
      return { username: account.username, data: { home: `/home/${account.username}` } };
    }),
  earlier: ({ domain, username }) =>
    Effect.map(Ref.get(outside.accounts), (accounts) =>
      HashMap.get(accounts, username).pipe(
        Option.filter((found) => found.domain === domain),
        Option.as({ username, data: { home: `/home/${username}` } }),
      ),
    ),
  suspend: (account) => changeAccount(outside, "suspend", account, { isSuspended: true }),
  unsuspend: (account) => changeAccount(outside, "unsuspend", account, { isSuspended: false }),
  terminate: (account) =>
    Effect.andThen(
      called(outside, `terminate ${account.domain}`),
      Ref.update(outside.accounts, HashMap.remove(account.username)),
    ),
  change: (account) => changeAccount(outside, "change", account, limitsOf(account, plan)),
  setPassword: (account) => changeAccount(outside, "password", account, { password: Redacted.value(account.password) }),
  backups: backupsAt(outside),
  certificates: {
    install: ({ domain }, certificate) =>
      Effect.andThen(
        called(outside, `certificate ${domain}`),
        Ref.update(outside.installed, HashMap.set<string, Panel.WebsiteCertificate>(domain, certificate)),
      ),
    release: ({ domain }) => called(outside, `release ${domain}`),
  },
  space: () =>
    Effect.as(asked(outside, "space"), {
      files: 900,
      databases: 60,
      mail: 40,
      eachDatabase: [
        { name: "blog", megabytes: 10 },
        { name: "shop", megabytes: 50 },
      ],
      folders: null,
    }),
  keys: {
    all: () => Effect.andThen(asked(outside, "keys"), Ref.get(outside.sshKeys)),
    add: ({ domain }, { key, name }) =>
      Effect.andThen(
        called(outside, `key ${name} of ${domain}`),
        Ref.update(outside.sshKeys, (all) => [...(all ?? []), { id: name, name, addedAt: null, said: { key } }]),
      ),
    remove: ({ domain }, id) =>
      Effect.andThen(
        called(outside, `key ${id} of ${domain} removed`),
        Ref.update(outside.sshKeys, (all) => Array.filter(all ?? [], (key) => key.id !== id)),
      ),
  },
  tools: toolsAt(outside),
  redirects: {
    all: () => Effect.andThen(asked(outside, "redirects"), Ref.get(outside.redirects)),
    canBeAlone: true,
    add: ({ domain }, redirect) =>
      // This panel says itself what it does not take, as every one does.
      redirect.url.hostname === "refused.example"
        ? refused("This address is not allowed.")
        : Effect.andThen(
            called(outside, `redirect ${domain}${redirect.path}`),
            Ref.update(outside.redirects, Array.append(redirect)),
          ),
    remove: ({ domain }, redirect) =>
      Effect.andThen(
        called(outside, `redirect ${domain}${redirect.path} removed`),
        Ref.update(outside.redirects, (all) => Array.filter(all, (one) => !Equal.equals(one, redirect))),
      ),
  },
  zone: {
    takes: ({ _tag }) => _tag !== "CAA",
    add: ({ domain }, records) =>
      called(outside, `records ${domain}: ${Array.join(Array.map(records, shortly), ", ")}`),
  },
  mail: {
    mailboxes: (account) => Effect.map(mailAt(outside, account), ({ mailboxes }) => mailboxes),
    forwards: (account) => Effect.map(mailAt(outside, account), ({ forwards }) => forwards),
    unmatched: (account) => Effect.map(mailAt(outside, account), ({ unmatched }) => unmatched),
    fates: ["Refused", "Kept"],
    addMailbox: (account, { name, quotaMegabytes }) => {
      const address = `${name}@${account.domain}`;
      return changeMail(outside, `mailbox ${address}`, account, (mail) => ({
        ...mail,
        mailboxes: [...mail.mailboxes, { address, usedMegabytes: 0, quotaMegabytes, suspended: false }],
      }));
    },
    editMailbox: (account, address, { password, quotaMegabytes }) =>
      changeMail(outside, `mailbox ${address}${password === null ? "" : " password"}`, account, (mail) => ({
        ...mail,
        mailboxes: Array.map(mail.mailboxes, (one) => (one.address === address ? { ...one, quotaMegabytes } : one)),
      })),
    removeMailbox: (account, address) =>
      changeMail(outside, `mailbox ${address} removed`, account, (mail) => ({
        ...mail,
        mailboxes: Array.filter(mail.mailboxes, (one) => one.address !== address),
      })),
    changeForwards: (account, { added, removed }) =>
      changeMail(outside, `forwards ${account.domain}`, account, (mail) => ({
        ...mail,
        forwards: [
          ...Array.filter(mail.forwards, (one) => !Array.some(removed, (gone) => Equal.equals(one, gone))),
          ...added,
        ],
      })),
    setUnmatched: (account, unmatched) =>
      changeMail(outside, `unmatched ${account.domain}`, account, (mail) => ({ ...mail, unmatched })),
  },
});

/** What a product says of its accounts under a name of its settings. */
const settingIn = (settings: Schema.Json, name: string): string => {
  const said = Predicate.hasProperty(settings, name) ? settings[name] : "";
  return Predicate.isString(said) ? said : "";
};

const actingAt = (outside: Outer) => {
  const acting = (action: MachineAction) => (account: Panel.Account) => changeAccount(outside, action, account, {});
  return {
    start: acting("start"),
    shutdown: acting("shutdown"),
    reboot: acting("reboot"),
    // It is made anew with what it has now, and forgets the rest.
    reinstall: (account: Panel.Account) =>
      changeAccount(outside, "reinstall", account, { options: account.options, sshKey: account.sshKey }),
  };
};

/** What the panel of a machine says of it, or else the usual. */
const telling =
  <A>(outside: Outer, saidBy: (account: PanelAccount) => A | ModuleError | undefined, usual: A) =>
  ({ username }: Panel.Held): Effect.Effect<A, ModuleError> =>
    Effect.gen(function* () {
      yield* answering(outside);
      const account = HashMap.get(yield* Ref.get(outside.accounts), username);
      const said = Option.getOrUndefined(Option.map(account, saidBy));
      return Schema.is(ModuleError)(said) ? yield* said : (said ?? usual);
    });

/** A machine that runs and has little to do. */
export const idle: MachineState = {
  isRunning: true,
  cores: 2,
  load: 0.034,
  memoryMegabytes: 410,
  memoryLimit: 2048,
  diskMegabytes: 1536,
  diskLimit: 20_480,
  addresses: [
    { address: "203.0.113.24", reverse: null },
    { address: "2001:db8::24", reverse: null },
  ],
  connections: null,
};

/** Virtual machines, which can also be started, shut down, restarted and reinstalled. */
const machines = (outside: Outer): Panel.PanelDriver => ({
  test: () => called(outside, "test"),
  open: (_, settings) => {
    const { create, ...others } = played(outside, settingIn(settings, "guest"));
    return Effect.succeed({
      ...others,
      // An address in the network of the operator, which is nothing for customers.
      create: (account) => Effect.map(create(account), (created) => ({ ...created, ip: "10.0.0.5" })),
      usage: telling<Usage>(outside, ({ usage }) => usage, {
        disk: { used: 1536.4, limit: 20_480 },
      }),
      machine: (account) =>
        Effect.andThen(
          asked(outside, `machine ${account.domain}`),
          telling(outside, ({ machine }) => machine, idle)(account),
        ),
      letThrough: (account, connections) =>
        changeAccount(outside, "let through", account, { machine: { ...idle, connections } }),
      act: actingAt(outside),
    });
  },
});

/** What a panel tells of a machine of which nothing was measured. */
export const unmeasured = { load: null, memoryMegabytes: null, received: null, sent: null, read: null, written: null };

/** Machines in a cloud that chooses their passwords itself. */
const cloud = (outside: Outer): Panel.PanelDriver => ({
  test: () => called(outside, "test"),
  open: (_, settings) => {
    const { create, ...others } = Struct.omit(played(outside, settingIn(settings, "serverType")), [
      "setPassword",
      "mail",
    ]);
    return Effect.succeed({
      ...others,
      create: (account) => Effect.map(create(account), (created) => ({ ...created, ip: "203.0.113.24" })),
      newPassword: (account) =>
        Effect.as(
          changeAccount(outside, "new password", account, { password: chosenElsewhere }),
          Redacted.make(chosenElsewhere),
        ),
      act: actingAt(outside),
      machine: telling(outside, ({ machine }) => machine, idle),
      course: (_account, span) =>
        Effect.map(DateTime.now, (now) => [
          { ...unmeasured, at: now, load: 0.5, received: span === "hour" ? 2000 : 8000 },
          { ...unmeasured, at: now, load: 0.25 },
        ]),
      nameAddress: ({ domain }, address, name) => called(outside, `name ${domain} ${address} ${name}`),
      console: ({ domain }) =>
        Effect.andThen(
          called(outside, `console ${domain}`),
          Effect.map(Ref.get(outside.console), (url) => ({ url, password: Redacted.make("only-once") })),
        ),
    });
  },
});

/** The password that the cloud chooses. */
export const chosenElsewhere = "Chosen-By-The-Cloud-7";

/** What a server does to get an account from another one. The calls say at which server each was made. */
const relocationAt = (outside: Outer, { hostname }: Panel.Server): Panel.PanelRelocation => {
  const here = Effect.andThen(
    answering(outside),
    Effect.filterOrFail(
      Ref.get(outside.relocation),
      ({ silent }) => silent !== hostname,
      () => unreachable,
    ),
  );
  return {
    arrival: (account, megabytes) =>
      Effect.andThen(
        asked(outside, `arrival ${account.username} ${megabytes} at ${hostname}`),
        Effect.map(Ref.get(outside.relocation), Struct.get("checks")),
      ),
    prepare: (account, from) =>
      Effect.as(
        called(outside, `prepare ${account.username} from ${from.hostname}:${from.sshPort} at ${hostname}`),
        "work-1",
      ),
    fetch: (work) => called(outside, `fetch ${work} at ${hostname}`),
    stop: (work) => called(outside, `stop ${work} at ${hostname}`),
    fetched: () => Effect.map(here, Struct.get("fetched")),
    presence: () => Effect.map(here, ({ presence }) => ({ state: presence[hostname] ?? "none", ip: "" })),
    leave: ({ domain, username }) => called(outside, `leave ${username} ${domain} at ${hostname}`),
  };
};

const panel = (outside: Outer): Panel.PanelDriver => ({
  test: () => called(outside, "test"),
  signIn: ({ username }) => Effect.as(called(outside, `sign in ${username}`), new URL("https://whm.example/session")),
  accounts: () =>
    Effect.andThen(
      answering(outside),
      Effect.map(Ref.get(outside.accounts), (all) =>
        Array.map(Array.fromIterable(all), ([username, account]): Panel.Listed => ({
          id: username,
          username,
          domain: Option.getOrNull(Schema.decodeUnknownOption(HostName)(account.domain)),
          name: "",
          company: "",
          email: account.email ?? null,
          plan: account.package,
          ip: "",
          suspended: account.isSuspended,
          since: account.since ?? null,
          reseller: account.reseller ?? null,
          data: {},
        })),
      ),
    ),
  nameservers: () =>
    Effect.as(asked(outside, "nameservers"), [HostName.make("ns1.example.net"), HostName.make("ns2.example.net")]),
  packages: () => Effect.andThen(asked(outside, "packages"), Ref.get(outside.packages)),
  open: (server, settings) =>
    Effect.succeed({
      ...played(outside, settingIn(settings, "package")),
      relocation: relocationAt(outside, server),
      login: ({ username }, to, address) =>
        Effect.as(called(outside, `login ${username} ${to} ${address}`), new URL(`https://panel.example/${username}`)),
      links: (account, links) => changeAccount(outside, "links", account, { links }),
    }),
});

const registry = (outside: Outer) => ({
  get: (name: HostName) => Effect.map(Ref.get(outside.domains), HashMap.get(name)),
  held: Effect.map(Ref.get(outside.domains), HashMap.keys),
  put: (name: HostName, domain: RegisteredDomain) => Ref.update(outside.domains, HashMap.set(name, domain)),
  heard: (call: string) => (call === "check" ? asked : called)(outside, call),
  journey: null,
  isTaken: () => false,
  costs: Ref.get(outside.costs),
  balance: Ref.get(outside.balance),
});

const paidAt = ({ payableId, amount }: Gateway.Payable, reference: string): Gateway.Event => ({
  _tag: "Paid",
  payableId,
  reference,
  amount,
  fee: null,
  kept: null,
});

/** What the processor calls a charge. The same one, asked for again, is no other. */
const chargeOf = ({ number, turn }: Gateway.Payable) => `charge-${number}${turn === 0 ? "" : `-${turn}`}`;

/** What a processor says in a notification. */
export const Reported = Schema.fromJsonString(
  Schema.Array(
    Schema.Union([
      MoneyMoved,
      Schema.TaggedStruct("Pending", { payableId: PayableId, reference: Schema.String }),
      Schema.TaggedStruct("Failed", { payableId: PayableId, reference: Schema.String, reason: Schema.String }),
      Schema.TaggedStruct("RefundFailed", { payment: Schema.String, reference: Schema.String, reason: Schema.String }),
      Schema.TaggedStruct("Kept", { customerId: CustomerId, kept: Kept }),
      Schema.TaggedStruct("Renewed", { kept: Kept }),
      Schema.TaggedStruct("Lapsed", { token: Schema.RedactedFromValue(Schema.String) }),
    ]),
  ),
);

const gateway = (outside: Outer): Gateway.Gateway => ({
  trial: asked(outside, "trial"),
  checkout: ({ keeps, number }) =>
    Effect.as(called(outside, `checkout ${number}${keeps ? " and keep" : ""}`), {
      _tag: "Redirect",
      url: new URL(`https://pay.example/${number}`),
    }),
  // Someone who comes back without a session has not paid yet.
  returned: (payable, { session }) =>
    Effect.as(called(outside, `return ${payable.number}`), session === undefined ? [] : [paidAt(payable, session)]),
  notified: ({ body, headers }) =>
    headers["signature"] === "right"
      ? Effect.orDie(Schema.decodeEffect(Reported)(body))
      : refused("The signature is wrong."),
  // A bank takes some days for what it is asked, and there is nothing on an empty card.
  charge: (payable, token, started) =>
    Effect.andThen(
      called(outside, `charge ${payable.number} as ${started}`),
      Redacted.value(token) === "empty"
        ? refused("Insufficient funds.")
        : Effect.succeed<ReadonlyArray<Gateway.Event>>([
            Redacted.value(token) === "bank"
              ? { _tag: "Pending", payableId: payable.payableId, reference: chargeOf(payable) }
              : paidAt(payable, chargeOf(payable)),
          ]),
    ),
  refund: (payment, amount, key) =>
    Effect.as(called(outside, `refund ${payment}`), [{ _tag: "Refunded", payment, reference: `back-${key}`, amount }]),
  forget: (token) => called(outside, `forget ${Redacted.value(token)}`),
  keep: ({ customer }) =>
    Effect.as(called(outside, `keep ${customer.name}`), {
      _tag: "Redirect",
      url: new URL(`https://pay.example/keep/${customer.id}`),
      held: `setup of ${customer.name}`,
    }),
  // Someone who comes back without a session has given nothing yet.
  kept: (customer, { session }, held) =>
    Effect.as(
      called(outside, held === null ? `kept ${customer.name}` : `kept ${customer.name} after the ${held}`),
      session === undefined
        ? []
        : [
            {
              _tag: "Kept",
              customerId: customer.id,
              kept: { token: Redacted.make(session), label: "Visa •••• 4242", expires: "2030-01" },
            },
          ],
    ),
  change: (token, { expires }) => called(outside, `change ${Redacted.value(token)} to ${expires}`),
  // What becomes of a dispute is told later.
  answer: (dispute, { productDescription }, submit) =>
    Effect.as(called(outside, `answer ${dispute}${submit ? " for good" : ""}: ${productDescription}`), []),
  accept: (dispute) => Effect.as(called(outside, `accept ${dispute}`), []),
  disputesPage: new URL("https://pay.example/disputes"),
  balance: Effect.as(called(outside, "balance"), {
    balances: [
      {
        available: dollars(900_00),
        inTransit: dollars(120_00),
        held: dollars(-20_00),
        total: dollars(1000_00),
        payout: { _tag: "On", day: CalendarDate.make("2025-01-16") },
      },
    ],
    movements: [
      {
        kind: "inTransit",
        reference: "order-1",
        day: CalendarDate.make("2025-01-14"),
        gross: dollars(123_00),
        fee: dollars(3_00),
        net: dollars(120_00),
      },
    ],
  }),
});

const authority = (outside: Outer): Authority.Authority => ({
  check: ({ text }, asker) =>
    Effect.gen(function* () {
      yield* called(outside, `check ${text}`);
      return HashSet.has(yield* Ref.get(outside.taxIds), text)
        ? {
            isValid: true,
            name: "Ada Ltd",
            address: "RING 1\nAT-1010 WIEN\n",
            reference: asker === null ? "" : asker.text,
          }
        : Authority.notFound;
    }),
});

const inShort = ({ code, months, names }: WantedCertificate) => `${code} ${months} ${Array.join(names, " ")}`;

/** A supplier of certificates, which are proven once a test says so. */
const certificateSupplier = (outside: Outer): CertificateSupplier => {
  const heard = Effect.flatMap(Ref.get(outside.isUnheard), (isUnheard) =>
    isUnheard ? Effect.fail(unreachable) : Effect.void,
  );
  /** Has one issued, unless it is there by the key that wsctl gave it. */
  const buy = Effect.fnUntraced(function* (wanted: WantedCertificate) {
    const all = yield* Ref.get(outside.certificates);
    const before = HashMap.findFirst(all, (bought) => wanted.askedAt !== null && bought.wanted.key === wanted.key);
    if (Option.isSome(before)) return before.value[0];
    const reference = `order-${HashMap.size(all) + 1}`;
    const state = { _tag: "Proving", proofs: Certificates.proofsOf(wanted) } as const;
    yield* Ref.set(outside.certificates, HashMap.set(all, reference, { wanted, state }));
    yield* heard;
    return reference;
  });
  return {
    offers: Effect.as(asked(outside, "offers"), [Certificates.offer]),
    order: (wanted) => Effect.andThen(called(outside, `order ${inShort(wanted)}`), buy(wanted)),
    reissue: (reference, wanted) =>
      Effect.andThen(called(outside, `reissue ${reference} ${inShort(wanted)}`), buy(wanted)),
    renew: (reference, wanted) => Effect.andThen(called(outside, `renew ${reference} ${inShort(wanted)}`), buy(wanted)),
    find: (reference) =>
      Effect.andThen(
        asked(outside, `find ${reference}`),
        Effect.flatMap(Ref.get(outside.certificates), (all) =>
          Option.match(HashMap.get(all, reference), {
            onNone: () => refused("Unknown order."),
            onSome: ({ state }) => Effect.succeed(state),
          }),
        ),
      ),
    check: (reference, proof) => called(outside, `check ${reference} ${proof}`),
    cancel: (reference) => called(outside, `cancel ${reference}`),
  };
};

const accessPoint = (outside: Outer): AccessPoint.AccessPoint => ({
  trial: asked(outside, "trial"),
  upload: (ubl) =>
    Effect.gen(function* () {
      yield* called(outside, "upload");
      const reference = `doc-${(yield* Ref.get(outside.peppol)).length + 1}`;
      yield* Ref.update(
        outside.peppol,
        Array.append({ reference, ubl, route: null, progress: { state: "waiting" } as const }),
      );
      return reference;
    }),
  send: (reference, route) =>
    Effect.andThen(
      called(outside, `send ${reference}`),
      Ref.update(
        outside.peppol,
        Array.map((handed) =>
          handed.reference === reference && (handed.progress.state === "waiting" || handed.progress.state === "failed")
            ? { ...handed, route, progress: { state: "transit" } as const }
            : handed,
        ),
      ),
    ),
  progress: (reference) =>
    Effect.andThen(
      called(outside, `progress ${reference}`),
      Effect.map(Ref.get(outside.peppol), (all) =>
        Option.match(
          Array.findFirst(all, (handed) => handed.reference === reference),
          {
            onNone: () => ({ state: "failed", detail: "Unknown document" }) as const,
            onSome: Struct.get("progress"),
          },
        ),
      ),
    ),
  inbox: {
    arrived: (since) =>
      Effect.andThen(
        called(outside, `arrived ${DateTime.formatIsoDateUtc(since)}`),
        Effect.map(Ref.get(outside.suppliers), (all) =>
          Array.fromIterable(
            HashMap.keys(HashMap.filter(all, ({ arrivedAt }) => DateTime.isGreaterThan(arrivedAt, since))),
          ),
        ),
      ),
    fetched: (reference) =>
      Effect.andThen(
        called(outside, `fetched ${reference}`),
        Effect.flatMap(Ref.get(outside.suppliers), (all) =>
          Option.match(HashMap.get(all, reference), {
            onNone: () => refused("Unknown document"),
            onSome: Effect.succeed,
          }),
        ),
      ),
  },
});

/** Has the access point say what became of a document. */
export const progressAt = (reference: string, progress: AccessPoint.Progress) =>
  Outside.use(({ peppol }) =>
    Ref.update(
      peppol,
      Array.map((handed) => (handed.reference === reference ? { ...handed, progress } : handed)),
    ),
  );

const mailer = (outside: Outer) => {
  const { letters, returned, routes } = outside;
  return Mailer.of({
    usual: { address: "mail.example.com:587", from: Email.make("billing@example.com") },
    file: fileOf,
    check: (route) => called(outside, `check ${(route._tag === "Relay" ? route.relay : route).from}`),
    send: (route, letter) =>
      Effect.gen(function* () {
        yield* leaving;
        yield* Ref.update(routes, Array.append(route));
        const answer = HashMap.get(yield* Ref.get(returned), letter.recipient);
        if (Option.isSome(answer)) return yield* answer.value;
        return yield* Ref.update(letters, Array.append(letter));
      }),
  });
};

/** Gives out no more than two mails at a time, so that a test sees what becomes of the others. */
const mailboxes = (outside: Outer) =>
  Mailboxes.of({
    open: ({ as, hostname }) =>
      Effect.gen(function* () {
        yield* called(outside, `open ${as?.user} at ${hostname}`);
        const { hangsUp = false, held = [], mails, validity } = yield* Ref.get(outside.mailbox);
        const isOpen = yield* Ref.make(true);
        /** Does something with a mail if the server lets that happen. */
        const doing = <A, E>(uid: number, work: Effect.Effect<A, E>) =>
          Effect.gen(function* () {
            if (Array.contains(held, uid) && hangsUp) yield* Ref.set(isOpen, false);
            return yield* Array.contains(held, uid) || !(yield* Ref.get(isOpen)) ? unreachable : work;
          });
        return {
          validity,
          besides: (seen) => {
            const others = Array.filter(mails, ({ uid }) => !Array.contains(seen, uid));
            return Effect.succeed({
              mails: Array.map(Array.take(others, 2), ({ bytes, uid }) => ({ uid, size: bytes.length })),
              isMore: others.length > 2,
              gone: Array.filter(seen, (each) => !Array.some(mails, ({ uid }) => uid === each)),
            });
          },
          isOpen: Ref.get(isOpen),
          read: (wanted, bytes) =>
            Option.match(
              Array.findFirst(mails, ({ uid }) => uid === wanted),
              {
                onNone: () => Effect.succeedNone,
                onSome: (mail) => doing(wanted, Effect.succeedSome(mail.bytes.slice(0, bytes))),
              },
            ),
          remove: (done) =>
            Effect.gen(function* () {
              if ((yield* Ref.get(outside.mailbox)).keeps) return yield* refused("Nothing is deleted here.");
              return yield* doing(
                done,
                Ref.update(outside.mailbox, (content) => ({
                  ...content,
                  mails: Array.filter(content.mails, ({ uid }) => uid !== done),
                })),
              );
            }),
        };
      }),
  });

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const asText = Schema.encodeSync(JobStore.JobText);
// oxlint-disable-next-line effecttsgo/schema-sync -- It was a job before.
const asJob = Schema.decodeSync(JobStore.JobText);
/** The IDs that an object in a text has as its keys. */
// oxlint-disable-next-line effecttsgo/schema-sync -- It was made from such an object.
const asIds = Schema.decodeSync(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Boolean)));

const jobs = ({ due, hurried, waiting }: Outer) =>
  makeJobs({
    offer: (job, options) =>
      Effect.flatMap(Occasion, (occasion) =>
        Ref.update(waiting, (all) =>
          options !== undefined && Array.some(all, ({ id }) => id === options.id)
            ? all
            : // Read back as from the database, so that a job that cannot be is found.
              Array.append(all, { id: options?.id, delay: options?.delay, occasion, job: asJob(asText(job)) }),
        ),
      ),
    withdraw: (id) =>
      Ref.modify(waiting, (all) => [
        Option.map(
          Array.findFirst(all, (one) => one.id === id),
          Struct.get("job"),
        ),
        Array.filter(all, (one) => one.id !== id),
      ]),
    // Whatever waits is done when a test says so, which can also say when that would be.
    due: (ids) => Effect.map(Ref.get(due), (all) => Array.filter(all, ({ id }) => Array.contains(ids, id))),
    hurry: (ids) => Ref.set(hurried, ids),
    backlog: Effect.map(Ref.get(waiting), (all) => ({ jobs: all.length, late: null })),
    drop: (keys) =>
      Ref.update(waiting, (all) =>
        Array.filter(all, ({ job }) => !Array.some(keys, (key) => String.includes(asText(job), `"${key}"`))),
      ),
    redirect: (from, to, beside) => {
      const ids = beside === undefined ? null : Record.keys(asIds(beside));
      const isMeant = (text: string) => ids === null || Array.some(ids, (id) => String.includes(text, `"${id}"`));
      return Ref.update(waiting, (all) =>
        Array.map(all, (one) => {
          const text = asText(one.job);
          return isMeant(text) ? { ...one, job: asJob(String.replaceAll(text, from, to)) } : one;
        }),
      );
    },
    take: () => () => Effect.die("Tests have jobs done with `work`."),
  });

/** A program or a chat that takes what it is told, unless there is trouble. */
const listening = ({ told, trouble }: Outer) =>
  HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const body = request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
      yield* Ref.update(told, Array.append({ url: url.href, headers: request.headers, body }));
      const isWell = (yield* Ref.get(trouble)) === undefined;
      const answer = isWell ? new Response("ok") : new Response("Under repair.", { status: 503 });
      return HttpClientResponse.fromWeb(request, answer);
    }),
  );

/** Other systems do not answer. Tests that need one play it with `simulate`. */
const silent = HttpClient.make((request) =>
  Effect.succeed(HttpClientResponse.fromWeb(request, new Response("", { status: 503 }))),
);

const reaching = Layer.effect(
  Http,
  Effect.gen(function* () {
    const verifying = yield* S3.beside(silent);
    return Http.of({
      verifying,
      identified: () => Effect.succeed(silent),
      pinned: () => silent,
      outward: listening(yield* Outside),
    });
  }),
);

/** Plugins that a test wants besides those that come with wsctl. */
export const Others = Context.Reference<ReadonlyArray<Plugin>>("wsctl/test/Others", { defaultValue: () => [] });

export const candidate = (plugin: Plugin): Loader.Candidate => ({
  source: "npm",
  origin: `wsctl-${plugin.name}`,
  version: "1.0.0",
  directory: null,
  exported: Result.succeed(plugin),
});

/** The plugins that come with wsctl. Most tests do without what they have in files, such as the languages. */
export const Bundled = Context.Reference<ReadonlyArray<Loader.Candidate>>("wsctl/test/Bundled", {
  defaultValue: () => bundled,
});

const installedHere = Effect.zipWith(Bundled, Others, (own, others) => [...own, ...Array.map(others, candidate)]);

/** The template of the database knows the drivers that come with wsctl, and a test may want more. */
const enrolled = Layer.effectDiscard(
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    if ((yield* Others).length > 0) yield* client.withTransaction(Enrolment.run(yield* installedHere));
  }),
);

/** A service that has a rate for each postcode, and writes down everything as it is told. */
const salesTax = (outside: Outer): TaxService => {
  const write = Effect.fnUntraced(function* (sale: Sale, of: string | null) {
    yield* called(outside, `${of === null ? "sold" : "returned"} ${sale.number}`);
    yield* Ref.update(outside.sales, Array.append({ sale, of }));
    return { reference: `tax-${sale.number}`, tax: Amount.sumAll(Array.map(sale.sold, ({ tax }) => tax)) };
  });
  return {
    trial: asked(outside, "trial taxjar"),
    assess: Effect.fnUntraced(function* ({ isIncluded, sold, to }) {
      const asks = Array.map(sold, ({ amount, code }) => `${code ?? "untaxed"} ${amount}`);
      yield* called(outside, `sales tax ${to.postcode}: ${Array.join(asks, ", ")}`);
      const rates = yield* Ref.get(outside.salesTaxes);
      const usual = rates[to.postcode];
      if (usual === undefined) return yield* refused(`Nobody knows ${to.postcode}.`);
      return {
        reference: "",
        taxes: Array.map(sold, ({ amount, code }) => {
          const rate = code === null ? 0 : (rates[`${to.postcode} ${code}`] ?? usual);
          return Amount.Amount.make(Math.round((amount * rate) / (isIncluded ? 100_000 + rate : 100_000)));
        }),
      };
    }),
    sold: (sale) => write(sale, null),
    returned: (note, { reference }) => write(note, reference),
  };
};

const limits = Layer.effectContext(
  TestClock.withLive(Layer.build(RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory)))),
);

/**
 * The plugins that come with wsctl, with Stripe, the VIES, the registrars, the
 * access point and three panels played. The bank transfer is the real one, as
 * it speaks to nobody.
 */
const plugins = Loader.playing(
  installedHere,
  Effect.map(Outside, (outside) => {
    const panels: Readonly<Record<string, Panel.PanelDriver>> = {
      cpanel: panel(outside),
      hetzner: cloud(outside),
      proxmox: machines(outside),
    };
    return {
      gateway: { stripe: gateway(outside) },
      authority: { vies: authority(outside), brreg: authority(outside), uid: authority(outside) },
      panel: ({ driver, name }) => panels[name] ?? driver,
      registrar: registrarsOf(play(registry(outside))),
      accessPoint: { einvoicebe: accessPoint(outside) },
      certificateSupplier: { gogetssl: certificateSupplier(outside) },
      rateSource: {
        "open-exchange-rates": {
          latest: Effect.andThen(
            called(outside, "other rates"),
            Effect.all({
              day: Effect.succeed(CalendarDate.make("2025-01-14")),
              rates: Ref.get(outside.otherRates),
            }),
          ),
        },
      },
      relay: {
        postmark: {
          from: Email.make("letters@example.com"),
          trial: called(outside, "trial postmark"),
          send: () => Effect.void,
        },
      },
      bookkeeper: {
        lexware: {
          trial: asked(outside, "trial lexware"),
          customer: Effect.fnUntraced(function* (buyer, knownAs) {
            yield* called(outside, `customer ${buyer.name}`);
            const id = knownAs ?? `buyer-${HashMap.size(yield* Ref.get(outside.buyers)) + 1}`;
            yield* Ref.update(outside.buyers, HashMap.set(id, buyer));
            return id;
          }),
          enter: Effect.fnUntraced(function* (bill, buyer) {
            yield* called(outside, `enter ${bill.number}`);
            yield* Ref.update(outside.bills, Array.append({ bill, buyer }));
            return { id: `bill-${bill.number}`, address: `https://app.lexware.de/${bill.number}` };
          }),
          pay: Effect.fnUntraced(function* (payment, bill) {
            yield* called(outside, `pay ${payment.document.number}`);
            yield* Ref.update(outside.paid, Array.append({ payment, bill }));
          }),
        },
      },
      taxService: { taxjar: salesTax(outside) },
      assessor: {
        minfraud: {
          trial: asked(outside, "trial minfraud"),
          assess: ({ number }) => Effect.andThen(called(outside, `assess ${number}`), Ref.get(outside.verdict)),
        },
      },
      captcha: { hcaptcha: captcha(outside, "hcaptcha"), turnstile: captcha(outside, "turnstile") },
      secondStep: { yubikey: codesOfKeys(outside), duo: approvals(outside) },
    };
  }),
).pipe(Layer.provideMerge(reaching), Layer.provide(Layer.mergeAll(Mailbox.none, Wires.none, limits)));

const outer = Layer.mergeAll(
  Layer.effect(
    Registries,
    Effect.map(Outside, (outside) => registriesOf(registry(outside))),
  ),
  plugins,
  Layer.unwrap(Effect.map(Outside, ({ websites }) => Internet.layer(Ref.get(websites)))),
  Layer.effect(
    StandardRates,
    Effect.map(Outside, (outside) => ({
      on: (day) => Effect.andThen(called(outside, `rates ${day}`), Ref.get(outside.rates)),
    })),
  ),
  Layer.effect(
    ExchangeRates,
    Effect.map(Outside, (outside) => ({
      latest: Effect.gen(function* () {
        yield* called(outside, "exchange rates");
        const day = CalendarDate.make(DateTime.formatIsoDate(yield* DateTime.now));
        return { day, rates: yield* Ref.get(outside.exchangeRates) };
      }),
    })),
  ),
  Layer.effect(Jobs, Effect.flatMap(Outside, jobs)),
  Layer.effect(Mailer, Effect.map(Outside, mailer)),
  Layer.effect(Mailboxes, Effect.map(Outside, mailboxes)),
  Layer.succeed(Reach, Reach.within([])),
  // Every server takes connections, and none tells about itself.
  Layer.effect(
    Probe,
    Effect.map(Outside, ({ knocked }) => ({
      isAnswering: () => Effect.succeed(true),
      knock: () => Ref.get(knocked),
      vitals: () => Effect.fail(unreachable),
    })),
  ),
  Layer.effect(
    Postman,
    Effect.map(Outside, ({ mails }) => ({ deliver: ({ message }) => Ref.update(mails, Array.append(message)) })),
  ),
);

const configAt = (url: string) =>
  ConfigProvider.layer(
    ConfigProvider.fromEnv({
      env: { WSCTL_SECRET_KEY: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=", WSCTL_URL: url },
    }),
  );
const config = configAt("https://my.example");

/** The same installation below a path of its host, where a link that forgets the path, or has it twice, leads nowhere. */
export const below = "https://my.example/billing";
export const belowPath = Effect.provide(Layer.provide(Site.layer, configAt(below)), { local: true });

/** Checks some of the values of a record. */
export const isWith = (record: object | undefined, values: Readonly<Record<string, unknown>>) =>
  assert.deepInclude<Readonly<Record<string, unknown>>>({ ...record }, values);

/** The same of what is taxed, with all that it is charged in taxes. */
export const isTaxed = (
  document: Pick<Totals, "charges"> | undefined,
  tax: number,
  values: Readonly<Record<string, unknown>> = {},
) => isWith(document && { ...document, tax: taxesOf(document) }, { tax, ...values });

/** What staff do to suspend a service. Unless a test says otherwise, it is billed as usual, and its customer gets a mail. */
export const suspending = (note: string, terms: Partial<StaffSuspension> = {}): PanelWork =>
  PanelWork.cases.Suspend.make({ note, remark: "", resumesOn: null, isBilled: true, isMailed: true, ...terms });

/** Another password for a service, or a new one that nobody has chosen. Its customer gets no mail about it. */
export const password = (chosen: string | null): PasswordChange => ({
  password: chosen === null ? null : Redacted.make(chosen),
  isMailed: false,
});

/** The day on which every test begins. */
export const begin = CalendarDate.make("2025-01-15");

/** Makes it noon of a day. */
export const setDay = (day: string) =>
  TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(`${day}T12:00:00Z`)));

/** Changes rules of the operator. The others are those of a new installation. */
export const setRules = (rules: Partial<typeof Settings.Encoded>) =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* writer
        .insert(tables.settings)
        .values({ key: "settings", value: rules })
        .onConflictDoUpdate({ target: tables.settings.key, set: { value: rules } });
      // They have held all along, as some of them only do so a day after they were others.
      yield* writer.update(tables.settingVersions).set({ value: rules });
    }),
  );

/** Has nobody make an account with an address at a domain. */
export const refuseMailsAt = (domain: string) =>
  operation(Blocks.add({ subject: { _tag: "MailDomain", at: HostName.make(domain) }, reason: "", until: null }));

/** An extension as a form has it, with what is said of it. */
export const anExtension = (values: Partial<ExtensionEdit> = {}): ExtensionEdit => ({
  registrar: null,
  ordersTo: null,
  authCodeRequired: true,
  acceptanceRequired: false,
  cost: null,
  label: null,
  categories: [],
  taxClassId: null,
  graceDays: null,
  redemptionDays: null,
  renewDaysBefore: null,
  shortest: 1,
  letters: null,
  longest: 63,
  lookup: null,
  nameservers: [],
  prices: [],
  fees: [],
  ...values,
});

/** An extension whose domains cost 12.00 a year. */
export const addExtension = Effect.fnUntraced(function* (
  extension: string,
  values: Omit<typeof tables.tlds.$inferInsert, "tld">,
) {
  const writer = yield* Writer;
  const tld = Extension.make(extension);
  const price = Amount.Amount.make(1200);
  yield* writer.insert(tables.tlds).values({ ...values, tld });
  yield* writer
    .insert(tables.tldPrices)
    .values({ tld, currency: usd, years: 1, register: price, transfer: price, renew: price });
});

/** What is charged for domains that end in .com beside their years. */
export const charge = (fees: Partial<DomainFees>) =>
  operation(
    Writer.use((writer) =>
      writer.insert(tables.tldFees).values({ ...fees, tld: Extension.make(".com"), currency: usd }),
    ),
  );

const furnish = Effect.gen(function* () {
  yield* setDay(begin);
  const vault = yield* Vault;
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* writer.insert(tables.currencies).values([
        { code: usd, decimals: 2, isDefault: true },
        { code: CurrencyCode.make("JPY"), decimals: 0, rate: 150 },
      ]);
      yield* writer.insert(tables.productGroups).values({ name: { en: "Hosting" }, slug: Slug.make("hosting") });
      yield* writer.insert(tables.servers).values({
        name: "One",
        module: "cpanel",
        hostname: HostName.make("one.example.net"),
        username: "root",
        secret: yield* vault.seal("server", Redacted.make("token")),
        nameservers: [],
      });
      yield* addExtension(".com", { registrar: "namesilo" });
      // As with every installation, there is a first version of the rules.
      yield* keepVersion({}, { author: null });
    }),
  );
  yield* Payments.saveGateway({
    name: "stripe",
    enabled: true,
    settings: {
      restrictedKey: Redacted.make("rk_1"),
      webhookSecret: Redacted.make("whsec"),
      keepMethods: true,
      publishableKey: "",
    },
  });
  yield* Modules.save("registrar", {
    name: "namesilo",
    enabled: true,
    settings: { apiKey: Redacted.make("key"), sandbox: false },
  });
  yield* Modules.save("registrar", {
    name: "resellerclub",
    enabled: true,
    settings: { resellerId: "1", customerId: "2", apiKey: Redacted.make("key"), sandbox: false },
  });
  // They were all tried, which is no concern of any test.
  yield* Outside.use(({ questions }) => Ref.set(questions, []));
});

/**
 * The connections live in real time. Otherwise each day that a test skips
 * would run their timers once for every minute of it.
 */
const database = Layer.effectContext(TestClock.withLive(Layer.build(Layer.provideMerge(enrolled, TestDatabase.layer))));

/** Every test keeps files in a directory of its own. */
const storage = Layer.unwrap(
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const env = { WSCTL_DATA_DIR: yield* files.makeTempDirectoryScoped() };
    return Layer.provide(Storage.layer, ConfigProvider.layer(ConfigProvider.fromEnv({ env })));
  }),
).pipe(Layer.provide(NodeServices.layer));

/** Nothing looks at the files of a test that does not play a scanner itself. */
const scanner = Layer.succeed(Scanner, null);

/** Dumps the database of the test, as the server dumps its own. */
const dumper = Layer.unwrap(
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    const [current] = yield* Effect.orDie(client<{ readonly name: string }>`SELECT current_database() AS name`);
    const url = new URL(Redacted.value(yield* Config.Redacted("WSCTL_TEST_DATABASE_URL")));
    url.pathname = `/${current?.name ?? ""}`;
    return PgDump.layerOf(Redacted.make(url.href));
  }),
).pipe(Layer.provide(NodeServices.layer));

export const Printed = Schema.fromJsonString(Printable);

/** Leaves sheets as they are, so that a test can read what would be on the paper. */
const printer = Layer.succeed(
  Printer,
  Printer.of({
    print: (printable) =>
      Effect.map(Effect.orDie(Schema.encodeEffect(Printed)(printable)), (json) => new TextEncoder().encode(json)),
    draw: (printable) =>
      Effect.map(Effect.orDie(Schema.encodeEffect(Printed)(printable)), (outlines) => ({
        width: 0,
        height: 0,
        logo: null,
        marks: [{ color: "", stroke: null, outlines }],
      })),
  }),
);

/** The list that comes with wsctl. Other services, which know more or say who somebody is, do not answer. */
const leaks = Layer.unwrap(
  Effect.map(
    simulate(() => ({ status: 503, body: "" })),
    ({ http }) => Layer.provide(Layer.merge(Leaks.layer, OpenId.layer), http),
  ),
).pipe(Layer.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)));

/** Hashes that are cheap to make. */
const passwords = Passwords.layerOf(Kdf.argon2id({ memory: 64, passes: 1, parallelism: 1 }));

export const layer = Layer.merge(Layer.effectDiscard(furnish), Machines.Known.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Fulfilment.layer,
      Herald.layer,
      Tallies.layer,
      TaxIds.Vouched.layer.pipe(Layer.provide(Vault.layer)),
      Vault.layer,
      passwords,
      leaks,
      limits,
      storage,
      scanner,
      Ssh.layer,
      Releases.none,
      PluginReleases.none,
      Footing.none,
      printer,
      Layer.succeed(Actor, system),
    ).pipe(
      Layer.provideMerge(TaxServices.inquirer.pipe(Layer.provide([Vault.layer, Tallies.layer, limits]))),
      Layer.provideMerge(Layer.merge(outer, Site.layer)),
      Layer.provide(config),
      Layer.provideMerge(
        Layer.mergeAll(
          Outside.layer,
          S3.ObjectStore.layer,
          database,
          Layer.provide(dumper, database),
          NodeCrypto.layer,
          NodeServices.layer,
        ),
      ),
    ),
  ),
);

/** Has an operation done on the account of a customer. */
export const onAccount = <A, E, R>(id: CustomerId, effect: Effect.Effect<A, E, R>) =>
  operation(withAccount(id)(effect));

/** Who owns an account. */
export const ownerOf = (id: CustomerId) =>
  Effect.gen(function* () {
    const { read } = yield* Database;
    const ownerId = yield* known(
      Effect.map(
        read.query.customers.findFirst({ where: { id }, columns: { ownerId: true } }),
        (found) => found?.ownerId ?? undefined,
      ),
    );
    return { _tag: "User", id: ownerId } as const;
  });

/** Has something done by the person who owns an account. */
export const asCustomer =
  (customerId: CustomerId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(ownerOf(customerId), (owner) =>
      Effect.provideService(effect, Actor, { ...owner, contactId: null, program: null, ip: "" }),
    );

/** What somebody is let do in all of an account, for as long as nobody says otherwise. */
export const rightsTo = (...permissions: ReadonlyArray<ContactPermission>): Rights => ({ ...allRights, permissions });

/** Someone in an account who may do only this. */
export const contactOf = (id: CustomerId, permissions: ReadonlyArray<ContactPermission>): CustomerSession => ({
  id,
  name: "Ada Lovelace",
  company: "",
  email: Email.make("ada@example.com"),
  as: {
    _tag: "Contact",
    id: ContactId.make("0199a0b2-0000-7000-8000-000000000001"),
    userId: UserId.make("0199a0b2-0000-7000-8000-000000000002"),
    name: "Grace",
  },
  errand: null,
  program: null,
  permissions,
  website: null,
  currency: usd,
  language: "en",
  region: null,
  timeZone: null,
  gateway: null,
  hasProjects: false,
  hasPayMethods: false,
  isAffiliate: false,
});

/** Adds an account as it is kept, with the area of its address known. */
/** How an account has closed on the first day. */
export const closed: Closure = { cause: "wish", closesOn: begin, erasesOn: null, isMailed: false };

export const addCustomer = (
  name = "Ada Lovelace",
  {
    address = null,
    isProven = true,
    ...values
  }: Partial<Omit<typeof tables.customers.$inferInsert, "address">> & {
    readonly address?: Whereabouts | null;
    /** Whether the owner has shown that the address is theirs, and not only signed up with it and a password. */
    readonly isProven?: boolean;
  } = {},
) =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const count = yield* writer.$count(tables.customers);
      const email = values.email ?? Email.make(`customer${count}@example.com`);
      const language = values.language ?? "en";
      const login = isProven ? { verifiedAt: yield* DateTime.now } : { passwordHash: "one that nobody knows" };
      const ownerId = values.ownerId ?? (yield* Users.add({ email, language, name, ...login })).id;
      const kept = yield* Effect.orDie(verifyPlace(address));
      const stored = yield* known(
        first(
          writer
            .insert(tables.customers)
            .values({
              name,
              currency: usd,
              ...(values.status === "closed" ? { closing: closed } : {}),
              ...values,
              address: kept,
              email,
              language,
              ownerId,
            })
            .returning(),
        ),
      );
      return yield* known(Effect.succeed(customerOf(stored)));
    }),
  );

export const addGroup = (name: string, values: Partial<typeof tables.customerGroups.$inferInsert>) =>
  operation(
    Writer.use((writer) =>
      known(
        first(
          writer
            .insert(tables.customerGroups)
            .values({ name, discount: Rate.zero, ...values })
            .returning({ id: tables.customerGroups.id }),
        ),
      ),
    ),
  );

export interface Plan {
  readonly prices: Readonly<Partial<Record<PaidCycle, number>>>;
  readonly setup?: typeof tables.products.$inferInsert.setup;
  readonly package?: string;
  readonly values?: Partial<typeof tables.products.$inferInsert>;
}

const pricesOf = (prices: Plan["prices"]) =>
  Array.filterMap(PaidCycle.literals, (cycle) =>
    prices[cycle] === undefined
      ? Result.failVoid
      : Result.succeed({ currency: usd, cycle, price: Amount.Amount.make(prices[cycle]), setupFee: Amount.zero }),
  );

/** What an invoice keeps of the taxes that its lines were charged. */
export const taxedBy = ({ compound, inclusive, perLine, reverseCharge, ...policy }: Policy) => ({
  taxes: policy,
  taxCompound: compound,
  taxInclusive: inclusive,
  taxPerLine: perLine,
  reverseCharge,
});

/** A tax on what people in a country pay, or everywhere. */
export const addTax = (country: string | null, rate: number, name: Translated = { en: "VAT" }) =>
  TaxRules.add({
    level: 1,
    name,
    taxClassId: null,
    country: country === null ? null : CountryCode.make(country),
    area: null,
    source: { _tag: "Fixed", rate: Rate.Rate.make(rate) },
  });

/** Puts a product on sale that the panel sets up when it is paid. */
export const addProduct = ({ prices, setup = "payment", package: plan = "starter", values = {} }: Plan) =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const group = yield* known(writer.query.productGroups.findFirst());
      const count = yield* writer.$count(tables.products);
      const product = yield* known(
        first(
          writer
            .insert(tables.products)
            .values({
              groupId: group.id,
              name: { en: `Plan ${count + 1}` },
              slug: Slug.make(`plan-${count + 1}`),
              kind: "hosting",
              module: "cpanel",
              moduleSettings: {
                package: plan,
                dedicatedIp: false,
                reseller: false,
                resellerAccounts: null,
                resellerDiskGigabytes: null,
                resellerTrafficGigabytes: null,
                oversell: false,
                keepDns: false,
              },
              payType: "recurring",
              setup,
              ...values,
            })
            .returning(),
        ),
      );
      const rows = Array.map(pricesOf(prices), (price) => ({ ...price, productId: product.id }));
      if (rows.length > 0) yield* writer.insert(tables.prices).values(rows);
      yield* PriceSpans.note(product.id);
      return product.id;
    }),
  );

/** Lets two products be exchanged for each other, by customers too unless it says otherwise. */
export const makeExchangeable = (one: ProductId, other: ProductId, by: ExchangeBy = "customer") =>
  operation(
    Writer.use((writer) =>
      writer.insert(tables.productUpgrades).values([
        { productId: one, upgradeId: other, by },
        { productId: other, upgradeId: one, by },
      ]),
    ),
  );

export const registrant = placedRegistrant({
  givenName: "Ada",
  familyName: "Lovelace",
  organization: "",
  email: Email.make("ada@example.com"),
  phone: Phone.make("+442079460000"),
  address: {
    country: CountryCode.make("GB"),
    area: "",
    locality: "London",
    district: "",
    postcode: "W1J 5RX",
    sortingCode: "",
    lines: ["12 St James's Square"],
  },
});

/** A domain as the registrar knows it, such as one that somebody else has. */
export const registered = (values: Partial<RegisteredDomain> = {}): RegisteredDomain => ({
  status: "active",
  arrivesOn: null,
  expiresOn: begin,
  nameservers: [],
  isLocked: true,
  contacts: inRoles(onlyRegistrant(registrant), null),
  change: null,
  fields: {},
  parameters: {},
  isVerified: true,
  idProtection: false,
  records: [],
  forwards: [],
  hosts: [],
  keys: [],
  ...values,
});

/** How staff accept a service without choosing anything for it: it is set up at once. */
export const asUsual = {
  waitsFor: "acceptance",
  isWelcomed: true,
  serverId: null,
  packageName: null,
  language: null,
  username: "",
} as const;

export const cartProduct = (productId: ProductId, cycle: Recurring = "monthly"): CartProduct => ({
  productId,
  parentId: null,
  quantity: 1,
  cycle,
  domain: HostName.make("example.com"),
  choices: [],
  addons: [],
});

/** What somebody looks for who writes this into the search for a domain. */
export const wish = (text: string): WantedDomain => Option.getOrThrow(Schema.decodeOption(WantedDomain)(text));

export const cartDomain = (name: string, values: Partial<CartDomain> = {}): CartDomain => ({
  name: HostName.make(name),
  kind: "register",
  years: 1,
  authCode: null,
  extras: [],
  nameservers: [],
  language: null,
  ...values,
});

/** Orders what is in a cart, which somebody else may be asked to pay. */
export const order = (
  id: CustomerId,
  cart: Partial<Cart>,
  referrer: string | null = null,
  others: Partial<Placement> = {},
) =>
  onAccount(
    id,
    Orders.place({
      cart: {
        products: [],
        domains: [],
        renewals: [],
        renewedServices: [],
        renewedNames: [],
        promotion: null,
        ...cart,
      },
      registrant,
      gateway: null,
      notes: "",
      referrer,
      ...others,
    }),
  );

/** A custom field that takes a line of text and is asked of customers, unless something else is said. */
export const addField = (owner: FieldOwner, key: string, values: Partial<FieldInput> = {}) =>
  operation(
    CustomFields.add({
      owner,
      key: FieldKey.make(key),
      name: { en: key },
      description: {},
      shape: { _tag: "Line", most: 100, pattern: null },
      staffOnly: false,
      required: false,
      asked: true,
      onInvoice: false,
      origin: false,
      enabled: true,
      ...values,
    }),
  );

/** Pays an amount of an invoice, or what is left to pay. Answers whether the payment was new. */
export const pay = (invoice: Pick<Ledger.Invoice, "customerId" | "id">, reference: string, amount?: number) =>
  onAccount(
    invoice.customerId,
    Effect.gen(function* () {
      const now = yield* Ledger.invoiceOf(invoice.id);
      return yield* Ledger.receive(now, {
        gateway: "test",
        reference,
        amount: amount === undefined ? Ledger.balanceOf(now) : Amount.Amount.make(amount),
      });
    }),
  );

/** What the processor says in a notification. */
export const tell = Effect.fnUntraced(function* (...events: typeof Reported.Type) {
  const body = yield* Schema.encodeEffect(Reported)(events);
  const url = new URL(notificationsPath("stripe"), "https://my.example");
  yield* Payments.notified("stripe", { url, headers: Headers.fromInput({ signature: "right" }), body }, "192.0.2.1");
});

/** Has Stripe of the world opened as something else, such as one that lacks what a plugin may leave out. */
export const stripeAs =
  (change: (opened: Gateway.Gateway) => Gateway.Gateway) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(Registry, (modules) =>
      Effect.flatMap(Effect.orDie(Effect.fromNullishOr(modules.gateway.get("stripe"))), (stripe) =>
        Effect.provideService(effect, Registry, {
          ...modules,
          gateway: new Map(modules.gateway).set("stripe", {
            ...stripe,
            open: (stored) => Effect.map(stripe.open(stored), change),
          }),
        }),
      ),
    );

/** The same with some of it changed, such as the currencies that it takes. */
export const stripeWith = (changes: Partial<Gateway.Gateway>) => stripeAs((opened) => ({ ...opened, ...changes }));

/** An invoice of the account that staff write by hand, and that is still a draft. */
export const draft = (written: Pick<Composition, "due" | "lines" | "notes">) =>
  Composing.compose({ ...written, services: [], domains: [], billables: [], isDraft: true, notify: false });

export const invoiceNow = (id: InvoiceId) =>
  Database.use(({ read }) =>
    known(read.query.invoices.findFirst({ where: { id }, with: { items: { orderBy: { id: "asc" } } } })),
  );

/** The server that there is from the start. */
export const firstServer = Database.use(({ read }) =>
  known(read.query.servers.findFirst({ orderBy: { createdAt: "asc" } })),
);

/** Puts an account on the panel that nobody here asked for. */
export const strayAccount = (username: string, account: Partial<PanelAccount> = {}) =>
  Outside.use((outside) =>
    putAccount(outside, username, {
      domain: `${username}.example`,
      package: "gold",
      quantity: 1,
      options: {},
      password: "",
      isSuspended: false,
      links: [],
      ...account,
    }),
  );

/** A service of a server, as if it had been set up long ago. */
export const addService = (
  customerId: CustomerId,
  productId: ProductId,
  serverId: ServerId,
  values: Partial<typeof tables.services.$inferInsert> = {},
) => {
  const row: typeof tables.services.$inferInsert = {
    customerId,
    productId,
    serverId,
    status: "active",
    cycle: "monthly",
    firstAmount: Amount.zero,
    recurringAmount: agree(Amount.zero),
    anchorDay: 1,
    registeredOn: CalendarDate.make("2024-06-01"),
    nextDue: CalendarDate.make("2025-02-01"),
    nextInvoice: CalendarDate.make("2025-02-01"),
    choices: [],
    ...values,
  };
  return operation(
    Writer.use((writer) =>
      known(first(writer.insert(tables.services).values(row).returning({ id: tables.services.id }))),
    ),
  ).pipe(Effect.map(({ id }) => id));
};

/** Somebody has seen where the domain of a service leads: to its server, or elsewhere. */
export const led = (serviceId: ServiceId, domain: HostName, leading: "elsewhere" | "here") =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const look = {
        checkedAt: yield* DateTime.now,
        addresses: ["203.0.113.10"],
        nameservers: null,
        certificate: { _tag: "Missing", reason: "no_answer", detail: null } as const,
        certificateState: "missing" as const,
      };
      yield* writer
        .insert(tables.looks)
        .values({ name: domain, ...look })
        .onConflictDoUpdate({ target: tables.looks.name, set: look });
      yield* writer
        .insert(tables.hostedLooks)
        .values({ serviceId, domain, leading, mailLeading: leading })
        .onConflictDoUpdate({ target: tables.hostedLooks.serviceId, set: { leading } });
    }),
  );

export const serviceNow = (id: ServiceId) =>
  Database.use(({ read }) => known(read.query.services.findFirst({ where: { id } })));

export const domainNow = (id: DomainId) =>
  Database.use(({ read }) => known(read.query.domains.findFirst({ where: { id }, with: Domains.withExtras })));

export const creditOf = (id: CustomerId) =>
  Database.use(({ read }) =>
    Effect.map(known(read.query.customers.findFirst({ where: { id } })), ({ credit }): number => credit),
  );

/** Gives something of a customer to another one, without a mail and with the passwords that it has. */
export const handOver = (customerId: CustomerId, given: Partial<Handover>) =>
  operation(
    Holdings.give({
      customerId,
      services: [],
      domains: [],
      tickets: [],
      isRekeyed: false,
      isMailed: false,
      ...given,
    }),
  );

/** The unpaid invoices of a customer, the oldest first. */
export const unpaid = (customerId: CustomerId) =>
  Database.use(({ read }) =>
    read.query.invoices.findMany({
      where: { customerId, status: "unpaid" },
      with: { items: { orderBy: { id: "asc" } } },
      orderBy: { id: "asc" },
    }),
  );

/** Something that the products of a group are compared by, and how much each has of it. */
export const trait = (name: string, values: TraitInput["values"] = {}): TraitInput => ({
  id: null,
  name: { en: name },
  measure: null,
  values,
});

/** The jobs that wait, by the names under which people read about them. */
export const waiting = Outside.use(({ waiting: all }) =>
  Effect.map(Ref.get(all), (found) =>
    Array.map(
      Array.filter(found, ({ job }) => job._tag !== "Mail"),
      ({ job }) => taskOf(job),
    ),
  ),
);

/** Has whoever acts make an account for a colleague, who is invited at this address. */
export const invite = (email: Email, roleId: RoleId) =>
  operation(
    Effect.gen(function* () {
      const [id] = yield* Staff.invite({ emails: [email], roleId, departments: [], language: "en", days: 7 });
      return yield* known(Effect.succeed(id));
    }),
  );

/** Does a job as a worker does that takes it out of the queue, for the first time or once more. */
export const handle = (job: Job, attempt: number) => Worker.handle(job, { id: "job", attempt, occasion: null });

/** Does a job once, and keeps what the log says if it does not succeed. */
const tryOnce = Effect.fnUntraced(function* ({ id = "", job, occasion }: Waiting) {
  const { mishaps } = yield* Outside;
  const causes = Array.empty<string>();
  const noting = Logger.make(({ cause }) => {
    const said = Cause.pretty(cause);
    if (said !== "") causes.push(`${job._tag}: ${said}`);
  });
  yield* Effect.exit(Worker.handle(job, { id, attempt: 1, occasion })).pipe(
    Effect.updateService(Logger.CurrentLoggers, (loggers) => new Set([...loggers, noting])),
  );
  yield* Ref.update(mishaps, Array.appendAll(causes));
});

/** Has the waiting jobs done, and those that follow from them. A job that shall be tried again later is dropped. */
export const work: Effect.Effect<void, never, Outside | Effect.Services<ReturnType<typeof Worker.handle>>> = Effect.gen(
  function* () {
    const { waiting: all } = yield* Outside;
    const next = yield* Ref.modify(all, (jobsNow) => [Array.head(jobsNow), Array.drop(jobsNow, 1)] as const);
    if (Option.isNone(next)) return;
    yield* tryOnce(next.value);
    yield* Effect.suspend(() => work);
  },
);

/** Does all of the daily work, and answers how often something went wrong. */
export const dailyWork = Effect.gen(function* () {
  const id = yield* Daily.work({ tasks: null });
  const { run } = yield* inquiry(DailyHistory.summary(id));
  return run.failed;
});

/** What the daily work did the last time, and for whom. */
export const dailyReport = (filter: DailyEntryFilter = {}) =>
  inquiry(
    Effect.gen(function* () {
      const { entries } = yield* DailyHistory.runs({});
      const { id } = yield* known(Effect.succeed(entries[0]));
      return yield* DailyHistory.report(id, filter);
    }),
  );

/** Does the work of a day with everything that follows from it. */
export const liveThrough = (day: string) =>
  Effect.gen(function* () {
    yield* setDay(day);
    assert.strictEqual(yield* dailyWork, 0);
    yield* Registration.orderSyncs;
    yield* work;
  });

/** Invoices of which each gets what it needs of some money, one after the other. */
export const sharing = (ids: ReadonlyArray<InvoiceId>): MoneyIn["invoices"] =>
  Array.map(ids, (id) => ({ id, amount: null }));

export const mailsOf = (tag: Message["_tag"]) =>
  Outside.use(({ mails }) => Effect.map(Ref.get(mails), (all) => Array.filter(all, ({ _tag }) => _tag === tag).length));

/** What is said of a version of a file on another server, as staff would who say no more than they have to. */
export const version = {
  number: null,
  publishedOn: CalendarDate.make("2025-01-15"),
  notes: {},
  isAnnounced: false,
  url: new URL("https://files.example/tool.zip"),
} as const satisfies NewDownload["version"];

/** What the link of the last message says after the last slash. */
export const lastLink = Effect.gen(function* () {
  yield* work;
  const { mails } = yield* Outside;
  const links = Array.flatMap(yield* Ref.get(mails), (message) =>
    "link" in message ? [Redacted.value(message.link)] : [],
  );
  return Redacted.make(String.replace(/^.*\//, "")(yield* known(Effect.succeed(links.at(-1)))));
});

/** The code of the last mail with one: to sign in, for an account, or for the phone. */
export const lastCode = Effect.gen(function* () {
  yield* work;
  const { mails } = yield* Outside;
  const codes = Array.flatMap(yield* Ref.get(mails), (message) => ("code" in message ? [message.code] : []));
  return yield* known(Effect.succeed(codes.at(-1)));
});

/** Orders a product, pays for it and has it set up. */
export const running = (customerId: CustomerId, productId: ProductId, cart: Partial<Cart> = {}, cycle?: Recurring) =>
  Effect.gen(function* () {
    const { invoice, order: placed } = yield* order(customerId, { products: [cartProduct(productId, cycle)], ...cart });
    if (invoice.status === "unpaid") yield* pay(invoice, `order-${placed.number}`);
    yield* work;
    const { read } = yield* Database;
    const service = yield* known(
      read.query.services.findFirst({ where: { orderId: placed.id, parentId: { isNull: true } } }),
    );
    // Where it was not set up, the reason says more than its status.
    const { mishaps } = yield* Outside;
    assert.strictEqual(service.status, "active", Array.join(yield* Ref.get(mishaps), "\n"));
    return service;
  });

/** Moves a service to a panel where a customer is one user, who gets into everything that is theirs there. */
export const atPanelOfOneUser = Effect.fnUntraced(function* (id: ServiceId) {
  const productId = yield* addProduct({
    prices: { monthly: 0 },
    values: { module: "enhance", moduleSettings: { plan: "starter" } },
  });
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const secret = yield* Vault.use((vault) => vault.seal("server", Redacted.make("token")));
      const hostname = HostName.make("enhance.example.net");
      const server = { name: "Websites", module: "enhance", username: "org", secret, nameservers: [], hostname };
      const { id: serverId } = yield* known(
        first(writer.insert(tables.servers).values(server).returning({ id: tables.servers.id })),
      );
      yield* writer.update(tables.services).set({ productId, serverId }).where(eq(tables.services.id, id));
    }),
  );
});

/** What a product says of its panel and of the accounts there. */
interface PlanOfPanel {
  readonly name: string;
  readonly settings: Schema.JsonObject;
}

/**
 * A running virtual machine of a new customer, on a server of its own at a panel of machines. Its product may cost
 * something by how much is used.
 */
export const machineAt = (plan: PlanOfPanel, hostname: string, usage?: UsagePrices) =>
  Effect.gen(function* () {
    yield* operation(
      Effect.gen(function* () {
        const vault = yield* Vault;
        const writer = yield* Writer;
        yield* writer.insert(tables.servers).values({
          name: "Machines",
          module: plan.name,
          hostname: HostName.make(hostname),
          username: "billing",
          secret: yield* vault.seal("server", Redacted.make("token")),
          nameservers: [],
        });
      }),
    );
    const { id: customerId } = yield* addCustomer();
    const product = yield* addProduct({
      prices: { monthly: 1000 },
      values: { module: plan.name, moduleSettings: plan.settings },
    });
    if (usage !== undefined) yield* operation(UsagePricing.save(product, usage));
    const { id } = yield* running(customerId, product);
    return { customerId, id };
  });

/** A plan of virtual machines, whose panel tells what they use. */
export const container: PlanOfPanel = {
  name: "proxmox",
  settings: {
    node: "pve1",
    guest: "lxc",
    template: "local:vztmpl/debian-12.tar.zst",
    clone: null,
    cores: 2,
    memoryMegabytes: 2048,
    diskGigabytes: 20,
    storage: "local-zfs",
    bridge: "vmbr0",
    cloudInit: false,
    start: true,
  },
};

export const runningMachine = machineAt(container, "pve.example.net");

/** The same with prices for what it uses. */
export const meteredMachine = (usage: UsagePrices) => machineAt(container, "pve.example.net", usage);

/** Has the panel of a service say what it uses, or why it does not. */
export const tellUse = Effect.fn("World.tellUse")(function* (id: ServiceId, usage: Usage | ModuleError) {
  const { accounts } = yield* Outside;
  const { username } = yield* serviceNow(id);
  yield* Ref.update(
    accounts,
    HashMap.modify(username, (account) => ({ ...account, usage })),
  );
});

/** Has the panel of a machine say what it does, or why it does not say it. */
export const tellState = Effect.fn("World.tellState")(function* (
  id: ServiceId,
  state: Partial<MachineState> | ModuleError,
) {
  const { accounts } = yield* Outside;
  const { username } = yield* serviceNow(id);
  const machine = Schema.is(ModuleError)(state) ? state : { ...idle, ...state };
  yield* Ref.update(
    accounts,
    HashMap.modify(username, (account) => ({ ...account, machine })),
  );
});

/** A running machine in a cloud that chooses its passwords itself. */
export const runningCloudMachine = machineAt(
  { name: "hetzner", settings: { serverType: "cpx22", image: "debian-12", location: "nbg1" } },
  "api.hetzner.cloud",
);

/** Puts an add-on on sale for a product. There is nothing to set up, unless the values say so. */
export const addAddon = (
  productId: ProductId,
  price: number,
  setupFee: number,
  cycle: PaidCycle = "monthly",
  values: Partial<typeof tables.products.$inferInsert> = {},
) =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { id } = yield* known(
        first(
          writer
            .insert(tables.products)
            .values({
              name: { en: "Backups" },
              kind: "other",
              payType: "recurring",
              setup: "payment",
              needsNothing: (values.module ?? values.feature ?? null) === null,
              ...values,
            })
            .returning({ id: tables.products.id }),
        ),
      );
      yield* writer.insert(tables.productAddons).values({ addonId: id, productId });
      yield* writer.insert(tables.prices).values({
        productId: id,
        currency: usd,
        cycle,
        price: Amount.Amount.make(price),
        setupFee: Amount.Amount.make(setupFee),
      });
      return id;
    }),
  );

export const addPayMethod = (customerId: CustomerId, token = "card", at: GatewayName = "stripe") =>
  operation(
    Effect.flatMap(PaymentTokens.stored(Redacted.make(token)), (stored) =>
      Writer.use((writer) =>
        writer.insert(tables.payMethods).values({ customerId, gateway: at, ...stored, label: "4242", position: 0 }),
      ),
    ),
  );

/** The failed jobs, opened for assertions that are about their work rather than their storage. */
export const failures = Database.use(({ read }) => read.query.failures.findMany({ orderBy: { id: "asc" } })).pipe(
  Effect.flatMap((found) =>
    Effect.forEach(found, (failure) => Effect.map(JobStore.open(failure.job), (job) => ({ ...failure, job }))),
  ),
);

/** The domain of a test that has one. */
export const onlyDomain = Database.use(({ read }) => known(read.query.domains.findFirst({ with: Domains.withExtras })));

/** A customer with the domain example.com, or another one, that is paid for and runs, or whose transfer has begun. */
export const holding = Effect.fnUntraced(function* (
  { name = "example.com", ...cart }: Partial<Omit<CartDomain, "name">> & { readonly name?: string } = {},
  extension: Partial<typeof tables.tlds.$inferInsert> = {},
) {
  yield* operation(Writer.use((writer) => writer.update(tables.tlds).set({ graceDays: 30, ...extension })));
  const customer = yield* addCustomer();
  const { invoice } = yield* order(customer.id, { domains: [cartDomain(name, { authCode: "code", ...cart })] });
  yield* pay(invoice, "domain");
  yield* work;
  return { customer, domain: yield* onlyDomain };
});

/** Changes what the registrar knows of a domain. */
export const atRegistrar = (name: HostName, values: Partial<RegisteredDomain>) =>
  Outside.use(({ domains }) =>
    Ref.update(
      domains,
      HashMap.modify(name, (domain) => ({ ...domain, ...values })),
    ),
  );

/** What the log keeps of a field that says what somebody has written. */
export const written = (text: string) => ({ _tag: "Text", text }) as const;

/** What the log keeps of a field that says who of the staff it is. */
export const colleague = (id: AdminId, name: string) => ({ _tag: "Colleague", id, name }) as const;

/** What the registrar knows of a domain. */
export const knownAt = (name: HostName) =>
  Outside.use(({ domains }) => Effect.map(Ref.get(domains), (all) => Option.getOrThrow(HashMap.get(all, name))));

export const unreachable = new ModuleError({ reason: "Unreachable", detail: "No answer." });

/** Leaves the mark of a process that began to work on something some minutes ago and did not finish. */
export const leaveLease = (subject: string, minutesAgo: number) =>
  operation(
    Writer.use((writer) =>
      writer
        .insert(tables.leases)
        .values({ subject, holder: sql`uuidv7()`, until: sql`now() + make_interval(mins => ${20 - minutesAgo})` })
        .onConflictDoUpdate({ target: tables.leases.subject, set: { until: sql`excluded.until` } }),
    ),
  );

/** Makes the installation ready with its first administrator, who may do everything and has opened it for customers. */
export const installed = (
  administrator: Omit<Parameters<typeof Installations.install>[0]["administrator"], "language">,
) =>
  Effect.gen(function* () {
    const made = yield* Installations.install({
      companyName: "Analytical Hosting",
      companyTaxId: "",
      language: "en",
      timeZone: "Europe/London",
      currency: usd,
      administrator: { ...administrator, language: "en" },
    });
    const id = Option.getOrThrow(made);
    yield* Effect.provideService(operation(SiteClosings.end()), Actor, inPerson(id));
    return { _tag: "Admin", id } satisfies Person;
  });

/** What somebody new says of themselves, unless a test says something else. */
export const newcomer = {
  name: "Ada Lovelace",
  reading: "",
  company: "",
  address: registrant.address,
  phone: null,
  taxId: "",
  language: "en",
  timeZone: "Europe/London",
  marketing: "none",
  currency: usd,
} as const satisfies Omit<SigningUp, "key">;

/** Has somebody who wants an account show with a code that an address is theirs. Answers the token with which they go on. */
export const introduced = (email: Email) =>
  Effect.gen(function* () {
    const token = yield* Entrance.requestAccountCode({ email, language: "en" });
    const step = yield* Entrance.enterCode(token, yield* lastCode);
    return step.token;
  });

/** Has somebody sign up by themselves. Answers who they are, and the token of the session that they have with it. */
export const signUp = Effect.fnUntraced(function* (
  { email, password: chosen }: SignIn,
  values: Partial<SigningUp> = {},
) {
  const { token } = yield* Accounts.register(yield* introduced(email), {
    ...newcomer,
    key: { password: chosen },
    ...values,
  });
  const { read } = yield* Database;
  const { id } = yield* known(read.query.users.findFirst({ where: { email } }));
  return { person: { _tag: "User", id } satisfies Person, token };
});

/** Has somebody come in with an address that they have not shown to be theirs, as with a first order. Answers the same. */
export const comeUnproven = Effect.fnUntraced(function* ({ email, password: chosen }: SignIn) {
  const passwordHash = yield* (yield* Passwords).hash(chosen);
  return yield* operation(
    Effect.gen(function* () {
      const { person } = yield* Accounts.welcome(
        { ...newcomer, email },
        { passwordHash, verifiedAt: null },
        { way: { _tag: "Password" }, from: null },
      );
      return { person, token: yield* Sessions.begin(person, ["password"]) };
    }),
  );
});

/** Signs someone in who has nothing to show but the password. Answers the token of the session. */
export const entered = (realm: Realm, credentials: SignIn) =>
  Effect.flatMap(Entrance.signIn(realm, credentials), ({ answer, token }) =>
    answer._tag === "Entered" ? Effect.succeed(token) : Effect.die("More than the password is asked for"),
  );

/** Does something in a browser with which somebody has signed in, whenever that was. */
export const knowing = ({ id }: Person) =>
  Effect.provideService(Arrival, {
    device: deviceOf(""),
    before: [{ id, at: DateTime.makeUnsafe("9999-01-01T00:00:00Z"), origin: null }],
    timeZone: null,
    region: null,
    from: null,
  });

/** Chooses a password with the link from a mail, on a page in some language. */
export const resetPassword = (token: Redacted.Redacted, chosen: Redacted.Redacted, language: Language = "en") =>
  Entrance.resetPassword({ token, key: { password: chosen }, endsOthers: true, language }, Redacted.make(""));

/**
 * What wsctl sealed or signed, with one letter changed, so that it must be turned away. The letter is well inside: the
 * last one of a note may hold nothing but padding, and then the changed note reads the same as the true one.
 */
export const forged = (sealed: string): string => {
  const at = sealed.length - 10;
  const letter = sealed[at] === "A" ? "B" : "A";
  return `${String.slice(0, at)(sealed)}${letter}${String.slice(at + 1)(sealed)}`;
};
