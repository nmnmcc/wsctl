/** What stands above a letter: whom it is from and for, by which name it is known, and what programs do with it. */
import { Array, DateTime, Option, Predicate, Record, String } from "effect";

import type { Letter } from "./Mailer.ts";

/**
 * The names by which programs know a letter, and those to which it belongs. It answers the first of these, unless that is
 * its own name, which a letter has there so that it is found by it.
 */
export const namesIn = (from: string, { id, references }: Letter) => {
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

export const headersOf = ({ language, unsubscribe }: Letter): Readonly<Record<string, string>> => ({
  "Auto-Submitted": "auto-generated",
  "Content-Language": language,
  ...(unsubscribe !== null && {
    "List-Unsubscribe": `<${unsubscribe.href}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  }),
});

export const senderOf = <From extends string>(from: From, letter: Letter) => ({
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

/** A letter of which the log says from where and when it went. */
export interface Past {
  readonly letter: Letter;
  readonly at: DateTime.Utc;
}

export const pastOf = ({ at, letter }: Past) => ({
  ...mailOf(letter.from.address ?? "", letter),
  date: DateTime.toDateUtc(at),
});

const boxOf = ({ address, name }: { readonly name: string; readonly address: string }) =>
  name === "" ? address : address === "" ? name : `${name} <${address}>`;

/** The lines that stand above it, as people read them. */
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
