/** What is set at each place of the settings now, in as few words as it takes to know whether to go there. */
import { Array, Duration, Number, Order, Predicate, String } from "effect";

import type { Wording } from "#components/Words";
import { nameOfStatistics } from "#domain/Others";
import { Renewed, type SettingsForm } from "#domain/Settings";
import type { SetupState } from "#domain/SetupState";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import type { Place } from "../../Navigation.ts";

/** What to say of each place, where there is anything to say. */
export type CurrentValues = Readonly<Partial<Record<Place["name"], string>>>;

/** How many days before a renewal is due the first invoice for one is made. */
const firstDay = ({ invoiceDaysBefore }: SettingsForm): number =>
  Array.max(
    Array.map(Renewed.literals, (what) => invoiceDaysBefore[what]),
    Order.Number,
  );

/** Until when something happens because an invoice is not paid. */
const lastDay = ({
  cancelInvoicesAfter,
  lateFee,
  overdueNoticeDays,
  suspendAfter,
  terminateAfter,
}: SettingsForm): number =>
  Array.reduce(
    Array.filter(
      [cancelInvoicesAfter, lateFee?.after, suspendAfter, terminateAfter, ...overdueNoticeDays],
      Predicate.isNotNullish,
    ),
    0,
    (last, day) => Number.max(last, day),
  );

/** Several things about a place, of which each says enough by itself. */
const together = (...facts: ReadonlyArray<string | null | undefined>) =>
  Array.join(Array.filter(Array.filter(facts, Predicate.isNotNullish), String.isNonEmpty), " · ");

export const currentValues = (
  { format, messages, naming }: Wording,
  { health: { first }, settings: { setting }, setup: own }: StaffTexts,
  rules: SettingsForm,
  state: SetupState,
  /** How many of the first steps are left, as soon as that is known. */
  steps: number | null,
): CurrentValues => {
  const { now } = own.hub;
  const { list, number } = format;
  const { common, vocabulary } = messages;
  const listed = (names: ReadonlyArray<string>) => (Array.isReadonlyArrayEmpty(names) ? now.none : list(names));
  const named = (modules: SetupState["gateways"]) => listed(Array.map(modules, (one) => moduleName(one, naming)));
  const counted = (what: keyof typeof now.counts, size: number) =>
    size === 0 ? now.none : now.counts[what](format.count(size));
  const onOff = (isOn: boolean) => (isOn ? own.isOn : own.isOff);
  const noticeDays = [
    ...Array.map(rules.domainNoticesBefore, (day) => `−${number(day)}`),
    ...Array.map(rules.domainNoticesAfter, (day) => `+${number(day)}`),
  ];
  return {
    Connections: together(
      counted("connections", state.connections),
      state.broken === 0 ? null : own.hub.broken(format.count(state.broken)),
    ),
    gateway: named(state.gateways),
    registrar: named(state.registrars),
    accessPoint: named(state.accessPoints),
    authority: named(state.authorities),
    mail: now.mail(number(state.mailboxes.read), number(state.mailboxes.sending)),
    hook: counted("targets", state.hooks),
    signIn: listed(state.signIns),

    FirstSteps: steps === null ? "" : steps === 0 ? first.done : first.left(format.count(steps)),
    company: together(rules.companyName, rules.companyAddress?.locality),
    accounts: own.registration[rules.registration],
    CustomFields: counted("fields", state.customFields),
    ...(state.staff === null
      ? {}
      : {
          Admins: counted("admins", state.staff.admins),
          Roles: counted("roles", state.staff.roles),
          ApiKeys: counted("keys", state.staff.keys),
        }),

    look: together(rules.brandColor, own.look.corners[rules.brandCorners]),
    SitePages: now.parts(format.count(Array.filter(rules.startParts, ({ isShown }) => isShown).length)),
    projects: onOff(rules.projects),
    Affiliates: onOff(rules.affiliates),
    SiteClosing: { open: now.open, closed: now.closed, unopened: messages.siteClosing.unopened }[state.pages],
    OwnWords: counted("texts", state.ownWords),
    documents: own.documents.paper[rules.documentPaper],
    web: together(
      rules.indexed ? now.listed : now.unlisted,
      rules.statistics === null ? null : nameOfStatistics[rules.statistics._tag],
    ),
    Website: counted("websites", rules.websites.length),

    flow: now.around(number(firstDay(rules)), number(lastDay(rules))),

    invoices: common.about(setting.jointPayments.label, onOff(rules.jointPayments)),
    Ways: named(state.ways),
    Numbers: list(state.numbers),
    Currencies: list(state.currencies),
    TaxRules: together(
      !rules.taxes ? now.untaxed : rules.taxInclusive ? now.included : now.added,
      counted("rules", state.taxRules),
    ),
    Decisions: named(state.deciders),
    einvoicing: vocabulary.einvoiceFormat[rules.invoiceFormat],
    books: onOff(rules.bookAccounts !== null),

    services: rules.checkNewCustomers
      ? setting.checkNewCustomers.label
      : common.about(setting.acceptPaidOrders.label, onOff(rules.acceptPaidOrders)),
    withdrawal: onOff(Array.isReadonlyArrayNonEmpty(rules.withdrawals)),
    domains: Array.isReadonlyArrayEmpty(noticeDays) ? now.none : now.notices(list(noticeDays)),
    automation: format.hour(rules.dailyHour),
    TaskLists: counted("lists", state.taskLists),

    security: rules.staffSecondStep ? now.required : now.optional,
    Blocks: counted("rules", state.blocks),
    Captcha: !state.captcha.isAsked
      ? onOff(false)
      : state.captcha.service === null
        ? own.captcha.own
        : moduleName(state.captcha.service, naming),
    Plugins: now.plugins(number(state.plugins.on), number(state.plugins.all)),

    support: rules.closeTicketsAfter === null ? now.stays : now.closes(format.count(rules.closeTicketsAfter)),
    Departments: counted("departments", state.departments),
    ReplyTimes: listed(Array.map(state.replyTargets, (minutes) => format.duration(Duration.minutes(minutes)))),
    Statuses: counted("statuses", state.ticketStatuses + (rules.projects ? state.projectStatuses : 0)),
    TicketRules: counted("rules", state.ticketRules),
    MailDomains: listed(state.mailDomains),
    mails: state.sendsMails ? now.sending : now.notSending,
    MailTemplates: together(
      now.changed(format.count(state.templates.changed)),
      now.custom(format.count(state.templates.own)),
    ),
    MailFilters: counted("rules", state.mailFilters),
    Notifications: counted("targets", state.hooks),
    content: vocabulary.readers[rules.networkReaders],

    Files: counted("files", state.files),
    Imports: counted("imports", state.imports),
    retention:
      rules.deleteAttachmentsAfter === null ? now.kept : now.attachments(format.days(rules.deleteAttachmentsAfter)),
  };
};
