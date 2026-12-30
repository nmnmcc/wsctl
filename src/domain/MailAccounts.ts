/** Accounts at mail servers: the mailboxes that wsctl reads for the departments, and the one from which it sends. */
import { Predicate, Schema, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { DepartmentId, MailAccountId } from "./Ids.ts";
import { ModuleName, Secret } from "./Modules.ts";
import { expects, fitting } from "./Problem.ts";
import { Email, HostName, Line, OptionalLine, WebAddress } from "./Text.ts";

/**
 * How nobody else reads along. A connection is secret from the beginning, or
 * becomes so before anything is said. `none` is for a server of the own network.
 */
export const Encryption = Schema.Literals(["implicit", "starttls", "none"]);
export type Encryption = typeof Encryption.Type;

/** Where servers listen, unless they say otherwise. */
export const usualPorts = {
  imap: { implicit: 993, starttls: 143, none: 143 },
  smtp: { implicit: 465, starttls: 587, none: 25 },
} as const satisfies Record<string, Record<Encryption, number>>;

export const MailServer = Schema.Struct({
  hostname: HostName,
  /** The usual one for the encryption, if it is null. */
  port: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 }))),
  encryption: Encryption,
});
export type MailServer = typeof MailServer.Type;

/** Secrets go there, so nobody may read along. */
const EncryptedAddress = WebAddress.check(
  Schema.makeFilter(({ protocol }) => protocol === "https:", expects("web_address")),
);

/** Where the data of customers is kept, which the law may have a say in. */
const Region = Schema.Literals(["us", "eu"]);

const servers = {
  /** Empty if it is the address. */
  username: OptionalLine,
  /** From where mails are read. */
  imap: Schema.NullOr(MailServer),
  /** Through which they are sent. */
  smtp: Schema.NullOr(MailServer),
};

/**
 * Who keeps an account. Google and Microsoft let programs in only with the
 * consent of whoever it belongs to (OAuth 2), and so do some others. At
 * Microsoft, an administrator can instead let the program itself into
 * mailboxes, also into those to which nobody signs in. The last three only send.
 */
export const MailService = Schema.TaggedUnion({
  Password: servers,
  Google: { clientId: Line },
  /** A tenant is an organization, by its ID or one of its domains. */
  Microsoft: { tenant: Line, clientId: Line },
  MicrosoftApp: { tenant: Line, clientId: Line },
  Consent: { ...servers, authorizeUrl: EncryptedAddress, tokenUrl: EncryptedAddress, scope: Line, clientId: Line },
  Mailgun: { username: Line, region: Region },
  SendGrid: {},
  SparkPost: { region: Region },
});
export type MailService = typeof MailService.Type;
export const MailServiceName = Schema.Literals(Struct.keys(MailService.cases));
export type MailServiceName = typeof MailServiceName.Type;

interface Ways {
  /** From where mails are read. */
  readonly imap: MailServer | null;
  /** Through what they are sent: a mail server, or Microsoft Graph, as most organizations at Microsoft have SMTP turned off. */
  readonly sending: MailServer | "Graph" | null;
}

const at = (hostname: string, encryption: Encryption): MailServer => ({
  hostname: HostName.make(hostname),
  port: null,
  encryption,
});

const own = ({ imap, smtp }: { readonly imap: MailServer | null; readonly smtp: MailServer | null }): Ways => ({
  imap,
  sending: smtp,
});
const microsoft = (): Ways => ({ imap: at("outlook.office365.com", "implicit"), sending: "Graph" });

/** The ways of the mails of an account, as the services name them in their manuals. */
export const waysOf: (service: MailService) => Ways = MailService.match({
  Password: own,
  Google: () => ({ imap: at("imap.gmail.com", "implicit"), sending: at("smtp.gmail.com", "implicit") }),
  Microsoft: microsoft,
  MicrosoftApp: microsoft,
  Consent: own,
  Mailgun: ({ region }) => ({
    imap: null,
    sending: at(region === "eu" ? "smtp.eu.mailgun.org" : "smtp.mailgun.org", "implicit"),
  }),
  SendGrid: () => ({ imap: null, sending: at("smtp.sendgrid.net", "implicit") }),
  SparkPost: ({ region }) => ({
    imap: null,
    sending: at(region === "eu" ? "smtp.eu.sparkpostmail.com" : "smtp.sparkpostmail.com", "starttls"),
  }),
});

/** A service that lets a program in with a token, and gives one to a program that it knows by its secret. */
export type ByToken = Extract<MailService, { readonly clientId: string }>;
export const isByToken = (service: MailService): service is ByToken => "clientId" in service;

export type ByConsent = Exclude<ByToken, { readonly _tag: "MicrosoftApp" }>;

/** Whether whoever an account belongs to has to let wsctl in at the service, before it does anything. */
export const wantsConsent = (service: MailServiceName): boolean =>
  service === "Google" || service === "Microsoft" || service === "Consent";
export const isByConsent = (service: MailService): service is ByConsent => wantsConsent(service._tag);

/** The name of a key for DKIM, as it stands before `._domainkey` in the DNS. */
const label = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?";
export const DkimSelector = Schema.String.check(
  Schema.isPattern(new RegExp(`^${label}(?:\\.${label})*$`, "i"), expects("dkim_selector")),
  Schema.isMaxLength(120),
);

/** The names that services give the keys with which they sign, unless somebody has chosen others there. */
const selectors: Partial<Readonly<Record<MailServiceName, ReadonlyArray<string>>>> = {
  Google: ["google"],
  Microsoft: ["selector1", "selector2"],
  MicrosoftApp: ["selector1", "selector2"],
  SendGrid: ["s1", "s2"],
};

/** Under which names the key of an account can be. If there are none, nobody can look for it: only a mail tells it. */
export const selectorsOf = ({
  dkimSelector,
  service,
}: {
  readonly dkimSelector: string | null;
  readonly service: Pick<MailService, "_tag">;
}): ReadonlyArray<string> => (dkimSelector === null ? (selectors[service._tag] ?? []) : [dkimSelector]);

export const ReadingInterval = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 60 }));

const account = {
  address: Email,
  service: MailService,
  /** The department that gets what arrives in the mailbox. Without one it is not read. */
  departmentId: Schema.NullOr(DepartmentId),
  /** How many minutes pass until wsctl looks into the mailbox again, if it reads it. */
  readEvery: ReadingInterval,
  /** Whether wsctl sends its mails from here. Only one account does so. */
  sends: Schema.Boolean,
  /** The last day on which the service takes the secret, if it ends some day. wsctl says so two weeks before. */
  secretEndsOn: Schema.NullOr(CalendarDate),
  /** The name of the key with which its mails are signed, if it is not what is usual for the service. */
  dkimSelector: Schema.NullOr(DkimSelector),
};

type Used = Pick<Schema.Struct.Type<typeof account>, "departmentId" | "sends" | "service">;

const hasServers = [
  fitting<Used>(
    "departmentId",
    "mail_read",
    ({ departmentId, service }) => Predicate.isNull(departmentId) || Predicate.isNotNull(waysOf(service).imap),
  ),
  fitting<Used>("sends", "mail_sent", ({ sends, service }) => !sends || Predicate.isNotNull(waysOf(service).sending)),
] as const;

export const MailAccountInput = Schema.Struct({
  ...account,
  /** The password, the key, or with a consent the secret by which the service knows wsctl. */
  secret: Secret,
}).check(...hasServers);
export type MailAccountInput = typeof MailAccountInput.Type;

export const MailAccountEdit = Schema.Struct({
  ...account,
  /** Left out if it shall stay. */
  secret: Schema.optionalKey(Secret),
}).check(...hasServers);
export type MailAccountEdit = typeof MailAccountEdit.Type;

export const MailAccountView = Schema.Struct({
  ...account,
  id: MailAccountId,
  /** Whether wsctl can sign in, as far as it knows. It cannot as long as somebody has to consent. */
  isOpen: Schema.Boolean,
  /** When the mailbox was read for the last time. */
  readAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Why it could not be read, or used at all, in the words of the other system. */
  trouble: Schema.NullOr(Schema.String),
});
export type MailAccountView = typeof MailAccountView.Type;

/** Who keeps the mailbox of an address, as far as the DNS tells it: Google, Microsoft, or somebody with servers of their own. */
export const MailKeeper = Schema.Struct({
  service: Schema.Literals(["Google", "Microsoft", "Password"]),
  /** The servers of the mailbox, if they are not known by the service and the DNS names them. */
  imap: Schema.NullOr(MailServer),
  smtp: Schema.NullOr(MailServer),
});
export type MailKeeper = typeof MailKeeper.Type;

/** What a domain has in its DNS by which mail servers tell its own mails from forged ones. */
export const SenderProof = Schema.Literals(["SPF", "DKIM", "DMARC"]);
export type SenderProof = typeof SenderProof.Type;

/** One of them, with the name in the DNS and its text, or without one if there is none. */
export const SenderRecord = Schema.Struct({
  proof: SenderProof,
  name: Schema.String,
  text: Schema.NullOr(Schema.String),
});
export type SenderRecord = typeof SenderRecord.Type;

/** What the services say in their manuals that the domain has to name for them. */
const senders: Partial<Readonly<Record<MailServiceName, string>>> = {
  Google: "_spf.google.com",
  Microsoft: "spf.protection.outlook.com",
  MicrosoftApp: "spf.protection.outlook.com",
  Mailgun: "mailgun.org",
};

/**
 * The text with which an address would do where its domain has none, if a service sends its mails. From where an own
 * server sends only its keeper knows, and only the service has the key with which it signs, so there is nothing to propose.
 */
export const recordFor = (proof: SenderProof, address: Email, service: MailServiceName | null): string | null => {
  if (proof === "DMARC") return `v=DMARC1; p=none; rua=mailto:${address}`;
  const sender = service === null || proof === "DKIM" ? undefined : senders[service];
  return sender === undefined ? null : `v=spf1 include:${sender} ~all`;
};

/**
 * The way that the mails of wsctl take. A service of a plugin goes before a mail account, and that before the mail server
 * that the environment names.
 */
export const MailWay = Schema.TaggedUnion({
  /** A service of a plugin, and the address from which the mails come. Without one, its settings have to be entered anew. */
  Relay: { name: ModuleName, address: Schema.NullOr(Email) },
  /** A mail account. As long as somebody has to consent, no mail gets away. */
  Account: { ...Struct.pick(MailAccountView.fields, ["id", "address", "isOpen"]), service: MailServiceName },
  /** The mail server that the environment names, with its port, and the address from which the mails come. */
  Server: { address: Schema.String, from: Email },
  /** There is no mail server at all. Mails are only written into the log of the program. */
  Nowhere: {},
});
export type MailWay = typeof MailWay.Type;

/** Whether mails get away, and how. */
export const MailSending = Schema.Struct({
  way: MailWay,
  /** Whether they may. Otherwise they are only written down, and are not sent later. */
  on: Schema.Boolean,
  /** When the last one was sent. */
  sentAt: Schema.NullOr(Schema.DateTimeUtc),
  /** How many were sent today. */
  today: Schema.Int,
  /** How many of the last seven days did not get away. */
  failed: Schema.Int,
  /** How many of them came back. */
  returned: Schema.Int,
});
export type MailSending = typeof MailSending.Type;

/** Where whoever has consented comes back to. Services want to know it in advance. */
export const consentPath = "/api/mail-accounts/consent";
