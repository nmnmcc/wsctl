/** A letter as mail servers and mail programs read it. */
import { Array, Option, String } from "effect";

import type { Email } from "#domain/Text";

import type { Letter } from "./Mailer.ts";

/** What the library that writes letters down wants to be told. Without an address of its own it comes from `from`. */
export const mailOf = (from: Email, letter: Letter) => {
  const domain = String.replace(/^.*@/, "")(from);
  const nameOf = (id: string) => `<${id}@${domain}>`;
  return {
    messageId: nameOf(letter.id),
    ...Option.match(Array.head(letter.references), {
      onNone: () => ({}),
      onSome: (thread) => ({ inReplyTo: nameOf(thread), references: Array.map(letter.references, nameOf) }),
    }),
    from: { name: letter.from.name, address: letter.from.address ?? from },
    to: { name: letter.to.name ?? "", address: letter.to.address },
    cc: [...letter.copies],
    ...(letter.replyTo === null ? {} : { replyTo: letter.replyTo }),
    subject: letter.subject,
    text: letter.text,
    html: letter.html,
    attachments: Array.map(letter.enclosures, ({ name, type, content }) => ({
      filename: name,
      contentType: type,
      content: Buffer.from(content),
    })),
    headers: {
      "Auto-Submitted": "auto-generated",
      "Content-Language": letter.language,
      ...(letter.unsubscribe === null
        ? {}
        : {
            "List-Unsubscribe": `<${letter.unsubscribe.href}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }),
    },
  };
};
