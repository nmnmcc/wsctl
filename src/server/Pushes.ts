/**
 * Notices about the network in the browsers of the owners of accounts, beside
 * the mails about the same. A browser says where its maker takes them, and
 * takes them from the key alone with which it has agreed to them.
 */
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { Array, Effect, Match, Option, Redacted, Schema, String, Struct } from "effect";
import { Signature } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { Jwk } from "effect/jose";

import { NotFound } from "#domain/Errors";
import type { CustomerId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import type { NetworkMessage } from "#domain/Message";
import type { BrowserChoice, PushNotice } from "#domain/Pushes";

import { Actor } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { push } from "./Jobs.ts";
import { shown } from "./look/Address.ts";
import * as Pushing from "./modules/Pushing.ts";
import { Account, asked, inquiry, known, Office, officeWording, operation } from "./Operation.ts";
import { Vault } from "./security/Vault.ts";
import { networkIssuePage, plainReader, Site } from "./Site.ts";
import { type Wording, wordingFor } from "./Wording.ts";

const { customers, pushBrowsers, pushKeys } = tables;

/** So many browsers of an account get notices. Of more, those that came first are gone by now. */
const most = 10;

const seal = (bytes: Uint8Array) => Vault.use((vault) => vault.seal("push", Redacted.make(Base64Url.encode(bytes))));

const opened = (sealed: Uint8Array) =>
  Effect.map(
    Vault.use((vault) => vault.tryOpen("push", sealed)),
    Option.flatMap((text) =>
      Option.map(Schema.decodeOption(Schema.Uint8ArrayFromBase64Url)(Redacted.value(text)), Redacted.make),
    ),
  );

const kept = Database.use(({ read }) => read.query.pushKeys.findFirst());

/** The key by which the makers of browsers know wsctl, made when somebody needs it first. */
export const key = Effect.gen(function* () {
  const writer = yield* Writer;
  const before = yield* kept;
  if (before !== undefined) {
    if (Option.isSome(yield* opened(before.sealed))) return { key: before.publicKey };
    // Its secret half cannot be read any more, and without that nothing can be sent to who has agreed to it.
    yield* writer.delete(pushBrowsers);
    yield* writer.delete(pushKeys).where(eq(pushKeys.publicKey, before.publicKey));
  }
  const { privateKey, publicKey } = yield* Signature.Signature.use((signature) =>
    signature.generateKeyPair(Signature.ecdsaP256),
  ).pipe(
    Effect.flatMap((pair) =>
      Effect.all({ privateKey: Signature.toBytes(pair.privateKey), publicKey: Signature.toBytes(pair.publicKey) }),
    ),
    Effect.orDie,
  );
  // Somebody else may have made one at the same moment, which counts then.
  yield* writer
    .insert(pushKeys)
    .values({ publicKey, sealed: yield* seal(privateKey) })
    .onConflictDoNothing();
  const { publicKey: made } = yield* known(kept);
  return { key: made };
}).pipe(Effect.withSpan("Pushes.key"));

/** Where the browsers of whoever acts take notices for the account. */
export const mine = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const actor = yield* Actor;
  if (actor._tag !== "User") return [];
  const found = yield* read.query.pushBrowsers.findMany({
    where: { customerId: customer.id, userId: actor.id },
    columns: { endpoint: true },
  });
  return Array.map(found, Struct.get("endpoint"));
}).pipe(Effect.withSpan("Pushes.mine"));

/** Has the browser of the owner show notices about the network, or no more of them. */
export const choose = Effect.fn("Pushes.choose")(function* ({ endpoint, isReader, publicKey, secret }: BrowserChoice) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { now } = yield* Office;
  const actor = yield* Actor;
  // Staff who are in the account in the place of its owner get nothing from there afterwards.
  if (actor._tag !== "User") return yield* new NotFound();
  const { id: customerId } = customer;
  const ofAccount = eq(pushBrowsers.customerId, customerId);
  if (!isReader) {
    yield* writer.delete(pushBrowsers).where(and(ofAccount, eq(pushBrowsers.endpoint, endpoint)));
    return undefined;
  }
  const agreed = { userId: actor.id, publicKey, secret: yield* seal(secret), agreedAt: now };
  yield* writer
    .insert(pushBrowsers)
    .values({ customerId, endpoint, ...agreed })
    .onConflictDoUpdate({ target: [pushBrowsers.customerId, pushBrowsers.endpoint], set: agreed });
  const latest = read
    .select({ id: pushBrowsers.id })
    .from(pushBrowsers)
    .where(ofAccount)
    .orderBy(desc(pushBrowsers.agreedAt), desc(pushBrowsers.id))
    .limit(most);
  yield* writer.delete(pushBrowsers).where(and(ofAccount, notInArray(pushBrowsers.id, latest)));
  return undefined;
});

/** Tells the browsers of the owners of some accounts what is new. Whoever does not own one any more hears nothing. */
export const tell = Effect.fn("Pushes.tell")(function* (accounts: ReadonlyArray<CustomerId>, message: NetworkMessage) {
  const { read } = yield* Database;
  const browsers = yield* read
    .select({ id: pushBrowsers.id })
    .from(pushBrowsers)
    .innerJoin(customers, and(eq(customers.id, pushBrowsers.customerId), eq(customers.ownerId, pushBrowsers.userId)))
    .where(inArray(customers.id, [...accounts]));
  yield* Effect.forEach(browsers, ({ id }) => push(id, message), { discard: true });
});

/** In characters. Browsers show less, and what is sent has to fit into a few thousand bytes. */
const longest = 300;

const issueOf = Match.type<NetworkMessage>().pipe(
  Match.tagsExhaustive({
    IssueTold: Effect.fnUntraced(function* ({ updateId: id }) {
      const { read } = yield* Database;
      const plain = yield* plainReader;
      const { body, issue, status } = yield* asked(
        read.query.issueUpdates.findFirst({ where: { id }, with: { issue: true } }),
      );
      return {
        issue,
        title: ({ messages, translate }: Wording) =>
          messages.feed.issue(translate(issue.title), messages.vocabulary.issueStatus[status]),
        body: ({ translate }: Wording) => plain(translate(body)),
      };
    }),
    WorkAhead: Effect.fnUntraced(function* ({ issueId: id }) {
      const { read } = yield* Database;
      const { now } = yield* Office;
      const issue = yield* asked(
        read.query.networkIssues.findFirst({ where: { id, status: "scheduled", startsAt: { gt: now } } }),
      );
      return {
        issue,
        title: ({ translate }: Wording) => translate(issue.title),
        body: ({ format, messages }: Wording) => messages.feed.begins(format.instantWithZone(issue.startsAt)),
      };
    }),
    IssueSummary: Effect.fnUntraced(function* ({ issueId: id }) {
      const { read } = yield* Database;
      const plain = yield* plainReader;
      const { body, issue } = yield* asked(
        read.query.issueSummaries.findFirst({
          where: { issueId: id, publishedAt: { isNotNull: true } },
          with: { issue: true },
        }),
      );
      return {
        issue,
        title: ({ translate }: Wording) => translate(issue.title),
        body: ({ translate }: Wording) => plain(translate(body)),
      };
    }),
  }),
);

type Push = Extract<Job, { readonly _tag: "Push" }>;

/** The words of a notice for the owner of an account, and the browser that is to show it. */
const find = Effect.fnUntraced(function* ({ browserId, message }: Push) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { url } = yield* Site;
  const { customer, ...browser } = yield* asked(
    read.query.pushBrowsers.findFirst({ where: { id: browserId }, with: { customer: true } }),
  );
  const own = yield* asked(kept);
  const [privateKey, secret] = yield* Effect.all([opened(own.sealed), opened(browser.secret)]);
  if (Option.isNone(privateKey) || Option.isNone(secret) || customer.ownerId !== browser.userId) {
    return yield* new NotFound();
  }
  const { body, issue, title } = yield* issueOf(message);
  const wording = yield* wordingFor({ ...customer, region: customer.address?.country ?? null }, settings);
  const { icon } = settings;
  const { href } = yield* networkIssuePage(issue.id);
  return {
    address: { ...Struct.pick(browser, ["endpoint", "publicKey"]), secret: Redacted.value(secret.value) },
    notice: {
      title: title(wording),
      body: String.slice(0, longest)(body(wording)).toWellFormed(),
      tag: issue.id,
      // Browsers draw no vectors there.
      ...(icon !== null && icon.type !== "svg" && { icon: shown(url, icon).url }),
      data: href,
    } satisfies PushNotice,
    sender: {
      key: yield* Effect.orDie(Jwk.importPkcs8(privateKey.value, "ES256")),
      publicKey: own.publicKey,
      contact: url.href,
    },
  };
});

/** Brings a notice on its way to a browser, and forgets one that takes none any more. */
export const deliver = Effect.fn("Pushes.deliver")(function* (job: Push) {
  const { address, notice, sender } = yield* inquiry(find(job));
  if (yield* Pushing.send(sender, address, notice)) return;
  yield* operation(Writer.use((writer) => writer.delete(pushBrowsers).where(eq(pushBrowsers.id, job.browserId))));
});

/** What a notice is about, as staff call it. */
export const nameOf = Effect.fn("Pushes.nameOf")(function* ({ message }: Push) {
  const { translate } = yield* officeWording;
  const { issue } = yield* issueOf(message);
  return translate(issue.title);
});
