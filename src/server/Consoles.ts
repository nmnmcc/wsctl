/**
 * The consoles of machines: their screen and their keyboard, to which one browser gets for once.
 *
 * Some providers have an address for that which a browser can use by itself. Others let in only whoever shows what wsctl
 * has for their server. There the browser connects to wsctl, which connects to that server and passes on what comes, without
 * a look at it. It does so only for as long as the customer who has opened the console is signed in and has the machine.
 */
import { Array, DateTime, Duration, Effect, Option, Redacted, Schedule, Schema } from "effect";
import { Base64Url } from "effect/encoding";
import type { Socket } from "effect/socket/Socket";

import { mayAccess } from "#domain/Access";
import { NotFound } from "#domain/Errors";
import { CustomerId, ServiceId } from "#domain/Ids";
import type { ConsoleAccess } from "#domain/Machines";

import { remembering } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { logged } from "./Modules.ts";
import { ModuleError } from "./modules/ModuleError.ts";
import { auditAccount, operation, withAccount } from "./Operation.ts";
import * as Registry from "./plugins/Registry.ts";
import { about, heldOf, running, type Subject } from "./Provisioning.ts";
import { Vault } from "./security/Vault.ts";
import * as Services from "./Services.ts";
import * as Sessions from "./Sessions.ts";
import { consolePage } from "./Site.ts";

const often: Limits.Limit = { limit: 20, window: "1 hour" };

/** What the address at wsctl holds that a browser gets. Nobody else can read or make it. */
const Way = Schema.fromJsonString(
  Schema.Struct({
    customerId: CustomerId,
    serviceId: ServiceId,
    validUntil: Schema.DateTimeUtcFromString,
    url: Schema.String,
  }),
);

/** For so long the address at wsctl lets a browser in. */
const lifeOfNote = Duration.minutes(1);

/** Lets a browser through wsctl to an address at the server of the machine, which nobody reads. */
const throughHere = Effect.fnUntraced(function* ({ customerId, id }: Subject, { href }: URL) {
  const validUntil = DateTime.addDuration(yield* DateTime.now, lifeOfNote);
  const text = yield* Effect.orDie(Schema.encodeEffect(Way)({ customerId, serviceId: id, validUntil, url: href }));
  const sealed = yield* Vault.use((vault) => vault.seal("console", Redacted.make(text)));
  return yield* consolePage(Base64Url.encode(sealed));
});

/** Has the provider of a machine let somebody to its screen and keyboard, once. */
export const open = Effect.fn("Consoles.open")(function* (subject: Subject) {
  const { module, panel, serverId, service } = yield* running(subject, "look");
  if (panel.console === undefined) return yield* refuse("module_unavailable");
  yield* Limits.allow(["console", subject.id], often);
  const { password, url } = yield* panel
    .console(heldOf(service))
    .pipe(logged(module, "console", service.username, about(subject.customerId, subject.id, serverId)));
  const { consoleHosts } = (yield* Registry.panelOf(module)).nature;
  if (url.protocol !== "wss:" || (panel.relay === undefined && !Array.contains(consoleHosts, url.host))) {
    const detail = `The console is at ${url.host}, which is none of the hosts that the plugin names.`;
    return yield* new ModuleError({ reason: "Refused", detail });
  }
  yield* operation(
    withAccount(subject.customerId)(
      Effect.flatMap(Services.reference(service), (reference) => auditAccount({ _tag: "ConsoleOpened", ...reference })),
    ),
  );
  const { href } = panel.relay === undefined ? url : yield* throughHere(subject, url);
  return { url: Redacted.make(href), password } satisfies ConsoleAccess;
});

/** The hosts to which browsers connect by themselves, as far as there are servers that have any. */
export const hosts = remembering<ReadonlyArray<string>>()(
  "consoleHosts",
  Effect.gen(function* () {
    const { read } = yield* Database;
    const used = yield* read.selectDistinct({ module: tables.servers.module }).from(tables.servers);
    const kinds = yield* Effect.forEach(used, ({ module }) => Registry.panelOf(module));
    return Array.dedupe(Array.flatMap(kinds, ({ nature }) => nature.consoleHosts));
  }).pipe(Effect.orDie, Effect.withSpan("Consoles.hosts")),
);

/** Who comes with a note: the token of their session, and from where. */
interface Comer {
  readonly token: Redacted.Redacted;
  readonly ip: string;
}

/** Whether somebody is still in the account in person, and may use its machines. */
const isIn = ({ ip, token }: Comer, customerId: CustomerId) =>
  Effect.map(
    Sessions.customerOf(token, ip),
    Option.exists(
      (session) =>
        session.id === customerId &&
        session.errand === null &&
        session.website === null &&
        mayAccess(session, "services.access"),
    ),
  );

/** Passes on what comes from one side to the other, until one of them ends. */
const passing = Effect.fnUntraced(function* (from: Socket, to: Socket) {
  const { pull } = yield* from.reader;
  const { writeAll } = yield* to.writer;
  return yield* Effect.forever(Effect.flatMap(pull, writeAll));
});

/** No console is open for longer, as somebody may have forgotten it. */
const longest = "4 hours";

/**
 * The machine behind a note, as a connection to its server, and what passes everything on between that and a browser. It
 * ends when one of both ends, and within a minute after the customer is out or the machine is not theirs any more.
 */
export const relay = Effect.fn("Consoles.relay")(function* (note: string, comer: Comer) {
  const sealed = yield* Effect.mapError(Effect.fromResult(Base64Url.decode(note)), () => new NotFound());
  const opened = yield* Vault.use((vault) => vault.tryOpen("console", sealed));
  const way = yield* Option.flatMap(opened, (text) => Schema.decodeOption(Way)(Redacted.value(text))).pipe(
    Effect.fromOption,
    Effect.mapError(() => new NotFound()),
  );
  const { customerId, serviceId: id, url, validUntil } = way;
  const isLate = DateTime.isLessThan(validUntil, yield* DateTime.now);
  if (isLate || !(yield* isIn(comer, customerId))) return yield* new NotFound();
  const subject: Subject = { customerId, id };
  const { module, panel, serverId, service } = yield* running(subject, "look");
  if (panel.relay === undefined) return yield* refuse("module_unavailable");
  // A note lets one browser in, so that whoever reads the address later gets nowhere, and each connection to the machine
  // is one that `open` has counted. It is remembered for longer than it is good, as the clock of the database is another.
  const isUnused = yield* Limits.isFirst(["console note", Base64Url.encode(sealed)], Duration.times(lifeOfNote, 2));
  if (!isUnused) return yield* new NotFound();
  const machine = yield* panel
    .relay(heldOf(service), new URL(url))
    .pipe(logged(module, "relay", service.username, about(customerId, id, serverId)));
  const isTheirs = Effect.andThen(running(subject, "look"), isIn(comer, customerId)).pipe(
    Effect.catchTag(["NotFound", "Refused"], () => Effect.succeed(false)),
  );
  const isOver = isTheirs.pipe(
    Effect.repeat({ schedule: Schedule.spaced("1 minute"), until: (isStill) => !isStill }),
    Effect.delay("1 minute"),
  );
  return (browser: Socket) =>
    Effect.raceAllFirst([passing(machine, browser), passing(browser, machine), isOver]).pipe(
      Effect.timeoutOption(longest),
      // A connection that ends is no failure, whoever has ended it.
      Effect.catchTag("SocketError", () => Effect.void),
      Effect.scoped,
    );
});
