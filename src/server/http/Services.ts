import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { type CustomerSession, mayAccess, personIn } from "#domain/Access";
import { CurrentCustomer, CurrentStaff, CurrentVisitor } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { NotFound } from "#domain/Errors";
import type { ServiceId } from "#domain/Ids";
import { grants } from "#domain/Permission";
import { isRelinked, type OwnServiceView, type ServiceEdit } from "#domain/Services";

import * as Comparison from "../Comparison.ts";
import { foreseen } from "../Consequences.ts";
import * as Consoles from "../Consoles.ts";
import * as Downloads from "../Downloads.ts";
import * as Endings from "../Endings.ts";
import * as Exports from "../Exports.ts";
import * as GivenAddresses from "../GivenAddresses.ts";
import * as Hosted from "../Hosted.ts";
import * as IpRanges from "../IpRanges.ts";
import * as LicenseAnswers from "../LicenseAnswers.ts";
import * as Licenses from "../Licenses.ts";
import * as Machines from "../Machines.ts";
import * as Metering from "../Metering.ts";
import * as Network from "../Network.ts";
import { inquiry, ofAccount, Office, operation, withAccount } from "../Operation.ts";
import * as OwnServices from "../OwnServices.ts";
import * as Passes from "../Passes.ts";
import * as PasswordLinks from "../PasswordLinks.ts";
import * as Provisioning from "../Provisioning.ts";
import { invoiceName, raisedName } from "../Reference.ts";
import * as Reinstalling from "../Reinstalling.ts";
import * as Relocations from "../Relocations.ts";
import * as Renewals from "../Renewals.ts";
import * as ServiceChanges from "../ServiceChanges.ts";
import * as ServiceCourse from "../ServiceCourse.ts";
import * as ServiceList from "../ServiceList.ts";
import * as Services from "../Services.ts";
import * as SiteBackups from "../SiteBackups.ts";
import * as SiteCertificates from "../SiteCertificates.ts";
import * as SiteKeys from "../SiteKeys.ts";
import * as SiteMail from "../SiteMail.ts";
import * as SiteRedirects from "../SiteRedirects.ts";
import * as Transitions from "../Transitions.ts";
import * as Upgrades from "../Upgrades.ts";
import * as Usage from "../Usage.ts";
import { permitted } from "./Access.ts";
import { changeOwn, own, readOwn } from "./Account.ts";
import { explained, summarized, wished } from "./Elsewhere.ts";
import { asStranger } from "./Entrance.ts";
import { send } from "./Sheets.ts";

/** A service of the account. Its domain is told of only to those who may see domains. */
const ownService = <E, R>(found: (session: CustomerSession) => Effect.Effect<OwnServiceView, E, R>) =>
  Effect.gen(function* () {
    const { session } = yield* CurrentCustomer;
    const service = yield* readOwn(found(session));
    return { ...service, registration: mayAccess(session, "domains") ? service.registration : null };
  });

export const ServicesLive = HttpApiBuilder.group(Api, "services", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => readOwn(OwnServices.list(query)),
    get: ({ params }) => ownService((session) => OwnServices.view(session, params.id)),
    site: ({ params }) => ownService((session) => OwnServices.site(session, params.domain)),
    look: ({ params }) => wished((customerId) => Hosted.lookFor(customerId, params.id)),
    renewals: ({ query }) => readOwn(Renewals.offers(query)),
    issues: ({ query }) => readOwn(Network.issuesOfServices(query.language)),
    downloads: ({ params, query }) =>
      own((id) =>
        inquiry(
          Downloads.ofService(params.id, {
            language: query.language,
            customer: { id, seesServices: true, seesMoney: false },
          }),
        ),
      ),
    cancel: ({ params, payload }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) =>
        // For a contact who may not change domains there are none.
        payload.stopDomain && !mayAccess(session, "domains.change")
          ? Effect.fail(new NotFound())
          : changeOwn(Endings.request(params.id, payload)),
      ),

    withdrawCancellation: ({ params }) => changeOwn(Endings.dismiss(params.id)),

    usage: ({ params }) => readOwn(Usage.history(params.id)),
    usageFile: ({ params }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) => Effect.map(readOwn(Usage.file(session, params.id)), send)),
    readUsage: ({ params: { id } }) => wished((customerId) => Provisioning.measure({ customerId, id })),
    metering: ({ params }) => readOwn(Metering.overview(params.id)),
    limitUsage: ({ params, payload }) => changeOwn(Services.limitUsage(params.id, payload)),
    mail: ({ params: { id } }) => wished((customerId) => SiteMail.view({ customerId, id })),
    allMailboxes: () => own(SiteMail.allMailboxes),
    addMailbox: ({ params: { id }, payload }) =>
      wished((customerId) => SiteMail.addMailbox({ customerId, id }, payload)),
    editMailbox: ({ params: { id, mailbox }, payload }) =>
      wished((customerId) => SiteMail.editMailbox({ customerId, id }, mailbox, payload)),
    removeMailbox: ({ params: { id, mailbox } }) =>
      wished((customerId) => SiteMail.removeMailbox({ customerId, id }, mailbox)),
    mailProfile: ({ params: { id, mailbox } }) =>
      Effect.map(
        wished((customerId) => SiteMail.profile({ customerId, id }, mailbox)),
        send,
      ),
    changeForwards: ({ params: { id }, payload }) =>
      wished((customerId) => SiteMail.changeForwards({ customerId, id }, payload)),
    setUnmatched: ({ params: { id }, payload }) =>
      wished((customerId) => SiteMail.setUnmatched({ customerId, id }, payload)),
    redirects: ({ params: { id } }) => wished((customerId) => SiteRedirects.view({ customerId, id })),
    changeRedirects: ({ params: { id }, payload }) =>
      wished((customerId) => SiteRedirects.change({ customerId, id }, payload)),
    sshKeys: ({ params: { id } }) => wished((customerId) => SiteKeys.view({ customerId, id })),
    addSshKey: ({ params: { id }, payload }) => wished((customerId) => SiteKeys.add({ customerId, id }, payload)),
    removeSshKey: ({ params: { id, key } }) => wished((customerId) => SiteKeys.remove({ customerId, id }, key)),
    space: ({ params: { id } }) => wished((customerId) => Provisioning.space({ customerId, id })),
    backups: ({ params: { id } }) => wished((customerId) => SiteBackups.view({ customerId, id })),
    makeBackup: ({ params: { id } }) => wished((customerId) => SiteBackups.make({ customerId, id })),
    restoreBackup: ({ params: { backup, id }, payload }) =>
      wished((customerId) => SiteBackups.restore({ customerId, id }, backup, payload)),
    removeBackup: ({ params: { backup, id } }) =>
      wished((customerId) => SiteBackups.remove({ customerId, id }, backup)),
    downloadBackup: ({ params: { backup, id } }) =>
      Effect.map(
        wished((customerId) => SiteBackups.download({ customerId, id }, backup)),
        send,
      ),
    packBackup: ({ params: { content, id } }) =>
      Effect.map(
        wished((customerId) => SiteBackups.pack({ customerId, id }, content)),
        send,
      ),
    signIn: ({ params: { id }, query }) =>
      wished((customerId) => Provisioning.login({ customerId, id }, query.to ?? null)),
    passes: ({ params }) => readOwn(Passes.list(params.id)),
    givePass: ({ params, payload }) =>
      Effect.flatMap(CurrentCustomer, ({ session }) => changeOwn(Passes.give(personIn(session), params.id, payload))),
    withdrawPass: ({ params }) => changeOwn(Passes.withdraw(params.id, params.pass)),
    license: ({ params: { id } }) => readOwn(Effect.andThen(Services.serviceOf(id), Licenses.view(id))),
    releaseLicense: ({ params: { id } }) => changeOwn(Services.releaseLicense(id, { isOwn: true })),
    showPassword: ({ params: { id } }) =>
      Effect.map(changeOwn(Provisioning.password(id)), (password) => ({ password })),
    setPassword: ({ params: { id }, payload }) =>
      wished((customerId) =>
        Effect.asVoid(Provisioning.setPassword({ customerId, id }, { ...payload, isMailed: false })),
      ),
    newPassword: ({ params: { id } }) =>
      Effect.map(
        wished((customerId) => Provisioning.setPassword({ customerId, id }, { password: null, isMailed: false })),
        (password) => ({ password }),
      ),
    machine: ({ params: { id } }) => own((customerId) => Machines.view({ customerId, id })),
    machineCourse: ({ params: { id }, query: { span } }) =>
      own((customerId) => Machines.course({ customerId, id }, span)),
    act: ({ params: { action, id } }) => wished((customerId) => Machines.act({ customerId, id }, action)),
    deedChoices: ({ params: { deed, id } }) =>
      wished((customerId) => Provisioning.deedChoices({ customerId, id }, deed)),
    doDeed: ({ params: { deed, id }, payload }) =>
      wished((customerId) => Machines.doDeed({ customerId, id }, deed, payload)),
    reinstallation: ({ params: { id } }) => readOwn(Effect.flatMap(Services.serviceOf(id), Reinstalling.offer)),
    reinstall: ({ params: { id }, payload }) =>
      wished((customerId) => Reinstalling.reinstall({ customerId, id }, payload)),
    console: ({ params: { id } }) => wished((customerId) => Consoles.open({ customerId, id })),
    nameAddress: ({ params: { id }, payload }) =>
      wished((customerId) => Machines.nameAddress({ customerId, id }, payload)),

    certificate: ({ params }) => readOwn(SiteCertificates.view(params.id)),
    orderCertificate: ({ params: { id }, payload }) =>
      wished((customerId) => SiteCertificates.request({ customerId, id }, payload)),
    checkCertificate: ({ params: { id } }) => wished((customerId) => SiteCertificates.check({ customerId, id })),
    giveUpCertificate: ({ params: { id } }) => wished((customerId) => SiteCertificates.giveUp({ customerId, id })),
    placeCertificate: ({ params: { id }, payload }) =>
      wished((customerId) => SiteCertificates.install({ customerId, id }, payload.placeId)),
    certificateFile: ({ params: { id } }) =>
      Effect.map(
        wished((customerId) => SiteCertificates.file({ customerId, id })),
        send,
      ),
    showCertificateKey: ({ params: { id } }) => wished((customerId) => SiteCertificates.showKey({ customerId, id })),

    plans: ({ params }) => readOwn(Upgrades.plans(params.id)),
    quoteChange: ({ params, payload }) => readOwn(Upgrades.quote(params.id, payload)),
    change: ({ params, payload }) =>
      Effect.map(changeOwn(ServiceChanges.order(params.id, payload)), (invoice) =>
        invoice === undefined ? null : { ...invoiceName(invoice), order: invoice.order },
      ),
    addons: ({ params }) => readOwn(Upgrades.addonOffers(params.id)),
  }),
);

export const PassesLive = HttpApiBuilder.group(Api, "passes", (handlers) =>
  handlers.handleAll({
    view: ({ params }) => inquiry(Passes.view(params.token)),
    signIn: ({ params, query }) => summarized(Passes.signIn(params.token, query.to ?? null)),
  }),
);

export const LicensesLive = HttpApiBuilder.group(Api, "licenses", (handlers) =>
  handlers.handleAll({
    check: ({ payload }) =>
      Effect.flatMap(CurrentVisitor, ({ ip }) => asStranger(operation(LicenseAnswers.answer(payload, ip)))),
  }),
);

export const PasswordLinksLive = HttpApiBuilder.group(Api, "passwordLinks", (handlers) =>
  handlers.handleAll({
    view: ({ query }) => inquiry(PasswordLinks.view(query.token)),
    follow: ({ payload }) => Effect.map(asStranger(PasswordLinks.follow(payload.token)), (password) => ({ password })),
  }),
);

const subjectOf = (id: ServiceId) => inquiry(Services.subjectOf(id));

/** Reads the account of the customer whose service it is. */
const readOwner = <A, E, R>(id: ServiceId, effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(subjectOf(id), ({ customerId }) => inquiry(ofAccount(customerId)(effect)));

/** What would come of something that is done to a service, in the account of its customer. */
const foreseenFor = <A, E, R>(id: ServiceId, effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(subjectOf(id), ({ customerId }) => foreseen([customerId], withAccount(customerId)(effect)));

/**
 * A service for which staff say what its account at the panel is called. Whose account it is there is decided by that, as
 * when it is changed in the record.
 */
const placing = Effect.fnUntraced(function* (id: ServiceId, { username }: Pick<ServiceEdit, "username">) {
  const service = yield* readOwner(id, Services.serviceOf(id));
  if (username !== "" && username !== service.username) yield* permitted("services.passwords");
  return service;
});

export const StaffServicesLive = HttpApiBuilder.group(Api, "staffServices", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(ServiceList.list(query)),
    counts: ({ query }) => inquiry(ServiceList.counts(query)),
    file: ({ query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Exports.ofServices(query, session)), send)),
    get: ({ params }) => inquiry(Services.staffView(params.id)),
    course: ({ params: { id } }) => readOwner(id, ServiceCourse.of(id)),
    spare: ({ params: { id }, payload }) => operation(Services.withOwnerOf(id)(Services.spare(id, payload))),
    edit: ({ params: { id }, payload }) =>
      operation(
        Services.withOwnerOf(id)(
          Effect.gen(function* () {
            if (isRelinked(yield* Services.serviceOf(id), payload)) yield* permitted("services.passwords");
            yield* Services.edit(id, payload);
          }),
        ),
      ),
    answer: ({ params, payload }) => operation(Services.withOwnerOf(params.id)(Services.answer(params.id, payload))),
    showAnswer: ({ params: { id, key } }) => operation(Services.withOwnerOf(id)(Services.answeredPassword(id, key))),
    license: ({ params: { id } }) =>
      Effect.flatMap(CurrentStaff, ({ session }) =>
        readOwner(id, Licenses.staffView(id, { seesKey: grants(session.permissions, "services.passwords") })),
      ),
    releaseLicense: ({ params: { id } }) =>
      operation(Services.withOwnerOf(id)(Services.releaseLicense(id, { isOwn: false }))),
    replaceLicenseKey: ({ params: { id }, payload }) =>
      Effect.andThen(
        payload.key === null ? Effect.void : permitted("services.passwords"),
        operation(Services.withOwnerOf(id)(Services.replaceLicenseKey(id, payload))),
      ),
    remove: ({ params }) => operation(Services.withOwnerOf(params.id)(Services.remove(params.id))),
    places: () => inquiry(Services.places),

    work: ({ params, payload }) =>
      explained(Effect.flatMap(subjectOf(params.id), (subject) => Provisioning.work(subject, payload))),
    createAgain: ({ params: { id }, payload }) =>
      explained(
        Effect.gen(function* () {
          const service = yield* placing(id, payload);
          if (payload.password !== undefined) yield* permitted("services.passwords");
          yield* Provisioning.createAgain(service, payload);
        }),
      ),
    createdByHand: ({ params: { id }, payload }) =>
      explained(Effect.flatMap(placing(id, payload), (service) => Provisioning.createdByHand(service, payload))),
    abilities: ({ params }) => Effect.flatMap(subjectOf(params.id), Provisioning.abilities),
    machine: ({ params }) => Effect.flatMap(subjectOf(params.id), Machines.view),
    act: ({ params }) =>
      explained(Effect.flatMap(subjectOf(params.id), (subject) => Machines.act(subject, params.action))),
    deedChoices: ({ params }) =>
      explained(Effect.flatMap(subjectOf(params.id), (subject) => Provisioning.deedChoices(subject, params.deed))),
    doDeed: ({ params, payload }) =>
      explained(Effect.flatMap(subjectOf(params.id), (subject) => Machines.doDeed(subject, params.deed, payload))),
    letThrough: ({ params, payload }) =>
      explained(
        Effect.flatMap(subjectOf(params.id), (subject) =>
          Machines.letThrough(subject, params.connection, payload.isOpen),
        ),
      ),
    ipAssignments: ({ query }) => inquiry(IpRanges.assignments(query)),
    giveIpAddress: ({ params: { id }, payload }) =>
      operation(Services.withOwnerOf(id)(GivenAddresses.give(id, payload))),
    withdrawIpAddress: ({ params: { assignment, id } }) =>
      operation(Services.withOwnerOf(id)(GivenAddresses.withdraw(id, assignment))),
    relocation: ({ params }) => Effect.flatMap(subjectOf(params.id), Relocations.view),
    arrival: ({ params, query }) =>
      explained(Effect.flatMap(subjectOf(params.id), (subject) => Relocations.arrivalAt(subject, query.serverId))),
    relocate: ({ params, payload }) =>
      explained(Effect.flatMap(subjectOf(params.id), (subject) => Relocations.order(subject, payload))),
    stay: ({ params }) => explained(Effect.flatMap(subjectOf(params.id), Relocations.cancel)),
    leave: ({ params }) => explained(Effect.flatMap(subjectOf(params.id), Relocations.leaveNow)),
    account: ({ params }) => explained(Comparison.accountOf(params.id)),
    usage: ({ params }) => explained(Effect.flatMap(subjectOf(params.id), Provisioning.usage)),
    usageDays: ({ params }) => inquiry(Usage.lately(params.id)),
    certificate: ({ params: { id } }) => readOwner(id, SiteCertificates.staffView(id)),
    metering: ({ params: { id } }) =>
      readOwner(
        id,
        Effect.map(Effect.all([Metering.overview(id), Usage.silence(id)]), ([use, silence]) => ({ ...use, silence })),
      ),
    readUsage: ({ params }) => explained(Effect.flatMap(subjectOf(params.id), Provisioning.measure)),
    reportUsage: ({ params: { id }, payload }) =>
      operation(Services.withOwnerOf(id)(Services.reportUsage(id, payload))),
    limitUsage: ({ params: { id }, payload }) => operation(Services.withOwnerOf(id)(Services.limitUsage(id, payload))),
    signIn: ({ params, query }) =>
      explained(Effect.flatMap(subjectOf(params.id), (subject) => Provisioning.login(subject, query.to ?? null))),
    setPassword: ({ params, payload }) =>
      explained(
        Effect.flatMap(subjectOf(params.id), (subject) => Effect.asVoid(Provisioning.setPassword(subject, payload))),
      ),
    showPassword: ({ params }) =>
      Effect.map(operation(Services.withOwnerOf(params.id)(Services.password(params.id))), (password) => ({
        password,
      })),

    movable: ({ params: { id } }) => readOwner(id, Renewals.movable(id)),
    quoteDueDays: ({ params: { id }, payload }) => readOwner(id, Renewals.quoteDueDays(id, payload)),
    moveDueDays: ({ params: { id }, payload }) =>
      Effect.map(operation(Services.withOwnerOf(id)(Renewals.moveDueDays(id, payload))), raisedName),
    foreseeDueDays: ({ params: { id }, payload }) => foreseenFor(id, Renewals.moveDueDays(id, payload)),
    transitions: ({ query }) => inquiry(Transitions.list(query)),
    transitionCounts: ({ query }) => inquiry(Transitions.counts(query)),
    transition: ({ params: { id } }) => inquiry(Transitions.view(id)),
    cancel: ({ params, payload }) =>
      Effect.andThen(
        inquiry(Office.use(({ today }) => (payload.endsOn <= today ? permitted("services.commands") : Effect.void))),
        operation(Services.withOwnerOf(params.id)(Endings.decide(params.id, payload))),
      ),
    quoteEnding: ({ params: { id }, query }) => readOwner(id, Endings.quotes(id, query.on ?? null)),
    foreseeEnding: ({ params: { id }, payload }) => foreseenFor(id, Endings.decide(id, payload)),
    dismissCancellation: ({ params: { id }, payload }) =>
      operation(Services.withOwnerOf(id)(Endings.dismiss(id, payload.isMailed))),

    plans: ({ params: { id } }) => readOwner(id, Upgrades.staffPlans(id)),
    quoteChange: ({ params: { id }, payload }) => readOwner(id, ServiceChanges.quote(id, payload)),
    change: ({ params: { id }, payload }) =>
      Effect.map(operation(Services.withOwnerOf(id)(ServiceChanges.decide(id, payload))), raisedName),
    foreseeChange: ({ params: { id }, payload }) => foreseenFor(id, ServiceChanges.decide(id, payload)),
    withdrawChange: ({ params: { id } }) => operation(Services.withOwnerOf(id)(ServiceChanges.giveUp(id))),
  }),
);
