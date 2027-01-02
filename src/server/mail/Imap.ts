/** Opens mailboxes by IMAP. */
import { Array, Effect, Layer, Option, Order, Predicate, Schema, Stream } from "effect";
import { type FetchMessageObject, ImapFlow, type SearchObject } from "imapflow";

import { failureIn } from "../modules/Http.ts";
import { ModuleError, refused, unreachable } from "../modules/ModuleError.ts";
import { atServer, authOf, explainedBy, hostOf, type Login, patience, wrongEncryption } from "./Login.ts";
import { Mailboxes } from "./Mailboxes.ts";

const Failure = Schema.Struct({
  authenticationFailed: Schema.optional(Schema.Boolean),
  /** What the server said. */
  responseText: Schema.optional(Schema.String),
  code: Schema.optional(Schema.String),
  /** That there is no STARTTLS. */
  tlsFailed: Schema.optional(Schema.Boolean),
  message: Schema.String,
});

const explain = ({ authenticationFailed = false, message, responseText }: typeof Failure.Type) =>
  new ModuleError({ reason: authenticationFailed ? "Refused" : "Unreachable", detail: responseText ?? message });

const attempt = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: explainedBy(Failure, explain) });

const connect = (client: ImapFlow, login: Login) =>
  Effect.tryPromise({
    try: () => client.connect(),
    catch: explainedBy(Failure, (failure) => {
      const { code, message, tlsFailed = false } = failure;
      const signs = { message, refusesStartTls: tlsFailed, isSilent: code === "GREETING_TIMEOUT" };
      return Option.getOrElse(wrongEncryption(login, signs), () =>
        explain({ ...failure, message: failureIn(login.hostname, message) }),
      );
    }),
  }).pipe(atServer(login));

/** How many mails are looked at in one go. */
const most = 50;

/** In bytes. Nothing that is asked for is longer, so a server that sends more is not listened to. */
const largest = 48 * 1024 * 1024;

const clientOf = (login: Login) => {
  const client = new ImapFlow({
    ...hostOf(login),
    port: login.port,
    secure: login.encryption === "implicit",
    ...(login.encryption === "implicit" ? {} : { doSTARTTLS: login.encryption === "starttls" }),
    ...authOf(login),
    ...patience,
    clientInfo: { name: "wsctl" },
    logger: false,
    disableAutoIdle: true,
    maxLiteralSize: largest,
    maxLineLength: largest,
    maxResponseSize: 2 * largest,
  });
  // Whatever is asked of a connection that breaks fails as well, and says so.
  client.on("error", () => undefined);
  return client;
};

/** Opens the inbox of an account until the scope ends. */
const enter = Effect.fnUntraced(function* (login: Login, options: { readonly readOnly: boolean }) {
  const client = yield* Effect.acquireRelease(
    Effect.sync(() => clientOf(login)),
    (opened) => Effect.ignore(attempt(() => (opened.usable ? opened.logout() : Promise.resolve(opened.close())))),
  );
  yield* Effect.onInterrupt(connect(client, login), () => Effect.sync(() => client.close()));
  return { client, inbox: yield* attempt(() => client.mailboxOpen("INBOX", options)) };
});

/** How long mails are. */
const sizesOf = (
  client: ImapFlow,
  uids: ReadonlyArray<number>,
): Effect.Effect<ReadonlyArray<Pick<FetchMessageObject, "size" | "uid">>, ModuleError> =>
  Array.isReadonlyArrayNonEmpty(uids)
    ? attempt(() =>
        client.fetchAll(Array.join(Array.map(uids, globalThis.String), ","), { uid: true, size: true }, { uid: true }),
      )
    : Effect.succeed([]);

/** The beginning of a mail, or all of it if it is not longer. */
const reading = (client: ImapFlow) => (uid: number, bytes: number) =>
  Effect.map(
    attempt(() => client.fetchOne(`${uid}`, { source: { start: 0, maxLength: bytes } }, { uid: true })),
    (mail) =>
      mail === false || Predicate.isUndefined(mail.source) ? Option.none() : Option.some(new Uint8Array(mail.source)),
  );

const unlisted = unreachable("The mails of this mailbox cannot be listed.");

/**
 * The mails in the inbox of an account that fit a query, the last one first, as they are read. The connection lasts as long as the
 * stream, and nothing in the mailbox is changed.
 */
export const searched = (
  login: Login,
  query: SearchObject,
  limits: { readonly largest: number; readonly most: number },
): Stream.Stream<Uint8Array, ModuleError> =>
  Stream.unwrap(
    Effect.gen(function* () {
      const { client } = yield* enter(login, { readOnly: true });
      const found = yield* attempt(() => client.search(query, { uid: true }));
      if (!Array.isArray(found)) return yield* unlisted;
      const uids = Array.take(Array.sort(found, Order.flip(Order.Number)), limits.most);
      return Stream.fromIterable(Array.chunksOf(uids, most)).pipe(
        Stream.mapEffect((some) => sizesOf(client, some)),
        Stream.flatMap((sizes) =>
          Stream.fromIterable(
            Array.sort(
              Array.filter(sizes, ({ size = 0 }) => size <= limits.largest),
              Order.mapInput(Order.flip(Order.Number), ({ uid }: Pick<FetchMessageObject, "uid">) => uid),
            ),
          ),
        ),
        Stream.mapEffect(({ uid }) => reading(client)(uid, limits.largest)),
        Stream.flatMap((mail) => Stream.fromIterable(Option.toArray(mail))),
      );
    }),
  );

/** Finds out whether a mail server lets wsctl into the inbox of an account. */
export const knock = (login: Login) => Effect.scoped(Effect.asVoid(enter(login, { readOnly: true })));

const open = Effect.fn("Imap.open")(function* (login: Login) {
  const {
    client,
    inbox: { readOnly, uidValidity },
  } = yield* enter(login, { readOnly: false });
  if (readOnly === true) return yield* refused("Nothing can be deleted from this mailbox.");
  return {
    validity: uidValidity,
    besides: Effect.fnUntraced(function* (known: ReadonlyArray<number>) {
      const found = yield* attempt(() => client.search({ deleted: false }, { uid: true }));
      if (!Array.isArray(found)) return yield* unlisted;
      const uids = Array.sort(Array.difference(found, known), Order.Number);
      const first = Array.take(uids, most);
      const sizes = yield* sizesOf(client, first);
      return {
        mails: Array.map(
          Array.sortWith(sizes, ({ uid }) => uid, Order.Number),
          ({ size = 0, uid }) => ({ uid, size }),
        ),
        isMore: uids.length > most,
        gone: Array.difference(known, found),
      };
    }),
    read: reading(client),
    isOpen: Effect.sync(() => client.usable),
    remove: (uid: number) =>
      Effect.flatMap(
        attempt(() => client.messageDelete(`${uid}`, { uid: true })),
        (isDone) => (isDone ? Effect.void : unreachable("A mail cannot be deleted from the mailbox.")),
      ),
  };
});

export const layer = Layer.succeed(Mailboxes, Mailboxes.of({ open }));
