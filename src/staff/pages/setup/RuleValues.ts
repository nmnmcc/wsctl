/** What each rule of the operator is set to, in words. */
import { Array, Option, Predicate, Record, Result, Schema, String } from "effect";
import { IpNetwork } from "effect/net";

import type { Wording } from "#components/Words";
import { Charge } from "#domain/Charge";
import { Recurring } from "#domain/Cycle";
import { LimitedTask } from "#domain/DailyWork";
import { FramePart } from "#domain/Front";
import type { DepartmentId } from "#domain/Ids";
import { endonymOf } from "#domain/Language";
import type { LookFile } from "#domain/Look";
import { MachineAction } from "#domain/Modules";
import type { Currency } from "#domain/Money";
import { nameOfNetwork } from "#domain/Networks";
import { OrderSignal } from "#domain/OrderSignals";
import { nameOfStatistics } from "#domain/Others";
import { inDefault, type OwnAmount } from "#domain/OwnAmount";
import { Renewed, type SettingsForm } from "#domain/Settings";
import type { RuleName } from "#domain/SettingsVersions";
import type { DepartmentView } from "#domain/Support";
import { languagesOf } from "#domain/Translated";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { deedsIn, moduleName } from "#localization/Cells";

import { compared, each, type Line, line, named, perhaps, translated } from "../../Values.ts";

type Telling = { readonly [Rule in RuleName]: (value: SettingsForm[Rule]) => ReadonlyArray<Line> };

export interface Known {
  /** The first one is the default one, in which the rules have their amounts. */
  readonly currencies: ReadonlyArray<Currency>;
  readonly departments: ReadonlyArray<Pick<DepartmentView, "id" | "name">>;
}

const isMachineAction = Schema.is(MachineAction);

const text = perhaps((value: string) => value);
const file = perhaps(({ name }: LookFile) => name);
const all = each((value: string) => value);
const allNamed = <Name extends string>(names: { readonly [Each in Name]: string }) =>
  each((value: Name) => names[value]);

const tellingIn = (words: Wording, texts: StaffTexts, { currencies, departments }: Known): Telling => {
  const { format, messages, naming, translate } = words;
  const { vocabulary } = messages;
  const { setup, titles } = texts;
  const own = setup.settings;

  const money = (amount: OwnAmount) =>
    Array.match(currencies, {
      onEmpty: () => "–",
      onNonEmpty: ([currency]) => format.money({ amount: inDefault(amount), currency }),
    });
  const count = perhaps(format.number);
  const days = perhaps(format.days);
  const hours = perhaps(format.hours);
  const minutes = perhaps(format.minutes);
  const megabytes = (value: number) => line(`${format.number(value)} ${own.megabytes}`);
  const amount = perhaps(money);
  const onOff = (isOn: boolean) => line(isOn ? setup.isOn : setup.isOff);
  const charge = (value: Charge): string =>
    Charge.match(value, {
      Share: ({ rate }) => format.rate(rate),
      Fixed: ({ amount: fixed }) => money(fixed),
    });
  const series = (value: SettingsForm["proformaNumbers"]): ReadonlyArray<Line> =>
    value === null ? [] : [{ text: value.format }, { text: vocabulary.restart[value.restarts] }];
  const link = ({ label, url }: SettingsForm["footerLinks"][number]): Line => ({
    about: translate(label),
    text: url,
  });

  const departmentName = (id: DepartmentId): string =>
    Option.match(
      Array.findFirst(departments, (department) => department.id === id),
      { onNone: () => id, onSome: ({ name }) => translate(name) },
    );

  return {
    companyName: text,
    companyEmail: text,
    supplierInvoicesTo: text,
    companyAddress: (at) => (at === null ? [] : [{ address: at, names: [] }]),
    companyAddressAbroad: (at) => (at === null ? [] : [{ address: at, names: [] }]),
    companyPhone: perhaps(format.phone),
    companyWebsite: perhaps(({ href }: URL) => href),
    companyTaxId: text,
    taxNumbers: Array.map(({ country, number }) => ({ about: format.country(country), text: number })),
    language: (one) => line(endonymOf(one)),
    timeZone: (zone) => line(zone.id),
    offeredLanguages: Array.map((language) => ({ text: endonymOf(language) })),
    termsPage: translated,
    privacyPage: translated,

    theme: perhaps((name: string) => moduleName(name, naming)),
    brandColor: (color) => [{ text: color, color }],
    brandPalette: named(setup.look.palette),
    brandCorners: named(setup.look.corners),
    logo: file,
    darkLogo: file,
    paperLogo: file,
    icon: file,
    typeface: file,
    ownStyles: text,

    startHeadline: translated,
    startText: translated,
    startParts: Array.flatMap(({ isShown, part }) => (isShown ? [{ text: setup.front.parts[part] }] : [])),
    frameParts: (shown) =>
      Array.flatMap(FramePart.literals, (part) => (shown[part] ? [{ text: setup.front.parts[part] }] : [])),
    startPanels: each(({ title }) => translate(title)),
    menu: Array.map((entry) => (entry._tag === "Page" ? { text: setup.pages[entry.page] } : link(entry))),
    footerLinks: Array.map(link),
    socialAccounts: Array.map(({ network, url }) => ({ about: nameOfNetwork(network), text: url.href })),
    pageHeader: translated,
    pageHeaderUntil: perhaps(format.day),
    pageFooter: translated,
    ownWords: (said) =>
      Array.flatMap(languagesOf(said), (language) =>
        Array.map(Record.values(said[language] ?? {}), (word) => ({ about: endonymOf(language), text: word.text })),
      ),

    documentPaper: named(setup.documents.paper),
    documentLogoWidth: (width) => line(`${format.number(width)} mm`),
    documentHeader: translated,
    documentFooter: translated,
    documentsNameAccount: onOff,
    documentFileName: text,
    mailsCarryDocuments: onOff,

    invoiceNumbers: series,
    proformaNumbers: series,
    creditNoteNumbers: series,
    debitNoteNumbers: series,
    selfBillingNumbers: series,
    invoiceDaysBefore: (before) =>
      Array.map(Renewed.literals, (what) => ({
        about: what === "domains" ? titles.Domains : own.flow.renewed[what],
        text: format.days(before[what]),
      })),
    billOnRegistrationDay: onOff,
    renewAhead: onOff,
    renewAheadDays: (ahead) =>
      Array.map(Recurring.literals, (cycle) => ({ about: vocabulary.cycle[cycle], text: format.days(ahead[cycle]) })),
    onlyOneUnpaid: onOff,
    remindDaysBefore: days,
    remindQuotes: days,
    overdueNoticeDays: each(format.days),
    applyCredit: onOff,
    hourlyRate: amount,
    creditMinimum: amount,
    creditMaximum: amount,
    creditLimit: amount,
    creditSteps: each(money),
    creditNeedsOrder: onOff,
    creditPaidOut: onOff,
    groupLines: onOff,
    jointPayments: onOff,
    transferDays: days,
    postponeDays: days,
    chargeDaysBefore: days,
    chargeAgain: (again) =>
      again === null
        ? []
        : [
            { about: own.againEvery, text: format.days(again.every) },
            { about: own.againTimes, text: format.number(again.times) },
          ],
    gatewayChoice: onOff,
    payMethodsRemovable: onOff,
    endingNoticeDay: count,
    keepExpiredMethods: onOff,
    lateFee: (late) =>
      late === null
        ? []
        : [
            { text: charge(late.fee) },
            ...(late.minimum === null ? [] : [{ about: own.lateFeeMinimum, text: money(late.minimum) }]),
            { about: own.from.afterDue, text: format.days(late.after) },
          ],
    cancelInvoicesAfter: days,
    suspendAfter: days,
    unsuspendWhenPaid: onOff,
    paymentWaitDays: days,
    sparesUnreached: onOff,
    terminateAfter: days,
    deletionNoticeBefore: days,
    remindLastDay: days,
    cancelOrdersAfter: days,
    restAfter: days,
    creditDowngrades: onOff,
    customerActions: each((action) =>
      isMachineAction(action)
        ? vocabulary.machineAction[action]
        : Option.match(
            Array.findFirst(deedsIn(naming), ({ value }) => value === action),
            // Of a panel without servers there is only the name.
            { onNone: () => action, onSome: ({ label }) => label },
          ),
    ),
    objections: (taken) =>
      taken === null
        ? []
        : [{ text: departmentName(taken.departmentId) }, { about: own.objectionDays, text: format.days(taken.days) }],
    handWork: perhaps(departmentName),
    accountNames: named(own.accountNames),
    panelPasswordLength: count,
    panelPasswordSigns: onOff,
    hostDomainsOnce: onOff,
    acceptPaidOrders: onOff,
    checkNewCustomers: onOff,
    assessKnownCustomers: onOff,
    orderSignals: (weights) =>
      Array.filterMap(OrderSignal.literals, (signal) =>
        weights[signal] > 0
          ? Result.succeed({ about: texts.sales.order.checks.signals[signal], text: format.number(weights[signal]) })
          : Result.failVoid,
      ),
    mailFirstInvoice: onOff,
    firstInvoiceDays: days,
    priceNoticeDays: days,

    taxes: onOff,
    taxInclusive: onOff,
    taxCompound: onOff,
    taxPerLine: onOff,
    taxDomains: onOff,
    taxLateFees: onOff,
    taxWrittenLines: onOff,
    sellsInUnion: onOff,

    registration: named(setup.registration),
    verifyEmail: onOff,
    requiredFields: allNamed(vocabulary.profileField),
    lockedFields: allNamed(vocabulary.profileField),
    askForConsent: onOff,
    consentText: translated,
    chooseMails: onOff,
    cancellation: onOff,
    withdrawals: Array.map(({ countries, days: period }) => ({
      about: format.list(Array.map(countries, format.country)),
      text: format.days(period),
    })),
    withdrawalOfDomains: named(vocabulary.withdrawable),
    keepEndedFor: days,
    keepSnapshotsFor: days,
    panelLinks: Array.map(({ name, page }) => ({ about: vocabulary.panelPage[page], text: translate(name) })),

    affiliates: onOff,
    commission: (value) => line(charge(value)),
    commissionMaturesAfter: days,
    minimumPayout: amount,
    affiliatesGift: amount,
    affiliatesBilled: onOff,
    commissionToBank: onOff,
    commissionAddons: onOff,
    domainCommission: (value) => {
      const { affiliate } = texts.billing;
      if (value === null) return line(affiliate.asProducts);
      return value._tag === "None"
        ? line(affiliate.nothing)
        : line(format.list([charge(value.commission), vocabulary.commissionFor[value.recurring ? "every" : "first"]]));
    },
    commissionRenews: (isOn) => line(vocabulary.commissionFor[isOn ? "every" : "first"]),
    affiliatesRememberedFor: days,
    affiliatesJoin: onOff,
    affiliatesTold: onOff,

    closeTicketsAfter: hours,
    ticketNumbers: text,
    keepPlaceInQueue: onOff,
    latestMessageFirst: onOff,
    reopenByMail: onOff,
    copiesByMail: onOff,
    attachmentTypes: all,
    attachmentMegabytes: megabytes,

    networkReaders: named(vocabulary.readers),
    shareOn: each(nameOfNetwork),
    outdatedArticles: named(vocabulary.outdatedText),

    projects: onOff,
    projectsShown: (parts) => (parts === null ? [] : allNamed(vocabulary.projectPart)(parts)),

    downloadMegabytes: megabytes,

    copyOfAll: text,
    staffSender: text,
    mailHeader: translated,
    mailSignature: translated,
    mailFooter: translated,

    domainNoticesBefore: each(format.days),
    domainNoticesAfter: each(format.days),
    domainsDueBefore: days,
    syncDomainsEvery: hours,
    syncComingEvery: hours,
    followRegistrars: allNamed(vocabulary.domainFact),
    internationalNames: onOff,
    nameservers: all,
    domainContact: (contact) =>
      contact === null
        ? []
        : [
            {
              address: contact.address,
              names: Array.filter(
                [
                  contact.givenName,
                  contact.familyName,
                  contact.organization,
                  contact.email,
                  format.phone(contact.phone),
                ],
                String.isNonEmpty,
              ),
            },
          ],
    lateRenewals: onOff,
    customersRelease: onOff,
    customersRemove: onOff,
    premiumDomains: (premium) =>
      premium === null
        ? []
        : [
            ...Array.map(premium.ranges, ({ below, markup }) => ({
              about: `< ${money(below)}`,
              text: charge(markup),
            })),
            { about: own.beyond, text: charge(premium.beyond) },
          ],
    spotlight: all,
    suggestions: count,
    suggestedExtensions: all,

    dailyHour: (hour) => line(format.hour(hour)),
    taskLimits: (limits) =>
      Array.flatMap(LimitedTask.literals, (task) => {
        const limit = limits[task];
        return limit === null ? [] : [{ about: vocabulary.scheduledTask[task], text: format.number(limit) }];
      }),
    ratesDaily: onOff,
    pricesFollowRates: onOff,
    keepModuleLogs: days,
    keepIncomingMails: days,
    askForReleases: onOff,
    askForPlugins: onOff,
    askForCountries: onOff,
    watchServers: onOff,
    lookAtDomains: onOff,

    bookAccounts: (accounts) =>
      accounts === null
        ? []
        : [
            { about: own.books.receivable, text: accounts.receivable },
            ...(accounts.debtors === undefined ? [] : [{ about: own.books.debtors, text: accounts.debtors }]),
            { about: own.books.credit, text: accounts.credit },
            ...Array.map(accounts.revenue, ({ account, country, rate, tax }) => ({
              about: Array.join(
                Array.filter([format.rate(rate), country && format.country(country)], Predicate.isNotUndefined),
                " · ",
              ),
              text: tax === undefined ? account : `${account} · ${tax}`,
            })),
            { about: own.books.untaxed, text: accounts.untaxed },
            { about: own.books.reverseCharge, text: accounts.reverseCharge },
            { about: own.books.tax, text: accounts.tax },
            ...Array.map(Record.toEntries(accounts.money), ([gateway, account]) => ({
              about: moduleName(gateway, naming),
              text: account,
            })),
            { about: own.books.elsewhere, text: accounts.elsewhere },
            { about: own.books.noted, text: accounts.noted },
            { about: own.books.commission, text: accounts.commission },
            { about: own.books.commissionAbroad, text: accounts.commissionAbroad },
            { about: own.books.expenses, text: accounts.expenses },
            { about: own.books.inputTax, text: accounts.inputTax },
            { about: own.books.fees, text: accounts.fees },
            { about: own.books.grants, text: accounts.grants },
          ],
    datev: (office) =>
      office === null
        ? []
        : [
            { about: own.books.consultant, text: `${office.consultant}` },
            { about: own.books.client, text: `${office.client}` },
            { about: own.books.yearBegins, text: format.monthName(office.yearBegins) },
            { about: own.books.documents, text: office.documents === true ? setup.isOn : setup.isOff },
          ],

    invoiceFormat: named(vocabulary.einvoiceFormat),
    companyRegistration: text,
    invoiceContact: text,
    bankAccount: text,
    bankCode: text,
    bankAccountHolder: text,
    untaxedCategory: named(own.untaxed),
    untaxedReason: translated,
    peppolId: perhaps(({ scheme, value }) => `${scheme}:${value}`),

    staffSecondStep: onOff,
    customerSecondStep: onOff,
    passwordLength: count,
    passwordHistory: count,
    askForLeaks: onOff,
    entryLinks: onOff,
    phonePin: onOff,
    customerKeys: onOff,
    staffReset: onOff,
    blockStaffAfter: count,
    blockStaffWithin: minutes,
    blockStaffFor: minutes,
    staffNetworks: each(IpNetwork.format),
    staffIdleMinutes: minutes,
    staffSessionHours: hours,
    customerIdleHours: hours,
    customerSessionDays: days,

    indexed: onOff,
    statistics: perhaps(({ _tag }) => nameOfStatistics[_tag]),
    statisticsAsks: onOff,
    statisticsOrders: onOff,
    ownScripts: each(({ isOn, name }) => (isOn ? name : `${name} · ${texts.connections.states.off}`)),
    websites: each(({ sells, url }) => (sells ? `${url.href} · ${texts.setup.website.sells}` : url.href)),

    deleteActivitiesAfter: days,
    deleteMailsAfter: days,
    deleteAttachmentsAfter: days,
    deleteTicketsAfter: days,
    eraseAccountsAfter: perhaps(format.months),
    answerDataWithin: (value) => line(format.days(value)),
    eraseLoneUsers: onOff,
  };
};

/** Tells what a rule is set to. */
export const valueIn = (words: Wording, texts: StaffTexts, known: Known) => {
  const telling = tellingIn(words, texts, known);
  const tell = <Rule extends RuleName>(rule: Rule, value: SettingsForm[Rule]) => telling[rule](value);
  return (rule: RuleName, rules: SettingsForm) => tell(rule, rules[rule]);
};

/** Tells two values of the same rule. Where both have many lines, each has only those that the other lacks. */
export const comparisonIn = (words: Wording, texts: StaffTexts, known: Known) => {
  const valueOf = valueIn(words, texts, known);
  return (rule: RuleName, one: SettingsForm, other: SettingsForm) => compared(valueOf(rule, one), valueOf(rule, other));
};
