/**
 * What customers do with the mail of a service without going to its panel. At some panels wsctl could reach every mailbox
 * of the server, so it changes only what the panel lists for this very account.
 */
import { Array, Effect, Predicate } from "effect";

import type { Activity } from "#domain/Activity";
import { NotFound } from "#domain/Errors";
import { isAmong, parting, type Passages } from "#domain/ForwardConsents";
import type { CustomerId } from "#domain/Ids";
import type {
  MailboxEdit,
  NewMailbox,
  SiteForward,
  SiteForwardsChange,
  SiteMailView,
  Unmatched,
} from "#domain/SiteMail";
import { RunningServiceStatus } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import { given } from "./database/Search.ts";
import * as ForwardConsents from "./ForwardConsents.ts";
import { mail as send } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { requireProvenActor } from "./Logins.ts";
import * as MailProfile from "./MailProfile.ts";
import { logged } from "./Modules.ts";
import { asked, auditAccount, inquiry, ofAccount, operation, withAccount } from "./Operation.ts";
import { about, atPanel, type Errand, heldOf, singly, type Subject } from "./Provisioning.ts";
import * as Reach from "./Reach.ts";
import * as Services from "./Services.ts";

/** The mail of a running service at its panel, and how the log keeps what the panel is asked. */
const mailOf = Effect.fnUntraced(function* (subject: Subject, errand: Errand) {
  const { module, panel, serverId, service } = yield* atPanel(subject, errand);
  const { domain } = service;
  if (panel.mail === undefined || Predicate.isNull(domain)) return yield* refuse("module_unavailable");
  const concern = about(subject.customerId, subject.id, serverId);
  return {
    domain,
    held: { ...heldOf(service), domain },
    keeping: (action: string, request: string) => logged(module, action, request, concern),
    mail: panel.mail,
    serverId,
    service,
  };
});

/** Whoever changes the mail of a service is the only one at its panel then. */
const changing = <A, E, R>(effect: Effect.Effect<A, E, R>, subject: Subject) => singly(subject)(effect);

/** Writes into the log of the account what became of the mail of a service. */
const note = (
  { customerId }: Subject,
  service: Services.Service,
  activity: (reference: Effect.Success<ReturnType<typeof Services.reference>>) => Activity,
) =>
  operation(
    withAccount(customerId)(
      Effect.flatMap(Services.reference(service), (reference) => auditAccount(activity(reference))),
    ),
  );

/** The mailboxes, the forwards and the rest, as the panel tells. */
export const view = Effect.fn("SiteMail.view")(function* (subject: Subject) {
  const { held, keeping, mail } = yield* mailOf(subject, "look");
  return yield* Effect.all(
    { mailboxes: mail.mailboxes(held), forwards: mail.forwards(held), unmatched: mail.unmatched(held) },
    { concurrency: "unbounded" },
  ).pipe(
    keeping("mail", held.username),
    Effect.zipWith(
      inquiry(ofAccount(subject.customerId)(ForwardConsents.beside(ForwardConsents.atService(subject.id)))),
      (all, beside): SiteMailView => ({ ...all, fates: mail.fates, ...beside }),
    ),
  );
});

/** As many services are asked for their mailboxes at once. Whoever has more finds them on the page of each. */
const mostAsked = 20;

/**
 * The mailboxes of all services of a customer. A service that has none, or whose panel does not answer, adds nothing. Each
 * counts as a look at its panel.
 */
export const allMailboxes = Effect.fn("SiteMail.allMailboxes")(function* (customerId: CustomerId) {
  const found = yield* inquiry(
    Effect.flatMap(Effect.all([Database, Reach.ofServices]), ([{ read }, isReached]) =>
      read.query.services.findMany({
        columns: { id: true },
        where: {
          customerId,
          status: { in: [...RunningServiceStatus.literals] },
          RAW: (service) => given(isReached(service)),
        },
        with: { server: { columns: { hostname: true } } },
        orderBy: { id: "asc" },
        limit: mostAsked,
      }),
    ),
  );
  yield* Limits.allowLooks(customerId, found.length);
  const all = yield* Effect.forEach(
    found,
    ({ id, server }) =>
      Predicate.isNull(server)
        ? Effect.succeed([])
        : mailOf({ customerId, id }, "look").pipe(
            Effect.flatMap(({ held, keeping, mail }) => mail.mailboxes(held).pipe(keeping("mailboxes", held.username))),
            Effect.map(Array.map(({ address }) => ({ mailbox: address, hostname: server.hostname }))),
            Effect.orElseSucceed(() => []),
          ),
    { concurrency: 5 },
  );
  return Array.flatten(all);
});

/** To whom the settings of a mailbox go is up to the customer, and need not be somebody who waits for them. */
const letters: Limits.Limit = { limit: 10, window: "1 hour" };

/** Makes a mailbox for the domain of a service. */
export const addMailbox = Effect.fn("SiteMail.addMailbox")(function* (subject: Subject, made: NewMailbox) {
  const { domain, held, keeping, mail, service } = yield* mailOf(subject, "change");
  const { customerId, id: serviceId } = subject;
  const { tells } = made;
  if (Predicate.isNotNull(tells)) {
    // Otherwise wsctl would write to anybody, for somebody who has come with any address.
    yield* operation(requireProvenActor);
    yield* Limits.allow(["mailbox settings", customerId], letters);
  }
  const address = `${made.name}@${domain}`;
  yield* mail.addMailbox(held, made).pipe(keeping("mailbox", address));
  yield* note(subject, service, (reference) => ({ _tag: "MailboxMade", ...reference, address }));
  if (Predicate.isNull(tells)) return;
  yield* operation(
    send({ _tag: "Addresses", customerId, to: [tells] }, { _tag: "MailboxSettings", serviceId, address }),
  );
}, changing);

/** The mail of a service, if this is one of its mailboxes. */
const withMailbox = Effect.fnUntraced(function* (subject: Subject, address: string, errand: Errand) {
  const found = yield* mailOf(subject, errand);
  const { held, keeping, mail } = found;
  const all = yield* mail.mailboxes(held).pipe(keeping("mailboxes", held.username));
  return Array.some(all, (one) => one.address === address) ? found : yield* new NotFound();
});

/** Gives a mailbox another password or more or less space. */
export const editMailbox = Effect.fn("SiteMail.editMailbox")(function* (
  subject: Subject,
  address: string,
  edit: MailboxEdit,
) {
  const { held, keeping, mail, service } = yield* withMailbox(subject, address, "change");
  yield* mail.editMailbox(held, address, edit).pipe(keeping("mailbox", address));
  yield* note(subject, service, (reference) => ({ _tag: "MailboxChanged", ...reference, address }));
}, changing);

/** Deletes a mailbox with all that is in it. */
export const removeMailbox = Effect.fn("SiteMail.removeMailbox")(function* (subject: Subject, address: string) {
  const { held, keeping, mail, service } = yield* withMailbox(subject, address, "change");
  yield* mail.removeMailbox(held, address).pipe(keeping("removeMailbox", address));
  yield* note(subject, service, (reference) => ({ _tag: "MailboxRemoved", ...reference, address }));
}, changing);

/**
 * Puts forwards in the place of others. Whoever reads outside the account is asked first, if somebody has to be.
 */
const writeForwards = Effect.fnUntraced(function* (
  subject: Subject,
  asks: boolean,
  wanted: (all: Passages<SiteForward>) => Effect.Effect<SiteForwardsChange, NotFound>,
) {
  const { customerId, id } = subject;
  const place = ForwardConsents.atService(id);
  const { held, keeping, mail, service } = yield* mailOf(subject, "change");
  const consents = yield* inquiry(ofAccount(customerId)(ForwardConsents.prepare(place, asks)));
  const now = yield* mail.forwards(held).pipe(keeping("forwards", held.username));
  const all = { now, awaited: consents.awaited };
  const parted = parting(all, yield* wanted(all), consents.familiar);
  yield* ForwardConsents.requireAsked(consents, parted);
  yield* mail.changeForwards(held, parted.ready).pipe(keeping("changeForwards", held.username));
  yield* operation(withAccount(customerId)(ForwardConsents.record(place, parted)));
  return yield* note(subject, service, (reference) => ({ _tag: "SiteForwardsChanged", ...reference }));
}, changing);

/** Changes forwards. One that waits for its reader is taken back like any other. */
export const changeForwards = Effect.fn("SiteMail.changeForwards")(function* (
  subject: Subject,
  change: SiteForwardsChange,
) {
  yield* writeForwards(subject, yield* ForwardConsents.isAsking, ({ awaited, now }) =>
    Array.every(change.removed, (one) => isAmong(now, one) || isAmong(awaited, one))
      ? Effect.succeed(change)
      : Effect.fail(new NotFound()),
  );
});

/** Has the mail go on to those who have agreed to that by now. */
export const passAgreed = Effect.fn("SiteMail.passAgreed")(function* (subject: Subject) {
  const agreed = yield* inquiry(
    ofAccount(subject.customerId)(ForwardConsents.agreedAt(ForwardConsents.atService(subject.id))),
  );
  if (Array.isReadonlyArrayEmpty(agreed)) return;
  yield* writeForwards(subject, false, () => Effect.succeed({ added: agreed, removed: [] }));
});

/** Says what becomes of mail to an address that nobody has. Only a mailbox of the service can get it. */
export const setUnmatched = Effect.fn("SiteMail.setUnmatched")(function* (subject: Subject, unmatched: Unmatched) {
  const { held, keeping, mail, service } = yield* unmatched._tag === "Kept"
    ? withMailbox(subject, unmatched.mailbox, "change")
    : mailOf(subject, "change");
  if (!Array.contains(mail.fates, unmatched._tag)) return yield* refuse("module_unavailable");
  yield* mail.setUnmatched(held, unmatched).pipe(keeping("unmatched", held.username));
  return yield* note(subject, service, (reference) => ({ _tag: "UnmatchedMailChanged", ...reference }));
}, changing);

/** A file from which the mail program of a telephone or a computer sets itself up for a mailbox. */
export const profile = Effect.fn("SiteMail.profile")(function* (subject: Subject, address: string) {
  const { serverId } = yield* withMailbox(subject, address, "look");
  const { hostname } = yield* inquiry(
    asked(
      Database.use(({ read }) =>
        read.query.servers.findFirst({ where: { id: serverId }, columns: { hostname: true } }),
      ),
    ),
  );
  return yield* MailProfile.make(address, hostname);
});
