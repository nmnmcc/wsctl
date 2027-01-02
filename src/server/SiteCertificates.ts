/**
 * The certificates that customers have bought. Their customer says for which names, and wsctl buys them of a supplier,
 * enters what proves the names where it keeps the records, has the panel of the website show what was issued, and sees to
 * the next one before the time of that is over. An authority takes its time, so each certificate is written down with what
 * comes next, and looked after until it is there.
 */
import { eq, inArray } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Equal, HashSet, Option, Predicate, Schema, Stream, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import { isRecurring, monthsOf } from "#domain/Cycle";
import { NotFound } from "#domain/Errors";
import type { CustomerId, ServiceId, SiteCertificateId } from "#domain/Ids";
import { ownRegistrant, Registrant } from "#domain/Registrant";
import {
  baseOf,
  type CertificateName,
  type CertificateOffer,
  type CertificateOrder,
  type CertificatePlace,
  type CertificateRun,
  type CertificateWay,
  isApprover,
  isFor,
  isWildcard,
  type IssuedCertificate,
  namesOf,
  type Proof,
  proofsFor,
  renewalOf,
  type SiteCertificates,
  type StaffCertificates,
} from "#domain/SiteCertificates";
import type { HostName } from "#domain/Text";
import { isLiveService, isRunningService, LiveServiceStatus } from "#domain/Vocabulary";

import { Actor, system } from "./Actor.ts";
import * as CertificateRequests from "./CertificateRequests.ts";
import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import { siteCertificates } from "./database/schema/index.ts";
import * as Delegations from "./Delegations.ts";
import * as Jobs from "./Jobs.ts";
import { exclusively } from "./Lease.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import * as Modules from "./Modules.ts";
import type { WantedCertificate } from "./modules/CertificateSupplier.ts";
import { isRefusal, unreachable } from "./modules/ModuleError.ts";
import {
  Account,
  asked,
  auditAccount,
  first,
  inPart,
  inquiry,
  known,
  ofAccount,
  Office,
  operation,
  withAccount,
} from "./Operation.ts";
import { verifyRegistrant } from "./Places.ts";
import { about, heldOf, panelNow, running, type Subject } from "./Provisioning.ts";
import { Vault } from "./security/Vault.ts";
import * as Services from "./Services.ts";

type Row = typeof siteCertificates.$inferSelect;

/** A certificate that was issued. */
type Issued = Row &
  Readonly<Record<"chain" | "issuer", string>> &
  Readonly<Record<"orderUntil" | "validFrom" | "validUntil", DateTime.Utc>>;

const isIssued = (row: Row): row is Issued =>
  row.chain !== null &&
  row.issuer !== null &&
  row.validFrom !== null &&
  row.validUntil !== null &&
  row.orderUntil !== null;

const isUnderWay = ({ step }: Pick<Row, "step">): boolean => step === "ordering" || step === "proving";

/** Two that do something about the certificate of a service wait for each other. */
const alone = ({ id }: Subject) => exclusively(`certificate:${id}`);

/** What there is of a service, with the offer of its product: the last one that was issued, and the last one of all. */
const standingOf = Effect.fnUntraced(function* (service: Services.Service) {
  const { read } = yield* Database;
  const certificate = (yield* Services.productOf(service))?.certificate ?? null;
  const all = yield* read.query.siteCertificates.findMany({
    where: { serviceId: service.id },
    orderBy: { startedAt: "desc", id: "desc" },
  });
  // A service keeps what it has if its product is for something else since.
  if (certificate === null && Array.isReadonlyArrayEmpty(all)) return yield* new NotFound();
  const last = Option.getOrNull(Array.head(all));
  return {
    service,
    certificate,
    current: Option.getOrNull(Array.findFirst(all, isIssued)),
    run: last !== null && last.step !== "done" ? last : null,
  };
});
type Standing = Effect.Success<ReturnType<typeof standingOf>>;

/** So many days more must be paid for after an order than it lasts, as its months and those of a service begin on other days. */
const margin = 14;

/** For how many months a service is paid at once. */
const paidAtOnce = ({ cycle }: Services.Service): number => (isRecurring(cycle) ? monthsOf(cycle) : 0);

/**
 * Whether a service is paid for long enough after an order that another one can be bought for it. What is paid once has one
 * order, and what costs nothing as many as it needs. What is paid in shorter spans than an order lasts is never paid so far
 * ahead: as the first time, another one is bought for it as long as it runs.
 */
const isPaidBeyond = (service: Services.Service, { months, orderUntil }: Issued): boolean => {
  if (service.cycle === "onetime") return false;
  const until = Services.paidUntil(service);
  return (
    until === null ||
    paidAtOnce(service) < months ||
    CalendarDate.daysUntil(CalendarDate.fromMidnight(orderUntil), until) > margin
  );
};

/**
 * Whether the next certificate comes of the order that is paid. Once it is time for another one, that has to last longer
 * than the one that is there.
 */
const isWithin = ({ orderUntil, validFrom, validUntil }: Issued, now: DateTime.Utc): boolean =>
  DateTime.isGreaterThan(orderUntil, now) &&
  (DateTime.isLessThan(now, renewalOf(validFrom, validUntil)) ||
    DateTime.isGreaterThan(orderUntil, DateTime.add(validUntil, { days: 1 })));

/** How the next certificate of a service can be had now. Nothing if that has to be paid first. */
const wayNow = (
  { current, service }: Pick<Standing, "current" | "service">,
  now: DateTime.Utc,
): CertificateWay | null => {
  if (current === null) return "order";
  if (isWithin(current, now)) return "reissue";
  return isPaidBeyond(service, current) ? "renewal" : null;
};

/** The websites of a customer whose panels can be given a certificate. */
const placesOf = Effect.fnUntraced(function* (customerId: CustomerId) {
  const { read } = yield* Database;
  const services = yield* read.query.services.findMany({
    where: { customerId, status: { in: [...LiveServiceStatus.literals] }, serverId: { isNotNull: true } },
    orderBy: { domain: "asc", id: "asc" },
  });
  const places = yield* Effect.forEach(services, (service) =>
    Effect.map(panelNow(service), (place): ReadonlyArray<CertificatePlace> =>
      place?.panel.certificates === undefined || service.domain === null || service.parentId !== null
        ? []
        : [{ id: service.id, domain: service.domain }],
    ),
  );
  return Array.flatten(places);
});

const issuedView = ({ id, installedAt, issuer, key, names, validFrom, validUntil }: Issued, place: HostName | null) =>
  ({
    id,
    names,
    issuer,
    validFrom,
    validUntil,
    hasKey: key !== null,
    installedAt: installedAt === null ? null : place,
  }) satisfies IssuedCertificate;

const runView = ({ id, isEntered, names, proofs, startedAt, step }: Row) =>
  ({ id, names, step, proofs, isEntered, startedAt }) satisfies CertificateRun;

/** The domain of the website at which a certificate is installed. */
const domainOf = Effect.fnUntraced(function* (row: Row | null) {
  if (row === null || row.placeId === null) return null;
  return (yield* Services.serviceFrom(row.placeId)).domain;
});

/** What there is about the certificate of a service, for its customer. */
export const view = Effect.fn("SiteCertificates.view")(function* (id: ServiceId) {
  const { now } = yield* Office;
  const service = yield* Services.serviceOf(id);
  const standing = yield* standingOf(service);
  const { certificate, current, run } = standing;
  if (certificate === null) return yield* new NotFound();
  const { customer } = yield* Account;
  const isRunning = isRunningService(service.status);
  const own = ownRegistrant(customer);
  return {
    offer: certificate.offer,
    names: namesOf(certificate.offer, service.quantity),
    domain: service.domain,
    current: current === null ? null : issuedView(current, yield* domainOf(current)),
    run: run === null ? null : runView(run),
    way: isRunning && (run === null || !isUnderWay(run)) ? wayNow(standing, now) : null,
    places: yield* placesOf(customer.id),
    applicant: Option.isNone(own) ? null : yield* Effect.orDie(Schema.encodeEffect(Registrant)(own.value)),
    renewsAt: isRunning && run === null ? (current?.nextAt ?? null) : null,
  } satisfies SiteCertificates;
});

/** The same for staff, with what they need to speak with the supplier. Nothing if the service is for something else. */
export const staffView = Effect.fn("SiteCertificates.staffView")(function* (id: ServiceId) {
  const found = yield* Effect.option(Effect.flatMap(Services.serviceFrom(id), standingOf));
  if (Option.isNone(found)) return null;
  const { certificate, current, run } = found.value;
  const last = run ?? current;
  const supplier = last?.supplier ?? certificate?.supplier;
  if (supplier === undefined) return null;
  return {
    supplier,
    current: current === null ? null : issuedView(current, yield* domainOf(current)),
    run: run === null ? null : runView(run),
    reference: last?.reference ?? null,
    trouble: last?.trouble ?? null,
    orderUntil: current?.orderUntil ?? null,
  } satisfies StaffCertificates;
});

/** What the suppliers in use sell. One that does not answer has nothing to offer now. */
export const offers = Effect.gen(function* () {
  yield* beyond;
  const suppliers = yield* inquiry(Modules.suppliersInUse);
  return yield* Effect.forEach(
    suppliers,
    (supplier) =>
      Modules.chosen("certificateSupplier", supplier).pipe(
        Effect.flatMap((opened) => opened.offers),
        Modules.logged(supplier, "offers", "", Modules.nothing),
        Effect.orElseSucceed((): ReadonlyArray<CertificateOffer> => []),
        Effect.map((found) => ({ supplier, offers: found })),
      ),
    { concurrency: "unbounded" },
  );
}).pipe(Effect.withSpan("SiteCertificates.offers"));

/** For how many months a service needs it at once: the longest of what is sold that it is paid for. */
const termOf = ({ months }: CertificateOffer, service: Services.Service): number => {
  const paid = paidAtOnce(service);
  const shortest = Array.reduce(months, months[0], (one, other) => Math.min(one, other));
  return Array.reduce(
    Array.filter(months, (some) => some <= paid),
    shortest,
    (one, other) => Math.max(one, other),
  );
};

const isSame = (some: ReadonlyArray<string>, others: ReadonlyArray<string>): boolean =>
  Equal.equals(HashSet.fromIterable(some), HashSet.fromIterable(others));

/** What a certificate is made of: the names, the request, and the key if it is made here. */
const matterOf = Effect.fnUntraced(function* (matter: CertificateOrder["matter"]) {
  if (matter._tag === "Names") {
    const { key, request } = yield* CertificateRequests.make(matter.names);
    return { names: matter.names, request, key: yield* Vault.use((vault) => vault.seal("certificate", key)) };
  }
  const { names } = yield* CertificateRequests.read(matter.request);
  return { names, request: matter.request, key: null };
});

/** Refuses names that are more than were bought, or that the supplier does not put into such a certificate. */
const allowNames = Effect.fnUntraced(function* (
  names: ReadonlyArray<CertificateName>,
  { current, service }: Standing,
  offer: CertificateOffer,
  way: CertificateWay,
) {
  if (names.length > namesOf(offer, service.quantity)) return yield* refuse("certificate_names_most");
  const { wildcards } = offer;
  if (wildcards === "none" && Array.some(names, isWildcard)) return yield* refuse("certificate_wildcard");
  if (wildcards === "only" && !Array.every(names, isWildcard)) return yield* refuse("certificate_wildcard_only");
  const isOther = way === "reissue" && current !== null && !isSame(names, current.names);
  return isOther ? yield* refuse("certificate_names_same") : undefined;
});

/** Whether a website can be given a certificate with some names. */
const placeFor = Effect.fnUntraced(function* (
  customerId: CustomerId,
  placeId: ServiceId | null,
  { key, names }: Pick<Row, "key" | "names">,
) {
  // Whoever keeps the key elsewhere has to install it there.
  if (placeId === null || key === null) return null;
  const place = yield* Effect.fromOption(
    Array.findFirst(yield* placesOf(customerId), ({ id }) => id === placeId),
    () => new NotFound(),
  );
  return isFor(names, place.domain) ? placeId : yield* refuse("certificate_place");
});

/**
 * Of whom a certificate is had. An order that is paid goes on with the supplier that has it, also if the product is
 * bought of another one since.
 */
const boughtFrom = (
  { offer, supplier }: NonNullable<Standing["certificate"]>,
  service: Services.Service,
  current: Issued | null,
  way: CertificateWay,
) => {
  if (current !== null && way === "reissue") {
    return { way, ...Struct.pick(current, ["supplier", "code", "months", "reference"]) };
  }
  const fresh = { supplier, code: offer.code, months: termOf(offer, service) };
  return current === null || current.supplier !== supplier
    ? { ...fresh, way: "order" as const }
    : { ...fresh, way, reference: current.reference };
};

/** An authority looks at each, and the supplier is asked each time. */
const often: Limits.Limit = { limit: 20, window: "1 day" };

const order = (certificateId: SiteCertificateId, serviceId: ServiceId) =>
  Jobs.Jobs.use((jobs) =>
    jobs.offer({ _tag: "Certify", certificateId, serviceId }, { id: `certify:${certificateId}` }),
  );

const noted = Effect.fnUntraced(function* (
  service: Services.Service,
  _tag:
    | "CertificateGivenUp"
    | "CertificateInstalled"
    | "CertificateIssued"
    | "CertificateKeyShown"
    | "CertificateOrdered"
    | "CertificateRefused",
  names: ReadonlyArray<string>,
) {
  yield* auditAccount({ _tag, ...(yield* Services.reference(service)), names: [...names] });
});

/** So long the next look is put off when something is ordered, in case that comes to nothing and staff are told so. */
const term = Duration.days(1);

/** Writes down a certificate that is to be had, and has it ordered. */
const begin = Effect.fnUntraced(function* (
  service: Services.Service,
  wanted: Omit<typeof siteCertificates.$inferInsert, "askedAt" | "nextAt" | "serviceId" | "startedAt" | "step">,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  // The one before is followed by this one, whatever comes of it.
  yield* writer.update(siteCertificates).set({ nextAt: null }).where(eq(siteCertificates.serviceId, service.id));
  const { id } = yield* known(
    first(
      writer
        .insert(siteCertificates)
        .values({
          ...wanted,
          serviceId: service.id,
          step: "ordering",
          startedAt: now,
          nextAt: DateTime.addDuration(now, term),
        })
        .returning({ id: siteCertificates.id }),
    ),
  );
  yield* order(id, service.id);
  yield* noted(service, "CertificateOrdered", wanted.names);
});

/** Lets the panel of the website at which a certificate is installed see to that again, as none follows there. */
const release = Effect.fnUntraced(
  function* ({ customerId }: Subject, { installedAt, placeId }: Row) {
    if (placeId === null || installedAt === null) return;
    const { module, panel, serverId, service } = yield* running({ customerId, id: placeId }, "change");
    const letGo = panel.certificates?.release;
    const { domain } = service;
    if (letGo === undefined || domain === null) return;
    yield* letGo({ ...heldOf(service), domain }).pipe(
      Modules.logged(module, "releaseCertificate", domain, about(customerId, placeId, serverId)),
    );
  },
  // A website that has ended has no certificate either.
  Effect.catchTag(["NotFound", "Refused"], () => Effect.void),
);

/** Does so for a website that another one takes the place of. If its panel does not answer, that keeps nobody from that. */
const leave = (subject: Subject, row: Row) => Effect.ignore(release(subject, row));

/** Has a certificate issued for the names that a customer wants, or once more for those that it has. */
export const request = (subject: Subject, input: CertificateOrder) =>
  Effect.gen(function* () {
    const { id } = yield* inquiry(ofAccount(subject.customerId)(Services.serviceOf(subject.id)));
    yield* Limits.allow(["certificate", id], often);
    const matter = yield* matterOf(input.matter).pipe(inPart("matter"));
    const before = yield* operation(
      withAccount(subject.customerId)(
        Effect.gen(function* () {
          const { now } = yield* Office;
          const service = yield* Services.serviceOf(subject.id);
          const standing = yield* standingOf(service);
          const { certificate, current, run } = standing;
          if (certificate === null) return yield* new NotFound();
          if (!isRunningService(service.status)) return yield* refuse("service_not_active");
          if (run !== null && isUnderWay(run)) return yield* refuse("action_in_progress");
          const way = wayNow(standing, now);
          if (way === null) return yield* refuse("certificate_unpaid");
          const { offer, supplier } = certificate;
          yield* allowNames(matter.names, standing, offer, way).pipe(inPart("matter"));
          const isFitting = input.approver === null || isApprover(input.approver, matter.names);
          if (!isFitting || !Array.contains(proofsFor(offer, matter.names), input.proof)) {
            return yield* refuse("certificate_proof");
          }
          const { customer } = yield* Account;
          const whom = Option.orElse(Option.fromNullOr(input.applicant), () => ownRegistrant(customer));
          if (Option.isNone(whom)) return yield* refuse("certificate_applicant");
          if (offer.validation !== "domain" && whom.value.organization === "") {
            return yield* refuse("certificate_organization").pipe(inPart("applicant"));
          }
          const placeId = yield* placeFor(customer.id, input.placeId, matter);
          yield* begin(service, {
            ...matter,
            ...boughtFrom({ offer, supplier }, service, current, way),
            proof: input.proof,
            approver: input.approver,
            applicant: yield* verifyRegistrant(whom.value).pipe(inPart("applicant")),
            placeId,
          });
          return current !== null && current.placeId !== placeId ? current : null;
        }),
      ),
    );
    if (before !== null) yield* leave(subject, before);
  }).pipe(alone(subject), Effect.withSpan("SiteCertificates.request"));

/** The run of a service that is under way. */
const underWay = (subject: Subject) =>
  inquiry(
    ofAccount(subject.customerId)(
      Effect.gen(function* () {
        const service = yield* Services.serviceOf(subject.id);
        const { run } = yield* standingOf(service);
        return run !== null && isUnderWay(run) ? run : yield* refuse("certificate_not_under_way");
      }),
    ),
  );

/** What is asked of a supplier about a certificate, as the log keeps it. */
const atSupplier = (subject: Subject, { supplier }: Pick<Row, "supplier">, action: string, asks: string) =>
  Modules.logged(supplier, action, asks, {
    customerId: subject.customerId,
    matters: [{ _tag: "Service", id: subject.id }],
  });

/** Has the authority look at the names again, as somebody has done what proves them. */
export const check = (subject: Subject) =>
  Effect.gen(function* () {
    const run = yield* underWay(subject);
    yield* Limits.allow(["certificate check", subject.id], often);
    const { proof, reference, step, supplier } = run;
    if (step === "proving" && reference !== null) {
      const { check: look } = yield* Modules.chosen("certificateSupplier", supplier);
      if (look !== undefined) yield* look(reference, proof).pipe(atSupplier(subject, run, "check", reference));
    }
    yield* operation(order(run.id, subject.id));
  }).pipe(alone(subject), Effect.withSpan("SiteCertificates.check"));

/** After a certificate that came to nothing, the one that is there is followed by another one a week later. */
const respite = Duration.days(7);

/** Ends a run that no certificate comes of. */
const end = Effect.fnUntraced(function* (
  { id, names, serviceId }: Row,
  _tag: "CertificateGivenUp" | "CertificateRefused",
  trouble: string | null,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  yield* writer
    .update(siteCertificates)
    .set({ step: "refused", nextAt: null, trouble })
    .where(eq(siteCertificates.id, id));
  const service = yield* Services.serviceFrom(serviceId);
  const { current } = yield* standingOf(service);
  if (current !== null) {
    const next = DateTime.max(DateTime.addDuration(now, respite), renewalOf(current.validFrom, current.validUntil));
    const nextAt = DateTime.isLessThan(next, current.validUntil) ? next : null;
    yield* writer.update(siteCertificates).set({ nextAt }).where(eq(siteCertificates.id, current.id));
  }
  yield* noted(service, _tag, names);
});

/** Whether a certificate can be given up. Nobody knows what the supplier calls one that it may have been asked for. */
const canBeGivenUp = ({ askedAt, step }: Row): boolean =>
  step === "proving" || (step === "ordering" && askedAt === null);

/** Gives up a certificate, at the supplier as well once it was ordered there. */
const abandon = Effect.fnUntraced(function* (subject: Subject, row: Row) {
  const { reference, step, supplier, way } = row;
  // One that is only issued anew belongs to an order that has a certificate, which stays.
  if (step === "proving" && reference !== null && way !== "reissue") {
    const { cancel } = yield* Modules.chosen("certificateSupplier", supplier);
    yield* cancel(reference).pipe(atSupplier(subject, row, "cancel", reference));
  }
  yield* operation(withAccount(subject.customerId)(end(row, "CertificateGivenUp", null)));
});

/** Gives up a certificate that is not there yet, such as one for a name that was written wrong. */
export const giveUp = (subject: Subject) =>
  Effect.gen(function* () {
    const run = yield* underWay(subject);
    return canBeGivenUp(run) ? yield* abandon(subject, run) : yield* refuse("action_in_progress");
  }).pipe(alone(subject), Effect.withSpan("SiteCertificates.giveUp"));

/** The certificate of a service that was issued last. */
const currentOf = (subject: Subject) =>
  inquiry(
    ofAccount(subject.customerId)(
      Effect.gen(function* () {
        const service = yield* Services.serviceOf(subject.id);
        const { current } = yield* standingOf(service);
        return { service, current: current ?? (yield* new NotFound()) };
      }),
    ),
  );

/** Has a website show the certificate from now on, and those that follow it. Without one, wsctl installs it nowhere. */
export const install = (subject: Subject, placeId: ServiceId | null) =>
  Effect.gen(function* () {
    const { current } = yield* currentOf(subject);
    yield* operation(
      withAccount(subject.customerId)(
        Effect.gen(function* () {
          const writer = yield* Writer;
          const place = yield* placeFor(subject.customerId, placeId, current);
          yield* writer
            .update(siteCertificates)
            .set({ placeId: place, installedAt: null, trouble: null })
            .where(eq(siteCertificates.id, current.id));
          if (place !== null) yield* order(current.id, subject.id);
        }),
      ),
    );
    if (placeId !== current.placeId) yield* leave(subject, current);
  }).pipe(alone(subject), Effect.withSpan("SiteCertificates.install"));

/** The certificate with those above it, as a file for a web server. */
export const file = Effect.fn("SiteCertificates.file")(function* (subject: Subject) {
  const { current } = yield* currentOf(subject);
  const [name = subject.id] = current.names;
  const content = new TextEncoder().encode(current.chain);
  return { content: Stream.succeed(content), name: `${baseOf(name)}.pem`, type: "application/x-pem-file" };
});

/** The key of a certificate, which is made here. The log says that somebody has seen it. */
export const showKey = Effect.fn("SiteCertificates.showKey")(function* (subject: Subject) {
  const { current, service } = yield* currentOf(subject);
  const { key, names } = current;
  if (key === null) return yield* new NotFound();
  const shown = yield* Vault.use((vault) => vault.open("certificate", key));
  yield* operation(withAccount(subject.customerId)(noted(service, "CertificateKeyShown", names)));
  return { key: shown };
});

/** How long wsctl waits until it looks again: soon while somebody is likely to sit in front of it, and later less often. */
const pauseOf = ({ startedAt }: Row, now: DateTime.Utc): Duration.Duration => {
  const since = DateTime.distance(startedAt, now);
  if (Duration.isLessThan(since, Duration.hours(1))) return Duration.minutes(2);
  return Duration.isLessThan(since, Duration.days(1)) ? Duration.minutes(20) : Duration.hours(3);
};

/** Records that were entered here are seen within minutes. After this long, somebody has to look. */
const patience = Duration.hours(12);

/** The names of a certificate, in a word that staff know it by. */
export const nameOf = Effect.fn("SiteCertificates.nameOf")(function* (id: SiteCertificateId) {
  const { read } = yield* Database;
  const { names } = yield* asked(read.query.siteCertificates.findFirst({ columns: { names: true }, where: { id } }));
  return Array.join(names, ", ");
});

/** A row as it is now, for whoever goes on with it. */
const rowOf = (id: SiteCertificateId) =>
  Database.use(({ read }) => read.query.siteCertificates.findFirst({ where: { id } })).pipe(asked, inquiry);

const revise = ({ id }: Row, values: Partial<typeof siteCertificates.$inferInsert>) =>
  operation(Writer.use((writer) => writer.update(siteCertificates).set(values).where(eq(siteCertificates.id, id))));

/** Whether there is something to do at once, or only later. */
type Next = "later" | "now";
const atOnce: Next = "now";
const later: Next = "later";

/** Has the supplier issue a certificate. That it is asked is written down before, as nothing may be bought twice. */
const buy = Effect.fnUntraced(function* (subject: Subject, row: Row) {
  const { applicant, approver, askedAt, code, id, months, names, proof, reference, request: text, supplier, way } = row;
  const opened = yield* Modules.chosen("certificateSupplier", supplier);
  const wanted: WantedCertificate = {
    code,
    months,
    names,
    request: text,
    proof,
    approver,
    applicant,
    key: id,
    askedAt,
  };
  const { now } = yield* inquiry(Office);
  yield* revise(row, { askedAt: now });
  const { order: purchase, reissue, renew } = opened;
  const ask =
    way === "reissue" && reference !== null
      ? reissue(reference, wanted)
      : way === "renewal" && reference !== null && renew !== undefined
        ? renew(reference, wanted)
        : purchase(wanted);
  const answer = yield* ask.pipe(
    atSupplier(subject, row, way, Array.join(names, " ")),
    // What was refused was not bought, so that it can be given up, or asked for as if it were the first time.
    Effect.tapErrorTag("ModuleError", (problem) =>
      isRefusal(problem) ? revise(row, { trouble: problem.detail, askedAt }) : Effect.void,
    ),
  );
  yield* revise(row, { step: "proving", reference: answer, trouble: null });
  return atOnce;
});

/** Enters the records that prove the names, where wsctl keeps those of a domain. Answers whether all of them are there now. */
const enterAll = Effect.fnUntraced(function* ({ customerId }: Subject, proofs: ReadonlyArray<Proof>) {
  const entered = yield* Effect.forEach(proofs, (proof) =>
    proof._tag === "Record"
      ? Effect.orElseSucceed(Delegations.enter(customerId, proof), () => false)
      : Effect.succeed(false),
  );
  return Array.every(entered, (isThere) => isThere);
});

/** Writes down what proves the names, and tells the customer if that is for them to do. */
const prove = Effect.fnUntraced(function* (subject: Subject, row: Row, proofs: ReadonlyArray<Proof>) {
  // Those of names that are proven are asked for no more.
  const added = Array.filter(proofs, (proof) => !Array.some(row.proofs, (one) => Equal.equals(one, proof)));
  const isFirst = Array.isReadonlyArrayEmpty(row.proofs);
  const isEntered = Array.isReadonlyArrayEmpty(added)
    ? row.isEntered
    : (yield* enterAll(subject, added)) && (isFirst || row.isEntered);
  yield* operation(
    withAccount(subject.customerId)(
      Effect.gen(function* () {
        const { now } = yield* Office;
        const isLate = Duration.isGreaterThan(DateTime.distance(row.startedAt, now), patience);
        const tells = Array.isReadonlyArrayNonEmpty(proofs) && row.toldAt === null && (!isEntered || isLate);
        const writer = yield* Writer;
        yield* writer
          .update(siteCertificates)
          .set({
            proofs: [...proofs],
            isEntered,
            toldAt: tells ? now : row.toldAt,
            nextAt: DateTime.addDuration(now, pauseOf(row, now)),
          })
          .where(eq(siteCertificates.id, row.id));
        if (!tells) return;
        yield* Jobs.mailCustomer(subject.customerId, {
          _tag: "CertificateProof",
          serviceId: subject.id,
          names: [...row.names],
        });
      }),
    ),
  );
  return later;
});

/** Takes in a certificate that was issued, unless it is for another key. */
const takeIn = Effect.fnUntraced(function* (
  subject: Subject,
  row: Row,
  { chain, orderUntil }: { readonly chain: string; readonly orderUntil: DateTime.Utc },
) {
  const read = CertificateRequests.issuedIn(chain);
  const wanted = yield* CertificateRequests.read(row.request);
  if (Option.isNone(read) || read.value.key !== wanted.key)
    return yield* unreachable("It answers another certificate.");
  const { issuer, validFrom, validUntil } = read.value;
  const { names, placeId, way } = row;
  yield* operation(
    withAccount(subject.customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        yield* writer
          .update(siteCertificates)
          .set({
            step: "done",
            proofs: [],
            chain,
            issuer,
            validFrom,
            validUntil,
            orderUntil,
            trouble: null,
            nextAt: renewalOf(validFrom, validUntil),
          })
          .where(eq(siteCertificates.id, row.id));
        yield* noted(yield* Services.serviceFrom(subject.id), "CertificateIssued", names);
        // What goes on by itself is no news.
        if (placeId !== null && way !== "order") return;
        const website = placeId === null ? null : (yield* Services.serviceFrom(placeId)).domain;
        yield* Jobs.mailCustomer(subject.customerId, {
          _tag: "CertificateIssued",
          serviceId: subject.id,
          names: [...names],
          website,
        });
      }),
    ),
  );
  return atOnce;
});

/** Whether a service had a certificate before. Some suppliers show the last one of an order until the next is there. */
const isKnown = ({ serviceId }: Row, chain: string) =>
  inquiry(
    Database.use(({ read }) =>
      Effect.map(
        read.query.siteCertificates.findFirst({ columns: { id: true }, where: { serviceId, chain } }),
        Predicate.isNotUndefined,
      ),
    ),
  );

const look = Effect.fnUntraced(function* (subject: Subject, row: Row) {
  const { reference, supplier } = row;
  if (reference === null) return yield* Effect.die("A certificate is to be proven that nobody has ordered.");
  const { find } = yield* Modules.chosen("certificateSupplier", supplier);
  const state = yield* find(reference).pipe(atSupplier(subject, row, "find", reference));
  if (state._tag === "Proving") return yield* prove(subject, row, state.proofs);
  if (state._tag === "Issued") {
    return (yield* isKnown(row, state.chain)) ? yield* prove(subject, row, []) : yield* takeIn(subject, row, state);
  }
  yield* operation(
    withAccount(subject.customerId)(
      Effect.gen(function* () {
        yield* end(row, "CertificateRefused", state.reason);
        yield* Jobs.mailCustomer(subject.customerId, {
          _tag: "CertificateRefused",
          serviceId: subject.id,
          names: [...row.names],
        });
      }),
    ),
  );
  return later;
});

/** Has the panel of the website show the certificate. What the panel refuses is left to staff, and the next one is still had. */
const putUp = Effect.fnUntraced(function* (subject: Subject, row: Issued, placeId: ServiceId) {
  const { chain, key, names } = row;
  if (key === null) return later;
  const { customerId } = subject;
  const { module, panel, serverId, service } = yield* running({ customerId, id: placeId }, "change");
  const { certificates } = panel;
  const { domain } = service;
  if (certificates === undefined || domain === null) return yield* refuse("module_unavailable");
  const [certificate, ...above] = CertificateRequests.parts(chain);
  if (certificate === undefined) return yield* Effect.die("A certificate that was read is none.");
  const opened = yield* Vault.use((vault) => vault.open("certificate", key));
  yield* certificates
    .install(
      { ...heldOf(service), domain },
      { certificate, above: Array.join(above, ""), key: opened, request: row.request },
    )
    .pipe(
      Modules.logged(module, "installCertificate", domain, about(customerId, placeId, serverId)),
      Effect.tapError((problem) => revise(row, { trouble: problem.detail })),
    );
  yield* operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        const { now } = yield* Office;
        const writer = yield* Writer;
        yield* writer
          .update(siteCertificates)
          .set({ installedAt: now, trouble: null })
          .where(eq(siteCertificates.id, row.id));
        yield* noted(yield* Services.serviceFrom(subject.id), "CertificateInstalled", names);
      }),
    ),
  );
  return atOnce;
});

/** Has the next certificate issued for the same names, once the time of the one that is there runs out. */
const follow = (subject: Subject, row: Issued) =>
  Effect.gen(function* () {
    const fresh = row.key === null ? null : yield* matterOf({ _tag: "Names", names: row.names });
    const isOver = yield* operation(
      withAccount(subject.customerId)(
        Effect.gen(function* () {
          const { now } = yield* Office;
          const service = yield* Services.serviceFrom(subject.id);
          const standing = yield* standingOf(service);
          const { certificate } = standing;
          const way = wayNow(standing, now);
          const mayFollow = isRunningService(service.status) && certificate !== null && way !== null;
          if (!mayFollow) {
            // It may be paid, or run again, tomorrow.
            const isLast = !isLiveService(service.status) || DateTime.isLessThan(row.validUntil, now);
            const writer = yield* Writer;
            yield* writer
              .update(siteCertificates)
              .set({ nextAt: isLast ? null : DateTime.add(now, { days: 1 }) })
              .where(eq(siteCertificates.id, row.id));
            return isLast;
          }
          yield* begin(service, {
            ...Struct.pick(row, ["names", "request", "key", "proof", "approver", "applicant", "placeId"]),
            ...fresh,
            ...boughtFrom(certificate, service, row, way),
          });
          return false;
        }),
      ),
    );
    if (isOver) {
      yield* release(subject, row);
      yield* revise(row, { placeId: null, installedAt: null });
    }
    return later;
  });

/** Does the next thing about a certificate. */
const advance = Effect.fnUntraced(function* (subject: Subject, row: Row) {
  const { installedAt, placeId, step } = row;
  if (step === "ordering") return yield* buy(subject, row);
  if (step === "proving") return yield* look(subject, row);
  if (!isIssued(row)) return later;
  if (placeId !== null && installedAt === null) return yield* putUp(subject, row, placeId);
  const { now } = yield* inquiry(Office);
  const isTime = DateTime.isLessThanOrEqualTo(renewalOf(row.validFrom, row.validUntil), now);
  return isTime ? yield* follow(subject, row) : later;
});

/** Whether the service of a certificate has ended, so that nothing more comes of it. */
const isForNothing = Effect.fnUntraced(function* (subject: Subject, row: Row) {
  const { status } = yield* inquiry(ofAccount(subject.customerId)(Services.serviceFrom(subject.id)));
  return !isLiveService(status) && canBeGivenUp(row);
});

/** Goes on with a certificate as far as that can be done now. */
export const goOn = Effect.fn("SiteCertificates.goOn")(function* ({
  certificateId,
  serviceId,
}: {
  readonly certificateId: SiteCertificateId;
  readonly serviceId: ServiceId;
}) {
  const { customerId } = yield* inquiry(Services.subjectOf(serviceId));
  const subject = { customerId, id: serviceId };
  const step = Effect.gen(function* () {
    const row = yield* rowOf(certificateId);
    if (yield* isForNothing(subject, row)) return yield* Effect.as(abandon(subject, row), later);
    return yield* advance(subject, row);
  });
  yield* Effect.repeat(step, { until: (next) => next === later }).pipe(alone(subject));
});

/** Orders the next thing about every certificate whose time has come. */
export const orderDue = operation(
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { now } = yield* Office;
    const due = yield* read.query.siteCertificates.findMany({
      columns: { id: true, serviceId: true },
      where: { nextAt: { lte: now } },
      orderBy: { nextAt: "asc" },
      limit: 200,
    });
    if (Array.isReadonlyArrayEmpty(due)) return;
    const writer = yield* Writer;
    yield* writer
      .update(siteCertificates)
      .set({ nextAt: DateTime.addDuration(now, term) })
      .where(inArray(siteCertificates.id, Array.map(due, Struct.get("id"))));
    yield* Effect.forEach(due, ({ id, serviceId }) => order(id, serviceId), { discard: true });
  }),
).pipe(Effect.provideService(Actor, system), Effect.withSpan("SiteCertificates.orderDue"));
