/** A letter as mail servers and mail programs read it, and in the parts for which other services ask. */
import { Array, DateTime, Effect, Option, Predicate, Record, String, Struct } from "effect";
import MailComposer from "nodemailer/lib/mail-composer";

import type { Email } from "#domain/Text";

import { ModuleError } from "../modules/ModuleError.ts";
import type * as Relay from "../modules/Relay.ts";
import type { Letter } from "./Mailer.ts";

/**
 * The names by which programs know a letter, and those to which it belongs. It answers the first of these, unless that is
 * its own name, which a letter has there so that it is found by it.
 */
const namesIn = (from: string, { id, references }: Letter) => {
  const domain = String.replace(/^.*@/, "")(from);
  const nameOf = (one: string) => `<${one}@${domain}>`;
  return {
    own: nameOf(id),
    thread: Array.map(references, nameOf),
    answered: Option.map(
      Array.findFirst(references, (one) => one !== id),
      nameOf,
    ),
  };
};

const headersOf = ({ language, unsubscribe }: Letter): Readonly<Record<string, string>> => ({
  "Auto-Submitted": "auto-generated",
  "Content-Language": language,
  ...(unsubscribe !== null && {
    "List-Unsubscribe": `<${unsubscribe.href}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  }),
});

const senderOf = <From extends string>(from: From, letter: Letter) => ({
  name: letter.from.name,
  address: letter.from.address ?? from,
});

/** What the library that writes letters down wants to be told. Without an address of its own it comes from `from`. */
export const mailOf = <From extends string>(from: From, letter: Letter) => {
  const { answered, own, thread } = namesIn(from, letter);
  return {
    messageId: own,
    ...(Option.isSome(answered) && { inReplyTo: answered.value }),
    ...(Array.isReadonlyArrayNonEmpty(thread) && { references: thread }),
    from: senderOf(from, letter),
    to: { name: letter.to.name ?? "", address: letter.to.address },
    cc: [...letter.copies],
    ...(letter.replyTo !== null && { replyTo: letter.replyTo }),
    subject: letter.subject,
    text: letter.text,
    html: letter.html,
    attachments: Array.map(letter.enclosures, ({ name, type, content }) => ({
      filename: name,
      contentType: type,
      content: Buffer.from(content),
    })),
    headers: headersOf(letter),
  };
};

/**
 * A letter that names nobody but its reader. Services that take no other word on who gets it send it to everybody whom
 * its head names, so everyone would get it as often as there are copies.
 */
const alone = (letter: Letter): Letter => ({
  ...letter,
  to: letter.recipient === letter.to.address ? letter.to : { address: letter.recipient, name: null },
  copies: [],
});

const writtenDown = (mail: ConstructorParameters<typeof MailComposer>[0]) =>
  Effect.tryPromise({
    try: () => new MailComposer({ ...mail, disableFileAccess: true, disableUrlAccess: true }).compile().build(),
    catch: () => new ModuleError({ reason: "Refused", detail: "The letter cannot be written down." }),
  });

/** All of a letter that names nobody but its reader. */
export const written = (from: Email, letter: Letter) => writtenDown(mailOf(from, alone(letter)));

/** A letter of which the log says from where and when it went. */
export interface Past {
  readonly letter: Letter;
  readonly at: DateTime.Utc;
}

const pastOf = ({ at, letter }: Past) => ({
  ...mailOf(letter.from.address ?? "", letter),
  date: DateTime.toDateUtc(at),
});

/** The same as a file that mail programs open. */
export const fileOf = (past: Past) => Effect.orDie(writtenDown(pastOf(past)));

const boxOf = ({ address, name }: { readonly name: string; readonly address: string }) =>
  name === "" ? address : address === "" ? name : `${name} <${address}>`;

/** The lines above it, as people read them. */
export const linesOf = (past: Past): ReadonlyArray<string> => {
  const { cc, date, from, headers, inReplyTo, messageId, references = [], replyTo, subject, to } = pastOf(past);
  const lines = {
    From: boxOf(from),
    To: boxOf(to),
    Cc: Array.join(cc, ", "),
    "Reply-To": replyTo,
    Subject: subject,
    Date: date.toUTCString(),
    "Message-ID": messageId,
    "In-Reply-To": inReplyTo,
    References: Array.join(references, " "),
    ...headers,
  };
  return Array.flatMap(Record.toEntries(lines), ([name, value]) =>
    Predicate.isString(value) && value !== "" ? [`${name}: ${value}`] : [],
  );
};

/** The same in its parts. */
export const handedOver = (from: Email, letter: Letter): Relay.Letter => {
  const { answered, own, thread } = namesIn(from, letter);
  const { to } = alone(letter);
  return {
    from: senderOf(from, letter),
    to: { name: to.name ?? "", address: to.address },
    ...Struct.pick(letter, ["replyTo", "subject", "text", "html"]),
    headers: {
      "Message-ID": own,
      ...(Option.isSome(answered) && { "In-Reply-To": answered.value }),
      ...(Array.isReadonlyArrayNonEmpty(thread) && { References: Array.join(thread, " ") }),
      ...headersOf(letter),
    },
    isBulk: letter.unsubscribe !== null,
    enclosures: letter.enclosures,
    whole: written(from, letter),
  };
};
