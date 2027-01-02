/** The business rules of the operator, one section at a time. */
import { Array, Option, pipe, Predicate, Record, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { AddressFields, blankAddress, OptionalCountryField } from "#components/Address";
import { formatOptions, PeppolIdFields } from "#components/Electronic";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { dialled } from "#components/Phone";
import { languageOptions, OwnZoneField } from "#components/Profile";
import { Figures } from "#components/Record";
import { RegistrantFields } from "#components/Registrant";
import { Words } from "#components/Words";
import { bookCharts } from "#domain/BookCharts";
import { DomainRules } from "#domain/DomainDays";
import { DomainFact } from "#domain/DomainFindings";
import { Format, Untaxed } from "#domain/Electronic";
import * as EuropeanUnion from "#domain/EuropeanUnion";
import { type AllowedAction, MachineAction } from "#domain/Modules";
import type { Currency } from "#domain/Money";
import { nameOfNetwork } from "#domain/Networks";
import { OrderSignal } from "#domain/OrderSignals";
import * as Outgoing from "#domain/Outgoing";
import { PanelPage } from "#domain/PanelLinks";
import { isInLatin } from "#domain/Places";
import { DocumentTrial, type PreviewPage } from "#domain/Preview";
import { noNumber } from "#domain/Problem";
import type { SecondStepShares } from "#domain/SecondSteps";
import { AccountNames, isGuarded, RulesPage, type SettingsForm } from "#domain/Settings";
import { ShareNetwork } from "#domain/Sharing";
import { addressIn } from "#domain/Site";
import { numberOn } from "#domain/Support";
import { OutdatedText, ProjectPart, RegistrationMode, Withdrawable } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { deedsIn, gatewayChoices } from "#localization/Cells";

import { queries } from "../../Client.ts";
import { companyRefused } from "../../CompanyCountry.ts";
import { blankMarkup, MarkupFields } from "../../MarkupFields.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { readersIn } from "../content/ArticleFields.ts";
import { DaysAheadFields } from "../DaysAheadFields.ts";
import { ListDepartments } from "../support/Desk.ts";
import { RequestTable, TaskTable } from "./AutomationTables.ts";
import { BooksTrial } from "./BooksTrial.ts";
import { ConsentPreview } from "./ConsentPreview.ts";
import { Letterhead } from "./Consequences.ts";
import { DailyFigures, GetDailyLatest } from "./DailyFigures.ts";
import { documentFields } from "./DocumentFields.ts";
import { DocumentPreview } from "./DocumentPreview.ts";
import { DomainSteps } from "./DomainSteps.ts";
import { DomainTimeline } from "./DomainTimeline.ts";
import { EinvoiceFormats, ListEinvoiceFormats } from "./EinvoiceFormats.ts";
import { ListFields } from "./FieldForm.ts";
import { LookAsFile } from "./LookAsFile.ts";
import { chosenIn, lookFields } from "./LookFields.ts";
import { LookFiles } from "./LookFiles.ts";
import { MailSending } from "./MailSending.ts";
import { GetSettingsDraft, GetSetupState } from "./Parts.ts";
import { RetentionFigures, RetentionTable } from "./RetentionTable.ts";
import {
  DraftSafeguards,
  DraftSettings,
  filled,
  misfitIn,
  SafeguardsForm,
  SaveSafeguards,
  SaveSettings,
  saying,
  SectionForm,
  type Values,
} from "./SectionForm.ts";
import { SectionHead } from "./SectionHead.ts";
import { SignUpTable } from "./SignUpTable.ts";
import { SitePreview } from "./SitePreview.ts";
import { webFields } from "./WebFields.ts";

class GetScope extends UiHttpApi.QueryService<GetScope>()("staff/GetSettingsScope", {
  ...queries,
  group: "setup",
  endpoint: "scope",
}) {}

class GetListedPages extends UiHttpApi.QueryService<GetListedPages>()("staff/GetListedPages", {
  ...queries,
  group: "look",
  endpoint: "listedPages",
}) {}

class ListThemes extends UiHttpApi.QueryService<ListThemes>()("staff/ListThemes", {
  ...queries,
  group: "look",
  endpoint: "themes",
}) {}

class GetOutgoing extends UiHttpApi.QueryService<GetOutgoing>()("staff/GetOutgoing", {
  ...queries,
  group: "setup",
  endpoint: "outgoing",
}) {}
class GetRetention extends UiHttpApi.QueryService<GetRetention>()("staff/GetRetention", {
  ...queries,
  group: "setup",
  endpoint: "retention",
}) {}

type Accounts = NonNullable<Values["bookAccounts"]>;

/** The account for the money of one way. One that is left empty books as from elsewhere, and so is left out. */
const moneyOf = (accounts: Form.Cell<Accounts, Values>, gateway: string): Form.Cell<string, Values> => {
  const money = Form.at(accounts, "money");
  return {
    path: `${money.path}.${gateway}`,
    value: money.value[gateway] ?? "",
    set: (next) => money.set(next === "" ? Record.remove(money.value, gateway) : { ...money.value, [gateway]: next }),
  };
};

/** The buyers for whose revenue an account is. One for all others has no country. */
const countryOf = (revenue: Form.Cell<Accounts["revenue"][number], Values>): Form.Cell<string | null, Values> => {
  const { path, set, value = null } = Form.at(revenue, "country");
  return { path, value, set: (next) => set(next ?? undefined) };
};

/** A country, or all of the European Union, which is no country to choose from and stands where there is none. */
const withinUnion = ({ path, set, value }: Form.Cell<string, Values>): Form.Cell<string | null, Values> => ({
  path,
  value: value === EuropeanUnion.union ? null : value,
  set: (next) => set(next ?? EuropeanUnion.union),
});

/** From where each customer has an account. One that is left empty means that all share one. */
const debtorsOf = (accounts: Form.Cell<Accounts, Values>): Form.Cell<string, Values> => {
  const { path, set, value = "" } = Form.at(accounts, "debtors");
  return { path, value, set: (next) => set(next === "" ? undefined : next) };
};

/** Whether the documents go to DATEV as well. */
const documentsOf = (datev: Form.Cell<NonNullable<Values["datev"]>, Values>): Form.Cell<boolean, Values> => {
  const { path, set, value = false } = Form.at(datev, "documents");
  return { path, set, value };
};

/** The account for the tax on it. One that is left empty is that for all tax. */
const taxOf = (revenue: Form.Cell<Accounts["revenue"][number], Values>): Form.Cell<string, Values> => {
  const { path, set, value = "" } = Form.at(revenue, "tax");
  return { path, value, set: (next) => set(next === "" ? undefined : next) };
};

/** Accounts that nobody has entered yet. */
const blankAccounts: Accounts = {
  receivable: "",
  credit: "",
  revenue: [],
  untaxed: "",
  reverseCharge: "",
  tax: "",
  money: {},
  elsewhere: "",
  noted: "",
  fees: "",
  grants: "",
  commission: "",
  commissionAbroad: "",
  expenses: "",
  inputTax: "",
};
type Unit = keyof StaffTexts["setup"]["settings"]["units"];
type From = keyof StaffTexts["setup"]["settings"]["from"];

/** What happens to an unpaid invoice on which day has a page of its own. */
const Listed = Schema.Literals(Array.filter(RulesPage.literals, (section) => section !== "flow"));

/** The sections with what is written and drawn. The others are lists of numbers, choices and switches. */
const written: ReadonlyArray<RulesPage> = ["company", "look", "web", "documents", "mails", "books"];

/** The sections that say how much there is of what their rules are about. */
const scoped: ReadonlyArray<RulesPage> = ["accounts", "domains", "invoices", "security", "services", "support"];

/** What is shown of the pages for customers beside the rules about them. */
const shownBeside: { readonly [Page in RulesPage]?: Array.NonEmptyReadonlyArray<PreviewPage> } = {
  look: ["home", "store", "cart", "invoice", "signIn", "mail"],
  accounts: ["signUp"],
  mails: ["mail"],
};

/** How documents look by what a form says, if it can be read. */
const triedIn = Schema.decodeOption(DocumentTrial.fields.rules);

/** The rules for the days around the expiry of a domain, by what a form says. */
const daysIn = Schema.decodeOption(DomainRules);

/** A section with more groups than these says first which ones it has. */
const few = 3;

const hostOf = (address: string): string => new URL(address).host;

/** What there is to know of a rule, and how much there is of what it is about. */
const together = (help: string | undefined, figure: Option.Option<string>) =>
  Array.join(Array.getSomes([Option.fromNullishOr(help), figure]), " · ");

const anchorOf = (group: string) => `group-${group}`;

/** The groups among the parts of a section. Each has its name as its key. */
const groupsAmong = <Name extends string>(names: ReadonlyArray<Name>, parts: ReadonlyArray<unknown>) =>
  Array.flatMap(parts, (part) =>
    Array.filter(names, (name) => Predicate.hasProperty(part, "elementKey") && part.elementKey === name),
  );

export const Settings = Html.component({
  name: "Settings",
  props: Schema.Struct({ section: Listed }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    draft: { query: GetSettingsDraft, args: () => ({}) },
    state: { query: GetSetupState, args: ({ props }) => (props.section === "projects" ? {} : undefined) },
    custom: {
      query: ListFields,
      args: ({ props }) => (props.section === "accounts" ? { query: {} } : undefined),
    },
    scope: { query: GetScope, args: ({ props }) => (Array.contains(scoped, props.section) ? {} : undefined) },
    formats: { query: ListEinvoiceFormats, args: ({ props }) => (props.section === "company" ? {} : undefined) },
    retention: { query: GetRetention, args: ({ props }) => (props.section === "retention" ? {} : undefined) },
    listed: { query: GetListedPages, args: ({ props }) => (props.section === "web" ? {} : undefined) },
    themes: { query: ListThemes, args: ({ props }) => (props.section === "look" ? {} : undefined) },
    outgoing: { query: GetOutgoing, args: ({ props }) => (props.section === "automation" ? {} : undefined) },
    latest: {
      query: GetDailyLatest,
      args: ({ props, reads }) => (props.section === "automation" && reads.visit.may("logs") ? {} : undefined),
    },
    departments: { query: ListDepartments, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { settings: labels, setup } = texts;
      const own = setup.settings;
      const { vocabulary } = words.messages;
      const { section } = h.props;
      const departments = Option.getOrElse(AsyncResult.value(h.queries.departments), () => []);
      const kept = AsyncResult.value(h.queries.retention);
      const listed = Option.getOrNull(AsyncResult.value(h.queries.listed));
      const outgoing = AsyncResult.value(h.queries.outgoing);
      const latest = Option.getOrNull(AsyncResult.value(h.queries.latest));
      const openProjects = Option.map(AsyncResult.value(h.queries.state), ({ projects }) =>
        own.openProjects(words.format.count(projects)),
      );
      const { count } = words.format;
      const scope = AsyncResult.value(h.queries.scope);
      const inUse = Option.map(scope, ({ accounts, invoices, services }) => ({
        askForConsent: own.scope.readers(count(accounts.readers)),
        applyCredit: own.scope.credit(count(invoices.holders), words.format.money(invoices.credit)),
        payMethodsRemovable: texts.overview.queue.customers(count(invoices.payers)),
        checkNewCustomers: own.scope.pending(count(services.pending)),
      }));
      /** What the next ticket is called by a pattern. Nobody knows that before if there is chance in it. */
      const nextTicket = (pattern: string) =>
        String.includes("{{code}}")(pattern)
          ? Option.none()
          : Option.map(scope, ({ support: { next } }) =>
              own.scope.nextTicket(numberOn(pattern, words.today, { number: `${next}`, code: "" })),
            );
      /** Whether somebody receives invoices that cannot be without a contact and a telephone. */
      const hasXrechnung = Option.exists(AsyncResult.value(h.queries.formats), (formats) =>
        Array.some(formats, ({ customers, format }) => format === "xrechnung" && customers > 0),
      );
      /** How many have a second step before it is demanded of all. */
      const having = (whose: keyof SecondStepShares) =>
        Option.getOrUndefined(
          Option.map(
            scope,
            ({
              security: {
                [whose]: { all, some },
              },
            }) => own.secondSteps(words.format.number(some), words.format.number(all)),
          ),
        );
      const custom = Array.filter(
        Option.getOrElse(AsyncResult.value(h.queries.custom), () => []),
        ({ enabled, owner }) => enabled && owner._tag === "Customers",
      );
      const departmentChoices = Array.map(departments, ({ id, name }) => ({ value: id, label: words.translate(name) }));
      const changes = Option.match(AsyncResult.value(h.queries.draft), {
        onNone: () => [],
        onSome: (draft) => draft.changes,
      });
      const isWritten = Array.contains(written, section);
      const unitOf = (unit: Unit, value: number) => own.units[unit](words.format.count(value));

      /** The rules of the section, those that belong together in a group. */
      const groupsOf = (
        form: Fields.Parts<Values>,
        fields: Fields.Fields<never, Values>,
        currency: Currency,
        published: SettingsForm,
      ) => {
        const { cell } = fields;
        const said = saying(texts);
        const group = <C extends View.Children<never>>(name: keyof typeof own.groups, ...children: C) =>
          fields
            .group(name, { label: own.groups[name] }, ...children)
            .attr("id", anchorOf(name))
            .key(name);
        const {
          companyAddress,
          companyAddressAbroad,
          companyEmail,
          companyName,
          invoiceContact,
          invoiceFormat,
          companyPhone,
          projects,
          renewAhead,
          ticketNumbers,
          untaxedCategory,
        } = form.whole.value;

        /** What an XRechnung cannot do without is said where it is missing. */
        const demanded = (isMissing: boolean) =>
          isMissing && (hasXrechnung || invoiceFormat === "xrechnung")
            ? { refused: own.neededFor(vocabulary.einvoiceFormat.xrechnung) }
            : {};

        /** What a rule is called, what else there is to know of it, and how much there is of what it is about. */
        const counting = (name: "applyCredit" | "askForConsent" | "checkNewCustomers" | "payMethodsRemovable") => {
          const { hint, label } = said(name);
          return { label, hint: together(hint, Option.map(inUse, Struct.get(name))) };
        };

        /** A number of days or hours, and from when they are counted. */
        const counted = (
          counts: Form.Cell<number, Values>,
          unit: Unit,
          { from, label = own.when, hint }: Partial<Fields.Labelled> & { readonly from?: From } = {},
        ) =>
          fields.integer(counts, {
            label,
            hint: from === undefined ? hint : own.from[from],
            unit: unitOf(unit, counts.value),
          });

        /** The same for what can be switched off. */
        const possibly = (
          name:
            | "cancelOrdersAfter"
            | "closeTicketsAfter"
            | "keepEndedFor"
            | "keepSnapshotsFor"
            | "postponeDays"
            | "remindLastDay"
            | "remindQuotes"
            | "transferDays",
          start: number,
          unit: Unit,
          from?: From,
        ) =>
          fields.switched(cell(name), { ...said(name), start }, (counts) =>
            counted(counts, unit, from === undefined ? {} : { from }),
          );

        return {
          company: () => {
            return [
              group(
                "identity",
                fields.text(cell("companyName"), said("companyName")),
                fields.optionalText(cell("companyEmail"), { ...said("companyEmail"), type: "email" }),
                fields.switched(
                  cell("companyAddress"),
                  { ...said("companyAddress"), start: blankAddress(visit.reading.region) },
                  (address) =>
                    AddressFields(h, words, fields, address, {
                      refused: companyRefused(words, address.value.country),
                    }),
                ),
                // Whoever has an address in Latin letters already needs no other, but can take back that it is left out.
                (companyAddressAbroad !== null ||
                  published.companyAddressAbroad !== null ||
                  (companyAddress !== null && !isInLatin(companyAddress))) &&
                  fields.switched(
                    cell("companyAddressAbroad"),
                    {
                      ...said("companyAddressAbroad"),
                      start: {
                        ...(companyAddress ?? blankAddress(visit.reading.region)),
                        ...Struct.pick(blankAddress(visit.reading.region), ["locality", "district", "lines"]),
                      },
                    },
                    (address) =>
                      AddressFields(h, words, fields, address, {
                        refused: companyRefused(words, address.value.country),
                      }),
                  ),
                fields.optionalText(cell("companyPhone"), {
                  ...said("companyPhone"),
                  ...dialled(words, companyPhone, companyAddress),
                  ...demanded(companyPhone === null),
                }),
                fields.optionalText(cell("companyWebsite"), { ...said("companyWebsite"), type: "url" }),
                OwnZoneField(h, words, fields, cell("timeZone"), said("timeZone")),
                fields.select(cell("language"), {
                  ...said("language"),
                  options: languageOptions(visit.site.allLanguages, [cell("language").value]),
                }),
                fields.checks(cell("offeredLanguages"), {
                  ...said("offeredLanguages"),
                  options: languageOptions(visit.site.allLanguages, cell("offeredLanguages").value),
                }),
              ),
              group(
                "registration",
                fields.text(cell("companyTaxId"), said("companyTaxId")),
                fields.entries(cell("taxNumbers"), {
                  ...said("taxNumbers"),
                  add: own.addTaxNumber,
                  blank: { country: EuropeanUnion.union, number: "" },
                  entry: (each) =>
                    h.div.class("columns columns-s").children(
                      OptionalCountryField(h, words, fields, withinUnion(Form.at(each, "country")), {
                        label: words.messages.common.country,
                        none: own.oneStopShop,
                      }),
                      fields.text(Form.at(each, "number"), { label: own.taxNumber }),
                    ),
                }),
                fields.text(cell("companyRegistration"), said("companyRegistration")),
                fields.text(cell("invoiceContact"), { ...said("invoiceContact"), ...demanded(invoiceContact === "") }),
              ),
              group(
                "bank",
                fields.text(cell("bankAccount"), said("bankAccount")),
                fields.text(cell("bankCode"), said("bankCode")),
                fields.text(cell("bankAccountHolder"), said("bankAccountHolder")),
              ),
            ];
          },
          look: () =>
            lookFields(
              h,
              words,
              texts,
              fields,
              form,
              said,
              filled(published),
              AsyncResult.getOrElse(h.queries.themes, () => []),
            ),

          web: () =>
            webFields(
              h,
              words,
              texts,
              fields,
              said,
              published.indexed && listed !== null
                ? { pages: listed.pages, address: addressIn(visit.site, "/sitemap.xml") }
                : null,
            ),
          documents: () => documentFields(texts, fields, said),
          invoices: () => [
            group(
              "issue",
              fields.checkbox(cell("billOnRegistrationDay"), said("billOnRegistrationDay")),
              fields.optionalAmount(cell("hourlyRate"), currency, said("hourlyRate")),
              fields.checkbox(cell("onlyOneUnpaid"), said("onlyOneUnpaid")),
              fields.checkbox(cell("groupLines"), said("groupLines")),
              fields.checkbox(cell("applyCredit"), counting("applyCredit")),
            ),
            group(
              "collect",
              possibly("remindQuotes", 3, "days", "beforeLast"),
              fields.checkbox(cell("renewAhead"), said("renewAhead")),
              renewAhead &&
                DaysAheadFields(words, fields, cell("renewAheadDays"), {
                  ...said("renewAheadDays"),
                  unit: (days) => unitOf("days", days),
                }),
              fields.checkbox(cell("jointPayments"), said("jointPayments")),
              possibly("transferDays", 7, "days"),
              possibly("postponeDays", 7, "days", "afterDue"),
              Array.isReadonlyArrayNonEmpty(departments) &&
                fields.switched(
                  cell("objections"),
                  { ...said("objections"), start: { departmentId: departments[0].id, days: 7 } },
                  (taken) =>
                    h.div.class("form form-pairs").children(
                      fields.select(Form.at(taken, "departmentId"), {
                        label: texts.support.tickets.department,
                        options: departmentChoices,
                      }),
                      counted(Form.at(taken, "days"), "days", { label: own.objectionDays }),
                    ),
                ),
              fields.checkbox(cell("gatewayChoice"), said("gatewayChoice")),
            ),
            group(
              "kept",
              fields.checkbox(cell("payMethodsRemovable"), counting("payMethodsRemovable")),
              fields.switched(cell("endingNoticeDay"), { label: said("endingNoticeDay").label, start: 1 }, (day) =>
                fields.integer(day, { label: own.dayOfMonth, hint: said("endingNoticeDay").hint }),
              ),
              fields.checkbox(cell("keepExpiredMethods"), said("keepExpiredMethods")),
            ),
            group(
              "credit",
              fields.optionalAmount(cell("creditMinimum"), currency, said("creditMinimum")),
              fields.optionalAmount(cell("creditMaximum"), currency, said("creditMaximum")),
              fields.optionalAmount(cell("creditLimit"), currency, said("creditLimit")),
              fields.entries(cell("creditSteps"), {
                ...said("creditSteps"),
                add: own.addAmount,
                blank: noNumber,
                isOrdered: true,
                entry: (step) => fields.amount(step, currency, { label: words.messages.document.amount }),
              }),
              fields.checkbox(cell("creditNeedsOrder"), said("creditNeedsOrder")),
              fields.checkbox(cell("creditPaidOut"), said("creditPaidOut")),
            ),
          ],
          services: () => [
            group(
              "orders",
              fields.checkbox(cell("hostDomainsOnce"), said("hostDomainsOnce")),
              fields.checkbox(cell("acceptPaidOrders"), said("acceptPaidOrders")),
              fields.checkbox(cell("checkNewCustomers"), counting("checkNewCustomers")),
              fields.checkbox(cell("assessKnownCustomers"), said("assessKnownCustomers")),
              fields.checkbox(cell("mailFirstInvoice"), said("mailFirstInvoice")),
              counted(cell("firstInvoiceDays"), "days", said("firstInvoiceDays")),
              counted(cell("priceNoticeDays"), "days", said("priceNoticeDays")),
              possibly("cancelOrdersAfter", 14, "days", "afterDue"),
              fields.optionalSelect(cell("handWork"), {
                ...said("handWork"),
                options: departmentChoices,
              }),
            ),
            group(
              "suspicion",
              h.p.class("faint small").children(said("orderSignals").hint),
              ...Array.map(OrderSignal.literals, (signal) =>
                fields.integer(Form.at(cell("orderSignals"), signal), {
                  label: texts.sales.order.checks.signals[signal],
                }),
              ),
            ),
            group(
              "accounts",
              fields.radios(cell("accountNames"), {
                ...said("accountNames"),
                options: Array.map(AccountNames.literals, (value) => ({ value, label: own.accountNames[value] })),
              }),
              fields.integer(cell("panelPasswordLength"), said("panelPasswordLength")),
              fields.checkbox(cell("panelPasswordSigns"), said("panelPasswordSigns")),
            ),
            group(
              "customers",
              fields.checkbox(cell("cancellation"), said("cancellation")),
              possibly("remindLastDay", 3, "days", "beforeLast"),
              possibly("keepEndedFor", 30, "days"),
              possibly("keepSnapshotsFor", 7, "days"),
              fields.checkbox(cell("creditDowngrades"), said("creditDowngrades")),
              fields.checks(cell("customerActions"), {
                ...said("customerActions"),
                options: [
                  ...Array.map(MachineAction.literals, (value): { value: AllowedAction; label: string } => ({
                    value,
                    label: words.messages.vocabulary.machineAction[value],
                  })),
                  ...deedsIn(words.naming),
                ],
              }),
            ),
            group(
              "panel",
              fields.entries(cell("panelLinks"), {
                ...said("panelLinks"),
                add: own.addPanelLink,
                blank: { page: "invoices", name: {} },
                isOrdered: true,
                named: ({ page }) => vocabulary.panelPage[page],
                entry: (link) =>
                  h.div.class("stack").children(
                    fields.select(Form.at(link, "page"), {
                      label: own.panelPage,
                      options: Array.map(PanelPage.literals, (value) => ({
                        value,
                        label: vocabulary.panelPage[value],
                      })),
                    }),
                    fields.translated(Form.at(link, "name"), { label: own.panelName, hint: own.panelNameHint }),
                  ),
              }),
            ),
          ],
          withdrawal: () => [
            fields.entries(cell("withdrawals"), {
              ...said("withdrawals"),
              add: own.withdrawal.addRule,
              blank: { countries: [EuropeanUnion.union], days: 14, text: {} },
              entry: (rule) =>
                h.div.class("stack").children(
                  fields.entries(Form.at(rule, "countries"), {
                    label: own.withdrawal.countries,
                    add: own.withdrawal.addCountry,
                    blank: EuropeanUnion.union,
                    entry: (country) =>
                      OptionalCountryField(h, words, fields, withinUnion(country), {
                        label: words.messages.common.country,
                        none: words.format.country(EuropeanUnion.union),
                      }),
                  }),
                  fields.integer(Form.at(rule, "days"), { label: own.withdrawal.days }),
                  fields.translated(Form.at(rule, "text"), {
                    label: own.withdrawal.text,
                    hint: own.withdrawal.textHint,
                    rows: 8,
                  }),
                ),
            }),
            fields.radios(cell("withdrawalOfDomains"), {
              ...said("withdrawalOfDomains"),
              options: Array.map(Withdrawable.literals, (value) => ({ value, label: vocabulary.withdrawable[value] })),
            }),
          ],
          domains: () => [
            DomainSteps(h, words, texts, fields, form.known, { currencies: visit.site.currencies, published }),
            group(
              "registrars",
              counted(cell("syncDomainsEvery"), "hours", said("syncDomainsEvery")),
              counted(cell("syncComingEvery"), "hours", said("syncComingEvery")),
              fields.checks(cell("followRegistrars"), {
                ...said("followRegistrars"),
                options: Array.map(DomainFact.literals, (value) => ({ value, label: vocabulary.domainFact[value] })),
              }),
              fields.lines(cell("nameservers"), { ...said("nameservers"), rows: 3 }),
              fields.switched(
                cell("domainContact"),
                {
                  ...said("domainContact"),
                  // Most operators look after the domains as a company.
                  start: {
                    givenName: "",
                    familyName: "",
                    organization: companyName,
                    email: companyEmail ?? "",
                    phone: "",
                    address: companyAddress ?? blankAddress(visit.reading.region),
                  },
                },
                (contact) => RegistrantFields(h, words, fields, contact),
              ),
            ),
            group(
              "customers",
              fields.checkbox(cell("customersRelease"), said("customersRelease")),
              fields.checkbox(cell("customersRemove"), said("customersRemove")),
              fields.checkbox(cell("lateRenewals"), said("lateRenewals")),
            ),
            group(
              "names",
              fields.lines(cell("spotlight"), { ...said("spotlight"), rows: 4 }),
              fields.integer(cell("suggestions"), said("suggestions")),
              fields.lines(cell("suggestedExtensions"), { ...said("suggestedExtensions"), rows: 4 }),
              fields.checkbox(cell("internationalNames"), said("internationalNames")),
              fields.switched(
                cell("premiumDomains"),
                { ...said("premiumDomains"), start: { ranges: [], beyond: blankMarkup } },
                (premium) =>
                  h.div.class("stack").children(
                    fields.entries(Form.at(premium, "ranges"), {
                      label: own.ranges,
                      add: own.addRange,
                      blank: { below: noNumber, markup: blankMarkup },
                      entry: (range) =>
                        h.div
                          .class("stack")
                          .children(
                            fields.amount(Form.at(range, "below"), currency, { label: own.below }),
                            ...MarkupFields(fields, texts, Form.at(range, "markup"), currency),
                          ),
                    }),
                    ...MarkupFields(fields, texts, Form.at(premium, "beyond"), currency, own.beyond),
                  ),
              ),
            ),
          ],
          einvoicing: () => [
            group(
              "receiving",
              fields.select(cell("invoiceFormat"), {
                ...said("invoiceFormat"),
                options: formatOptions(words, Format.literals),
              }),
              PeppolIdFields(h, words, fields, cell("peppolId"), said("peppolId")),
            ),
            group(
              "untaxed",
              fields.optionalSelect(cell("untaxedCategory"), {
                ...said("untaxedCategory"),
                none: own.untaxedNone,
                options: Array.map(Untaxed.literals, (value) => ({ value, label: own.untaxed[value] })),
              }),
              // A line taxed at zero names no reason, as the standard forbids one there.
              (untaxedCategory === "E" || untaxedCategory === "O") &&
                fields.translated(cell("untaxedReason"), {
                  ...said("untaxedReason"),
                  isDemanded: untaxedCategory === "E",
                  refused: misfitIn(words, form.whole.value)("untaxedReason"),
                }),
            ),
            group(
              "suppliers",
              fields.optionalText(cell("supplierInvoicesTo"), { ...said("supplierInvoicesTo"), type: "email" }),
            ),
          ],
          security: () => [
            group(
              "staffAccess",
              fields.checkbox(cell("staffSecondStep"), { ...said("staffSecondStep"), hint: having("staff") }),
              fields.checkbox(cell("staffReset"), said("staffReset")),
              fields.lines(cell("staffNetworks"), said("staffNetworks")),
              fields.optionalInteger(cell("blockStaffAfter"), { ...said("blockStaffAfter"), none: setup.never }),
              fields.integer(cell("blockStaffWithin"), said("blockStaffWithin")),
              fields.integer(cell("blockStaffFor"), said("blockStaffFor")),
              fields.integer(cell("staffIdleMinutes"), said("staffIdleMinutes")),
              fields.integer(cell("staffSessionHours"), said("staffSessionHours")),
            ),
            group(
              "customerAccess",
              fields.checkbox(cell("customerSecondStep"), { ...said("customerSecondStep"), hint: having("customers") }),
              fields.checkbox(cell("phonePin"), said("phonePin")),
              fields.checkbox(cell("customerKeys"), said("customerKeys")),
              fields.checkbox(cell("entryLinks"), said("entryLinks")),
              fields.integer(cell("customerIdleHours"), said("customerIdleHours")),
              fields.integer(cell("customerSessionDays"), said("customerSessionDays")),
            ),
            group(
              "passwords",
              fields.integer(cell("passwordLength"), said("passwordLength")),
              fields.integer(cell("passwordHistory"), said("passwordHistory")),
              fields.checkbox(cell("askForLeaks"), { ...said("askForLeaks"), hint: hostOf(Outgoing.leakedPasswords) }),
            ),
          ],
          accounts: () => [
            group(
              "signUp",
              fields.select(cell("registration"), {
                ...said("registration"),
                options: Array.map(RegistrationMode.literals, (value) => ({ value, label: setup.registration[value] })),
              }),
              fields.checkbox(cell("verifyEmail"), said("verifyEmail")),
              fields.optionalInteger(cell("restAfter"), { ...said("restAfter"), none: setup.never }),
              fields.checkbox(cell("chooseMails"), said("chooseMails")),
            ),
            h.section
              .class("card stack")
              .key("details")
              .children(
                h.div
                  .class("row-apart")
                  .children(
                    h.h2(setup.signUp.title),
                    visit.may("settings.change") &&
                      h.a
                        .attr("href", StaffRoute.CustomFields.href({ search: { of: "Customers", edit: "new" } }))
                        .children(setup.signUp.add),
                  ),
                SignUpTable(h, words, texts, fields, custom),
              ),
            group(
              "news",
              fields.checkbox(cell("askForConsent"), counting("askForConsent")),
              fields.translated(cell("consentText"), said("consentText")),
            ),
          ],
          projects: () => [
            h.section
              .class("card stack")
              .key("projects")
              .children(
                h.div.class("row-apart").children(
                  h.h2(said("projects").label),
                  fields.rowSwitch(
                    {
                      ...cell("projects"),
                      value: projects ? true : null,
                      set: (isOn) => cell("projects").set(isOn !== null),
                    },
                    { label: said("projects").label, start: true },
                  ),
                ),
                h.p.class("faint").children(Option.getOrNull(openProjects)),
              ),
            ...(projects
              ? [
                  group(
                    "projectWork",
                    fields.switched(cell("projectsShown"), { ...said("projectsShown"), start: [] }, (parts) =>
                      fields.checks(parts, {
                        label: own.projectParts,
                        options: Array.map(ProjectPart.literals, (value) => ({
                          value,
                          label: words.messages.vocabulary.projectPart[value],
                        })),
                      }),
                    ),
                  ),
                ]
              : []),
          ],
          support: () => [
            group(
              "tickets",
              possibly("closeTicketsAfter", 72, "hours", "silent"),
              fields.text(cell("ticketNumbers"), {
                ...said("ticketNumbers"),
                hint: together(said("ticketNumbers").hint, nextTicket(ticketNumbers)),
              }),
              fields.checkbox(cell("keepPlaceInQueue"), said("keepPlaceInQueue")),
              fields.checkbox(cell("latestMessageFirst"), said("latestMessageFirst")),
              fields.checkbox(cell("reopenByMail"), said("reopenByMail")),
              fields.checkbox(cell("copiesByMail"), said("copiesByMail")),
            ),
            group(
              "files",
              fields.series(
                cell("attachmentTypes"),
                // Some write the extension without its dot.
                {
                  show: (type) => type,
                  read: (typed) => `.${pipe(typed, String.replace(/^\./, ""), String.toLowerCase)}`,
                },
                said("attachmentTypes"),
              ),
              fields.integer(cell("attachmentMegabytes"), { ...said("attachmentMegabytes"), unit: own.megabytes }),
            ),
          ],
          content: () => [
            group(
              "published",
              fields.select(cell("networkReaders"), { ...said("networkReaders"), options: readersIn(words) }),
              fields.checks(cell("shareOn"), {
                ...said("shareOn"),
                options: Array.map(ShareNetwork.literals, (value) => ({ value, label: nameOfNetwork(value) })),
              }),
              fields.select(cell("outdatedArticles"), {
                ...said("outdatedArticles"),
                options: Array.map(OutdatedText.literals, (value) => ({
                  value,
                  label: words.messages.vocabulary.outdatedText[value],
                })),
              }),
            ),
            group(
              "downloads",
              fields.integer(cell("downloadMegabytes"), { ...said("downloadMegabytes"), unit: own.megabytes }),
            ),
          ],
          mails: () => [
            group(
              "sending",
              fields.text(cell("staffSender"), said("staffSender")),
              fields.optionalText(cell("copyOfAll"), { ...said("copyOfAll"), type: "email" }),
            ),
            group(
              "around",
              fields.translated(cell("mailHeader"), { ...said("mailHeader"), rows: 3 }),
              fields.translated(cell("mailSignature"), { ...said("mailSignature"), rows: 3 }),
              fields.translated(cell("mailFooter"), { ...said("mailFooter"), rows: 3 }),
            ),
          ],
          automation: () => [
            group(
              "daily",
              fields.select(
                {
                  path: "dailyHour",
                  value: `${form.whole.value.dailyHour}`,
                  set: (hour) => ({ ...form.whole.value, dailyHour: Number(hour) }),
                },
                {
                  ...said("dailyHour"),
                  hint: visit.site.timeZone,
                  options: Array.map(Array.range(0, 23), (hour) => ({
                    value: `${hour}`,
                    label: words.format.hour(hour),
                  })),
                },
              ),
            ),
            h.section
              .class("card stack")
              .attr("id", anchorOf("limits"))
              .key("limits")
              .children(
                h.h2(texts.logs.daily.parts),
                h.p.class("small faint").children(said("taskLimits").hint),
                TaskTable(h, words, texts, fields, latest),
              ),
            Option.match(outgoing, {
              onNone: () => null,
              onSome: (requests) =>
                h.section
                  .class("card stack")
                  .attr("id", anchorOf("outside"))
                  .key("outside")
                  .children(
                    h.h2(own.groups.outside),
                    RequestTable(h, words, texts, fields, form.whole.value, requests),
                  ),
            }),
          ],
          retention: () => [
            Option.match(kept, {
              onNone: () => null,
              onSome: (retention) =>
                h.section
                  .class("card stack")
                  .key("kept")
                  .children(
                    h.p.class("small faint").children(setup.retention.hint),
                    RetentionTable(h, words, texts, fields, retention),
                  ),
            }),
            group(
              "deleting",
              counted(cell("answerDataWithin"), "days", said("answerDataWithin")),
              fields.checkbox(cell("eraseLoneUsers"), said("eraseLoneUsers")),
            ),
          ],
          books: () => {
            const ownBooks = own.books;
            const account = (
              accounts: Form.Cell<Accounts, Values>,
              name: Exclude<keyof Accounts, "debtors" | "money" | "revenue">,
            ) => fields.text(Form.at(accounts, name), { label: ownBooks[name] });
            return [
              fields.switched(cell("bookAccounts"), { ...said("bookAccounts"), start: blankAccounts }, (accounts) =>
                h.div.class("stack stack-l").children(
                  fields.group(
                    "chart",
                    { label: ownBooks.chart, hint: ownBooks.chartHint },
                    h.div
                      .class("row")
                      .children(
                        ...Array.map(Record.toEntries(bookCharts), ([name, chart]) =>
                          h.span.key(name).children(fields.changes(name, accounts.set(chart))),
                        ),
                      ),
                  ),
                  fields.group(
                    "owed",
                    { label: ownBooks.groups.owed },
                    account(accounts, "receivable"),
                    fields.text(debtorsOf(accounts), { label: ownBooks.debtors, hint: ownBooks.debtorsHint }),
                    account(accounts, "credit"),
                    account(accounts, "grants"),
                  ),
                  fields.group(
                    "revenue",
                    { label: ownBooks.groups.revenue },
                    fields.entries(Form.at(accounts, "revenue"), {
                      label: ownBooks.revenue,
                      add: ownBooks.addRate,
                      blank: { rate: noNumber, account: "" },
                      entry: (revenue) =>
                        h.div.class("columns columns-s").children(
                          fields.rate(Form.at(revenue, "rate"), { label: ownBooks.rate }),
                          OptionalCountryField(h, words, fields, countryOf(revenue), {
                            label: words.messages.common.country,
                            none: setup.taxRules.everywhere,
                          }),
                          fields.text(Form.at(revenue, "account"), { label: ownBooks.account }),
                          fields.text(taxOf(revenue), {
                            label: ownBooks.taxAccount,
                            hint: ownBooks.taxAccountHint,
                          }),
                        ),
                    }),
                    account(accounts, "untaxed"),
                    account(accounts, "reverseCharge"),
                    account(accounts, "tax"),
                  ),
                  fields.group(
                    "money",
                    { label: ownBooks.groups.money },
                    ...Array.map(gatewayChoices(words.naming), ({ label, value: gateway }) =>
                      fields.text(moneyOf(accounts, gateway), { label }),
                    ),
                    account(accounts, "elsewhere"),
                    account(accounts, "noted"),
                    account(accounts, "fees"),
                  ),
                  fields.group(
                    "affiliates",
                    { label: ownBooks.groups.affiliates },
                    account(accounts, "commission"),
                    account(accounts, "commissionAbroad"),
                  ),
                  fields.group(
                    "expenses",
                    { label: texts.titles.Expenses },
                    account(accounts, "expenses"),
                    account(accounts, "inputTax"),
                  ),
                ),
              ),
              fields.switched(
                cell("datev"),
                { ...said("datev"), start: { consultant: noNumber, client: noNumber, yearBegins: 1 } },
                (datev) =>
                  h.div.class("stack").children(
                    fields.integer(Form.at(datev, "consultant"), { label: ownBooks.consultant }),
                    fields.integer(Form.at(datev, "client"), { label: ownBooks.client }),
                    fields.select(
                      {
                        path: `${datev.path}.yearBegins`,
                        value: `${datev.value.yearBegins}`,
                        set: (month) => datev.set({ ...datev.value, yearBegins: Number(month) }),
                      },
                      {
                        label: ownBooks.yearBegins,
                        options: Array.map(Array.range(1, 12), (month) => ({
                          value: `${month}`,
                          label: words.format.monthName(month),
                        })),
                      },
                    ),
                    fields.checkbox(documentsOf(datev), { label: ownBooks.documents, hint: ownBooks.documentsHint }),
                  ),
              ),
            ];
          },
        }[section]();
      };

      /** The pages for customers that show what the rules of a section are about. */
      const pages = shownBeside[section];
      /** What the rules lead to, beside them. */
      const besides = (values: Values) => {
        if (section === "company") return Letterhead(h, texts, values);
        if (section === "web") return ConsentPreview(h, words, texts, values);
        if (section === "books") return visit.may("billing") ? BooksTrial(h, {}) : null;
        if (section === "documents") {
          return DocumentPreview(h, { props: { rules: Option.getOrNull(triedIn(values)) } });
        }
        if (pages === undefined) return null;
        const chosen = section === "look" ? chosenIn(values) : {};
        return SitePreview(h, { props: { pages, language: visit.site.language, chosen, changes } });
      };

      return Page(h, {
        props: { title: labels.section[section] },
        view: (page) =>
          h.section.class("stack stack-l").children(
            SectionHead(h, words, texts, { title: page.title(h.h1), section, changes }),
            Loaded(h, words, h.queries.draft, ({ now: settings, rules }) => {
              const now = { ...settings, ...rules };
              return h.div.class("stack stack-l").children(
                section === "mails" && MailSending(h, {}),
                Option.match(scope, {
                  onNone: () => null,
                  onSome: ({ domains, support }) =>
                    section === "domains"
                      ? Figures(h, [
                          [own.scope.extensions, words.format.number(domains.extensions)],
                          [texts.titles.Domains, words.format.number(domains.live)],
                          [own.scope.coming, words.format.number(domains.coming)],
                        ])
                      : section === "support"
                        ? Figures(h, [
                            [own.scope.open, words.format.number(support.open)],
                            [texts.support.tickets.waiting, words.format.number(support.waiting)],
                            [own.scope.closing, words.format.number(support.closing)],
                          ])
                        : null,
                }),
                section === "einvoicing" && EinvoiceFormats(h, {}),
                section === "automation" && visit.may("logs") && DailyFigures(h, {}),
                Option.match(kept, {
                  onNone: () => null,
                  onSome: (retention) => RetentionFigures(h, words, texts, retention),
                }),
                // The first one is the default one, in which the operator thinks.
                Option.match(Array.head(visit.site.currencies), {
                  onNone: () => null,
                  onSome: (currency) =>
                    (isGuarded(section) ? SafeguardsForm : SectionForm)(h, {
                      key: section,
                      props: {
                        subject: { section },
                        initial: filled(now),
                        success: setup.versions.waits,
                        successOtherwise: setup.versions.holds,
                      },
                      view: (form) => {
                        const fields = Fields.of(h, words, form, isWritten ? "pairs" : "rows");
                        const aside = besides(form.whole.value);
                        const parts = groupsOf(form, fields, currency, settings);
                        const groups = groupsAmong(Struct.keys(own.groups), parts);
                        const sheet = fields.sheet(...parts, fields.save("main", setup.versions.atOnce));

                        return h.div.class("stack").children(
                          section === "domains" &&
                            DomainTimeline(h, words, texts, {
                              now: settings,
                              // As long as something is no value, it stands there as it was.
                              next: Option.getOrElse(daysIn(form.whole.value), () => now),
                            }),
                          groups.length > few &&
                            h.nav
                              .class("views")
                              .attr("aria-label", own.contents)
                              .children(
                                ...Array.map(groups, (name) =>
                                  h.a
                                    .key(name)
                                    .attr("href", `#${anchorOf(name)}`)
                                    .children(own.groups[name]),
                                ),
                              ),
                          h.div
                            .class(
                              aside === null ? "" : isWritten || section === "accounts" ? "beside" : "stack",
                              (section === "look" || section === "documents") && "preview-beside",
                            )
                            .children(
                              section === "look"
                                ? h.div
                                    .class("stack stack-l")
                                    .children(
                                      sheet,
                                      LookFiles(h, { props: { published: settings, wanted: now } }),
                                      LookAsFile(h, {}),
                                    )
                                : sheet,
                              aside,
                            ),
                        );
                      },
                    }),
                }),
              );
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      GetSettingsDraft.layer,
      GetRetention.layer,
      GetListedPages.layer,
      ListThemes.layer,
      GetOutgoing.layer,
      GetDailyLatest.layer,
      GetSetupState.layer,
      GetScope.layer,
      ListEinvoiceFormats.layer,
      ListFields.layer,
      DraftSettings.layer,
      SaveSettings.layer,
      SaveSafeguards.layer,
      DraftSafeguards.layer,
      ListDepartments.layer,
    ]),
  );
