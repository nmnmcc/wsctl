/**
 * Does the jobs. One that another system did not answer is tried again for
 * hours. One that cannot succeed, or never did, is given up: it is written
 * down for the staff, who are told by mail.
 */
import { Array, Cause, DateTime, Duration, Effect, Exit, Layer, Option, Schedule, Schema } from "effect";

import { isRefused, NotFound, Refused, type Rule } from "#domain/Errors";
import * as EuropeanUnion from "#domain/EuropeanUnion";
import { hearing } from "#domain/Hearing";
import type { AdminId, DomainId, InvoiceId, ServerId, ServiceId } from "#domain/Ids";
import { isHandWork, Job, matterOf, type ServiceJob, taskOf } from "#domain/Job";
import type { Trouble } from "#domain/Trouble";

import { Actor, system } from "./Actor.ts";
import * as Affiliates from "./Affiliates.ts";
import * as Applications from "./Applications.ts";
import * as ApplicationVisits from "./ApplicationVisits.ts";
import * as Attempts from "./Attempts.ts";
import * as Automation from "./Automation.ts";
import * as Backups from "./Backups.ts";
import * as Bookkeeping from "./Bookkeeping.ts";
import * as Campaigns from "./Campaigns.ts";
import * as Clearing from "./Clearing.ts";
import * as Collecting from "./Collecting.ts";
import * as Comparison from "./Comparison.ts";
import * as Compensations from "./Compensations.ts";
import * as ContractWithdrawals from "./ContractWithdrawals.ts";
import * as Credentials from "./Credentials.ts";
import * as CreditRefunds from "./CreditRefunds.ts";
import * as Daily from "./Daily.ts";
import * as DailyHistory from "./DailyHistory.ts";
import { Database } from "./database/Database.ts";
import * as Departures from "./Departures.ts";
import * as Digests from "./Digests.ts";
import * as Dispatches from "./Dispatches.ts";
import * as DomainOrders from "./DomainOrders.ts";
import * as DomainWork from "./DomainWork.ts";
import * as Downloads from "./Downloads.ts";
import * as ExtensionPrices from "./ExtensionPrices.ts";
import * as Failures from "./Failures.ts";
import * as Courier from "./hooks/Courier.ts";
import * as Hosted from "./Hosted.ts";
import * as Installations from "./Installations.ts";
import { Jobs, type Lane, maxAttempts, type Turn, Unsettled } from "./Jobs.ts";
import * as JobStore from "./JobStore.ts";
import * as Keys from "./Keys.ts";
import * as Logins from "./Logins.ts";
import { view } from "./MailAccounts.ts";
import * as MailingLists from "./MailingLists.ts";
import { measured, tries } from "./Measures.ts";
import * as Modules from "./Modules.ts";
import { ModuleError } from "./modules/ModuleError.ts";
import { following } from "./Occasion.ts";
import { asked, inquiry, ofAccount, onItsOwn, operation } from "./Operation.ts";
import * as OrderAssessments from "./OrderAssessments.ts";
import * as Payments from "./Payments.ts";
import * as Peppol from "./Peppol.ts";
import * as Listening from "./plugins/Listening.ts";
import { Postman } from "./Postman.ts";
import * as Products from "./Products.ts";
import * as Provisioning from "./Provisioning.ts";
import * as Pushes from "./Pushes.ts";
import * as Receiving from "./Receiving.ts";
import * as Registration from "./Registration.ts";
import * as Relocations from "./Relocations.ts";
import * as RenewalsForOthers from "./RenewalsForOthers.ts";
import * as Restorations from "./Restorations.ts";
import * as SavedViews from "./SavedViews.ts";
import * as Sendings from "./Sendings.ts";
import * as Services from "./Services.ts";
import * as SettingsPlans from "./SettingsPlans.ts";
import * as SiteBackups from "./SiteBackups.ts";
import * as SiteCertificates from "./SiteCertificates.ts";
import * as SiteMail from "./SiteMail.ts";
import * as Staff from "./Staff.ts";
import * as StockWaits from "./StockWaits.ts";
import * as Scans from "./stores/Scans.ts";
import * as Stores from "./stores/Stores.ts";
import * as Support from "./Support.ts";
import * as TaxIds from "./TaxIds.ts";
import * as TaxReporting from "./TaxReporting.ts";
import * as TaxRules from "./TaxRules.ts";
import * as Trials from "./Trials.ts";
import { troubleOf } from "./Trouble.ts";
import * as Usage from "./Usage.ts";
import * as WatchedNames from "./WatchedNames.ts";
import * as Watching from "./Watching.ts";

/** Parts of the daily work failed. The whole may run again. */
class Unfinished extends Schema.TaggedError<Unfinished, { readonly brand: unique symbol }>()("Unfinished", {
  failures: Schema.Int,
}) {}

/** Every try of a job that was left has been made, and the last of them came to no end. */
class Cut extends Schema.TaggedError<Cut, { readonly brand: unique symbol }>()("Cut", {}) {
  override readonly message = "wsctl has ended while it did this for the last time.";
}

const findService = (id: ServiceId) =>
  Database.use(({ read }) => read.query.services.findFirst({ where: { id } })).pipe(asked, inquiry);
const findDomain = (id: DomainId) =>
  Database.use(({ read }) => read.query.domains.findFirst({ where: { id } })).pipe(asked, inquiry);
const findInvoice = (id: InvoiceId) =>
  Database.use(({ read }) => read.query.invoices.findFirst({ where: { id } })).pipe(asked, inquiry);

const onService = {
  create: Provisioning.setUp,
  change: Provisioning.change,
  suspendOverdue: (subject) => Provisioning.suspend(subject, { _tag: "Overdue" }),
  unsuspendPaid: (subject) => Provisioning.unsuspend(subject, "paid"),
  terminateOverdue: (subject) => Provisioning.terminate(subject, "overdue"),
  terminateRequested: (subject) => Provisioning.terminate(subject, "requested"),
  terminateWithdrawn: (subject) => Provisioning.terminate(subject, "withdrawn"),
  terminateOnDay: (subject) => Provisioning.terminate(subject, "onDay"),
  deleteKept: (subject) => Provisioning.terminate(subject, "kept"),
  suspendWithParent: (subject) => Provisioning.suspend(subject, { _tag: "WithParent" }),
  unsuspendWithParent: (subject) => Provisioning.unsuspend(subject, "withParent"),
  terminateWithParent: (subject) => Provisioning.terminate(subject, "withParent"),
  suspendLimit: (subject) => Provisioning.suspend(subject, { _tag: "Limit" }),
  unsuspendLimit: (subject) => Provisioning.unsuspend(subject, "limit"),
  unsuspendOnDay: (subject) => Provisioning.unsuspend(subject, "onDay"),
  alignStatus: Provisioning.alignStatus,
  markAccount: Provisioning.markAccount,
  rekey: (subject) => Provisioning.setPassword(subject, { password: null, isMailed: false }),
  changeUser: Provisioning.changeUser,
  links: Provisioning.links,
  paidUntil: Provisioning.tellPaidUntil,
  agreedMail: SiteMail.passAgreed,
} satisfies Record<ServiceJob, (subject: Provisioning.Subject) => unknown>;

const perform = Job.match({
  Provision: ({ serviceId, work }) =>
    Effect.gen(function* () {
      yield* onService[work](yield* findService(serviceId));
    }),
  Registrar: ({ domainId, work }) =>
    Effect.flatMap(findDomain(domainId), (domain) =>
      domain.registrar === null && isHandWork(work) ? DomainOrders.leave(domain, work) : Registration.run(domain, work),
    ),
  Charge: ({ declined, invoiceId }) =>
    Effect.flatMap(findInvoice(invoiceId), (invoice) => Payments.charge(invoice, declined)),
  Book: Payments.bookLater,
  Adopt: Payments.adopt,
  Forget: ({ gateway, token }) => Payments.letGo(gateway, token),
  Mail: (mail) => Postman.use((postman) => postman.deliver(mail)),
  Tell: ({ deliveryId }) => Courier.deliver(deliveryId),
  TellApplication: ({ applicationId }) => ApplicationVisits.tell(applicationId),
  Hear: ({ activityId, listener }) => Listening.hear(listener, activityId),
  TaxId: ({ customerId, number }) => TaxIds.check(customerId, number),
  TaxIds: ({ authority }) => TaxIds.checkAll(authority),
  TaxRates: () => TaxRules.follow,
  Costs: ({ registrar: name }) => ExtensionPrices.follow(name),
  Deliver: ({ deliveryId }) => Peppol.deliver(deliveryId),
  Mailbox: ({ accountId }) => Collecting.collect(accountId),
  File: Collecting.file,
  Usage: ({ serverId }) => Usage.readServer(serverId),
  Compare: ({ serverId }) => Comparison.check(serverId),
  EndTrial: ({ trialId }) => Trials.end(trialId),
  Publish: Products.publishDue,
  PublishRules: ({ planId }) => SettingsPlans.publish(planId),
  Leave: Departures.leaveDue,
  EndSecondSteps: Credentials.takeSecondSteps,
  DeliverReports: Dispatches.deliver,
  HandOver: Departures.handOver,
  Compensate: Compensations.pay,
  Reimburse: ContractWithdrawals.reimburse,
  RefundCredit: CreditRefunds.carryOut,
  Assess: ({ orderId }) => OrderAssessments.assess(orderId),
  Earn: Affiliates.earnNow,
  Submit: ({ submissionId }) => Bookkeeping.submit(submissionId),
  RecordTax: ({ taxRecordId }) => TaxReporting.record(taxRecordId),
  Clear: ({ system: name }) => Clearing.work(name),
  LookIntoInbox: ({ source }) => Receiving.look(source),
  TakeIn: ({ arrivalId }) => Receiving.takeIn(arrivalId),
  Certify: SiteCertificates.goOn,
  RenewForOther: RenewalsForOthers.make,
  Push: Pushes.deliver,
  Daily: ({ runId }) =>
    Effect.flatMap(Daily.run(runId), (failures) =>
      failures === 0 ? Effect.void : Effect.fail(new Unfinished({ failures })),
    ),
  Look: ({ names }) => Hosted.look(names),
  WatchedNames: ({ names }) => WatchedNames.look(names),
  Move: ({ kind }) => Stores.move(kind),
  Backup: () => Backups.make,
  Prune: () => Backups.prune,
});

/** Whether somebody else, such as another job, works on the same thing just now. */
const isBusy = (error: unknown): boolean => isRefused(error) && error.rule === "action_in_progress";

const attempted = Effect.fnUntraced(function* (job: Job, { attempt }: Turn) {
  // It comes once more only to be given up.
  if (attempt > maxAttempts) return yield* new Cut();
  // What works on the same thing mostly has done so in a moment. What takes longer does not keep a worker waiting, and a
  // plugin does not hear of something again every second.
  return yield* Effect.retry(perform(job), {
    while: (error) => job._tag !== "Hear" && isBusy(error),
    schedule: Schedule.spaced("1 second"),
    times: 60,
  });
});

/** Rules that say there is nothing to do any more. */
const settled: ReadonlyArray<Rule> = [
  "domain_not_in_state",
  "gateway_disabled",
  "invoice_not_unpaid",
  "payment_under_way",
  "service_not_in_state",
];

/** Rules that may stand against something no more after a while. A payment can be told after what follows from it. */
const passing: ReadonlyArray<Rule> = ["action_in_progress", "decision_failed", "file_not_stored", "payment_unknown"];

/** What becomes of a job that did not succeed. */
type Verdict =
  | { readonly _tag: "Settled" }
  | { readonly _tag: "Again"; readonly trouble: Trouble }
  | { readonly _tag: "GivenUp"; readonly trouble: Trouble };

const judge = (job: Job, cause: Cause.Cause<unknown>): Verdict => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause));
  if (Schema.is(NotFound)(error)) return { _tag: "Settled" };
  const trouble = troubleOf(cause);
  if (Schema.is(Refused)(error)) {
    const { rule } = error;
    // What a rule refuses a plugin is for its makers to see, whichever it is.
    const isSettled =
      job._tag !== "Hear" &&
      Array.contains(settled, rule) &&
      (rule !== "gateway_disabled" || job._tag === "Charge" || job._tag === "Forget");
    return isSettled ? { _tag: "Settled" } : { _tag: Array.contains(passing, rule) ? "Again" : "GivenUp", trouble };
  }
  if (Schema.is(ModuleError)(error)) {
    return { _tag: error.reason === "Unreachable" ? "Again" : "GivenUp", trouble };
  }
  return { _tag: "Again", trouble };
};

const nameOfColleague = ({ leaverId }: { readonly leaverId: AdminId }) =>
  Effect.map(inquiry(Staff.invited(leaverId)), ({ name }) => name);

const serverNameOf = ({ serverId }: { readonly serverId: ServerId }) =>
  Database.use(({ read }) => read.query.servers.findFirst({ where: { id: serverId } })).pipe(
    asked,
    inquiry,
    Effect.map(({ name }) => name),
  );

/** What a job is about, in a word that staff know it by. */
const subjectOf = Job.match({
  Provision: ({ serviceId }) =>
    Effect.gen(function* () {
      const service = yield* findService(serviceId);
      const reference = yield* inquiry(ofAccount(service.customerId)(Services.reference(service)));
      return reference.service;
    }),
  Registrar: ({ domainId }) => Effect.map(findDomain(domainId), ({ name }) => name),
  Charge: ({ invoiceId }) => Effect.map(findInvoice(invoiceId), ({ number }) => number ?? invoiceId),
  Book: ({ event, gateway }) => Payments.subjectOf(gateway, event),
  Adopt: ({ gateway }) => Modules.nameOf(gateway),
  Forget: ({ gateway }) => Modules.nameOf(gateway),
  Mail: ({ message }) => Effect.succeed(message._tag),
  Tell: ({ deliveryId }) => Effect.map(inquiry(Courier.find(deliveryId)), ({ hook }) => hook.name),
  TellApplication: ({ applicationId }) => Effect.map(inquiry(Applications.view(applicationId)), ({ name }) => name),
  Hear: ({ event, listener }) => Effect.succeed(hearing(listener.name, event)),
  TaxId: ({ number }) => Effect.succeed(number),
  TaxIds: ({ authority }) => Modules.nameOf(authority),
  TaxRates: () => Effect.succeed(EuropeanUnion.database),
  Costs: ({ registrar: name }) => Modules.nameOf(name),
  Deliver: ({ deliveryId }) => inquiry(Peppol.numberOf(deliveryId)),
  Mailbox: ({ accountId }) => Effect.map(inquiry(view(accountId)), ({ account }) => account.address),
  File: ({ accountId }) => Effect.map(inquiry(view(accountId)), ({ account }) => account.address),
  Usage: serverNameOf,
  Compare: serverNameOf,
  EndTrial: ({ trialId }) => inquiry(Trials.nameOf(trialId)),
  Publish: ({ productId }) => inquiry(Products.nameOf(productId)),
  PublishRules: ({ planId }) => inquiry(SettingsPlans.nameOf(planId)),
  Leave: nameOfColleague,
  EndSecondSteps: ({ userId: id }) => Effect.map(inquiry(Logins.byPerson({ _tag: "User", id })), ({ email }) => email),
  DeliverReports: ({ dispatchId }) => inquiry(Dispatches.nameOf(dispatchId)),
  HandOver: nameOfColleague,
  Compensate: ({ issueId }) => inquiry(Compensations.nameOf(issueId)),
  Reimburse: ({ invoiceId }) => Effect.map(findInvoice(invoiceId), ({ number }) => number ?? invoiceId),
  RefundCredit: ({ invoiceId }) => Effect.map(findInvoice(invoiceId), ({ number }) => number ?? invoiceId),
  Assess: ({ orderId }) => inquiry(OrderAssessments.numberOf(orderId)),
  Earn: ({ invoiceId }) => Effect.map(findInvoice(invoiceId), ({ number }) => number ?? invoiceId),
  Submit: ({ submissionId }) => inquiry(Bookkeeping.numberOf(submissionId)),
  RecordTax: ({ taxRecordId }) => inquiry(TaxReporting.numberOf(taxRecordId)),
  Clear: ({ system: name }) => Modules.nameOf(name),
  LookIntoInbox: ({ source }) => Modules.nameOf(source),
  TakeIn: ({ arrivalId }) => inquiry(Receiving.nameOf(arrivalId)),
  Certify: ({ certificateId }) => inquiry(SiteCertificates.nameOf(certificateId)),
  RenewForOther: RenewalsForOthers.nameOf,
  Push: (job) => inquiry(Pushes.nameOf(job)),
  Daily: ({ runId }) => inquiry(DailyHistory.dayOf(runId)),
  Look: ({ names }) => Effect.succeed(Array.join(names, " ")),
  WatchedNames: ({ names }) => Effect.succeed(Array.join(names, " ")),
  Move: ({ kind }) => Effect.succeed(kind),
  Backup: () => Effect.succeed(""),
  Prune: () => Effect.succeed(""),
});

/** What there is to say of a job that did not succeed: what it was about, why, and how long it took. */
interface Lapse {
  readonly subject: string;
  readonly trouble: Trouble;
  readonly took: number;
}

/** Writes a job down for the staff. Answers with what they know it by, unless they know of it already. */
const giveUp = (job: Job, turn: Turn, { subject, took, trouble }: Lapse) =>
  operation(
    Effect.gen(function* () {
      const earlier = yield* Attempts.take(turn);
      if (job._tag === "Tell" && !(yield* Courier.giveUp(job.deliveryId))) return null;
      // The mail about the same has gone out, so that nobody has to do anything about it.
      if (job._tag === "Push") return null;
      const id = yield* Failures.record(job, subject, trouble, { took, earlier });
      if (job._tag === "TellApplication") yield* ApplicationVisits.giveUp(job.applicationId);
      if (job._tag === "Submit") yield* Bookkeeping.giveUp(job.submissionId);
      if (job._tag === "RecordTax") yield* TaxReporting.giveUp(job.taxRecordId);
      if (job._tag === "Clear") yield* Clearing.giveUp(job.system);
      if (job._tag === "LookIntoInbox") yield* Receiving.giveUp(job.source);
      if (job._tag === "Registrar" && isHandWork(job.work))
        yield* DomainWork.leave(yield* findDomain(job.domainId), job.work);
      return id;
    }),
  );

/** Forgets how often a job was tried, as it is done. That is no reason to do it once more. */
const settle = (turn: Turn) =>
  Attempts.isTried(turn)
    ? onItsOwn(operation(Attempts.take(turn)), "The tries of a job were not forgotten")
    : Effect.void;

/** Does what is to be done about a job that did not succeed. It fails if that is to be tried again. */
const unfinished = Effect.fnUntraced(function* (job: Job, turn: Turn, cause: Cause.Cause<unknown>, took: number) {
  const { attempt, id } = turn;
  const verdict = judge(job, cause);
  if (verdict._tag === "Settled") return yield* Effect.as(settle(turn), "done" as const);
  const { trouble } = verdict;
  // What it was about is gone if nothing is found by it. The log can do without.
  const subject = yield* Effect.orElseSucceed(subjectOf(job), () => "");
  // The cause goes to the log alone. What staff read, and the database keeps, is only what they can act on.
  const about = Effect.annotateLogs({
    job: job._tag,
    subject,
    attempt,
    ...(trouble._tag === "Rule" ? { rule: trouble.rule } : {}),
  });
  if (verdict._tag === "Again" && attempt < maxAttempts) {
    // It mostly works the next time, so the log has one line for it. Where in wsctl it happened is for whoever looks closer.
    const reason = Option.match(Array.head(Cause.prettyErrors(cause)), {
      onNone: () => "",
      onSome: ({ message }) => message,
    });
    yield* about(Effect.annotateLogs(Effect.logWarning("A job will be tried again"), { reason }));
    yield* about(Effect.logDebug("Why a job will be tried again", cause));
    // It has waited for its turn, and nothing has failed of which anybody has to know.
    if (isBusy(Option.getOrUndefined(Cause.findErrorOption(cause)))) return yield* new Unsettled();
    const at = yield* DateTime.now;
    const known = { names: yield* JobStore.namesOf(job), task: taskOf(job), matter: matterOf(job), subject };
    yield* onItsOwn(operation(Attempts.add(id, known, [{ at, took, trouble }])), "A try of a job was not written down");
    return yield* new Unsettled();
  }
  const written = yield* Effect.exit(giveUp(job, turn, { subject, trouble, took }));
  if (Exit.isFailure(written)) {
    yield* about(Effect.logError("A job was given up, and could not be written down", cause, written.cause));
    return yield* new Unsettled();
  }
  yield* about(Effect.annotateLogs(Effect.logError("A job was given up", cause), { failure: written.value }));
  return "given_up" as const;
});

/**
 * Does a job. It fails only if it shall be tried again. A worker that is
 * stopped comes to none of the handlers, so an interruption that one sees is
 * the job's own, as what a plugin gives may interrupt itself.
 */
export const handle = (job: Job, turn: Turn) =>
  Effect.timed(Effect.exit(attempted(job, turn))).pipe(
    Effect.flatMap(([duration, exit]) =>
      Exit.isSuccess(exit)
        ? Effect.as(settle(turn), "done" as const)
        : unfinished(job, turn, exit.cause, Math.round(Duration.toMillis(duration))),
    ),
    measured(tries, (exit) => ({ job: job._tag, result: Exit.isSuccess(exit) ? exit.value : "again" })),
    Effect.asVoid,
    Effect.provideService(Actor, system),
    following(turn.occasion),
    Effect.withSpan("Worker.handle", { attributes: { job: job._tag, attempt: turn.attempt } }),
  );

const workers: ReadonlyArray<readonly [Lane, number]> = [
  ["books", 1],
  ["files", 2],
  ["intake", 2],
  ["mail", 4],
  ["news", 4],
  ["plugins", 4],
  ["upkeep", 2],
  ["work", 8],
];

const work = Effect.fnUntraced(function* (lane: Lane) {
  const jobs = yield* Jobs;
  return yield* jobs
    .take(lane)(handle)
    .pipe(
      Effect.catchTag("Unsettled", () => Effect.sleep("1 second")),
      Effect.catchCause((cause) =>
        Effect.andThen(Effect.logError("A job could not be taken up", cause), Effect.sleep("1 second")),
      ),
      Effect.forever,
    );
});

/**
 * Does something again and again, once wsctl is set up. Until then nobody has said in which time zone a day begins, and
 * there is nobody to do anything for.
 */
const every =
  (pause: Duration.Duration) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>, problem: string) =>
    onItsOwn(Effect.when(effect, Installations.isSetUp), problem).pipe(
      Effect.repeat(Schedule.spaced(pause)),
      Effect.forkScoped,
    );
const everyMinute = every(Duration.minutes(1));
/** Somebody waits for this to happen. */
const everyMoment = every(Duration.seconds(5));

/** Does jobs as long as the program runs, or as soon as somebody lets it after a backup was restored. */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    yield* Restorations.awaited;
    yield* Effect.forEach(
      Array.flatMap(workers, ([lane, count]) => Array.replicate(lane, count)),
      (lane) => Effect.forkScoped(work(lane)),
      { discard: true },
    );
    yield* everyMinute(Daily.orderOnTime, "The daily work was not ordered");
    yield* everyMinute(Backups.orderOnTime, "No backup was ordered at its hour");
    yield* everyMinute(Registration.orderSyncs, "No domain was ordered to be compared with its registrar");
    yield* everyMinute(Collecting.order, "No mailbox was ordered to be read");
    yield* everyMinute(Campaigns.advance, "No campaign went on");
    yield* everyMinute(Peppol.orderLooks, "No access point was ordered to be asked about deliveries");
    yield* everyMinute(Clearing.orderDue, "No national system for invoices was ordered to be told of what waits");
    yield* everyMinute(Receiving.orderDue, "Nobody was asked what suppliers have sent");
    yield* everyMinute(Receiving.forwardDue, "No invoice of a supplier was sent on");
    yield* everyMinute(Bookkeeping.orderNext, "No document was ordered to go to a program for accounting");
    yield* everyMinute(MailingLists.run, "No mailing list was compared with the customers");
    yield* everyMinute(Departures.leaveOnTime, "No colleague has left whose time has come");
    yield* everyMinute(Automation.run, "The planned work was not done");
    yield* everyMoment(ApplicationVisits.orderDue, "No application was told whose sign-ins have ended");
    yield* everyMoment(Sendings.run, "The answers that wait were not sent");
    yield* everyMoment(Support.askOpinions, "Nobody was asked for an opinion");
    yield* everyMinute(SiteCertificates.orderDue, "No certificate was looked after");
    yield* everyMoment(SiteBackups.run, "Nothing went on at the backups of services");
    yield* everyMoment(Relocations.run, "No service went on to another server");
    yield* everyMoment(StockWaits.run, "Nobody was told of what has arrived for them");
    yield* everyMinute(Scans.run, "The files that wait for it were not shown to the scanner");
    yield* everyMinute(Downloads.announce, "Nobody was told of new versions of files");
    yield* everyMinute(SavedViews.tell, "The saved views were not looked through");
    yield* everyMinute(Watching.run, "wsctl was not looked over");
    yield* everyMinute(Digests.order, "Nobody was told of what was gathered for them");
    yield* everyMinute(Dispatches.order, "No reports were sent");
    yield* everyMinute(Products.retireDue, "The sale of no product was ended");
    yield* everyMinute(Products.orderPublications, "No change of a product was ordered to be published");
    yield* everyMinute(SettingsPlans.order, "No change of the settings was ordered to be published");
    yield* everyMinute(Credentials.endDue, "Nobody lost the second steps that they have lost");
    yield* everyMinute(Keys.tellOfEnds, "Nobody was told of a key that ends soon");
    yield* everyMinute(Trials.orderEnds, "No account of a trial was ordered to be deleted");
    yield* everyMinute(yield* Usage.orderReadings, "No server was ordered to be asked what services use");
  }).pipe(Effect.forkScoped),
);
