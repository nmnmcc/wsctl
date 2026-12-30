/** A letter as mail servers and mail programs read it, and in the parts for which other services ask. */
import { Array, Effect, Option, Struct } from "effect";
import MailComposer from "nodemailer/lib/mail-composer";

import type { Email } from "#domain/Text";

import { ModuleError } from "../modules/ModuleError.ts";
import type * as Relay from "../modules/Relay.ts";
import { headersOf, mailOf, namesIn, type Past, pastOf, senderOf } from "./Head.ts";
import type { Letter } from "./Mailer.ts";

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

/** A letter that has gone, as a file that mail programs open. */
export const fileOf = (past: Past) => Effect.orDie(writtenDown(pastOf(past)));

/** All of a letter that names nobody but its reader. */
export const written = (from: Email, letter: Letter) => writtenDown(mailOf(from, alone(letter)));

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
