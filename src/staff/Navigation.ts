/** How the pages for staff belong together, and who sees the links to them. */
import { Array, Option, pipe, Record, Schema, String } from "effect";

import type { IconName } from "#components/Icon";
import { above as nearestAbove, type WaysOn, wordsIn } from "#components/Missing";
import type { Shared, Step } from "#components/Place";
import { pagesIn } from "#components/PluginPages";
import { CustomerRoute } from "#customer/routes";
import type { StaffSession } from "#domain/Access";
import { ConnectionKind, kindOfModule } from "#domain/Connections";
import type { CustomerId } from "#domain/Ids";
import { grants, type Permission } from "#domain/Permission";
import { type Section as Rules, RulesPage } from "#domain/Settings";
import type { SiteView, StaffVisit } from "#domain/Site";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import type { SharedMessages } from "#localization/Messages";

import { connectionsOf } from "./Links.ts";
import { numberedAt } from "./Numbered.ts";
import { customerOn, needs, StaffRoute } from "./routes.ts";

/** The areas of the menu, in its order. */
export const areas = [
  "overview",
  "customers",
  "sales",
  "billing",
  "support",
  "catalog",
  "operations",
  "reports",
  "setup",
] as const satisfies ReadonlyArray<keyof StaffTexts["frame"]["areas"]>;
type Area = (typeof areas)[number];

export interface Entry {
  readonly tag: keyof StaffTexts["titles"] & StaffRoute["_tag"];
  readonly href: () => string;
}

/** A page in the menu, with those that share its place. */
export interface Page extends Entry {
  /** What the menu calls them together, if that is not the title of the first. */
  readonly group?: keyof StaffTexts["frame"]["groups"] | undefined;
  /** Itself and the others, if there are any. */
  readonly beside: ReadonlyArray<Entry>;
  /** Its other views, which have its title. They lead to each other themselves. */
  readonly views: ReadonlyArray<Entry>;
  /** Pages below it, to which it leads by itself although their addresses do not say so. */
  readonly below: ReadonlyArray<Entry>;
}

export interface Section {
  readonly area: Area;
  readonly icon: IconName;
  readonly pages: ReadonlyArray<Page>;
}

const entry = (tag: Entry["tag"], route: { readonly href: () => string }): Entry => ({
  tag,
  href: route.href,
});

interface Linked extends Entry {
  readonly icon: IconName;
}

export type Session = Pick<StaffSession, "permissions" | "needsSecondStep" | "needsService">;
type Hub = StaffTexts["setup"]["hub"];

/** A page on which something is set up. Most sections of the rules have a page of their own, and the connections one list for each kind. */
export interface Place extends Linked {
  readonly name: RulesPage | ConnectionKind | Entry["tag"];
  /** The section of the rules that stands there. */
  readonly rules?: Rules;
}

/** Keys that are pressed one after the other. */
type Keys = Array.NonEmptyReadonlyArray<string>;

const isRules = Schema.is(RulesPage);
const isKind = Schema.is(ConnectionKind);

export const placeName = (
  { connections, settings, titles }: StaffTexts,
  { name, tag }: Pick<Place, "name" | "tag">,
): string => (isRules(name) ? settings.section[name] : isKind(name) ? connections.kinds[name] : titles[tag]);

const rules = (name: RulesPage, icon: IconName): Place => ({
  tag: "Settings",
  name,
  rules: name,
  icon,
  href: () => StaffRoute.Settings.href({ params: { section: name } }),
});
const kind = (name: ConnectionKind, icon: IconName): Place => ({
  tag: "Connections",
  name,
  icon,
  href: () => connectionsOf(name),
});
const place = (tag: Entry["tag"], route: { readonly href: () => string }, icon: IconName): Place => ({
  ...entry(tag, route),
  name: tag,
  icon,
});
/** A page of records with the rules for them. */
const withRules = (section: Rules, at: Place): Place => ({ ...at, rules: section });

export interface SetupGroup {
  readonly group: keyof Hub["groups"];
  readonly places: ReadonlyArray<Place>;
}

/** Everything that is set up, by what it is about. */
const setup: ReadonlyArray<SetupGroup> = [
  {
    group: "connections",
    places: [
      place("Connections", StaffRoute.Connections, "plug"),
      kind("gateway", "payment"),
      kind("registrar", "domain"),
      kind("mail", "mail"),
      kind("hook", "webhook"),
      kind("signIn", "key"),
      kind("accessPoint", "send"),
      kind("authority", "report"),
    ],
  },
  {
    group: "company",
    places: [
      place("FirstSteps", StaffRoute.FirstSteps, "check"),
      rules("company", "home"),
      rules("accounts", "customer"),
      place("CustomFields", StaffRoute.CustomFields, "edit"),
      place("Admins", StaffRoute.Admins, "team"),
      place("Roles", StaffRoute.Roles, "shield"),
      rules("projects", "board"),
      withRules("affiliates", {
        ...place("Affiliates", StaffRoute.Affiliates, "handshake"),
        href: () => StaffRoute.Affiliates.href({ search: { form: "rules" } }),
      }),
      place("SiteClosing", StaffRoute.SiteClosing, "suspend"),
    ],
  },
  {
    group: "look",
    places: [
      rules("look", "image"),
      withRules("pages", place("SitePages", StaffRoute.SitePages, "board")),
      withRules("words", place("OwnWords", StaffRoute.OwnWords, "book")),
      rules("documents", "file"),
      rules("web", "report"),
      withRules("website", place("Website", StaffRoute.Website, "plug")),
    ],
  },
  {
    group: "money",
    places: [
      rules("flow", "schedule"),
      rules("invoices", "invoice"),
      place("Ways", StaffRoute.Ways, "payment"),
      withRules("numbers", place("Numbers", StaffRoute.Numbers, "order")),
      withRules("currencies", place("Currencies", StaffRoute.Currencies, "currency")),
      withRules("taxes", place("TaxRules", StaffRoute.TaxRules, "percent")),
      place("Decisions", StaffRoute.Decisions, "plug"),
      rules("einvoicing", "send"),
      rules("books", "book"),
    ],
  },
  {
    group: "delivery",
    places: [
      rules("services", "play"),
      rules("withdrawal", "undo"),
      rules("domains", "domain"),
      rules("automation", "schedule"),
    ],
  },
  {
    group: "security",
    places: [
      rules("security", "lock"),
      place("Blocks", StaffRoute.Blocks, "suspend"),
      place("Captcha", StaffRoute.Captcha, "shield"),
      place("ApiKeys", StaffRoute.ApiKeys, "key"),
      place("Plugins", StaffRoute.Plugins, "plug"),
    ],
  },
  {
    group: "contact",
    places: [
      rules("support", "ticket"),
      place("Departments", StaffRoute.Departments, "team"),
      place("ReplyTimes", StaffRoute.ReplyTimes, "schedule"),
      place("Statuses", StaffRoute.Statuses, "flag"),
      place("TicketRules", StaffRoute.TicketRules, "play"),
      place("TaskLists", StaffRoute.TaskLists, "check"),
      rules("mails", "send"),
      place("MailDomains", StaffRoute.MailDomains, "domain"),
      place("MailTemplates", StaffRoute.MailTemplates, "mail"),
      place("MailFilters", StaffRoute.MailFilters, "filter"),
      place("Notifications", StaffRoute.Notifications, "bell"),
      rules("content", "announce"),
    ],
  },
  {
    group: "keeping",
    places: [
      place("Files", StaffRoute.Files, "cloud"),
      rules("retention", "delete"),
      place("Imports", StaffRoute.Imports, "download"),
    ],
  },
];

/** A page that has its place in the menu. */
const page = (tag: Entry["tag"], route: { readonly href: () => string }): Page => ({
  ...entry(tag, route),
  beside: [],
  views: [],
  below: [],
});

/** Pages about the same, of which the menu has the first. From each of them one gets to the others. */
const pages = (group: Page["group"] | null, first: Entry, ...others: Array.NonEmptyReadonlyArray<Entry>): Page => ({
  ...first,
  ...(group === null ? {} : { group }),
  beside: [first, ...others],
  views: [],
  below: [],
});

/** A page of the menu with all to which it leads. */
export const allOf = (one: Page): Array.NonEmptyReadonlyArray<Entry> => [
  one,
  ...one.beside,
  ...one.views,
  ...one.below,
];

const all: ReadonlyArray<Section> = [
  {
    area: "overview",
    icon: "home",
    pages: [
      {
        ...page("Queue", StaffRoute.Queue),
        views: [entry("Done", StaffRoute.Done), entry("Todos", StaffRoute.Todos)],
      },
      page("Calendar", StaffRoute.Calendar),
      page("Notes", StaffRoute.Notes),
    ],
  },
  {
    area: "customers",
    icon: "customer",
    pages: [
      page("Customers", StaffRoute.Customers),
      page("Users", StaffRoute.Users),
      page("CustomerGroups", StaffRoute.CustomerGroups),
      page("Mailings", StaffRoute.Mailings),
      page("Affiliates", StaffRoute.Affiliates),
      page("DataRequests", StaffRoute.DataRequests),
    ],
  },
  {
    area: "sales",
    icon: "cart",
    pages: [
      page("Orders", StaffRoute.Orders),
      page("Quotes", StaffRoute.Quotes),
      page("Services", StaffRoute.Services),
      pages(
        null,
        entry("Domains", StaffRoute.Domains),
        entry("DomainFindings", StaffRoute.DomainFindings),
        entry("Whois", StaffRoute.Whois),
      ),
      page("Changes", StaffRoute.Changes),
    ],
  },
  {
    area: "billing",
    icon: "invoice",
    pages: [
      page("Invoices", StaffRoute.Invoices),
      pages(
        "payments",
        entry("Transactions", StaffRoute.Transactions),
        entry("BankEntries", StaffRoute.BankEntries),
        entry("Debits", StaffRoute.Debits),
        entry("PaymentLookup", StaffRoute.PaymentLookup),
      ),
      pages(
        "balances",
        entry("Credits", StaffRoute.Credits),
        entry("Balances", StaffRoute.Balances),
        entry("Corrections", StaffRoute.Corrections),
      ),
      page("Billables", StaffRoute.Billables),
      page("Expenses", StaffRoute.Expenses),
      page("SupplierInvoices", StaffRoute.SupplierInvoices),
      page("Disputes", StaffRoute.Disputes),
    ],
  },
  {
    area: "support",
    icon: "ticket",
    pages: [
      page("Tickets", StaffRoute.Tickets),
      { ...page("Projects", StaffRoute.Projects), below: [entry("Tasks", StaffRoute.Tasks)] },
      page("Articles", StaffRoute.Articles),
      page("CannedReplies", StaffRoute.CannedReplies),
      page("Announcements", StaffRoute.Announcements),
      page("OwnPages", StaffRoute.OwnPages),
      pages("files", entry("Downloads", StaffRoute.Downloads), entry("Pictures", StaffRoute.Pictures)),
    ],
  },
  {
    area: "catalog",
    icon: "plan",
    pages: [
      page("Products", StaffRoute.Products),
      page("Extras", StaffRoute.Extras),
      page("Extensions", StaffRoute.Extensions),
      page("Promotions", StaffRoute.Promotions),
      page("Bundles", StaffRoute.Bundles),
      page("TrackingLinks", StaffRoute.TrackingLinks),
      page("PriceChanges", StaffRoute.PriceChanges),
    ],
  },
  {
    area: "operations",
    icon: "server",
    pages: [
      pages("health", entry("Health", StaffRoute.Health), entry("Backups", StaffRoute.Backups)),
      pages(
        "work",
        entry("Automation", StaffRoute.Automation),
        entry("DailyWork", StaffRoute.DailyWork),
        entry("DailyTasks", StaffRoute.DailyTasks),
      ),
      page("NetworkIssues", StaffRoute.NetworkIssues),
      page("Servers", StaffRoute.Servers),
      page("IpRanges", StaffRoute.IpRanges),
      page("Log", StaffRoute.Log),
      page("PluginPages", StaffRoute.PluginPages),
    ],
  },
  {
    area: "reports",
    icon: "report",
    pages: [
      page("Reports", StaffRoute.Reports),
      pages(null, entry("Books", StaffRoute.Books), entry("TaxReturns", StaffRoute.TaxReturns)),
      page("Exports", StaffRoute.Exports),
    ],
  },
  {
    area: "setup",
    icon: "settings",
    pages: [page("Setup", StaffRoute.Setup)],
  },
];

/** Whether an administrator may see a page. */
export const maySee = ({ needsSecondStep, needsService, permissions }: Session, tag: StaffRoute["_tag"]): boolean => {
  const needed = needs[tag];
  // Whoever has to come from the service of the company first does nothing else before, and is shown only the way there.
  if (needsService) return false;
  if (needed === "self") return true;
  return (
    !needsSecondStep && (needed === "any" || Array.every(Array.ensure(needed), (each) => grants(permissions, each)))
  );
};

type Installation = Pick<SiteView, "pluginPages" | "projects">;

/** The pages of projects, which nobody sees while the operator does without them. Their rules stay to be found. */
const ofProjects: ReadonlyArray<StaffRoute["_tag"]> = [
  "Projects",
  "Tasks",
  "NewProject",
  "Project",
  "ProjectTime",
  "ProjectLog",
  "TaskLists",
];

/** Whether the installation has a page, as the operator has set it up. */
export const isThere = (site: Installation, tag: StaffRoute["_tag"]): boolean =>
  tag === "PluginPages"
    ? Array.isReadonlyArrayNonEmpty(pagesIn(site))
    : site.projects || !Array.contains(ofProjects, tag);

/** The pages that an administrator gets to. If the first of those that share a place is not among them, the next one is. */
export const sectionsFor = (session: Session, site: Installation): ReadonlyArray<Section> => {
  const isOpen = ({ tag }: Entry) =>
    (tag === "Setup" ? Array.isReadonlyArrayNonEmpty(setupFor(session, site)) : maySee(session, tag)) &&
    isThere(site, tag);
  return pipe(
    all,
    Array.map((section) => ({
      ...section,
      pages: Array.flatMap(section.pages, (one) => {
        const beside = Array.filter(one.beside, isOpen);
        const first = Array.isReadonlyArrayEmpty(one.beside) ? Array.filter([one], isOpen) : Array.take(beside, 1);
        return Array.map(first, ({ href, tag }) => ({
          ...one,
          href,
          tag,
          beside,
          below: Array.filter(one.below, isOpen),
        }));
      }),
    })),
    Array.filter(({ pages: open }) => Array.isReadonlyArrayNonEmpty(open)),
  );
};

/** The areas that staff open most on the way, before the others. */
const usual = ["overview", "customers", "support", "sales"] as const satisfies ReadonlyArray<Area>;

/** The areas that stand at the end of a small window. Whoever does not get to one of them has another one there. */
export const dockOf = (sections: ReadonlyArray<Section>): ReadonlyArray<Section> => {
  const inOrder = [...usual, ...Array.difference(areas, usual)];
  const sorted = Array.flatMap(inOrder, (area) => Array.filter(sections, (section) => section.area === area));
  return Array.take(sorted, usual.length);
};

export const pageName = ({ frame, titles }: StaffTexts, { group, tag }: Page): string =>
  group === undefined ? titles[tag] : frame.groups[group];

/** The places to set something up that an administrator gets to. */
export const setupFor = (session: Session, site: Installation): ReadonlyArray<SetupGroup> =>
  Array.filter(
    Array.map(setup, ({ group, places }) => ({
      group,
      places: Array.filter(places, ({ tag }) => maySee(session, tag) && isThere(site, tag)),
    })),
    ({ places }) => Array.isReadonlyArrayNonEmpty(places),
  );

/** The pages about whoever is signed in. */
const own: ReadonlyArray<Linked> = [
  { ...entry("Profile", StaffRoute.Profile), icon: "customer" },
  { ...entry("Security", StaffRoute.Security), icon: "lock" },
  { ...entry("OwnKeys", StaffRoute.OwnKeys), icon: "key" },
];

/** Parts of the first of them that are looked for by themselves. */
export const ownPlace = (part: "language" | "notices"): string => `${StaffRoute.Profile.href()}#${part}`;

/** Those of them that the administrator may see. */
export const ownFor = (session: Session): ReadonlyArray<Linked> => Array.filter(own, ({ tag }) => maySee(session, tag));

/** Something that staff make or enter from wherever they are. */
export interface Making {
  readonly tag: keyof StaffTexts["titles"];
  /** Whoever is on the page of a customer makes it for them, and is not asked for whom it is. */
  readonly href: (customer: CustomerId | null) => string;
  readonly icon: IconName;
  readonly page: StaffRoute["_tag"];
  /** What is needed beyond seeing the page, where that is a list with the form in front of it. */
  readonly needs?: Permission;
  /** The keys that lead there from everywhere, one after the other. */
  readonly keys?: Keys;
}

const edit = { search: { edit: "new" } } as const;

/** What has its page at a customer, for whom one is asked in front of a list. */
const forCustomer =
  (
    of: { readonly href: (to: { readonly params: { readonly id: CustomerId } }) => string },
    list: { readonly href: (to: typeof edit) => string },
  ) =>
  (customer: CustomerId | null) =>
    customer === null ? list.href(edit) : of.href({ params: { id: customer } });

/** What asks for the customer itself, unless it knows one. */
const aboutCustomer =
  (of: { readonly href: (to: { readonly search: { readonly customer?: CustomerId } }) => string }) =>
  (customer: CustomerId | null) =>
    of.href({ search: customer === null ? {} : { customer } });

/** What can be about anything, and is about the customer on whose page somebody is. */
const aboutThem =
  (of: {
    readonly href: (to: {
      readonly search: { readonly edit: "new"; readonly of?: "Customer"; readonly about?: CustomerId };
    }) => string;
  }) =>
  (customer: CustomerId | null) =>
    of.href({ search: { ...edit.search, ...(customer === null ? {} : { of: "Customer", about: customer }) } });

/** What is made. */
const made: ReadonlyArray<Making> = [
  {
    tag: "NewCustomer",
    page: "NewCustomer",
    icon: "customer",
    keys: ["n", "u"],
    href: () => StaffRoute.NewCustomer.href(),
  },
  {
    tag: "NewOrder",
    page: "NewOrder",
    icon: "order",
    keys: ["n", "o"],
    href: aboutCustomer(StaffRoute.NewOrder),
  },
  {
    tag: "NewInvoice",
    page: "NewInvoice",
    icon: "invoice",
    keys: ["n", "i"],
    href: aboutCustomer(StaffRoute.NewInvoice),
  },
  { tag: "NewQuote", page: "NewQuote", icon: "file", keys: ["n", "q"], href: aboutCustomer(StaffRoute.NewQuote) },
  { tag: "NewTicket", page: "NewTicket", icon: "ticket", keys: ["n", "t"], href: aboutCustomer(StaffRoute.NewTicket) },
  {
    tag: "NewTodo",
    page: "Todos",
    icon: "check",
    keys: ["n", "d"],
    href: aboutThem(StaffRoute.Queue),
  },
  { tag: "NewEvent", page: "Calendar", icon: "calendar", keys: ["n", "e"], href: () => StaffRoute.Calendar.href(edit) },
  { tag: "NewNote", page: "Notes", icon: "note", keys: ["n", "b"], href: aboutThem(StaffRoute.Notes) },
];

/** What is there already, and is entered. */
const entered: ReadonlyArray<Making> = [
  {
    tag: "NewTransaction",
    page: "NewTransaction",
    icon: "payment",
    keys: ["n", "p"],
    href: forCustomer(StaffRoute.NewTransaction, StaffRoute.Transactions),
  },
  {
    tag: "NewBillable",
    page: "NewBillable",
    icon: "file",
    href: forCustomer(StaffRoute.NewBillable, StaffRoute.Billables),
  },
  {
    tag: "NewService",
    page: "NewService",
    icon: "server",
    href: forCustomer(StaffRoute.NewService, StaffRoute.Services),
  },
  { tag: "NewDomain", page: "NewDomain", icon: "domain", href: forCustomer(StaffRoute.NewDomain, StaffRoute.Domains) },
  { tag: "EnterHoldings", page: "EnterHoldings", icon: "upload", href: () => StaffRoute.EnterHoldings.href() },
];

/** A page that does nothing but make something. */
const alone = (tag: Entry["tag"], route: { readonly href: () => string }, icon: IconName): Making => ({
  ...entry(tag, route),
  page: tag,
  icon,
});

/** What is made less often. The menu would become too long with it, so it is found by its name alone. */
const seldom: ReadonlyArray<Making> = [
  {
    tag: "NewProduct",
    page: "Products",
    needs: "catalog.change",
    icon: "plan",
    href: () => StaffRoute.Products.href(edit),
  },
  {
    tag: "NewExtension",
    page: "Extensions",
    needs: "catalog.change",
    icon: "domain",
    href: () => StaffRoute.Extensions.href(edit),
  },
  alone("NewPromotion", StaffRoute.NewPromotion, "percent"),
  alone("NewBundle", StaffRoute.NewBundle, "plan"),
  alone("NewPriceChange", StaffRoute.NewPriceChange, "currency"),
  alone("NewMail", StaffRoute.NewMail, "mail"),
  alone("NewCampaign", StaffRoute.NewCampaign, "send"),
  alone("NewFollowUp", StaffRoute.NewFollowUp, "send"),
  alone("NewProject", StaffRoute.NewProject, "board"),
  alone("NewExpense", StaffRoute.NewExpense, "payment"),
  alone("NewAnnouncement", StaffRoute.NewAnnouncement, "announce"),
  alone("NewArticle", StaffRoute.NewArticle, "book"),
  alone("NewNetworkIssue", StaffRoute.NewNetworkIssue, "warning"),
  alone("NewServer", StaffRoute.NewServer, "server"),
  alone("NewConnection", StaffRoute.NewConnection, "plug"),
  alone("NewMailAccount", StaffRoute.NewMailAccount, "mail"),
  alone("NewHook", StaffRoute.NewHook, "webhook"),
  alone("NewApplication", StaffRoute.NewApplication, "key"),
  alone("NewDepartment", StaffRoute.NewDepartment, "team"),
  alone("NewTicketRule", StaffRoute.NewTicketRule, "play"),
  alone("NewRole", StaffRoute.NewRole, "shield"),
  alone("NewImport", StaffRoute.NewImport, "download"),
  alone("NewExport", StaffRoute.NewExport, "upload"),
  alone("NewKey", StaffRoute.NewKey, "key"),
];

const offeredTo = (session: Session, makings: ReadonlyArray<Making>) =>
  Array.filter(
    makings,
    ({ needs: needed, page: on }) =>
      maySee(session, on) && (needed === undefined || grants(session.permissions, needed)),
  );

/** Everything that an administrator can make or enter, for whoever looks for it by its name. */
export const makingsFor = (session: Session, site: Installation): ReadonlyArray<Making> =>
  Array.filter(offeredTo(session, [...made, ...entered, ...seldom]), ({ page: on }) => isThere(site, on));

/** What something is called that is made. In the menu that says "New" a noun is enough. */
export const nounOf = ({ frame, titles }: StaffTexts, tag: Making["tag"]): string => {
  switch (tag) {
    case "NewCustomer":
      return titles.Customer;
    case "NewOrder":
      return titles.Order;
    case "NewInvoice":
      return titles.Invoice;
    case "NewQuote":
      return titles.Quote;
    case "NewBillable":
      return titles.Billable;
    case "NewTicket":
      return titles.Ticket;
    case "NewTodo":
      return frame.nouns.todo;
    case "NewEvent":
      return frame.nouns.event;
    case "NewNote":
      return frame.nouns.note;
    case "EnterHoldings":
      return frame.nouns.unentered;
    default:
      return titles[tag];
  }
};

/** The keys of a ticket. One key alone does something on a page, and what leads elsewhere has two. */
export const ticketKeys = { bill: "b", merge: "m", pin: "p", plan: "s", reply: "r", watch: "w" } as const;

/** What staff make and enter every day, wherever they are. */
export const madeBy = (session: Session, route: StaffRoute) => {
  const customer = customerOn(route);
  const offered = (makings: ReadonlyArray<Making>) =>
    Array.map(offeredTo(session, makings), ({ href, ...making }) => ({ ...making, href: () => href(customer) }));
  return { made: offered(made), entered: offered(entered) };
};

/** The pages to which keys lead from everywhere. */
const jumps: ReadonlyArray<Entry & { readonly keys: Keys }> = [
  { ...entry("Queue", StaffRoute.Queue), keys: ["g", "h"] },
  { ...entry("Customers", StaffRoute.Customers), keys: ["g", "u"] },
  { ...entry("Orders", StaffRoute.Orders), keys: ["g", "o"] },
  { ...entry("Invoices", StaffRoute.Invoices), keys: ["g", "i"] },
  { ...entry("Tickets", StaffRoute.Tickets), keys: ["g", "t"] },
  { ...entry("Calendar", StaffRoute.Calendar), keys: ["g", "c"] },
  { ...entry("Servers", StaffRoute.Servers), keys: ["g", "s"] },
];

export const jumpsFor = (session: Session): typeof jumps => Array.filter(jumps, ({ tag }) => maySee(session, tag));

/** Whether a page makes something. Its name says so, as the name of every page is that of its route. */
export const isMaking = ({ _tag }: StaffRoute): boolean => String.startsWith("New")(_tag);

/**
 * Whether a link leads to the page that is shown, or to the list that it belongs to, unless it has a link of its own.
 * The queue has the first address of all, but no list of them.
 */
export const currentFor = ({ href }: Entry, path: string): "page" | "true" | undefined =>
  path === href()
    ? "page"
    : href() !== StaffRoute.Queue.href() &&
        String.startsWith(`${href()}/`)(path) &&
        !Array.some(own, (other) => other.href() === path)
      ? "true"
      : undefined;

const placesOfSetup = Array.flatMap(setup, ({ group, places }) => Array.map(places, (at) => ({ group, place: at })));

const placeCalled = (called: Place["name"]) => Array.findFirst(placesOfSetup, ({ place: { name } }) => name === called);

/** Where a section of the rules is among the places of the setup. */
export const placeOfRules = (section: Rules) =>
  Array.findFirst(placesOfSetup, ({ place: { rules: held } }) => held === section);

/** The page on which a section of the rules is edited. */
export const addressOfRules = (section: Rules): string =>
  Option.match(placeOfRules(section), {
    onNone: () => StaffRoute.Setup.href(),
    onSome: ({ place: { href } }) => href(),
  });

/** Of which kind the connections are that a page is about, if it is about one kind. */
const kindOn = (route: StaffRoute): ConnectionKind | undefined => {
  switch (route._tag) {
    case "Connections":
    case "NewConnection":
      return route.search.kind;
    case "Connection":
      return kindOfModule(route.params.kind);
    case "MailAccount":
    case "NewMailAccount":
      return "mail";
    case "Hook":
    case "NewHook":
    case "HookDelivery":
      return "hook";
    case "IdentityProvider":
    case "NewIdentityProvider":
    case "Application":
    case "NewApplication":
      return "signIn";
    default:
      return undefined;
  }
};

/** Where a page is among those of the setup, which have no place in the menu. */
export const setupOf = (route: StaffRoute) => {
  if (route._tag === "Settings") return placeOfRules(route.params.section);
  const about = kindOn(route);
  // A kind that only plugins bring has no entry of its own, and stands below all connections.
  if (about !== undefined) return Option.orElse(placeCalled(about), () => placeCalled("Connections"));
  const path = StaffRoute.printPath(route);
  return Array.findFirst(placesOfSetup, ({ place: one }) => currentFor(one, path) !== undefined);
};

export interface Here {
  readonly area: Area;
  /** The page of the menu to which it belongs. */
  readonly page: Page;
}

/** The list that something is or will be in whose address does not say so. */
const listOf = (route: StaffRoute) => {
  switch (route._tag) {
    case "NewService":
      return StaffRoute.Services;
    case "NewDomain":
      return StaffRoute.Domains;
    case "NewBillable":
    case "NewWork":
      return StaffRoute.Billables;
    case "NewTransaction":
      return StaffRoute.Transactions;
    // What a customer wants to have back is theirs until it is paid.
    case "PayoutRequest":
      return StaffRoute.Credits;
    default:
      return null;
  }
};

/**
 * The address by which a page has its place in the menu. What is made for a customer has one below that of the
 * customer, and belongs to the list that it will be in.
 */
const placed = (route: StaffRoute): string => {
  const list = listOf(route);
  return list === null ? StaffRoute.printPath(route) : `${list.href()}/new`;
};

/** Where a page is in the menu, if it is there. */
export const hereIn = (sections: ReadonlyArray<Section>, route: StaffRoute): Here | null => {
  const path = placed(route);
  const isAt = (one: Page) =>
    Array.some(allOf(one), (each) => currentFor(each, path) !== undefined) ||
    (one.tag === "Setup" && Option.isSome(setupOf(route)));
  return pipe(
    sections,
    Array.flatMap(({ area, pages: open }) => Array.map(open, (one) => ({ area, page: one }))),
    Array.findFirst(({ page: one }) => isAt(one)),
    Option.getOrNull,
  );
};

/** Whether a page has a link in the menu, or beside one that has. */
const isListed = ({ page: one }: Here, path: string) =>
  Array.some([one, ...one.beside, ...one.views], ({ href }) => href() === path);

/** What a mail is about, as its address says. */
const aboutIn = (
  titles: StaffTexts["titles"],
  { customer, domain, invoice, project, service }: Extract<StaffRoute, { readonly _tag: "NewMail" }>["search"],
): ReadonlyArray<Step> => {
  if (service !== undefined)
    return [{ label: titles.Service, href: StaffRoute.Service.href({ params: { id: service } }) }];
  if (project !== undefined)
    return [{ label: titles.Project, href: StaffRoute.Project.href({ params: { id: project } }) }];
  if (domain !== undefined) return [{ label: titles.Domain, href: StaffRoute.Domain.href({ params: { id: domain } }) }];
  if (invoice !== undefined)
    return [{ label: titles.Invoice, href: StaffRoute.Invoice.href({ params: { id: invoice } }) }];
  return customer === undefined
    ? []
    : [{ label: titles.Customer, href: StaffRoute.Customer.href({ params: { id: customer } }) }];
};

/** The page of a customer, or of an extension, above one that does not lead to the others itself. */
const ofRecord = ({ titles }: StaffTexts, route: StaffRoute): ReadonlyArray<Step> => {
  if (route._tag === "ExtensionQuestions") {
    return [{ label: titles.Extension, href: StaffRoute.Extension.href({ params: route.params }) }];
  }
  if (route._tag === "CustomerMail") {
    const { id } = route.params;
    return [{ label: titles.CustomerMails, href: StaffRoute.CustomerMails.href({ params: { id } }) }];
  }
  if (route._tag === "NewMail") return aboutIn(titles, route.search);
  return route._tag === "EndCustomer" || route._tag === "MergeCustomers"
    ? [{ label: titles.Customer, href: StaffRoute.Customer.href({ params: { id: route.params.id } }) }]
    : [];
};

/** The way through the menu to a page, with the entry of the page itself if it is asked for. */
const wayTo = (
  texts: StaffTexts,
  { area, page: one }: Here,
  route: StaffRoute,
  hasItself: boolean,
): ReadonlyArray<Step> => {
  const path = placed(route);
  // The address of one can begin like that of another, so the longest is the nearest.
  const near = Array.reduce<Entry, Entry>(
    Array.filter(one.beside, (each) => currentFor(each, path) !== undefined),
    one,
    (nearest, each) => (each.href().length > nearest.href().length ? each : nearest),
  );
  const under = Array.findFirst(
    [...one.views, ...one.below],
    (each) => (hasItself || each.href() !== path) && currentFor(each, path) !== undefined,
  );
  const group = area === "setup" ? setupOf(route) : Option.none();
  const steps = [
    ...(area === "setup" ? [] : [{ label: texts.frame.areas[area], href: one.href() }]),
    // Pages that share a place are called there as in the menu, by the name of the place.
    { label: near === one ? pageName(texts, one) : texts.titles[near.tag], href: near.href() },
    ...Array.map(Option.toArray(under), ({ href, tag }) => ({ label: texts.titles[tag], href: href() })),
    ...Array.flatMap(Option.toArray(group), ({ group: name, place: at }) => [
      { label: texts.setup.hub.groups[name], href: `${StaffRoute.Setup.href()}#${name}` },
      ...(at.tag === route._tag && !hasItself ? [] : [{ label: placeName(texts, at), href: at.href() }]),
    ]),
    ...ofRecord(texts, route),
  ];
  // An area is often called like its first page.
  return Array.dedupeWith(steps, (first, second) => first.label === second.label);
};

/** Where a page is that is not for whoever is signed in. Their menu does not have it, and nothing there is a way for them. */
export const placeOf = (texts: StaffTexts, route: StaffRoute): ReadonlyArray<Step> => {
  const there = hereIn(all, route);
  return there === null ? [] : Array.map(wayTo(texts, there, route, true), ({ label }) => ({ label, href: null }));
};

/** The pages above one that is not in the menu itself. */
export const above = (texts: StaffTexts, here: Here | null, route: StaffRoute): ReadonlyArray<Step> => {
  const path = placed(route);
  // The menu has nothing about whoever is signed in. That is beside it, below their name.
  if (here === null) {
    return pipe(
      own,
      Array.filter((each) => currentFor(each, path) === "true"),
      Array.map(({ href, tag }) => ({ label: texts.titles[tag], href: href() })),
    );
  }
  return isListed(here, path) ? [] : wayTo(texts, here, route, false);
};

/** The place that a page shares with others: one of the menu, or that of whoever is signed in. */
export const sharedBy = (
  texts: StaffTexts,
  here: Here | null,
  route: StaffRoute,
  session: Pick<StaffSession, "name" | keyof Session>,
): Shared | null => {
  const path = placed(route);
  const together = Array.map(here === null ? ownFor(session) : here.page.beside, ({ href, tag }) => ({
    label: texts.titles[tag],
    href: href(),
    isCurrent: href() === path,
  }));
  if (here !== null && Array.isReadonlyArrayNonEmpty(here.page.views) && isListed(here, path)) {
    return { name: pageName(texts, here.page), pages: [] };
  }
  const isAmong = here === null ? Array.some(together, ({ isCurrent }) => isCurrent) : isListed(here, path);
  return together.length < 2 || !isAmong
    ? null
    : { name: here === null ? session.name : pageName(texts, here.page), pages: together };
};

/** Where to go on from a page that is missing: to the list in which it would be, and to what finds everything, with what the address tells. */
export const waysOn = (
  { overview, titles }: StaffTexts,
  { common }: SharedMessages,
  { session, site }: StaffVisit,
  route: StaffRoute,
): WaysOn => {
  const path = StaffRoute.printPath(route);
  if (session === null) {
    return {
      path,
      about: null,
      links: [
        { label: common.signIn, icon: "external", href: StaffRoute.SignIn.href() },
        { label: site.companyName, icon: "home", href: CustomerRoute.Home.href() },
      ],
      search: null,
    };
  }
  const near = nearestAbove(
    [
      ...Array.flatMap(sectionsFor(session, site), ({ icon, pages: open }) =>
        Array.flatMap(open, (one) => Array.map(allOf(one), (each) => ({ ...each, icon }))),
      ),
      ...Array.flatMap(setupFor(session, site), ({ places }) => places),
    ],
    path,
  );
  const list = Option.filter(near, ({ tag }) => tag !== "Queue");
  const base = Option.match(near, { onNone: () => StaffRoute.Queue.href(), onSome: ({ href }) => href() });
  const rest = String.slice(base.length + 1)(path);
  const numbered = numberedAt(route);
  const isRecord = route._tag !== "NotFound" && Option.isSome(list) && !String.includes("/")(rest);
  return {
    path,
    about:
      numbered !== null && Option.isSome(list)
        ? overview.notices.numbered(titles[numbered.kind], numbered.number)
        : isRecord
          ? Option.getOrNull(Record.get<string, string>(titles, route._tag))
          : null,
    links: [
      Option.match(list, {
        onNone: () => ({ label: titles.Queue, icon: "home" as const, href: StaffRoute.Queue.href() }),
        onSome: ({ href, icon, tag }) => ({ label: titles[tag], icon, href: href() }),
      }),
    ],
    search: { address: StaffRoute.Search.href(), label: titles.Search, name: "q", sought: wordsIn(rest) },
  };
};
