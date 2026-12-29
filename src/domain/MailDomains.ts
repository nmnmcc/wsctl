/** The domains from which mails come, and whether mail servers elsewhere can tell those mails from forged ones. */
import { Array, Schema } from "effect";

import { MailServiceName, SenderProof, SenderRecord } from "./MailAccounts.ts";
import { Body, Email } from "./Text.ts";

/** A key with which a mail was signed, as the mail names it: under which name of which domain it is in the DNS. */
export const Signature = Schema.Struct({ domain: Schema.String, selector: Schema.String });
export type Signature = typeof Signature.Type;

/** Whether a proof has held. Nothing if the mail server has not looked, or could not say for now. */
const Held = Schema.NullOr(Schema.Boolean);

/** What a mail server has noted of a mail of wsctl. */
export const Examination = Schema.Struct({
  /** The mail server that has looked, as it calls itself. */
  server: Schema.NullOr(Schema.String),
  SPF: Held,
  DKIM: Held,
  DMARC: Held,
  signatures: Schema.Array(Signature),
});
export type Examination = typeof Examination.Type;

/** How long a test mail may take before something seems to be wrong. A mailbox may be read only once an hour. In hours. */
export const patience = 2;

/**
 * How a test mail is doing. It is `late` if wsctl gets the mails of the address to which it went and had none after two
 * hours: it may lie among the spam there. Of every other address only its reader can say what has arrived.
 */
export const TrialState = Schema.Literals(["waiting", "late", "arrived"]);
export type TrialState = typeof TrialState.Type;

/** The last test mail from a domain. */
export const MailTrial = Schema.Struct({
  recipient: Email,
  sentAt: Schema.DateTimeUtc,
  /** Whether wsctl gets what arrives there. Otherwise somebody has to enter the headers of the mail. */
  isRead: Schema.Boolean,
  state: TrialState,
  /** What was found out about the last one that has arrived, which may be one from before. */
  found: Schema.NullOr(Schema.Struct({ ...Examination.fields, arrivedAt: Schema.DateTimeUtc })),
});
export type MailTrial = typeof MailTrial.Type;

export const MailDomain = Schema.Struct({
  domain: Schema.String,
  /** The address there from which mails come. */
  address: Email,
  /** Who sends them, if that is a mail account. */
  service: Schema.NullOr(MailServiceName),
  /** What the domain has in its DNS, or nothing if nobody could tell. The key of DKIM is missing if nobody knows its name. */
  records: Schema.NullOr(Schema.Array(SenderRecord)),
  trial: Schema.NullOr(MailTrial),
  /** A mailbox that wsctl reads, to which a test mail can go. */
  mailbox: Schema.NullOr(Email),
});
export type MailDomain = typeof MailDomain.Type;

/** What the domain does not have. */
export const missingProofs = ({ records }: Pick<MailDomain, "records">): ReadonlyArray<SenderProof> =>
  Array.flatMap(records ?? [], ({ proof, text }) => (text === null ? [proof] : []));

/** What did not hold the last time that a mail arrived. */
export const failedProofs = ({ trial }: Pick<MailDomain, "trial">): ReadonlyArray<SenderProof> =>
  Array.filter(SenderProof.literals, (proof) => trial?.found?.[proof] === false);

/** Where a test mail goes. */
export const MailTrialInput = Schema.Struct({ recipient: Email });

/** The headers of a mail, as mail programs show them, or the whole mail. */
export const MailHeaders = Schema.Struct({ source: Body });
