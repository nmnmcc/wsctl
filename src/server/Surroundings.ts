/** What every page shows of the installation. */
import { Array, DateTime, Effect, Option, Predicate, Struct } from "effect";

import type { CustomerSession, StaffSession } from "#domain/Access";
import { offeredFormats } from "#domain/Electronic";
import { limitsOf } from "#domain/Files";
import { companyCountry, type Settings } from "#domain/Settings";
import { officeRules, type SiteView, type Surroundings } from "#domain/Site";

import * as Captcha from "./Captcha.ts";
import * as Clearances from "./Clearances.ts";
import * as Currencies from "./Currencies.ts";
import * as CustomFields from "./CustomFields.ts";
import * as Extensions from "./Extensions.ts";
import * as Identities from "./Identities.ts";
import { shown } from "./look/Address.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import * as Payments from "./Payments.ts";
import * as PluginPages from "./PluginPages.ts";
import * as PluginReports from "./PluginReports.ts";
import * as Restorations from "./Restorations.ts";
import { Site } from "./Site.ts";
import * as SiteClosings from "./SiteClosings.ts";
import * as TaxClasses from "./TaxClasses.ts";
import { readableByCustomers, readableByStaff } from "./Wording.ts";

const logoOf = ({ darkLogo, logo }: Settings, url: URL): SiteView["logo"] =>
  logo === null
    ? null
    : {
        light: shown(url, logo),
        dark: darkLogo === null ? null : shown(url, darkLogo),
      };

/** What plugins bring that pages name, as far as whoever looks may know of it. */
export type Named = Pick<SiteView, "isPaused" | "modules" | "pluginPages" | "reports">;

export const namedForCustomers = (session: CustomerSession | null) =>
  Effect.all({
    modules: Modules.namedOpenly,
    reports: Effect.succeed([]),
    pluginPages: session === null ? Effect.succeed([]) : PluginPages.forCustomer(session),
    isPaused: Effect.succeed(false),
  });

export const namedForStaff = ({ permissions }: StaffSession) =>
  Effect.all({
    modules: Modules.named,
    reports: PluginReports.knownTo(permissions),
    pluginPages: PluginPages.forStaff(permissions),
    isPaused: Effect.map(Restorations.standing, Predicate.isNotUndefined),
  });

export const siteView = (settings: Settings, named: Named, standing: SiteClosings.Standing) =>
  Effect.map(
    Effect.all([
      Currencies.list,
      Site,
      Identities.offered(settings),
      CustomFields.askedFields({ _tag: "Customers" }, "first"),
      Payments.keepers,
      Extensions.areSold,
      Clearances.nationalOf(settings),
      readableByCustomers(settings),
      Captcha.notice,
    ]),
    ([
      currencies,
      { source, url: address },
      signInWith,
      signUpFields,
      keepers,
      domains,
      national,
      readable,
      captchaNotice,
    ]): SiteView => ({
      url: address.href,
      companyName: settings.companyName,
      companyCountry: companyCountry(settings),
      withdrawals: Array.isReadonlyArrayNonEmpty(settings.withdrawals),
      corners: settings.brandCorners,
      logo: logoOf(settings, address),
      language: settings.language,
      timeZone: DateTime.zoneToString(settings.timeZone),
      currencies: Array.map(currencies, ({ code, decimals }) => ({ code, decimals })),
      domains,
      pages: SiteClosings.stateOf(standing),
      languages: readable.offered,
      allLanguages: readable.here,
      files: limitsOf(settings),
      networkReaders: settings.networkReaders,
      shareOn: settings.shareOn,
      sourceUrl: source.href,
      registration: settings.registration,
      verifyEmail: settings.verifyEmail,
      requiredFields: settings.requiredFields,
      signUpFields,
      consent: { isAsked: settings.askForConsent, text: settings.consentText },
      affiliates: settings.affiliates
        ? { canJoin: settings.affiliatesJoin, remembersFor: settings.affiliatesRememberedFor }
        : null,
      cancellation: settings.cancellation,
      renewAhead: settings.renewAhead,
      keepsPayMethods: Array.isReadonlyArrayNonEmpty(keepers),
      chargesTaxes: settings.taxes,
      looksAtDomains: settings.lookAtDomains,
      jointPayments: settings.jointPayments,
      projects: settings.projects,
      passwordLength: settings.passwordLength,
      phonePin: settings.phonePin,
      customerKeys: settings.customerKeys,
      signInWith,
      staffReset: settings.staffReset,
      captchaNotice,
      ...named,
      einvoices: {
        usual: settings.invoiceFormat,
        offered: offeredFormats(settings),
        national: Option.getOrNull(Option.map(national, ({ nature }) => Struct.pick(nature, ["isAddressed"]))),
      },
    }),
  );

/** The same for a page that is already open, and what has come of whoever looks at it. */
export const forStaff = (session: StaffSession) =>
  Effect.gen(function* () {
    const { settings } = yield* Office;
    return {
      ...Struct.pick(settings, officeRules),
      taxClasses: yield* TaxClasses.names,
      pagesIn: (yield* readableByStaff(settings)).offered,
      session,
      site: yield* siteView(settings, yield* namedForStaff(session), yield* SiteClosings.standing),
    } satisfies typeof Surroundings.Type;
  });
