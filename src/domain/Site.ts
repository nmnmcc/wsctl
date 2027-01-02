/** What every page shows of the installation, and to whom. */
import { Schema, String, Struct } from "effect";

import { CustomerSession, StaffSession, UserSession } from "./Access.ts";
import { AskedField } from "./CustomFields.ts";
import { Format } from "./Electronic.ts";
import { FileLimits } from "./Files.ts";
import { FrameView } from "./Front.ts";
import { OtherSignIn, StaffService } from "./Identities.ts";
import { NetworkIssueId } from "./Ids.ts";
import { CatalogPlace, Language } from "./Language.ts";
import { Corners, Shown } from "./Look.ts";
import { NamedModules, Words } from "./Modules.ts";
import { Currency } from "./Money.ts";
import { OthersView } from "./Others.ts";
import { WordsInUse } from "./OwnWords.ts";
import { PluginPage } from "./PluginPages.ts";
import { PluginReport } from "./PluginReports.ts";
import { ShareNetwork } from "./Sharing.ts";
import { PagesState, SiteClosedNotice, SiteClosingNotice } from "./SiteClosings.ts";
import { PricesListed } from "./Store.ts";
import { TaxClassName } from "./TaxClasses.ts";
import { RulesView } from "./TermsOfService.ts";
import { CountryCode, CurrencyCode, Line } from "./Text.ts";
import { inEach } from "./Translated.ts";
import { ProfileField, Readers, RegistrationMode } from "./Vocabulary.ts";

/** Whether the pages are light or dark, or as the device of the reader is. */
export const Mode = Schema.Literals(["system", "light", "dark"]);
export type Mode = typeof Mode.Type;

/** How someone reads: the language, the conventions of a place, and the time that their clocks show. */
export const Reading = Schema.Struct({
  language: Language,
  /** Whose way to write numbers and days they are used to. It does not tell where they are. */
  region: Schema.NullOr(CountryCode),
  /** The day with which their week begins, from 0 for Sunday to 6 for Saturday. The server says it, as not every browser knows. */
  firstWeekday: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 })),
  timeZone: Schema.String,
  /** Whether that is the reader's own time, chosen in their account or told by their browser, and not the operator's. */
  isOwnTime: Schema.Boolean,
  /**
   * In which a visitor sees prices: the one that they have chosen, or else that of the country. Customers see them in the
   * currency of their account.
   */
  currency: Schema.NullOr(CurrencyCode),
  /**
   * Where they are, as far as they have said it: in their account, or for a visitor by a choice in the store. Until then,
   * a visitor sees the prices of the country of the operator.
   */
  country: Schema.NullOr(CountryCode),
  /** How they want prices to be listed. Otherwise it is as the operator sets them. */
  prices: Schema.NullOr(PricesListed),
  mode: Mode,
});
export type Reading = typeof Reading.Type;

export const SiteView = Schema.Struct({
  /** The address of the installation. It ends with a slash, for it may have a path, such as `https://example.com/billing/`. */
  url: Schema.String,
  companyName: Schema.String,
  companyCountry: Schema.NullOr(CountryCode),
  corners: Corners,
  /** Without one, the name of the company stands in its place. One for dark pages is only there besides the other. */
  logo: Schema.NullOr(Schema.Struct({ light: Shown, dark: Schema.NullOr(Shown) })),
  /** For what the operator has not written in the language of the reader. */
  language: Language,
  /** The name of the time zone of the operator, such as `Europe/Berlin`. */
  timeZone: Schema.String,
  /** The currencies on offer, the operator's own first. */
  currencies: Schema.Array(Currency),
  /** Those that customers can choose. */
  languages: Schema.Array(Language),
  /** All that there are here, those of plugins among them, whether customers can choose them or not. */
  allLanguages: Schema.Array(Language),
  /** Whether the store sells domains. */
  domains: Schema.Boolean,
  /** Whether anybody but staff sees the pages for customers at the moment. */
  pages: PagesState,
  /** Whether wsctl does nothing by itself since a backup was restored. Customers do not hear of it. */
  isPaused: Schema.Boolean,
  /** Which files are accepted, by what they are for. */
  files: Schema.Struct({ messages: FileLimits, downloads: FileLimits, pictures: FileLimits }),
  /** Who sees the state of the network. */
  networkReaders: Readers,
  /** The networks on which readers can tell others about the news. */
  shareOn: Schema.Array(ShareNetwork),
  /** Where everyone can get the source of the program that they use here, as its license promises them. */
  sourceUrl: Schema.String,
  /** How visitors can make an account: by themselves, only with an order, or not at all. */
  registration: RegistrationMode,
  /** Whether nobody orders before they have confirmed their email address, for which they need an account first. */
  verifyEmail: Schema.Boolean,
  /** What has to be filled in for an account, and how someone is asked whether they want news and offers. */
  requiredFields: Schema.Array(ProfileField),
  /** The custom fields that are asked when someone signs up. */
  signUpFields: Schema.Array(AskedField),
  consent: Schema.Struct({ isAsked: Schema.Boolean, text: inEach(Line) }),
  /** The affiliate programme, if there is one. */
  affiliates: Schema.NullOr(
    Schema.Struct({
      /** Whether customers can join it by themselves. */
      canJoin: Schema.Boolean,
      /** For how many days whoever followed the link of an affiliate counts as brought by them. */
      remembersFor: Schema.Int,
    }),
  ),
  /** Whether private customers in some country can withdraw from a contract. */
  withdrawals: Schema.Boolean,
  /** Whether customers can cancel services. */
  cancellation: Schema.Boolean,
  /** Whether customers can renew services before they are invoiced. */
  renewAhead: Schema.Boolean,
  /** How long a password has to be that someone chooses. */
  passwordLength: Schema.Int,
  /** Whether people show on the phone with a PIN who they are. */
  phonePin: Schema.Boolean,
  /** Whether customers can make keys with which programs of theirs use the API. */
  customerKeys: Schema.Boolean,
  /** The other services with which customers sign in. */
  signInWith: Schema.Array(OtherSignIn),
  /** Whether staff who have forgotten their password can have a link sent by themselves. */
  staffReset: Schema.Boolean,
  /** Whether some way to pay keeps payment methods of customers. */
  keepsPayMethods: Schema.Boolean,
  /** Whether taxes are charged at all, so that prices have to say whether these are in them. */
  chargesTaxes: Schema.Boolean,
  /** Whether it is looked up once a day where domains lead. */
  looksAtDomains: Schema.Boolean,
  /** Whether customers can pay several invoices at once. */
  jointPayments: Schema.Boolean,
  /** Whether staff keep projects. */
  projects: Schema.Boolean,
  /**
   * The names of modules that were ever set up, which payments and answers
   * name. Those of panels, registrars and access points reach the staff alone.
   */
  modules: NamedModules,
  /** What the service that tells people from programs wants to be said on the pages, with its links as in Markdown. */
  captchaNotice: Schema.NullOr(Words),
  /** The reports that plugins bring, as far as whoever looks may see them. Customers hear of none. */
  reports: Schema.Array(PluginReport),
  /** The pages and sections that plugins bring, as far as whoever looks may see them. */
  pluginPages: Schema.Array(PluginPage),
  /** What accounts receive of their documents unless they choose, and what they can choose. */
  einvoices: Schema.Struct({
    usual: Format,
    offered: Schema.Array(Format),
    /** The national system for invoices that is told of them, if there is one, and whether buyers have an address there. */
    national: Schema.NullOr(Schema.Struct({ isAddressed: Schema.Boolean })),
  }),
});
export type SiteView = typeof SiteView.Type;

/** What a store has to know of the operator that is not on the pages of wsctl: what is on offer, and what an account takes. */
export const StoreRules = Schema.Struct({
  ...RulesView.fields,
  ...Struct.pick(SiteView.fields, [
    "affiliates",
    "chargesTaxes",
    "companyName",
    "consent",
    "currencies",
    "domains",
    "language",
    "languages",
    "pages",
    "registration",
    "requiredFields",
    "signUpFields",
    "url",
    "verifyEmail",
    "withdrawals",
  ]),
});
export type StoreRules = typeof StoreRules.Type;

/** The whole address of a page that the operator leads to, which can be one here. */
export const pageAt = (site: Pick<SiteView, "url">, address: string): string =>
  String.startsWith("/")(address) ? addressIn(site, address) : new URL(address).href;

/** The whole address of something that the installation has at a path, wherever the installation itself is. */
export const addressIn = ({ url }: Pick<SiteView, "url">, path: string): string => new URL(`.${path}`, url).href;

const visit = {
  site: SiteView,
  reading: Reading,
  /** Where the texts of the page are, if they do not come with wsctl. */
  catalog: Schema.NullOr(CatalogPlace),
  /** When the page was opened. It is the same at the server and in the browser, which show the same for that. */
  openedAt: Schema.DateTimeUtc,
};

/** Someone looks at a page for customers, whether they are signed in or not. */
export const CustomerVisit = Schema.Struct({
  ...visit,
  frame: FrameView,
  words: WordsInUse,
  /** Who it is, unless it is a stranger or an administrator who acts for a customer. */
  person: Schema.NullOr(UserSession),
  /** The account that they have chosen, if they have. */
  session: Schema.NullOr(CustomerSession),
  others: OthersView,
  /** The issues of the network that they do not want to be told of any more in this browser. */
  closedIssues: Schema.Array(NetworkIssueId),
  /** What someone reads who finds the pages closed. */
  closed: Schema.NullOr(SiteClosedNotice),
  /** What the pages say before they are closed, as long as they are open. */
  closingSoon: Schema.NullOr(SiteClosingNotice),
});
export type CustomerVisit = typeof CustomerVisit.Type;

const office = {
  /** Whether a line that they write by hand is taxed at first. */
  taxWrittenLines: Schema.Boolean,
  /** Whether what they send about invoices has these as files at first. */
  mailsCarryDocuments: Schema.Boolean,
  /** For how many days they wait for a payment at first that somebody has announced. */
  paymentWaitDays: Schema.Int,
  /** Whether taxes are charged at all, and whether prices are written with them. */
  taxes: Schema.Boolean,
  taxInclusive: Schema.Boolean,
  /** Whether prices in other currencies are made from those in the default one by the exchange rates. */
  pricesFollowRates: Schema.Boolean,
};
/** The rules of the operator that these are. */
export const officeRules = Struct.keys(office);

const ofStaff = {
  ...office,
  /** The tax classes that something can be of. Whoever has none is not asked for one. */
  taxClasses: Schema.Array(TaxClassName),
  /** The languages in which there are pages for staff. */
  pagesIn: Schema.Array(Language),
};

/** Someone looks at a page for staff. */
export const StaffVisit = Schema.Struct({
  ...visit,
  ...ofStaff,
  session: Schema.NullOr(StaffSession),
  /** The services with which the staff sign in. */
  services: Schema.Array(StaffService),
});
export type StaffVisit = typeof StaffVisit.Type;

/** What staff can change while they look at a page that shows it: the installation, and what they may do themselves. */
export const Surroundings = Schema.Struct({ ...ofStaff, site: SiteView, session: StaffSession });
