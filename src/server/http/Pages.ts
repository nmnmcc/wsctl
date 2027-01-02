/**
 * The pages. Each is rendered here with what it shows, so that it can be read
 * before any script has run, and the browser goes on from there.
 */
import {
  Array,
  Cause,
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  pipe,
  Record,
  Redacted,
  Schema,
  type Scope,
  String,
  Struct,
} from "effect";
import { Headers, HttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import type { KeyValueStore } from "effect/persistence";
import { type Route, Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";

import { Confirmer } from "#components/Confirming";
import type { Marks, Told } from "#components/Early";
import { within } from "#components/Leave";
import { RegistrarClient } from "#components/RegistrarClient";
import { Rereading } from "#components/Rereading";
import { SessionStanding } from "#components/SessionOver";
import { SharedClient } from "#components/SharedClient";
import { type UntilClosed, untilItEnds } from "#components/Storage";
import { Unattended } from "#components/Unattended";
import { App } from "#customer/App";
import type { Contents } from "#customer/Basket";
import { clients as customerClients } from "#customer/Client";
import { lacking } from "#customer/Navigation";
import { pages as customerPages } from "#customer/Pages";
import * as Customer from "#customer/routes";
import * as CustomerTexts from "#customer/Texts";
import { customerCookie, staffCookie } from "#domain/api/Access";
import { ofInstant } from "#domain/CalendarDate";
import { stepsLeft } from "#domain/Health";
import { InvoiceId } from "#domain/Ids";
import type { Language, OwnLanguage } from "#domain/Language";
import { noTheme } from "#domain/Look";
import { OwnPagePreview, ownPagePreviewPath } from "#domain/OwnPages";
import { inUse } from "#domain/OwnWords";
import { Preview, type PreviewPage, previewPath } from "#domain/Preview";
import { letsIn, secretParam } from "#domain/SecretAddress";
import { companyCountry, type Settings } from "#domain/Settings";
import { addressIn, CustomerVisit, officeRules, type Reading, type SiteView, StaffVisit } from "#domain/Site";
import { Email } from "#domain/Text";
import { codeOf, scriptOf, WidgetPreview, widgetPreviewPath } from "#domain/Widgets";
import type { SharedMessages } from "#localization/Messages";
import { App as StaffApp } from "#staff/App";
import { clients as staffClients, StaffQuestions } from "#staff/Client";
import { Connection } from "#staff/Connection";
import { numberedAt, pageOf } from "#staff/Numbered";
import { Outbox } from "#staff/Outbox";
import { Pad } from "#staff/Pad";
import { pages as staffPages } from "#staff/Pages";
import * as Staff from "#staff/routes";
import * as StaffTexts from "#staff/Texts";

import * as Blocks from "../Blocks.ts";
import * as Captcha from "../Captcha.ts";
import * as Consoles from "../Consoles.ts";
import * as Currencies from "../Currencies.ts";
import type { Database } from "../database/Database.ts";
import * as Entrance from "../Entrance.ts";
import * as FormerAddresses from "../FormerAddresses.ts";
import { frameOf } from "../Front.ts";
import * as Identities from "../Identities.ts";
import { shownAlways } from "../mail/Frame.ts";
import { escaped } from "../Markup.ts";
import { type Inquirer, inquiry, type KeptSettings, Office, office, supposing } from "../Operation.ts";
import { admittedBy } from "../Others.ts";
import * as OwnPages from "../OwnPages.ts";
import * as OwnWords from "../OwnWords.ts";
import * as PageTexts from "../PageTexts.ts";
import * as Payments from "../Payments.ts";
import type { BroughtReports, BroughtSurfaces } from "../plugins/Loader.ts";
import type { Registry } from "../plugins/Registry.ts";
import * as Previews from "../Previews.ts";
import { readerOf } from "../Readers.ts";
import * as SampleInvoices from "../SampleInvoices.ts";
import * as Sessions from "../Sessions.ts";
import * as Rules from "../Settings.ts";
import { Site } from "../Site.ts";
import * as SiteClosings from "../SiteClosings.ts";
import * as Store from "../Store.ts";
import { type Named, namedForCustomers, namedForStaff, siteView } from "../Surroundings.ts";
import * as TaxClasses from "../TaxClasses.ts";
import { wordingFor } from "../Wording.ts";
import { type Readable, readableByCustomers, readableByStaff } from "../Wording.ts";
import { Assets, preload, type Wanted } from "./Assets.ts";
import * as Backend from "./Backend.ts";
import * as Blocking from "./Blocking.ts";
import { Catalogs } from "./Catalogs.ts";
import * as Exemplary from "./Exemplary.ts";
import { answered } from "./Faults.ts";
import * as Look from "./Look.ts";
import { othersOf } from "./Others.ts";
import { type Admitted, alongside, nobody, policy, still, widget as widgetPolicy } from "./Policy.ts";
import { mayPreview } from "./Previewer.ts";
import { closedIssuesOf, type Preferences, readingOf, remembering } from "./Reader.ts";
import { address } from "./Whence.ts";

interface Visit {
  readonly site: SiteView;
  readonly reading: Reading;
  readonly openedAt: DateTime.Utc;
}

interface Page {
  readonly rendered: HtmlServer.Rendered<unknown>;
  /** The visit in JSON, from which the browser makes the same page. */
  readonly visit: string;
  /** The words of whoever reads it, for what is told before any script of the page runs. */
  readonly common: SharedMessages["common"];
}

/** A page as its address names it. */
interface Place {
  readonly _tag: string;
  readonly search: object;
}

/** What is known of a page before anything is looked up for it. */
interface Sight<A> {
  readonly route: A;
  /** What the page has for itself behind the question mark. */
  readonly parts: ReadonlyArray<string>;
  readonly isKnown: boolean;
  /** Whether strangers may see it. */
  readonly isOpen: boolean;
  /** Its proper address, if it was asked for by another. */
  readonly moved: string | null;
}

/** What the two sides of wsctl have in common: the one for customers and visitors, and the other for staff. */
interface Side<A extends Place, Viewer, Clients, R, Admitting> {
  readonly routes: Route.AnyUnion;
  /** The clients for the parts of the API that the pages call. They are the same for everyone. */
  readonly clients: Layer.Layer<Clients, never, HttpClient.HttpClient>;
  readonly look: (url: string) => Option.Option<Sight<A>>;
  /** Who looks. */
  readonly viewer: Effect.Effect<Viewer, never, R>;
  /** How they read, if they are known. */
  readonly preferences: (viewer: Viewer) => Preferences | null;
  /** Where they are sent from an address that is of no page here, as it may be one of another system. */
  readonly former: (
    viewer: Viewer,
    here: string,
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse | null, never, Database | Inquirer | Site>;
  /** Where they are sent if a page, whose address is `here`, is not for them. */
  readonly detour: (viewer: Viewer, route: A, here: string) => string | null;
  /** Where an address leads on to that names something in another way than its page does, or whose page has nothing yet. */
  readonly lead: (
    viewer: Viewer,
    route: A,
    standing: SiteClosings.Standing,
  ) => Effect.Effect<string | null, never, Clients>;
  /** Where whoever comes before wsctl is set up reads that it is not, if the page does not say it itself. */
  readonly early: (route: A) => string | null;
  /** Where they are sent from a page that turns out to need more than they are, if anywhere. */
  readonly unwelcome: (viewer: Viewer, here: string) => string | null;
  /** The languages that whoever has none yet can read the pages in. */
  readonly languages: (settings: Settings) => Effect.Effect<Readable>;
  /** What plugins bring that whoever looks may know. */
  readonly names: (
    viewer: Viewer,
  ) => Effect.Effect<Named, never, BroughtReports | BroughtSurfaces | Database | Registry>;
  /** Whether whoever asks finds the pages closed while they are. */
  readonly isShutOut: (viewer: Viewer) => boolean;
  /** What of other makers may run on a page. Staff are never at the mercy of any of them. */
  readonly admitted: (viewer: Viewer, route: A, settings: Settings) => Effect.Effect<Admitted, never, Admitting>;
  /** The name of the page that they see there, of which more is loaded than of the others. */
  readonly page: (viewer: Viewer, route: A) => string;
  /** The folder with the script that takes over in the browser. */
  readonly folder: Wanted["side"];
  /** What the head of a page says of the look, and where the typeface is that its pages have in place of the one of wsctl. */
  readonly dress: (
    url: URL,
    settings: Settings,
  ) => Effect.Effect<{ readonly head: string; readonly typeface: string | null }, never, Database | Registry>;
  readonly render: (
    visit: Viewer & Visit,
    settings: Settings,
    route: A,
    standing: SiteClosings.Standing,
  ) => Effect.Effect<
    Page,
    never,
    Clients | Database | KeyValueStore.KeyValueStore | Router.Services | Site | UntilClosed
  >;
}

/** A side with the clients that its pages call. */
interface Ready<A extends Place, Viewer, Clients, R, Admitting> {
  readonly side: Side<A, Viewer, Clients, R, Admitting>;
  readonly clients: Context.Context<Clients>;
}

const sightOf =
  <A extends Place>(
    routes: {
      readonly resolve: (url: string) => Option.Option<Route.Resolved<A>>;
      readonly print: (route: A) => string;
    },
    isOpen: (route: A) => boolean,
  ) =>
  (url: string): Option.Option<Sight<A>> =>
    Option.map(routes.resolve(url), ({ invalid, notFound, redirected, route }) => ({
      route,
      parts: Record.keys({ ...route.search }),
      isKnown: !notFound,
      isOpen: isOpen(route),
      moved: redirected || invalid.length > 0 ? routes.print(route) : null,
    }));

/** JSON within a script. Nothing in it can end the script. */
const inScript = (id: string, json: string): string =>
  `<script type="application/json" id="${id}">${String.replaceAll("<", "\\u003c")(json)}</script>`;

/** The parts of an address that make another page of it. The others only say how it is shown, or are from elsewhere. */
const telling = ["language", "before"];

/** Tells search engines the one address of a page, and where it is in each language. */
const addressesOf = (asked: URL, languages: ReadonlyArray<Language>): string => {
  const own = new URL(asked.pathname, asked);
  for (const name of telling) {
    const value = asked.searchParams.get(name);
    if (value !== null) own.searchParams.set(name, value);
  }
  const inLanguage = (language: Language | null) => {
    const other = new URL(own);
    if (language === null) other.searchParams.delete("language");
    else other.searchParams.set("language", language);
    return `<link rel="alternate" hreflang="${language ?? "x-default"}" href="${escaped(other.href)}">`;
  };
  return Array.join(
    [`<link rel="canonical" href="${escaped(own.href)}">`, ...Array.map([null, ...languages], inLanguage)],
    "",
  );
};

/** Names the time zone of a page for the script that asks for it again where it is another. It has to come before that. */
const zoneOf = ({ isOwnTime, timeZone }: Reading): string =>
  isOwnTime ? "" : `<meta name="${"wsctl-time-zone" satisfies Marks["timeZone"]}" content="${escaped(timeZone)}">`;

const told = (name: Told, text: string) => `<div class="toast" data-told="${name}" hidden><p>${text}</p></div>`;

/**
 * What the page tells until it is taken over, in the place where it tells things later: that what was pressed is still
 * to be done, or that nothing ever will be. It comes after the page, whose first link is the one that skips to its content.
 */
const noticeOf = ({ early, retry }: SharedMessages["common"]): string =>
  Array.join(
    [
      `<div id="${"early" satisfies Marks["notice"]}" class="early toasts" role="status">`,
      told("held", escaped(early.held)),
      told("stuck", `${escaped(early.stuck)} <a href="">${escaped(retry)}</a>`),
      "</div>",
    ],
    "",
  );

const documentOf = ({ rendered }: Page, head: string, body: string): string =>
  Array.join(
    [
      `<!doctype html><html ${rendered.htmlAttributes}><head><meta charset="utf-8">`,
      `<meta name="viewport" content="width=device-width, initial-scale=1">`,
      rendered.head,
      head,
      `</head><body ${rendered.bodyAttributes}>${body}</body></html>`,
    ],
    "",
  );

/** A page that the browser takes over. */
const lively = ({ common, rendered, visit }: Page): string =>
  Array.join(
    [
      `<div id="app">${rendered.html}</div>${noticeOf(common)}`,
      inScript("visit", visit),
      inScript("state", HtmlServer.serializeState(rendered.state)),
    ],
    "",
  );

/** Where else a browser is sent. What answers the address depends on who asks, or on what staff say of it. */
const elsewhere = (to: string, status: 301 | 302 | 303) =>
  HttpServerResponse.redirect(to, { status, headers: { "cache-control": "no-store" } });

const notFound = HttpServerResponse.text("Not found", { status: 404 });

/** What was asked for, with the path that the installation has on its host. The router has taken that off. */
const asked = ({ pathname }: URL, request: HttpServerRequest.HttpServerRequest) =>
  `${pathname}${String.slice(1)(request.url)}`;

/** What one page has for itself. It reads what the browser keeps only when it has arrived there. */
const own = (routes: Route.AnyUnion, url: string) => Layer.merge(Router.static({ routes, url }), untilItEnds);

/** What somebody sees at an address of the site, in the words of the rules, and which status that has. */
const seenBy = <A extends Place, Viewer, Clients, R, Admitting>(
  { clients, side }: Ready<A, Viewer, Clients, R, Admitting>,
  {
    here,
    reading,
    request,
    route,
    settings,
    standing,
    viewer,
  }: {
    readonly here: string;
    readonly reading: Reading;
    readonly request: HttpServerRequest.HttpServerRequest;
    readonly route: A;
    readonly settings: Settings;
    readonly standing: SiteClosings.Standing;
    readonly viewer: Viewer;
  },
) =>
  Effect.gen(function* () {
    const currency = yield* Currencies.preferred(reading.currency, reading.country ?? companyCountry(settings));
    const visit = {
      ...viewer,
      site: yield* siteView(settings, yield* side.names(viewer), standing),
      reading: { ...reading, currency: Option.getOrNull(Option.map(currency, ({ code }) => code)) },
      openedAt: yield* DateTime.now,
    };
    const services = Context.merge(clients, yield* Layer.build(own(side.routes, here)));
    return yield* Backend.inTheNameOf(
      request,
      Effect.provideContext(side.render(visit, settings, route, standing), services),
    );
  });

/** Answers requests for the pages of a side. */
const answerOf = <A extends Place, Viewer, Clients, R, Admitting>(whole: Ready<A, Viewer, Clients, R, Admitting>) => {
  const { side } = whole;
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const { url } = yield* Site;
    const here = asked(url, request);
    const sight = side.look(here);
    if (Option.isNone(sight)) return notFound;
    const { isKnown, isOpen, moved, parts, route } = sight.value;
    if (moved !== null) return remembering(request, elsewhere(moved, 302), parts);

    const standing = yield* SiteClosings.standing;
    const early = standing.isSetUp ? null : side.early(route);
    if (early !== null) return elsewhere(early, 302);

    const viewer = yield* side.viewer;
    const former = isKnown ? null : yield* side.former(viewer, here);
    if (former !== null) return former;
    const detour = side.detour(viewer, route, here);
    if (detour !== null) return elsewhere(detour, 303);

    const { made: lead } = yield* Backend.inTheNameOf(
      request,
      Effect.provideContext(side.lead(viewer, route, standing), whole.clients),
    );
    if (lead !== null) return elsewhere(lead, 303);

    const { settings } = yield* office;
    const closed = side.isShutOut(viewer) ? standing.closed : null;
    if (closed !== null && closed.url !== null) return elsewhere(closed.url.href, 302);
    const readable = yield* side.languages(settings);
    const reading = readingOf(request, settings, readable, side.preferences(viewer), parts);
    const { made: shown, status } = yield* seenBy(whole, { here, reading, request, route, settings, standing, viewer });
    // Some of what strangers see is only for customers, which the page finds out when it asks for it.
    const unwelcome = status === 401 ? side.unwelcome(viewer, here) : null;
    if (unwelcome !== null) return elsewhere(unwelcome, 303);
    const { failures, model } = shown.rendered;
    if (model === undefined) {
      return yield* answered(Cause.fromReasons(Array.flatMap(failures, ({ cause }) => cause.reasons)));
    }
    yield* Effect.forEach(failures, ({ cause, path }) => Effect.logError(`A part of a page failed: ${path}`, cause), {
      discard: true,
    });
    const { catalog: helper, tags, vite } = yield* Assets;
    const brought = yield* (yield* Catalogs).placeOf(reading.language, side.folder);
    const captcha = yield* Captcha.admitted;
    const dress = yield* side.dress(url, settings);
    const head = [
      zoneOf(reading),
      tags({
        side: side.folder,
        page: side.page(viewer, route),
        language: reading.language,
        typeface: dress.typeface,
      }),
      ...(brought === null || helper === null
        ? []
        : Array.map(
            [helper, ...Array.map(brought.scripts, (script) => addressIn({ url: url.href }, script))],
            preload,
          )),
      isOpen && isKnown ? addressesOf(new URL(here, url), readable.offered) : "",
      dress.head,
    ];
    const response = HttpServerResponse.text(documentOf(shown, Array.join(head, ""), lively(shown)), {
      status: closed !== null ? 503 : isKnown ? status : 404,
      contentType: "text/html; charset=utf-8",
      headers: {
        "cache-control": "no-store",
        "content-language": reading.language,
        vary: "accept-language, cookie",
        // Search engines come back, and do not forget the page.
        ...(closed === null ? {} : { "retry-after": `${yield* SiteClosings.secondsLeft(closed)}` }),
        ...(side.folder === "staff" || !settings.indexed ? { "x-robots-tag": "noindex" } : {}),
        // Everywhere is the service that the operator has chosen to tell people from programs.
        "content-security-policy": policy(vite, alongside(yield* side.admitted(viewer, route, settings), captcha)),
      },
    });
    return remembering(request, response, parts);
  });
};

/** Readies a side, as its pages call the API as long as wsctl runs. */
const ready = <A extends Place, Viewer, Clients, R, Admitting>(
  side: Side<A, Viewer, Clients, R, Admitting>,
): Effect.Effect<Ready<A, Viewer, Clients, R, Admitting>, never, Backend.Backend | Scope.Scope | Site> =>
  Backend.client.pipe(
    Effect.flatMap((client) => Layer.build(Layer.provide(side.clients, Layer.succeed(HttpClient.HttpClient, client)))),
    Effect.map((clients) => ({ side, clients })),
  );

const encodeCustomerVisit = Schema.encodeEffect(Schema.fromJsonString(Schema.toCodecJson(CustomerVisit)));

const encodeStaffVisit = Schema.encodeEffect(Schema.fromJsonString(Schema.toCodecJson(StaffVisit)));

const { CustomerRoute } = Customer;
const { StaffRoute } = Staff;

/**
 * A page asks nobody but the database here, so that everything on it comes. If
 * that takes long, half a page would not help: it would be shown to others.
 */
const unhurried = { budget: Duration.infinity };

const preloaded = (pages: Readonly<Record<string, { readonly preload: () => Promise<unknown> }>>) =>
  Effect.forEach(Record.values(pages), (page) => Effect.promise(() => page.preload()), { discard: true });

/** The texts of a side in every language that comes with wsctl. */
const inMemory = <A>(load: Readonly<Record<OwnLanguage, () => Promise<A>>>) =>
  Effect.forEach(Record.values(load), (catalog) => Effect.promise(catalog), { discard: true });

/**
 * Loads the pages of both sides, and their texts. That takes seconds in which nothing else is heard, so what answers
 * meanwhile seems to be silent. Whoever serves has them before anything connects to the database.
 */
export const loaded = Layer.effectDiscard(
  Effect.gen(function* () {
    // Some links are made while a page is loaded, and every link begins with the path of the installation.
    yield* Site;
    yield* preloaded(customerPages);
    yield* preloaded(staffPages);
    yield* inMemory(CustomerTexts.load);
    yield* inMemory(StaffTexts.load);
  }),
);

/** Whoever looks at the pages for customers. */
interface CustomerViewer extends Pick<CustomerVisit, "closedIssues" | "person" | "session"> {
  /** Whether somebody was signed in whose session is over, or was ended from elsewhere. */
  readonly wasIn: boolean;
  /** Whether somebody is signed in as staff in the same browser. */
  readonly isStaff: boolean;
  /** What is in the basket in a picture. Otherwise only the browser knows. */
  readonly basket?: Contents;
}

/**
 * Whether other makers run something on a page. A script of theirs can do there
 * what the browser may do at this address: with somebody signed in as staff
 * that is all that they may, and it can read the address.
 */
const isShared = ({ isStaff }: CustomerViewer, route: Customer.CustomerRoute) => !isStaff && !Customer.isSecret(route);

/** Nothing is asked for while the server makes a page, so nothing is finished here either. */
const unattended = Unattended.layer(Effect.succeed(""));

const customers = ready({
  look: sightOf(CustomerRoute, Customer.isOpen),
  routes: CustomerRoute,
  clients: Layer.mergeAll(
    customerClients,
    RegistrarClient.forCustomers,
    SharedClient.layer,
    Confirmer.layer,
    SessionStanding.layer,
    Rereading.layer,
    unattended,
  ),
  viewer: Effect.gen(function* () {
    const token = yield* HttpApiBuilder.securityDecode(customerCookie);
    const ip = yield* address;
    const session = Option.getOrNull(yield* Sessions.customerOf(token, ip));
    if (session !== null) yield* Sessions.opened(token, session);
    const person = Option.getOrNull(yield* Sessions.userOf(token));
    return {
      person,
      session,
      wasIn: person === null && session === null && Redacted.value(token) !== "",
      isStaff: Option.isSome(yield* Sessions.staffIn(yield* HttpApiBuilder.securityDecode(staffCookie), ip)),
      closedIssues: closedIssuesOf(yield* HttpServerRequest.HttpServerRequest),
    };
  }),
  preferences: ({ person, session }) => session ?? person,
  former: ({ person, session }, here) =>
    Effect.gen(function* () {
      const { url } = yield* Site;
      const follower = { customerId: session?.id ?? null, userId: person?.id ?? null };
      const way = yield* Effect.orDie(inquiry(FormerAddresses.follow(new URL(here, url), follower)));
      return Option.match(way, {
        onNone: () => null,
        onSome: (found) =>
          found._tag === "Closed"
            ? elsewhere(CustomerRoute.SignIn.href({ search: { next: here } }), 303)
            : elsewhere(found.url.href, found._tag === "Moved" ? 301 : 303),
      });
    }),
  lead: () => Effect.succeed(null),
  early: () => null,
  languages: readableByCustomers,
  detour: ({ person, session, wasIn }, route: Customer.CustomerRoute, here) => {
    const home = CustomerRoute.Home.href();
    if (person === null && session === null) {
      return Customer.isOpen(route)
        ? null
        : CustomerRoute.SignIn.href({ search: { next: here, ...(wasIn ? { over: "yes" } : {}) } });
    }
    // Whoever came in by a link shows who they are first, and so does whoever goes on to another program. Staff who act
    // for a customer are not that person, and have nothing to do on the other pages.
    if (person === null && Customer.isPersonal(route)) {
      return session?.errand === null || route._tag === "Consent"
        ? CustomerRoute.SignIn.href({ search: { next: here } })
        : home;
    }
    if (Customer.isEntrance(route) && !(person === null && Customer.leadsToPersonal(route))) return home;
    if (person?.needsSecondStep === true && route._tag !== "Security") {
      return Customer.needsChoice(route) || Customer.isPersonal(route) ? CustomerRoute.Security.href() : null;
    }
    if (session !== null || !Customer.needsChoice(route)) return null;
    return CustomerRoute.Accounts.href({ search: here === home ? {} : { next: here } });
  },
  unwelcome: ({ person, session }, here) =>
    session !== null
      ? null
      : person === null
        ? CustomerRoute.SignIn.href({ search: { next: here } })
        : CustomerRoute.Accounts.href({ search: { next: here } }),
  names: ({ session }) => namedForCustomers(session),
  isShutOut: ({ isStaff }) => !isStaff,
  // The form of a payment provider may come on any page, as the pages change without loading anew, and so may the
  // console of a machine for whoever is in an account.
  admitted: (viewer, route, settings) =>
    Effect.map(
      Effect.all([Payments.formHosts, viewer.session === null ? Effect.succeed([]) : Consoles.hosts]),
      ([hosts, sockets]) =>
        alongside(isShared(viewer, route) ? admittedBy(settings) : nobody, { hosts, isStyled: false, sockets }),
    ),
  page: ({ session }, route) => (lacking(session, route) === null ? route._tag : "Denied"),
  folder: "customer",
  dress: (url, settings) =>
    Effect.map(Look.dressed(settings), (dress) => ({
      head: Look.tags(url, dress),
      typeface: Look.typefaceAt(url, dress),
    })),
  render: ({ basket, ...seen }: CustomerViewer & Visit, settings, route, standing) =>
    Effect.gen(function* () {
      const { language } = seen.reading;
      const said = yield* PageTexts.forCustomers(language, settings.language);
      const { placeOf } = yield* Catalogs;
      const visit: CustomerVisit = {
        ...seen,
        catalog: yield* placeOf(said.language, "customer"),
        ...SiteClosings.noticesOf(seen.isStaff ? { ...standing, closed: null } : standing, settings, language),
        frame: frameOf(
          settings,
          language,
          ofInstant(DateTime.setZone(yield* DateTime.now, settings.timeZone)),
          seen.site,
          yield* OwnPages.linked(readerOf(language, seen.session)).pipe(
            Effect.provideServiceEffect(Office, office),
            Effect.orDie,
          ),
        ),
        others: isShared(seen, route) ? yield* othersOf(seen.site.url, settings) : { scripts: [] },
        words: inUse(settings.ownWords[language]),
      };
      const catalog = CustomerTexts.reworded(visit, said);
      return yield* Effect.all({
        rendered: HtmlServer.renderToHtml(
          App,
          Effect.map(Router.props(CustomerRoute), (props) => ({
            ...props,
            visit,
            ...(basket === undefined ? {} : { basket }),
            ...catalog,
          })),
          unhurried,
        ),
        visit: Effect.orDie(encodeCustomerVisit(visit)),
        common: Effect.succeed(catalog.shared.common),
      });
    }),
});

const staff = ready({
  look: sightOf(StaffRoute, Staff.isOpen),
  routes: StaffRoute,
  clients: Layer.merge(Outbox.layer, Pad.layer).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        staffClients,
        RegistrarClient.forStaff,
        SharedClient.layer,
        Confirmer.layer,
        SessionStanding.layer,
        Rereading.layer,
        Connection.layer,
        unattended,
      ),
    ),
    Layer.provide(untilItEnds),
  ),
  viewer: Effect.gen(function* () {
    const token = yield* HttpApiBuilder.securityDecode(staffCookie);
    const session = Option.getOrNull(yield* Sessions.staffOf(token, yield* address));
    return {
      session,
      taxClasses: session === null ? [] : yield* TaxClasses.names,
      services: yield* Effect.orDie(Identities.offeredToStaff),
    };
  }),
  preferences: ({ session }) => session,
  former: () => Effect.succeed(null),
  lead: ({ session }, route, standing) => {
    if (session === null) return Effect.succeed(null);
    // Nothing can wait for whoever has not opened yet, but what is still missing for that does.
    const isBare = StaffRoute.print(route) === StaffRoute.Queue.href();
    if (isBare && SiteClosings.stateOf(standing) === "unopened")
      return StaffQuestions.use(({ overview }) => overview.firstSteps()).pipe(
        Effect.map(({ steps }) =>
          Array.isReadonlyArrayNonEmpty(stepsLeft(steps)) ? StaffRoute.FirstSteps.href() : null,
        ),
        // Not everybody may set up something.
        Effect.orElseSucceed(() => null),
      );
    const sought = numberedAt(route);
    return sought === null
      ? Effect.succeed(null)
      : StaffQuestions.use(({ overview }) => overview.numbered({ params: sought })).pipe(
          Effect.map(({ id }) => (id === null ? null : pageOf(sought.kind, id))),
          // The page says then what is wrong.
          Effect.orElseSucceed(() => null),
        );
  },
  languages: readableByStaff,
  // There is nobody yet who could sign in.
  early: ({ _tag }: Staff.StaffRoute) => (_tag === "Installation" ? null : CustomerRoute.Home.href()),
  detour: ({ session }, route: Staff.StaffRoute, here) =>
    session === null
      ? Staff.isOpen(route)
        ? null
        : StaffRoute.SignIn.href({ search: { next: here } })
      : Staff.isReturn(route)
        ? null
        : session.needsService
          ? route._tag === "SignIn"
            ? null
            : StaffRoute.SignIn.href({ search: Staff.isEntrance(route) ? {} : { next: here } })
          : session.needsSecondStep && route._tag !== "Security"
            ? StaffRoute.Security.href()
            : Staff.isEntrance(route)
              ? StaffRoute.Queue.href()
              : null,
  unwelcome: ({ session }, here) => (session === null ? StaffRoute.SignIn.href({ search: { next: here } }) : null),
  names: ({ session }) => (session === null ? namedForCustomers(null) : namedForStaff(session)),
  isShutOut: () => false,
  admitted: () => Effect.succeed(nobody),
  page: (_, { _tag }) => _tag,
  folder: "staff",
  dress: (url) => Effect.succeed({ head: Look.staffTags(url), typeface: null }),
  render: (seen: Pick<StaffVisit, "services" | "session" | "taxClasses"> & Visit, settings) =>
    Effect.gen(function* () {
      const { language, shared, texts } = yield* PageTexts.forStaff(seen.reading.language, settings.language);
      const { placeOf } = yield* Catalogs;
      const visit: StaffVisit = {
        ...seen,
        ...Struct.pick(settings, officeRules),
        catalog: yield* placeOf(language, "staff"),
        pagesIn: (yield* readableByStaff(settings)).offered,
      };
      return yield* Effect.all({
        rendered: HtmlServer.renderToHtml(
          StaffApp,
          Effect.map(Router.props(StaffRoute), ({ route }) => ({ route, visit, shared, texts })),
          unhurried,
        ),
        visit: Effect.orDie(encodeStaffVisit(visit)),
        common: Effect.succeed(shared.common),
      });
    }),
});

/** Where on the site a page is that a preview shows. That for a new account is seen where it asks for the details. */
const previewed: Readonly<Record<Exclude<PreviewPage, "mail">, Customer.CustomerRoute>> = {
  home: CustomerRoute.Home(),
  overview: CustomerRoute.Home(),
  store: CustomerRoute.Store({ search: {} }),
  cart: CustomerRoute.Checkout({ search: {} }),
  signIn: CustomerRoute.SignIn({ search: {} }),
  signUp: CustomerRoute.Register({ search: {} }),
  invoice: CustomerRoute.Invoice({
    params: { id: InvoiceId.make("0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708") },
    search: {},
  }),
};

/** Those that nobody sees without an account. */
const ofCustomers: ReadonlyArray<PreviewPage> = ["overview", "cart", "invoice"];

/** A page for customers under certain rules, as staff look at it. Nothing runs there and nothing can be pressed. */
const pictureOf = (
  whole: Effect.Success<typeof customers>,
  {
    language,
    mode,
    route,
    settings,
    viewer = {},
  }: {
    readonly language: Language;
    readonly mode: Preview["mode"];
    readonly route: Customer.CustomerRoute;
    readonly settings: KeptSettings;
    /** Whoever sees it, if that is not a visitor whom nobody knows. */
    readonly viewer?: Partial<Pick<CustomerViewer, "basket" | "person" | "session">>;
  },
) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const { url } = yield* Site;
    const { styles } = yield* Assets;
    // They come without a cookie, and so are nobody whom wsctl knows.
    const visitor = request.modify({ headers: Headers.remove(request.headers, "cookie") });
    const { made } = yield* seenBy(whole, {
      here: CustomerRoute.print(route),
      reading: { ...readingOf(visitor, settings, yield* readableByCustomers(settings), { language }), mode },
      request: visitor,
      route,
      settings,
      // While the site is closed its pages are as they will be.
      standing: SiteClosings.open,
      viewer: { person: null, session: null, ...viewer, wasIn: false, closedIssues: [], isStaff: true },
    });
    const head = `${styles({ side: "customer", page: route._tag, language })}${Look.sheetsWithin(url, yield* Look.dressed(settings))}`;
    return documentOf(made, head, `<div id="app" inert>${made.rendered.html}</div>`);
  });

/** A document that only staff get to see, beside a form. */
const besideForm = (language: Language, html: string) =>
  Effect.map(Assets, ({ vite }) =>
    HttpServerResponse.text(html, {
      contentType: "text/html; charset=utf-8",
      headers: {
        "cache-control": "no-store",
        "content-language": language,
        "content-security-policy": still(vite),
        "x-robots-tag": "noindex",
      },
    }),
  );

/** Shows staff what a visitor would see if the draft of the rules held, and the colours that they are choosing. */
const previewOf = (whole: Effect.Success<typeof customers>) =>
  Effect.gen(function* () {
    const wanted = yield* Effect.option(HttpServerRequest.schemaSearchParams(Preview));
    if (!(yield* mayPreview("settings")) || Option.isNone(wanted)) return notFound;

    const { language, mode, page, texts, theme, ...chosen } = wanted.value;
    const proposed = yield* inquiry(Rules.proposed);
    const { ownWords } = proposed;
    const settings = {
      ...proposed,
      ...chosen,
      ...(theme === undefined ? {} : { theme: theme === noTheme ? null : theme }),
      ownWords:
        texts === undefined
          ? ownWords
          : { ...ownWords, [language]: yield* OwnWords.allMarked(language, ownWords[language] ?? {}) },
    };
    const pictured = Effect.gen(function* () {
      if (page === "mail") {
        const { html } = yield* inquiry(Previews.sample("InvoiceCreated", language));
        return shownAlways(mode, html);
      }
      const isCustomer = Array.contains(ofCustomers, page);
      const front = yield* inquiry(Store.front({ language, customerId: null }));
      const wording = yield* wordingFor({ language, region: null, timeZone: null }, settings);
      return yield* pictureOf(whole, {
        language,
        mode,
        route: previewed[page],
        settings,
        viewer: {
          ...(isCustomer ? Exemplary.viewer(language, front) : {}),
          ...(page === "cart" ? { basket: Exemplary.basket(front) } : {}),
        },
      }).pipe(
        Effect.provideService(Exemplary.Billed, isCustomer ? yield* inquiry(SampleInvoices.sample(wording)) : null),
        Effect.provideService(Entrance.Pictured, {
          _tag: "NewAccount",
          email: Email.make("reader@example.com"),
          expiresAt: yield* DateTime.now,
        }),
      );
    });
    return yield* besideForm(language, yield* supposing(settings)(pictured));
  });

/** Shows staff what is written of a page of the operator, as readers will find it. */
const ownPagePreview = (whole: Effect.Success<typeof customers>) =>
  Effect.gen(function* () {
    const wanted = yield* Effect.option(HttpServerRequest.schemaSearchParams(OwnPagePreview));
    if (!(yield* mayPreview("content")) || Option.isNone(wanted)) return notFound;
    const { id, language, mode } = wanted.value;
    const found = yield* Effect.option(inquiry(OwnPages.view(id)));
    if (Option.isNone(found)) return notFound;
    const { settings } = yield* office;
    const route = CustomerRoute.OwnPage({ params: { slug: found.value.slug }, search: {} });
    const pictured = pictureOf(whole, { language, mode, route, settings }).pipe(
      Effect.provideService(OwnPages.Drafted, id),
    );
    return yield* besideForm(language, yield* supposing(settings)(pictured));
  });

/** Shows staff a widget as a page of an own website has it, with the script that such a page has. */
const widgetPreview = Effect.gen(function* () {
  const wanted = yield* Effect.option(HttpServerRequest.schemaSearchParams(WidgetPreview));
  if (!(yield* mayPreview("settings")) || Option.isNone(wanted)) return notFound;
  const { language, ...widget } = wanted.value;
  const { url } = yield* Site;
  const { settings } = yield* office;
  const { texts } = yield* PageTexts.forStaff(language, settings.language);
  const at = (path: `/${string}`) => addressIn({ url: url.href }, path);
  const { DomainSearch, Register, SignIn } = CustomerRoute.routes;
  const places = {
    script: at("/embed.js"),
    search: at(DomainSearch.path),
    signIn: at(SignIn.path),
    signUp: at(Register.path),
  };
  const code = codeOf(widget, texts.setup.website, places) ?? "";
  return HttpServerResponse.text(
    `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><title>wsctl</title>${scriptOf(places)}<style>body{margin:1.5rem;background:#fff;color:#111;font:1.25rem/1.5 system-ui,sans-serif}table{border-spacing:1rem 0.25rem;margin-inline:-1rem}th{text-align:start}</style></head><body inert>${code}</body></html>`,
    {
      contentType: "text/html; charset=utf-8",
      headers: { "cache-control": "no-store", "content-security-policy": widgetPolicy, "x-robots-tag": "noindex" },
    },
  );
});

/** Where pages are whose address lets in whoever knows it, with all that is below. */
const secretPaths = (routes: Readonly<Record<string, Route.Any>>) =>
  pipe(
    Record.values(routes),
    Array.filter(({ params }) => letsIn(params)),
    Array.map(({ path }) => `/${String.slice(1)(path)}/*` as const),
  );

export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const whole = yield* customers;
    const forCustomers = answerOf(whole);
    const shown = answerOf(yield* staff);
    const forStaff = Effect.gen(function* () {
      const isThere = yield* Blocks.isStaffPlace(yield* address);
      return yield* isThere ? shown : Blocking.refusal(yield* HttpServerRequest.HttpServerRequest);
    });
    // A browser that runs no scripts sends a form of a page by itself. It stays where it is then, with all that is filled
    // in. Whoever comes from another site by such a form, as from a payment, sees the page that they were sent to.
    const { url } = yield* Site;
    const staying = (request: HttpServerRequest.HttpServerRequest) =>
      Effect.succeed(
        request.headers["sec-fetch-site"] === "same-origin"
          ? HttpServerResponse.empty({ status: 204 })
          : elsewhere(within(asked(url, request), "/"), 303),
      );
    yield* router.add("GET", "/*", forCustomers);
    yield* router.add("GET", "/admin", forStaff);
    yield* router.add("GET", "/admin/*", forStaff);
    yield* router.add("GET", previewPath, previewOf(whole));
    yield* router.add("GET", ownPagePreviewPath, ownPagePreview(whole));
    yield* router.add("GET", widgetPreviewPath, widgetPreview);
    yield* router.add("POST", "/*", staying);
    // The log does not say what lets somebody in, whatever stands behind it in the address.
    const discreet = { redactedParams: [secretParam] };
    yield* Effect.forEach(secretPaths(CustomerRoute.routes), (path) => router.add("GET", path, forCustomers, discreet));
    yield* Effect.forEach(secretPaths(StaffRoute.routes), (path) => router.add("GET", path, forStaff, discreet));
    yield* Effect.forEach([...secretPaths(CustomerRoute.routes), ...secretPaths(StaffRoute.routes)], (path) =>
      router.add("POST", path, staying, discreet),
    );
  }),
).pipe(Layer.provide(loaded));
