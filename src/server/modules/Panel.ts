/**
 * What wsctl asks of a panel or hypervisor. A driver only talks to its panel.
 * When something is done, whether it is tried again and what it means for
 * the records is decided elsewhere.
 */
import type { Array, DateTime, Effect, Option, Redacted, Schema, Scope, Stream } from "effect";
import type { Socket } from "effect/socket/Socket";

import type { CalendarDate } from "#domain/CalendarDate";
import type { PanelAccount } from "#domain/Comparison";
import type { ServiceId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { CourseSpan, MachineConnections, MachineMoment, MachineState } from "#domain/Machines";
import type { Deed, DeedChoice, KeptValue, MachineAction, PanelAccess, Shortcut } from "#domain/Modules";
import type { PanelPackage } from "#domain/Packages";
import type { ArrivalCheck } from "#domain/Relocations";
import type { Fingerprint } from "#domain/Servers";
import type { Usage } from "#domain/Services";
import type { BackupPart, BackupTurn, PackContent, SiteBackup } from "#domain/SiteBackups";
import type { SiteKey } from "#domain/SiteKeys";
import type {
  Fate,
  Mailbox,
  MailboxEdit,
  NewMailbox,
  SiteForward,
  SiteForwardsChange,
  Unmatched,
} from "#domain/SiteMail";
import type { SiteRedirect } from "#domain/SiteRedirects";
import type {
  FtpAccounts,
  NewDatabase,
  NewFtpAccount,
  NewSiteTask,
  NewWordPress,
  SiteDatabases,
  SitePhp,
  SiteTask,
  WordPressSite,
} from "#domain/SiteTools";
import type { SpaceUse } from "#domain/Space";
import type { SshKey } from "#domain/SshKey";
import type { CountryCode, Email, HostName } from "#domain/Text";
import type { ZoneRecord } from "#domain/Zone";

import type { Module } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** Where a panel is and how to sign in to it. */
export interface Server {
  readonly hostname: HostName;
  readonly ip: string;
  /** The port of the panel, if it is not the usual one. */
  readonly port: number | null;
  /** Whether the certificate of the panel must be valid. Fresh panels have one that they signed themselves. */
  readonly verified: boolean;
  /** Where it need not be, the certificate that staff trust. Without one, wsctl does not speak to the panel. */
  readonly fingerprint: Fingerprint | null;
  /** Empty if the secret lets wsctl in by itself. */
  readonly username: string;
  /** A password, an API token, or a secret key. */
  readonly secret: Redacted.Redacted;
  readonly nameservers: ReadonlyArray<HostName>;
}

/** A server as its driver speaks to it, whose port is known also where staff have named none. */
export interface Reached extends Server {
  readonly port: number;
}

/** Whose account it is, for panels that keep it. */
export interface Owner {
  readonly name: string;
  readonly company: string;
  readonly email: Email;
  /** Whether they have shown that they read what is sent to the address. */
  readonly isConfirmed: boolean;
  /**
   * Whether the address can be nobody else's: it is confirmed, or whoever comes first into the account has to confirm it,
   * as somebody whom staff have added. If not, whoever has it at the panel may be somebody else.
   */
  readonly isProven: boolean;
  readonly language: Language;
  readonly country: CountryCode | null;
}

/** Which account it is, for a panel that is only asked about it. */
export interface Held {
  readonly id: ServiceId;
  readonly domain: HostName | null;
  /** Chosen by wsctl before the account is created: lower-case letters and digits, a letter first. */
  readonly username: string;
  /** What the driver asked to be kept when it created the account. */
  readonly data: Readonly<Record<string, string>>;
}

/** The same of one that has a domain, whose mail the panel looks after. */
export interface Mailed extends Held {
  readonly domain: HostName;
}

/** An IP address that the operator gave a service, as its machine has to be told it. */
export interface GivenAddress {
  readonly ip: string;
  readonly family: "IPv4" | "IPv6";
  /** The length of the network in which the machine is with it, such as 24. */
  readonly prefixLength: number;
  readonly gateway: string;
}

/** How many addresses of the operator a machine is to have. Of a version without a number, it keeps what it was given. */
export interface AddressCount {
  readonly ipv4: number | null;
  readonly ipv6: number | null;
}

/** An account as it is to be, for a panel that makes it so. */
export interface Account extends Held {
  readonly owner: Owner;
  /** The addresses that the operator gave the service, in the order in which it got them. */
  readonly addresses: ReadonlyArray<GivenAddress>;
  readonly password: Redacted.Redacted;
  /**
   * The public SSH key that gets into a machine from the day on which it is made, beside the password. Nothing if none was
   * named, and at panels that take none.
   */
  readonly sshKey: SshKey | null;
  /** How many of the product it is, for panels where an account can be a multiple of another. */
  readonly quantity: number;
  /**
   * What the customer chose, by the keys that the operator gave the options.
   * They go before the product's settings. What could be chosen and was not is
   * empty.
   */
  readonly options: Readonly<Record<string, string>>;
  /** Where a customer is one user: those at the server that wsctl has noted as the customer's, by what the driver named them. */
  readonly users: ReadonlyArray<string>;
  /**
   * Notes a user as the customer's, and answers whether it is. It is not if it is noted as that of somebody else, to
   * whom nothing of this customer may go then.
   */
  readonly claim: (user: string) => Effect.Effect<boolean>;
  /**
   * What was filled into the custom fields of the service, by the keys that the
   * operator gave them. A ticked box is `on`, and passwords are opened.
   */
  readonly fields: Readonly<Record<string, Redacted.Redacted>>;
}

/** What a link in a panel is for, as the panel groups them. */
export type LinkKind = "billing" | "customer_service" | "support" | "upgrade";

/**
 * A link in the panel to a page here. Whoever follows it comes to the page,
 * signed in if the panel shows that it is its own link.
 */
export interface Link {
  /** Which one it is among the links of wsctl in the account. */
  readonly name: string;
  readonly kind: LinkKind;
  readonly label: string;
  readonly page: URL;
  /** Where the panel asks with the token for the address to go to. */
  readonly entrance: URL;
  readonly token: Redacted.Redacted;
}

export interface Created {
  /** The name under which the account can be used, if the panel wanted another one. */
  readonly username: string;
  /** The address that the account got for itself, as far as the panel tells it by then. */
  readonly ip?: string;
  /** The password that the account got, if the panel gave it another one than it was told. */
  readonly password?: Redacted.Redacted;
  /**
   * Whether the user whom it went to may have been there before, at a panel where a customer is one user. That one keeps
   * the password that it has, which is that of the other services with it, and the one that came along is given to nobody.
   */
  readonly isUserKnown?: boolean;
  readonly data: Readonly<Record<string, string>>;
}

/** An account as the panel lists it, whoever made it. */
export interface Listed extends PanelAccount {
  /** What the driver needs to find the account again. A service that takes it over keeps it. */
  readonly data: Readonly<Record<string, string>>;
  /**
   * The service whose mark it has, or nothing if it has none, at a panel whose driver touches no account without the mark
   * of its service.
   */
  readonly mark?: ServiceId | null;
}

/**
 * The mail of accounts that have a domain. What is changed there was listed for the same account before, so a driver
 * need not ask whose it is.
 */
export interface PanelMail {
  /** The mailboxes of the account: those of its domain, and of its other ones where the panel tells all at once. */
  readonly mailboxes: (account: Mailed) => Effect.Effect<ReadonlyArray<Mailbox>, ModuleError>;
  /** What the domain of the account forwards to addresses. What it hands to programs is not among them, and stays. */
  readonly forwards: (account: Mailed) => Effect.Effect<ReadonlyArray<SiteForward>, ModuleError>;
  /** What becomes of the rest, or nothing if that is none of what customers can choose here. */
  readonly unmatched: (account: Mailed) => Effect.Effect<Unmatched | null, ModuleError>;
  /** Makes a mailbox for the domain of the account. */
  readonly addMailbox: (account: Mailed, mailbox: NewMailbox) => Effect.Effect<void, ModuleError>;
  readonly editMailbox: (account: Mailed, address: string, edit: MailboxEdit) => Effect.Effect<void, ModuleError>;
  /** Deletes a mailbox with all that is in it. */
  readonly removeMailbox: (account: Mailed, address: string) => Effect.Effect<void, ModuleError>;
  /** Makes the forwards that are added, then deletes those that are removed, so that no mail is lost between. */
  readonly changeForwards: (account: Mailed, change: SiteForwardsChange) => Effect.Effect<void, ModuleError>;
  /** What the panel can be told to do with the rest. */
  readonly fates: ReadonlyArray<Fate>;
  /** Has the panel do one of these with it. */
  readonly setUnmatched: (account: Mailed, unmatched: Unmatched) => Effect.Effect<void, ModuleError>;
}

/** The addresses of a website that lead on to others. Those that the panel cannot tell in these words are left out. */
export interface PanelRedirects {
  readonly all: (account: Mailed) => Effect.Effect<ReadonlyArray<SiteRedirect>, ModuleError>;
  /** Whether a path can lead on without what is below it. Otherwise that always goes along. */
  readonly canBeAlone: boolean;
  readonly add: (account: Mailed, redirect: SiteRedirect) => Effect.Effect<void, ModuleError>;
  readonly remove: (account: Mailed, redirect: SiteRedirect) => Effect.Effect<void, ModuleError>;
}

/** What the name servers of a panel answer for the domain of an account, as far as records can be put beside it. */
export interface PanelZone {
  /** Whether the panel can keep a record just as it is, for as long as it says to be remembered or not. */
  readonly takes: (record: ZoneRecord) => boolean;
  /** Puts records there. The panel has none of the same name and kind yet, and leaves all others as they are. */
  readonly add: (account: Mailed, records: ReadonlyArray<ZoneRecord>) => Effect.Effect<void, ModuleError>;
}

/** A certificate for the website of an account, each part in PEM. */
export interface WebsiteCertificate {
  readonly certificate: string;
  /** Those of the authorities above it, one after the other. Nothing if there are none. */
  readonly above: string;
  readonly key: Redacted.Redacted;
  /** The request that it was made of, for panels that keep it. */
  readonly request: string;
}

/** The certificate that a website shows to whoever visits it. */
export interface PanelCertificates {
  /** Has the website of the domain show this one from now on, in place of the one that it has. */
  readonly install: (account: Mailed, certificate: WebsiteCertificate) => Effect.Effect<void, ModuleError>;
  /**
   * Lets the panel see to the certificate of the website again, as no other one follows that was bought. Without it, a panel
   * does so by itself once that has ended.
   */
  readonly release?: (account: Mailed) => Effect.Effect<void, ModuleError>;
}

/** How a panel brings back what is in a backup. */
export interface PanelRestoring {
  /** What comes back with every restoration, as the panel does not bring back the rest without it. */
  readonly always: ReadonlyArray<BackupPart>;
  /**
   * With what the passwords of that day come back: with the files those of the account, with the databases those of their
   * users, and with the mail those of the mailboxes. The customer is told before, as others may know them.
   */
  readonly passwords: ReadonlyArray<BackupPart>;
  /** Has the panel bring back parts of one. That may take a while as well. */
  readonly restore: (account: Held, id: string, parts: ReadonlyArray<BackupPart>) => Effect.Effect<void, ModuleError>;
  /** What has become of it, if it was asked for at some time. */
  readonly restored: (account: Held, id: string, since: DateTime.Utc) => Effect.Effect<RestoreState, ModuleError>;
}

/** An archive that a panel hands out. It can be larger than any memory, so it is passed on piece by piece. */
export interface Archive {
  /** What it is called, as `backup-2026-12-29.tar.gz`. */
  readonly name: string;
  readonly content: Stream.Stream<Uint8Array, ModuleError>;
}

/** The backups of accounts, those that the panel makes by itself among them. */
export interface PanelBackups {
  /** Those that there are, in any order, and how many the panel keeps, as far as it tells. */
  readonly all: (
    account: Held,
  ) => Effect.Effect<{ readonly backups: ReadonlyArray<SiteBackup>; readonly most: number | null }, ModuleError>;
  /** When the panel makes some by itself, and how many of these it keeps. Nothing if it makes none. */
  readonly schedule?: (account: Held) => Effect.Effect<ReadonlyArray<BackupTurn>, ModuleError>;
  /**
   * Has the panel make one. It may be among the others only after a while. If one is being made already, that is the
   * one.
   */
  readonly make?: (account: Held) => Effect.Effect<void, ModuleError>;
  /**
   * Copies of a machine that the operator pays for as long as they are kept. All that `all` tells are such ones then. One
   * is made before the machine is made anew, and deleted after some days, unless customers may have some as long as they
   * like. The driver deletes all of them with the machine.
   */
  readonly snapshots?: {
    /** Whether they are still there once the machine was made anew. If not, none is made before that. */
    readonly outlast: boolean;
    /**
     * How many its customer may have at once, who then makes and deletes them, as the product and its options say. Without
     * it, and with nothing, customers make none.
     */
    readonly most?: (account: Account) => Effect.Effect<number, ModuleError>;
    /** Has the panel make one, which may be among the others only after a while. */
    readonly make: (account: Held) => Effect.Effect<void, ModuleError>;
    /** Deletes one. One that does not exist any more is deleted. */
    readonly remove: (account: Held, id: string) => Effect.Effect<void, ModuleError>;
  };
  /** Brings back what is in one of them. */
  readonly restoring?: PanelRestoring;
  /** Hands out one of them. */
  readonly download?: (account: Held, id: string) => Effect.Effect<Archive, ModuleError>;
  /** Packs what the account has now and hands it out, for a panel that does that, and gives out none of its backups. */
  readonly pack?: (account: Held, content: PackContent) => Effect.Effect<Archive, ModuleError>;
}

/**
 * What a website is made of beside its mail and its backups. What is changed was listed for the same account before, so a
 * driver need not ask whose it is.
 */
export interface PanelTools {
  readonly wordpress?: {
    readonly all: (account: Mailed) => Effect.Effect<ReadonlyArray<WordPressSite>, ModuleError>;
    /** Installs one with a database of its own, in the folder or as the website itself. */
    readonly install: (account: Mailed, wanted: NewWordPress) => Effect.Effect<void, ModuleError>;
    /** Gives a link that signs somebody in once as the one who looks after it. */
    readonly signIn?: (account: Mailed, id: string) => Effect.Effect<URL, ModuleError>;
    /** Brings the newest version. */
    readonly update?: (account: Mailed, id: string) => Effect.Effect<void, ModuleError>;
  };
  readonly databases?: {
    readonly all: (account: Mailed) => Effect.Effect<SiteDatabases, ModuleError>;
    /** Makes one with a user of the same name, who may do everything in it. Both get what the panel puts before them. */
    readonly add: (account: Mailed, wanted: NewDatabase) => Effect.Effect<void, ModuleError>;
    /** Deletes one, and the users that get into no other. */
    readonly remove: (account: Mailed, name: string, users: ReadonlyArray<string>) => Effect.Effect<void, ModuleError>;
    readonly setPassword: (
      account: Mailed,
      user: string,
      password: Redacted.Redacted,
    ) => Effect.Effect<void, ModuleError>;
  };
  readonly ftp?: {
    readonly all: (account: Mailed) => Effect.Effect<FtpAccounts, ModuleError>;
    /** Lets one get to a folder of the website, and no higher. */
    readonly add: (account: Mailed, wanted: NewFtpAccount) => Effect.Effect<void, ModuleError>;
    /** Takes one away, and leaves the files. */
    readonly remove: (account: Mailed, username: string) => Effect.Effect<void, ModuleError>;
    readonly setPassword: (
      account: Mailed,
      username: string,
      password: Redacted.Redacted,
    ) => Effect.Effect<void, ModuleError>;
  };
  readonly php?: {
    readonly read: (account: Mailed) => Effect.Effect<SitePhp, ModuleError>;
    readonly choose: (account: Mailed, version: string) => Effect.Effect<void, ModuleError>;
  };
  readonly schedule?: {
    readonly all: (account: Mailed) => Effect.Effect<ReadonlyArray<SiteTask>, ModuleError>;
    /** The command can have a password in it. So it is a secret, which no failure repeats and no log has. */
    readonly add: (
      account: Mailed,
      wanted: Pick<NewSiteTask, "schedule"> & { readonly command: Redacted.Redacted },
    ) => Effect.Effect<void, ModuleError>;
    readonly remove: (account: Mailed, id: string) => Effect.Effect<void, ModuleError>;
  };
}

/** A public SSH key as a panel lists it for an account. */
export interface AccountKey {
  /** By what the panel takes it away, or nothing if it could not do that without others. */
  readonly id: string | null;
  readonly name: string;
  readonly addedAt: DateTime.Utc | null;
  /** The key without its name, or what is told of it instead. */
  readonly said: { readonly key: string } | Pick<SiteKey, "fingerprint" | "type">;
}

/** The public SSH keys that get into an account beside its password. */
export interface PanelKeys {
  /** Nothing if the account lets nobody in by SSH. */
  readonly all: (account: Held) => Effect.Effect<ReadonlyArray<AccountKey> | null, ModuleError>;
  /** Adds one, which is none of those that are there, and whose name none of them has. The key itself comes without it. */
  readonly add: (
    account: Held,
    key: { readonly name: string; readonly key: string },
  ) => Effect.Effect<void, ModuleError>;
  readonly remove: (account: Held, id: string) => Effect.Effect<void, ModuleError>;
}

/** The server that has an account which another one is to get. */
export interface Origin {
  readonly hostname: HostName;
  /** The port on which it takes SSH. */
  readonly sshPort: number;
}

/** Whether a server has an account, whether it is suspended there, and the address that it has. */
export interface Presence {
  readonly state: "none" | "running" | "suspended";
  readonly ip: string;
}

/** How far a server is with an account that it fetches. */
export type Fetched =
  | { readonly _tag: "Running" }
  /** The panel has said of this very account that all of it is there. */
  | { readonly _tag: "Done" }
  | { readonly _tag: "Failed"; readonly reason: string };

/**
 * Takes accounts to another server of the panel. The new server fetches the account by itself, so each call goes to one
 * server only: the one for which the panel was opened.
 */
export interface PanelRelocation {
  /**
   * What the server needs that is to get the account, of which `megabytes` are used now, if that is known. Changes
   * nothing.
   */
  readonly arrival: (
    account: Account,
    megabytes: number | null,
  ) => Effect.Effect<Array.NonEmptyReadonlyArray<ArrivalCheck>, ModuleError>;
  /** Has the new server get ready, and answers what the work is called there. Nothing is copied before `fetch`. */
  readonly prepare: (account: Account, from: Origin) => Effect.Effect<string, ModuleError>;
  /**
   * Has the new server do that work. Once all of the account is there, the old server is told to suspend it, and to send
   * its visitors and its mail on. A repeated call does not begin it a second time.
   */
  readonly fetch: (work: string) => Effect.Effect<void, ModuleError>;
  /** Tells the new server to stop. It may take a while, and `fetched` says when it has, or that it was done before. */
  readonly stop: (work: string) => Effect.Effect<void, ModuleError>;
  /** What has become of it. Whatever the panel does not say clearly is not done. */
  readonly fetched: (account: Held, work: string) => Effect.Effect<Fetched, ModuleError>;
  /** How a server has this very account. One of the same name is not it. */
  readonly presence: (account: Held) => Effect.Effect<Presence, ModuleError>;
  /**
   * Deletes the account at the server that it has left. Whoever still asks that server for the domain gets an answer, as
   * its zone stays. It refuses an account that is not suspended, as somebody uses it. One that is gone is deleted.
   */
  readonly leave: (account: Held) => Effect.Effect<void, ModuleError>;
}

/** Whether a panel still brings something back, or what has become of that. */
export type RestoreState = "running" | "done" | "failed";

/** Lets one browser to the screen and the keyboard of a machine, once and only for a short while. */
export interface ConsoleAccess {
  /**
   * Where the browser connects to, which is the provider itself, or wsctl if the panel has `relay`. It has the token in
   * it, so it is a secret as well.
   */
  readonly url: URL;
  readonly password: Redacted.Redacted;
}

/** What a panel does on request that wsctl knows only by the words of its plugin. */
export interface PanelDeed {
  /** What can be chosen for it now. Only one of these is done then. Without it, there is nothing to choose. */
  readonly choices?: (account: Held) => Effect.Effect<ReadonlyArray<DeedChoice>, ModuleError>;
  /** Does it, and answers with what is told once to whoever wanted it, such as a password, if there is anything. */
  readonly run: (account: Held, choice: string | null) => Effect.Effect<Redacted.Redacted | void, ModuleError>;
}

/** A panel, opened for accounts of one product. */
export interface Panel {
  /**
   * Creates an account. An answer may get lost and the call be repeated, so a
   * driver that finds the very account it was to create reports success.
   */
  readonly create: (account: Account) => Effect.Effect<Created, ModuleError>;
  /**
   * What an attempt to create the account has left, even if that broke off, by
   * the same signs by which `create` finds it. An account of the same name
   * that is someone else's is not it. Changes nothing.
   */
  readonly earlier: (account: Account) => Effect.Effect<Option.Option<Created>, ModuleError>;
  /**
   * Gives an account that wsctl did not make the mark of its service, in place of another one. Nothing else about it
   * changes. One that is gone needs none.
   */
  readonly adopt?: (account: Held) => Effect.Effect<void, ModuleError>;
  readonly suspend: (account: Account, reason: string) => Effect.Effect<void, ModuleError>;
  readonly unsuspend: (account: Account) => Effect.Effect<void, ModuleError>;
  /** Deletes an account that was created, or what is left of it. One that does not exist any more is deleted. */
  readonly terminate: (account: Account) => Effect.Effect<void, ModuleError>;
  /** Makes the limits of the account those of the product and the options. */
  readonly change: (account: Account) => Effect.Effect<void, ModuleError>;
  /**
   * Gives an account to the user of another customer, at a panel where a customer is one user. The owner that the account
   * names is the new one, whose user is found or made as `create` does it, and what is kept of it still says where it is.
   * Whoever had it before gets in no more, nor does anybody whom they had let in. One that is with that user already
   * stays there. Without this, services of such a panel stay with their customers.
   */
  readonly handOver?: (account: Account) => Effect.Effect<Created, ModuleError>;
  /** Gives the account the password that it carries. */
  readonly setPassword?: (account: Account) => Effect.Effect<void, ModuleError>;
  /** Has the panel choose a new password, which it tells. */
  readonly newPassword?: (account: Account) => Effect.Effect<Redacted.Redacted, ModuleError>;
  /** The mail of the account. A panel offers all of it or nothing. */
  readonly mail?: PanelMail;
  /** Where the addresses of the website of an account lead on to. */
  readonly redirects?: PanelRedirects;
  /** The records of the domain of the account, if the panel answers for them. */
  readonly zone?: PanelZone;
  /** The backups of the account, if it can go back to one here or get one. */
  readonly backups?: PanelBackups;
  /** What else of the website its customer can look after without the panel. */
  readonly tools?: PanelTools;
  /** What the panel does with a certificate that was bought. Its own ones it gets by itself. */
  readonly certificates?: PanelCertificates;
  /** The SSH keys of the account. */
  readonly keys?: PanelKeys;
  /** Takes the account to another server of the panel, if the panel can do that. */
  readonly relocation?: PanelRelocation;
  /**
   * What the account uses of its server. A product can have a price for it. So
   * traffic is what a counter of the panel shows, which grows until it begins
   * anew, and never what came since the last call.
   */
  readonly usage?: (account: Held) => Effect.Effect<Usage, ModuleError>;
  /** What takes the space that the account uses. This is asked only when somebody wants to know it. */
  readonly space?: (account: Held) => Effect.Effect<SpaceUse, ModuleError>;
  /** What the machine of the account does now. This is asked every minute for as long as somebody looks at it. */
  readonly machine?: (account: Held) => Effect.Effect<MachineState, ModuleError>;
  /**
   * What the machine of the account did in the last hour, day, week or month, in as small parts as the panel has, in any
   * order. wsctl makes averages of them.
   */
  readonly course?: (account: Held, span: CourseSpan) => Effect.Effect<ReadonlyArray<MachineMoment>, ModuleError>;
  /**
   * How many addresses the account is to have of those that the operator gives out, by its product and its options. wsctl
   * has them ready when it is made or changed, and takes back what is too much once the change is done. A panel without it
   * has addresses of its own.
   */
  readonly addressCount?: (account: Account) => Effect.Effect<AddressCount, ModuleError>;
  /** Has an address of a machine lead back to a name, or without one to that which it had at first. */
  readonly nameAddress?: (account: Held, address: string, name: HostName | null) => Effect.Effect<void, ModuleError>;
  /**
   * Lets the connections of a machine through that are to get through, and stops the others, outside of the machine, so
   * that nobody on it can change that. What answers to a connection that was let through has to get through. It stays so
   * until the next call, also while the machine is off or made anew. Then `machine` tells which get through.
   */
  readonly letThrough?: (account: Held, connections: MachineConnections) => Effect.Effect<void, ModuleError>;
  /** Has the provider let somebody to the screen and the keyboard of a machine, once. Without it, there is no console. */
  readonly console?: (account: Held) => Effect.Effect<ConsoleAccess, ModuleError>;
  /**
   * Connects to an address of its own server that `console` has given, where that lets in only whoever shows what wsctl
   * has and no browser may get. wsctl then passes on what comes through there, and looks at none of it.
   */
  readonly relay?: (account: Held, url: URL) => Effect.Effect<Socket, ModuleError, Scope.Scope>;
  /** A link that signs the customer in, once. A panel may bind it to the address of whoever asked for it. */
  readonly login?: (account: Held, to: Shortcut | null, address: string) => Effect.Effect<URL, ModuleError>;
  /** What can be done to a machine, as the description of its panel says. */
  readonly act?: Readonly<Partial<Record<MachineAction, (account: Account) => Effect.Effect<void, ModuleError>>>>;
  /** What only this panel does, by the names that it has for that. */
  readonly deeds?: Readonly<Record<string, PanelDeed | undefined>>;
  /**
   * Hears until when the account is paid for: once it is made, with each payment for its next term, and when that is moved
   * or taken back, so the day may be earlier than the last one. Nothing if it is not paid for by the term, or if no term
   * is left to pay for. For a licence or whatever else the operator buys elsewhere for as long.
   */
  readonly paidUntil?: (account: Account, day: CalendarDate | null) => Effect.Effect<void, ModuleError>;
  /** Makes the links of wsctl in the account these, in this order. The links of others stay. */
  readonly links?: (account: Account, links: ReadonlyArray<Link>) => Effect.Effect<void, ModuleError>;
}

/** How the core reaches a panel of any kind. A driver itself is given servers whose port is known. */
export interface PanelDriver<At extends Server = Server> {
  /** Whether it can be reached and lets wsctl in. */
  readonly test: (server: At) => Effect.Effect<void, ModuleError>;
  /** All accounts of the server, those of resellers too, where the panel lists them. */
  readonly accounts?: (server: At) => Effect.Effect<ReadonlyArray<Listed>, ModuleError>;
  /** What the setting that is the plan of an account can name, with what an account may have then. */
  readonly packages?: (server: At) => Effect.Effect<ReadonlyArray<PanelPackage>, ModuleError>;
  /** The name servers that domains of its accounts are led to, unless staff say others. */
  readonly nameservers?: (server: At) => Effect.Effect<ReadonlyArray<HostName>, ModuleError>;
  /**
   * A link that signs staff in to the panel itself as the user of wsctl, once.
   * A panel may bind it to the address of whoever asked for it.
   */
  readonly signIn?: (server: At, address: string) => Effect.Effect<URL, ModuleError>;
  readonly open: (server: At, settings: Schema.Json) => Effect.Effect<Panel, ModuleError>;
}

/** What a panel is, apart from its servers, before anything is said of it. */
export interface Nature {
  /** The port on which it answers unless staff name another. */
  readonly port: number;
  /** The longest name of an account. */
  readonly usernameLength: number;
  /** Beginnings of names that the panel keeps to itself. */
  readonly reservedPrefixes: ReadonlyArray<string>;
  /**
   * Whether a customer is one user there, who gets into all that is theirs. Otherwise each account has a user of its
   * own, who goes with it.
   */
  readonly oneUser: boolean;
  /** Whether an account of a product with these settings gets an address of its own, and not that of its server. */
  readonly hasOwnAddress: (settings: Schema.Json) => boolean;
  /** Whether a machine of a product with these settings can be made with an SSH key. */
  readonly takesKey: (settings: Schema.Json) => boolean;
  /** The setting that names the plan of an account, at panels where the operator sets up plans. */
  readonly plan: string | null;
  /** The languages that an account can have there. The driver is told one of them, or another that it leaves out. */
  readonly languages: ReadonlyArray<Language>;
  /** What options of a product may set: settings, which they override, limits, and add-on plans. */
  readonly options: ReadonlyArray<string>;
  /** The settings that say which operating system a machine gets. */
  readonly systems: ReadonlyArray<string>;
  /** The hosts of the provider to which a browser connects for the console of a machine. It is let to no other. */
  readonly consoleHosts: ReadonlyArray<string>;
  /** What staff, and customers where the operator allows it, can do to a machine. */
  readonly actions: ReadonlyArray<MachineAction>;
  /** The parts of the panel that a customer can be signed in to directly. */
  readonly shortcuts: ReadonlyArray<Shortcut>;
}

/** The same with the words of its plugin for what is its own. */
interface Called extends Nature {
  readonly access: PanelAccess;
  /** What it does on request that other panels do not know. */
  readonly deeds: ReadonlyArray<Deed>;
  /** What it keeps with each account that staff see and can put right. */
  readonly kept: ReadonlyArray<KeptValue>;
}

/** A panel or hypervisor of a plugin. */
export interface PanelModule extends Module<Called> {
  readonly driver: PanelDriver;
}
