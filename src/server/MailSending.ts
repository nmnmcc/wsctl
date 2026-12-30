/** The way that the mails of wsctl take, whether they get away on it, and the switch that stops them all. */
import { and, gt, gte, isNotNull } from "drizzle-orm";
import { DateTime, Effect, Option, Struct } from "effect";

import { MailWay } from "#domain/MailAccounts";
import type { MailSending } from "#domain/MailAccounts";

import { beyond } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { Mailer } from "./mail/Mailer.ts";
import { tryWay } from "./mail/Trial.ts";
import * as MailAccounts from "./MailAccounts.ts";
import * as Modules from "./Modules.ts";
import { unsupported } from "./modules/ModuleError.ts";
import { audit, Office } from "./Operation.ts";
import * as Settings from "./Settings.ts";

const { emailLogs } = tables;

/**
 * What sends the mails. A service of a plugin goes before the mail account that sends, so that this one goes on as soon as
 * nobody wants the service any more, and both go before what the environment names.
 */
export const sending = Effect.gen(function* () {
  const relay = yield* Modules.firstInUse("relay");
  if (Option.isSome(relay)) return { _tag: "Relay", name: relay.value } as const;
  const { read } = yield* Database;
  const account = yield* read.query.mailAccounts.findFirst({ where: { sends: true } });
  return account === undefined ? ({ _tag: "Environment" } as const) : ({ _tag: "Account", account } as const);
}).pipe(Effect.withSpan("MailSending.sending"));
type Sending = Effect.Success<typeof sending>;

/** The route on which it sends them. The mailer knows by itself what the environment names. */
export const routeOf = Effect.fn("MailSending.routeOf")(function* (by: Sending) {
  if (by._tag === "Environment") return null;
  return by._tag === "Account"
    ? yield* MailAccounts.routeFrom(by.account)
    : ({ _tag: "Relay", relay: yield* Modules.chosen("relay", by.name) } as const);
});

export const outgoing = Effect.flatMap(sending, routeOf);

export const way = Effect.gen(function* () {
  const by = yield* sending;
  if (by._tag === "Relay") {
    const relay = yield* Effect.option(Modules.chosen("relay", by.name));
    return MailWay.cases.Relay.make({
      name: by.name,
      address: Option.getOrNull(Option.map(relay, Struct.get("from"))),
    });
  }
  if (by._tag === "Account") {
    const { address, id, service } = by.account;
    return MailWay.cases.Account.make({ id, address, service: service._tag, isOpen: MailAccounts.isOpen(by.account) });
  }
  const { usual } = yield* Mailer;
  return usual === null ? MailWay.cases.Nowhere.make({}) : MailWay.cases.Server.make(usual);
}).pipe(Effect.withSpan("MailSending.way"));

/** Whether mails get away on it. An account that waits for a consent and a service without its settings send nothing yet. */
export const isReady = MailWay.match({
  Relay: ({ address }) => address !== null,
  Account: ({ isOpen }) => isOpen,
  Server: () => true,
  Nowhere: () => false,
});

/** The address from which mails come, if any leave. */
export const sender = Effect.map(
  way,
  MailWay.match({
    Relay: ({ address }) => address,
    Account: ({ address }) => address,
    Server: ({ from }) => from,
    Nowhere: () => null,
  }),
);

/** How many mails of the last seven days have a word on what went wrong. */
const lately = Effect.fnUntraced(function* (trouble: typeof emailLogs.error) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  return yield* read.$count(
    emailLogs,
    and(isNotNull(trouble), gt(emailLogs.createdAt, DateTime.subtract(now, { days: 7 }))),
  );
});

/** How many of them did not get away. */
export const failed = lately(emailLogs.error);
/** How many of them came back. */
export const returned = lately(emailLogs.returned);

export const state = Effect.gen(function* () {
  // With time, what did not get away is too long ago to tell of.
  yield* beyond;
  const { read } = yield* Database;
  const { now, settings } = yield* Office;
  const midnight = DateTime.toUtc(DateTime.startOf(DateTime.setZone(now, settings.timeZone), "day"));
  const last = yield* read.query.emailLogs.findFirst({
    where: { sentAt: { isNotNull: true } },
    columns: { sentAt: true },
    orderBy: { id: "desc" },
  });
  return {
    way: yield* way,
    on: settings.sendMails,
    sentAt: last?.sentAt ?? null,
    today: yield* read.$count(emailLogs, gte(emailLogs.sentAt, midnight)),
    failed: yield* failed,
    returned: yield* returned,
  } satisfies MailSending;
}).pipe(Effect.withSpan("MailSending.state"));

/** Stops all mails, or lets them go out again. */
export const switchTo = Effect.fn("MailSending.switchTo")(function* (on: boolean) {
  const { sendMails } = yield* Settings.change(Struct.assign({ sendMails: on }));
  if (sendMails !== on) yield* audit({ _tag: "MailsSwitched", on });
});

/** Sends a mail to whoever asks, so that they see whether one arrives, or what the other side has against it. */
export const test = Effect.gen(function* () {
  const route = yield* outgoing;
  return yield* MailWay.match(yield* way, {
    Relay: ({ name }) => Effect.flatMap(Modules.nameOf(name), (service) => tryWay(route, service)),
    Account: ({ address }) => tryWay(route, address),
    Server: ({ address }) => tryWay(route, address),
    Nowhere: () => unsupported("There is no mail server. Add a mail account first."),
  });
}).pipe(Effect.withSpan("MailSending.test"));
