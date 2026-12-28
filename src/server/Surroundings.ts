/** What every page shows of the installation. */
import { Array, DateTime, Effect, Struct } from "effect";

import type { StaffSession } from "#domain/Access";
import { offeredFormats } from "#domain/Electronic";
import { limitsOf } from "#domain/Files";
import type { NamedModules } from "#domain/Modules";
import { companyCountry, languagesOffered, type Settings } from "#domain/Settings";
import { officeRules, type SiteView, type Surroundings } from "#domain/Site";

import * as Currencies from "./Currencies.ts";
import * as CustomFields from "./CustomFields.ts";
import * as Extensions from "./Extensions.ts";
import * as Identities from "./Identities.ts";
import { shown } from "./look/Address.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import * as Payments from "./Payments.ts";
import { Site } from "./Site.ts";
import * as SiteClosings from "./SiteClosings.ts";

const logoOf = ({ darkLogo, logo }: Settings, url: URL): SiteView["logo"] =>
  logo === null
    ? null
    : {
        light: shown(url, logo),
        dark: darkLogo === null ? null : shown(url, darkLogo),
      };

/** With the names of modules that whoever reads it may know. */
export const siteView = (settings: Settings, modules: NamedModules, isClosed: boolean) =>
  Effect.map(
    Effect.all([
      Currencies.list,
      Site,
      Identities.offered(settings),
      CustomFields.askedFields({ _tag: "Customers" }, "first"),
      Payments.keepers,
      Extensions.areSold,
    ]),
    ([currencies, { source, url: address }, signInWith, signUpFields, keepers, domains]): SiteView => ({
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
      isClosed,
      languages: languagesOffered(settings),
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
      signInWith,
      staffReset: settings.staffReset,
      modules,
      einvoices: { usual: settings.invoiceFormat, offered: offeredFormats(settings) },
    }),
  );

/** The same for a page that is already open, and what has come of whoever looks at it. */
export const forStaff = (session: StaffSession) =>
  Effect.gen(function* () {
    const { settings } = yield* Office;
    const { closed } = yield* SiteClosings.standing;
    return {
      ...Struct.pick(settings, officeRules),
      session,
      site: yield* siteView(settings, yield* Modules.named, closed !== null),
    } satisfies typeof Surroundings.Type;
  });
