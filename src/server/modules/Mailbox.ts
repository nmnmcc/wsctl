/**
 * How drivers speak to systems that are told of something by mail, and answer by mail: through a mailbox that the operator
 * has at some mail server. Whoever knows its address can write to it, so nothing in it is true because it is there.
 */
import { Context, type Effect, Layer, type Redacted, Stream, String } from "effect";
import type { NonEmptyReadonlyArray } from "effect/Array";

import type { CalendarDate } from "#domain/CalendarDate";
import type { Email } from "#domain/Text";
import { unanswered } from "#domain/Unanswered";

import type { Enclosure } from "../mail/Enclosures.ts";
import { type ModuleError, unreachable } from "./ModuleError.ts";

/** A mail server, which speaks TLS from the first byte. */
export interface Server {
  readonly hostname: string;
  readonly port: number;
}

/** A mailbox of the operator, and how wsctl is let into it. */
export interface Account {
  /** From where its mails come. */
  readonly address: Email;
  /** Through which server it sends, by SMTP. */
  readonly smtp: Server;
  /** On which one its mails lie, by IMAP. */
  readonly imap: Server;
  readonly user: string;
  readonly password: Redacted.Redacted;
}

/** A mail to a system, with one file. */
export interface Letter {
  /** By what its Message-ID begins, before the domain of the account. */
  readonly id: string;
  readonly to: Email;
  readonly subject: string;
  readonly text: string;
  readonly file: Enclosure;
}

/** The Message-ID of a letter, as answers to it name it. */
export const messageIdOf = ({ address }: Pick<Account, "address">, id: string): string =>
  `<${id}@${String.replace(/^.*@/, "")(address)}>`;

/** A mail that lies in a mailbox. Every word of it comes from outside. */
export interface Mail {
  /** Their names are in small letters. One can be there several times, the topmost first. */
  readonly headers: ReadonlyArray<{ readonly name: string; readonly value: string }>;
  /** Without the text of the mail. What has no name is called nothing. */
  readonly files: ReadonlyArray<Enclosure>;
  /** The mails that lie in this one as a whole, each with files of its own. */
  readonly enclosed: ReadonlyArray<Mail>;
}

/** Which mails are meant. */
export interface Wanted {
  /** The day on which the first of them has arrived, by the clock of the mail server. */
  readonly since: CalendarDate;
  /** What one of their headers contains, by its name. It is enough if one of these is true. */
  readonly among: NonEmptyReadonlyArray<{ readonly header: string; readonly contains: string }>;
}

export class Mailbox extends Context.Service<
  Mailbox,
  {
    /** Finds out whether both servers let wsctl in, and sends nothing. */
    readonly check: (account: Account) => Effect.Effect<void, ModuleError>;
    /** Sends a letter. What the mail server refuses for good is refused, and everything else may work later. */
    readonly send: (account: Account, letter: Letter) => Effect.Effect<void, ModuleError>;
    /**
     * Reads mails and leaves them as they are, the last one first. One that is larger than 8 MiB or that cannot be read is passed
     * over, and there are no more than 10,000.
     */
    readonly read: (account: Account, wanted: Wanted) => Stream.Stream<Mail, ModuleError>;
  }
>()("wsctl/server/modules/Mailbox") {}

const silent = ({ hostname: host }: Server) => unreachable(unanswered("disconnected", { host }));

/** Mail servers that do not answer. */
export const none = Layer.succeed(
  Mailbox,
  Mailbox.of({
    check: ({ smtp }) => silent(smtp),
    send: ({ smtp }) => silent(smtp),
    read: ({ imap }) => Stream.fromEffect(silent(imap)),
  }),
);
