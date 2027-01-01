/**
 * The mailboxes through which drivers speak to other systems, on the network. An account comes from the settings of a
 * plugin, so its servers are reached only where `Reach` admits, and at the very address that it has seen.
 */
import { Array, Data, Effect, Layer, Option, Predicate, Result, Stream } from "effect";
import { Dns, NetAddress } from "effect/net";
import PostalMime, { decodeWords, type Email as Parsed } from "postal-mime";

import { unanswered } from "#domain/Unanswered";

import { beyond } from "../database/Changes.ts";
import { barring } from "../modules/Guard.ts";
import { type Account, type Mail, Mailbox, messageIdOf, type Server } from "../modules/Mailbox.ts";
import { unreachable } from "../modules/ModuleError.ts";
import { hindranceAt, Reach } from "../security/Reach.ts";
import * as Imap from "./Imap.ts";
import type { Login } from "./Login.ts";
import * as Smtp from "./Smtp.ts";

/** In bytes. */
const largest = 8 * 1024 * 1024;
const most = 10_000;

/** How deep a mail can lie in others. Certified mail wraps the original once. */
const deepest = 3;

const bytesOf = (content: ArrayBuffer | Uint8Array | string): Uint8Array =>
  Predicate.isString(content)
    ? new TextEncoder().encode(content)
    : content instanceof Uint8Array
      ? content
      : new Uint8Array(content);

class Unreadable extends Data.TaggedError("Unreadable") {}

/** A mail in its parts, or nothing if nobody can read it. */
const parted = (source: Uint8Array, depth = 0): Effect.Effect<Option.Option<Mail>> =>
  Effect.tryPromise({
    try: () => PostalMime.parse(source, { forceRfc822Attachments: true }),
    catch: () => new Unreadable(),
  }).pipe(
    Effect.flatMap(({ attachments, headers }: Parsed) => {
      const [mails, files] = Array.partition(attachments, (file) =>
        file.mimeType === "message/rfc822" && depth < deepest ? Result.succeed(file) : Result.fail(file),
      );
      return Effect.map(
        Effect.forEach(mails, ({ content }) => parted(bytesOf(content), depth + 1)),
        (enclosed): Mail => ({
          headers: Array.map(headers, ({ key, value }) => ({ name: key, value: decodeWords(value) })),
          files: Array.map(files, ({ content, filename, mimeType }) => ({
            name: filename ?? "",
            type: mimeType,
            content: bytesOf(content),
          })),
          enclosed: Array.getSomes(enclosed),
        }),
      );
    }),
    Effect.option,
  );

export const layer = Layer.effect(
  Mailbox,
  Effect.gen(function* () {
    const { admits } = yield* Reach;
    const dns = yield* Dns.Dns;

    /** The addresses of a server, which its name can be as well. */
    const addressesOf = (hostname: string) =>
      Result.isSuccess(NetAddress.ipFromString(hostname))
        ? Effect.succeed([hostname])
        : dns.lookup(hostname).pipe(
            Effect.map(Array.map(NetAddress.formatIp)),
            Effect.timeout("30 seconds"),
            Effect.catchTags({
              DnsError: ({ reason }) => unreachable(unanswered("notLookedUp", { host: hostname, code: reason })),
              TimeoutError: () => unreachable(unanswered("late", { seconds: "30" })),
            }),
          );

    const loginTo = Effect.fnUntraced(function* ({ hostname, port }: Server, { password, user }: Account) {
      const found = yield* addressesOf(hostname);
      const address = Array.findFirst(found, (one) => admits(one, true));
      if (Option.isNone(address)) {
        const [first] = found;
        const hindrance = first === undefined ? null : hindranceAt(admits, first, true);
        const code = barring[hindrance ?? "address_out_of_reach"];
        return yield* unreachable(unanswered("notAsked", { host: hostname, code }));
      }
      return {
        hostname,
        // An address is not looked up, and no name for which a certificate could be.
        ...(address.value !== hostname && { address: address.value }),
        port,
        encryption: "implicit",
        as: { user, proof: { _tag: "Password", secret: password } },
      } satisfies Login;
    });

    return Mailbox.of({
      check: Effect.fn("Mailbox.check")(function* (account) {
        yield* beyond;
        yield* Smtp.knock(yield* loginTo(account.smtp, account));
        yield* Imap.knock(yield* loginTo(account.imap, account));
      }),
      send: Effect.fn("Mailbox.send")(function* (account, { file, id, subject, text, to }) {
        yield* beyond;
        const { address: from } = account;
        yield* Smtp.handOver(yield* loginTo(account.smtp, account), {
          messageId: messageIdOf(account, id),
          from,
          to,
          subject,
          text,
          attachments: [{ filename: file.name, contentType: file.type, content: Buffer.from(file.content) }],
        });
      }),
      read: (account, { among, since }) =>
        Stream.unwrap(
          Effect.gen(function* () {
            yield* beyond;
            const login = yield* loginTo(account.imap, account);
            const or = Array.map(among, ({ contains, header }) => ({ header: { [header]: contains } }));
            return Imap.searched(login, { deleted: false, since, or }, { largest, most }).pipe(
              Stream.mapEffect((source) => parted(source)),
              Stream.flatMap((mail) => Stream.fromIterable(Option.toArray(mail))),
            );
          }),
        ),
    });
  }),
);
