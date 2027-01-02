import { NodeCrypto, NodeHttpClient } from "@effect/platform-node";
/**
 * Opens every page that a link leads to, as someone with a browser does, and
 * looks for what is wrong with any page: something missing or broken, what
 * people cannot use who do not see or have no mouse, what does not fit on a
 * small screen, and what does not keep to the design. Whoever adds a page has
 * it tested here once something links to it.
 */
import { assert } from "@effect/vitest";
import {
  Array,
  Context,
  Effect,
  Exit,
  HashMap,
  HashSet,
  Layer,
  Option,
  pipe,
  Pool,
  Predicate,
  Record,
  Redacted,
  Ref,
  Schema,
  Scope,
  Semaphore,
  String,
} from "effect";
import type { Browser, BrowserContext, Locator, Page } from "playwright-core";

import { CustomerRoute } from "#customer/routes";
import { lena, samir, staffEmail } from "#demo/Sample";
import { CustomerId, QuoteId, ServerId } from "#domain/Ids";
import { letsIn } from "#domain/SecretAddress";
import { ServiceEdit, StaffServiceView } from "#domain/Services";
import { Email } from "#domain/Text";
import { tokenOf } from "#server/mail/Subscribers";
import { tokenFor } from "#server/QuoteLinks";
import { Vault } from "#server/security/Vault";
import { StaffRoute } from "#staff/routes";

import { Installation, path } from "./installation.ts";
import {
  asked,
  browsers,
  cutOff,
  heardOn,
  hears,
  listenTo,
  lost,
  narrow,
  obstacles,
  opened,
  ready,
  reloaded,
  settled,
  signIn,
  strays,
  unbegun,
  untrueFields,
  visitor,
  wide,
} from "./person.ts";

interface Route {
  readonly _tag: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly search: Readonly<Record<string, unknown>>;
}
interface Side {
  readonly parse: (url: string) => Option.Option<Route>;
  readonly routes: Readonly<Record<string, unknown>>;
}

/** The path of a page on the host, below which the installation is. */
export const at = (page: string): string => `${path}${page}`;
CustomerRoute.setBase(path);
StaffRoute.setBase(path);

/**
 * Pages are the same if they differ in what they are about. A form for something new is another than one for a change,
 * and each section of the settings and each part of a record has a page of its own.
 */
const kindOf = ({ _tag, params: { part, section } = {}, search }: Route) => {
  const names = pipe(
    Record.toEntries(search),
    Array.filter(([, value]) => value !== undefined),
    Array.map(([name, value]) => (value === "new" ? `${name}=new` : name)),
  );
  const told = Array.join([...Array.filter([section, part], Predicate.isString), ...names], "&");
  return { kind: told === "" ? _tag : `${_tag}?${told}`, names };
};

/** The heading of a page on which nothing is still to come. */
const heading = "body:not(:has(.loading)) h1";

/**
 * What changes something: to send a form, unless it only filters a list, to have something done, and to switch
 * something or tick it off, which acts at once outside a form.
 */
const changing = `main :is(${Array.join(
  [
    "form:not([method=get]) button[type=submit]",
    ".action button",
    ".actions > button",
    "button.menu-entry",
    ":is([role=switch], .with-box input):not(form *)",
  ],
  ", ",
)}):not(:disabled)`;

interface Link {
  readonly href: string;
  readonly html: string;
  /** Whether it says that it leads to another site. */
  readonly isExternal: boolean;
}

/** The links of a page to other pages of wsctl, whether or not they name its host as well. */
const within = (links: ReadonlyArray<Link>, from: string) => {
  const here = new URL(from);
  return Array.flatMap(links, ({ href, isExternal }) => {
    const { origin, pathname, search } = new URL(href, here);
    return origin === here.origin && !isExternal ? [`${pathname}${search}`] : [];
  });
};

/** Links to where the installation is not, although its own host has them: one that forgets the path that it is below. */
const astray = (links: ReadonlyArray<Link>, from: string) => {
  const here = new URL(from);
  return pipe(
    links,
    Array.filter(({ href }) => {
      const { origin, pathname } = new URL(href, here);
      return origin === here.origin && !String.startsWith(`${path}/`)(`${pathname}/`);
    }),
    Array.map(({ html }) => `leads out of the installation: ${html}`),
  );
};

/**
 * What is in the document of a page: where it leads, whether something can be changed on it, and what is drawn there, which is
 * each element with all that is directly in it. Another page that is open takes it apart.
 */
const contentsOf = (paper: Page, html: string) =>
  asked(() =>
    paper.evaluate(
      ([text, changes]) => {
        const page = new DOMParser().parseFromString(text, "text/html");
        const links: Array<Link> = [];
        for (const link of page.querySelectorAll("a[href]")) {
          const isExternal = link.matches("[rel~=external]");
          // oxlint-disable-next-line effecttsgo/prefer-effect-string -- This runs in the page, which does not have it.
          links.push({ href: link.getAttribute("href") ?? "", html: link.outerHTML.slice(0, 200), isExternal });
        }
        const drawn = new Set<string>();
        for (const element of page.querySelectorAll("main, main *")) {
          const parts = new Set<string>();
          for (const part of [element, ...element.children]) {
            // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
            const others = part.getAttributeNames().toSorted().join(" ");
            parts.add(`<${part.localName} class="${part.getAttribute("class") ?? ""}" ${others}>`);
          }
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
          drawn.add([...parts].join(""));
        }
        return { links, offers: page.querySelector(changes) !== null, drawn: [...drawn] };
      },
      [html, changing] as const,
    ),
  );

/** What stands in front of a page, if the way back to that page is closed. Afterwards it stands there again. */
const deadEnds = Effect.fn("deadEnds")(function* (page: Page) {
  const front = page.locator("dialog:modal").first();
  const title = yield* asked(() => front.locator("h2").first().innerText());
  yield* asked(() => page.keyboard.press("Escape"));
  const closed = yield* Effect.exit(asked(() => front.waitFor({ state: "detached", timeout: 5000 })));
  if (Exit.isFailure(closed)) return [`cannot be closed with Escape: ${title}`];
  yield* asked(() => page.goBack({ waitUntil: "networkidle" }));
  yield* asked(() => front.waitFor());
  return [];
});

/** Goes to an address as a link on the page does. */
const goOn = Effect.fnUntraced(function* (page: Page, address: string) {
  const from = page.url();
  yield* asked(() =>
    page.locator("main").evaluate((main, href) => {
      const link = document.createElement("a");
      link.href = href;
      main.append(link);
      link.click();
    }, address),
  );
  yield* asked(() => page.waitForURL(({ href }) => href !== from));
  return from;
});

/**
 * What whoever comes to a page by a link hears of it, if that is not its name. A page that is loaded as a whole, such as one of
 * the other side, is told by the browser. They come from a page on which there is nothing, or from the one to sign in on if they
 * have to, and go back there, so that nothing is loaded for the next.
 */
const unnamed = Effect.fn("unnamed")(function* (page: Page, address: string) {
  const isListening = asked(() => page.evaluate("window.wsctlHeard !== undefined"));
  if ((yield* isListening) !== true) {
    const nowhere = at(String.startsWith(at("/admin"))(address) ? "/admin/nowhere" : "/nowhere");
    yield* asked(() => page.goto(nowhere, { waitUntil: "networkidle" }));
    yield* hears(page);
  }
  yield* asked(() => page.evaluate("window.wsctlHeard.length = 0"));
  const from = yield* goOn(page, address);
  // Whoever has to sign in for a page is led on from it, and the page for that is loaded as a whole.
  yield* asked(() => page.locator(heading).first().waitFor({ state: "attached" }));
  if ((yield* isListening) !== true) return [];
  const name = yield* asked(() => page.title());
  const heard = yield* heardOn(page);
  yield* goOn(page, from);
  yield* settled(page);
  // Spaces of all kinds are heard alike, such as the narrow one in a time of the day.
  return Array.contains(heard, String.replaceAll(/\s+/gu, " ")(name))
    ? []
    : [`is not told by its name: ${Array.join(heard, " | ")}`];
});

/**
 * The windows of somebody who looks at one page after the other: one for the page, and one to hear how they come to it by a link.
 * They stay open, as most of the time that a page takes in a new one is for its scripts, which this one has already.
 */
const windowsOf = Effect.fnUntraced(function* (context: BrowserContext) {
  const page = yield* opened(context, { isForMany: true });
  return { page, heard: listenTo(page), other: yield* opened(context, { isForMany: true }) };
});
type Windows = Effect.Success<ReturnType<typeof windowsOf>>;

/**
 * Leaves a page as if its window was closed: nothing that was written there comes back on the next one, and nothing of it stays
 * in memory. Nobody waits until the page is calm, as some ask again and again for what does not arrive.
 */
const leave = Effect.fn("leave")(function* (page: Page) {
  const next = at("/healthz");
  yield* asked(() => page.evaluate((address) => location.assign(address), next));
  yield* asked(() => page.waitForURL(`**${next}`));
  yield* asked(() => page.evaluate("sessionStorage.clear()"));
  // Only now, as whatever the page still sends is not to arrive.
  yield* asked(() => page.unrouteAll({ behavior: "wait" }));
  // The browser would do so once it sees a need, and sees none in any window while all of them together fill the machine.
  yield* asked(() => page.requestGC());
});

/** Looks at a page for everything that is wrong with it. */
const lookIn = Effect.fn("look")(function* ({ heard, other, page }: Windows, address: string) {
  const before = heard.length;
  yield* asked(() => page.setViewportSize(wide));
  yield* asked(() => page.goto(address, { waitUntil: "networkidle" }));
  // Some pages lead to another one, which may take its time on a busy machine. One that never gets there says why it did not.
  const isThere = Exit.isSuccess(
    yield* Effect.exit(
      Effect.andThen(
        asked(() => page.locator(heading).first().waitFor({ state: "attached" })),
        ready(page),
      ),
    ),
  );
  const reloads = yield* reloaded(page);
  const hasFront = (yield* asked(() => page.locator("dialog:modal").count())) > 0;
  const idle = yield* unbegun(page);
  const strange = yield* strays(page);
  const faint = yield* lost(page);
  const found = yield* obstacles(page);
  const html = yield* asked(() => page.content());
  const { links, offers } = yield* contentsOf(other, html);
  const strayed = astray(links, page.url());
  const onward = within(links, page.url());
  const missing = yield* asked(() => page.locator("main [role=alert]").allInnerTexts());
  const cut = yield* cutOff(page);
  // What stands behind the question mark makes no other page.
  const untold = String.includes("?")(address) ? [] : yield* unnamed(other, address);
  const closed = hasFront ? yield* deadEnds(page) : [];
  // From here on the page complains, as nothing that it sends arrives.
  const problems = [
    ...(isThere ? [] : ["is never all there"]),
    ...Array.drop(heard, before),
    ...idle,
    ...strange,
    ...found,
    ...missing,
    ...cut,
    ...strayed,
    ...untold,
    ...faint,
    ...closed,
    ...(yield* untrueFields(page)),
  ];
  yield* leave(page);
  return { links: onward, problems, reloads, offers };
});

/**
 * Comes to wsctl with a single page. On the first one a browser tells its time zone, for which the page asks for itself again. If
 * many did so at once, the answers would take long enough for the browser to complain that what it has loaded is not used.
 */
const arrive = Effect.fn("arrive")(function* (context: BrowserContext) {
  const first = yield* opened(context);
  yield* asked(() => first.goto(at("/nowhere"), { waitUntil: "networkidle" }));
}, Effect.scoped);

/** Looks at a single page for the same. */
export const look = Effect.fnUntraced(function* (context: BrowserContext, address: string) {
  yield* arrive(context);
  return yield* lookIn(yield* windowsOf(context), address);
}, Effect.scoped);

/**
 * What the server answers to somebody who opens no page for that. It closes a connection that was idle for some seconds,
 * which may be in the moment in which the next question sets out on it. Then it is asked again.
 */
export const answerTo = (
  { request }: Pick<BrowserContext, "request">,
  address: string,
  asking: { readonly headers?: Record<string, string>; readonly maxRedirects?: number } = {},
) => asked(() => request.get(address, { ...asking, maxRetries: 3 }));

/** What the server says of a page. */
const read = Effect.fn("read")(function* (context: BrowserContext, paper: Page, address: string) {
  const answer = yield* answerTo(context, address);
  const { drawn, links, offers } = yield* contentsOf(paper, yield* asked(() => answer.text()));
  return {
    links: within(links, answer.url()),
    problems: [...(answer.ok() ? [] : [`${answer.status()} GET ${answer.url()}`]), ...astray(links, answer.url())],
    offers,
    drawn,
  };
});

/** How long a walk may take. What hangs fails long before, on its own page. */
export const walking = 10 * 60_000;

/** Pages of one kind differ in what state their subject is in, so that more than one of them is worth a look. */
const ofEachKind = 2;

/** So many pages are looked at beside each other. For half of the time each only waits until it is still. */
const atOnce = 8;

interface Way {
  /** The pages that are looked at, by their names. The others only lead on. */
  readonly isWanted?: (tag: string) => boolean;
  /** Somebody who sees more of the same pages, on another walk. Then only what is different is worth a look. */
  readonly beside?: BrowserContext;
}

/** Follows the links from page to page, and looks at those that are wanted. */
export const walk = Effect.fn("walk")(function* (
  context: BrowserContext,
  side: Side,
  from: ReadonlyArray<string>,
  { beside, isWanted = () => true }: Way = {},
) {
  const seen = yield* Ref.make(HashMap.empty<string, HashSet.HashSet<string>>());
  const known = yield* Ref.make(HashSet.empty<string>());
  const problems = yield* Ref.make<ReadonlyArray<string>>([]);
  const reloads = yield* Ref.make<ReadonlyArray<string>>([]);
  const offering = yield* Ref.make(HashMap.empty<string, string>());
  yield* arrive(context);
  // They end with the walk, and tell what they did if it fails.
  const scope = yield* Effect.scope;
  const windows = yield* Pool.makeWithTTL({
    acquire: Scope.provide(windowsOf(context), scope),
    min: 1,
    max: atOnce,
    timeToLive: "1 hour",
  });
  const paper = yield* opened(context);
  const readers = yield* Semaphore.make(atOnce);
  const isNew = (address: string) =>
    Option.match(side.parse(address), {
      onNone: () => Effect.succeedNone,
      onSome: (route) => {
        const { kind, names } = kindOf(route);
        // A list leads to the same pages, however it is filtered.
        const isDetour =
          !isWanted(route._tag) && Array.isReadonlyArrayNonEmpty(names) && !Array.contains(from, address);
        return Ref.modify(seen, (kinds) => {
          const alike = Option.getOrElse(HashMap.get(kinds, kind), () => HashSet.empty<string>());
          return isDetour || HashSet.has(alike, address) || HashSet.size(alike) === ofEachKind
            ? ([Option.none(), kinds] as const)
            : ([
                Option.some({ address, names, tag: route._tag, isSecret: letsIn(route.params) }),
                HashMap.set(kinds, kind, HashSet.add(alike, address)),
              ] as const);
        });
      },
    });
  /**
   * Whether a look at a page may find what no other one has. With several names behind the question mark, most pages only show
   * together what they show with each of them. Of what somebody else sees as well, only that is new which is drawn around
   * what is missing here, or is here alone.
   */
  const isWorthIt = Effect.fnUntraced(function* (
    { address, names, tag }: { readonly address: string; readonly names: ReadonlyArray<string>; readonly tag: string },
    drawn: ReadonlyArray<string>,
  ) {
    const others = beside === undefined ? [] : (yield* read(beside, paper, address)).drawn;
    const own = Array.map(Array.difference(drawn, others), (one) => `${tag}: ${one}`);
    const isPlain = beside === undefined && names.length < 2;
    return yield* Ref.modify(known, (all) => {
      const isWorth = isPlain || Array.some(own, (one) => !HashSet.has(all, one));
      return [isWorth, isWorth ? HashSet.union(all, HashSet.fromIterable(own)) : all] as const;
    });
  });
  type Visit = Option.Option.Value<Effect.Success<ReturnType<typeof isNew>>>;
  const visit = ({ address, isSecret, names, tag }: Visit, before: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const { isWorth, said } = yield* Semaphore.withPermit(
        readers,
        Effect.gen(function* () {
          const answer = yield* read(context, paper, address);
          return {
            said: answer,
            isWorth: isWanted(tag) && (yield* isWorthIt({ address, names, tag }, answer.drawn)),
          };
        }),
      );
      const found = isWorth
        ? yield* Pool.use(windows, (open) => lookIn(open, address))
        : { ...said, reloads: Array.empty<string>() };
      const here = Array.map((problem: string) => `${address}: ${problem}`);
      // On the side of staff the server answers for such an address as for any page.
      const dead = tag === "NotFound" ? [`does not exist, and ${before} leads there`] : [];
      yield* Ref.update(problems, Array.appendAll(here([...dead, ...found.problems])));
      // What is asked with a secret is never sent along, so a page has to ask for it again.
      if (!isSecret) yield* Ref.update(reloads, Array.appendAll(here(found.reloads)));
      if (isWanted(tag) && found.offers) {
        yield* Ref.update(offering, HashMap.set(tag, `${tag}: ${address}, from ${before}`));
      }
      yield* visitAll(found.links, address);
    });
  const visitAll = (addresses: ReadonlyArray<string>, before: string) =>
    Effect.flatMap(Effect.map(Effect.forEach(addresses, isNew), Array.getSomes), (unseen) =>
      Effect.forEach(unseen, (one) => visit(one, before), { concurrency: "unbounded", discard: true }),
    );
  yield* visitAll(from, "the beginning");
  const tags = HashSet.fromIterable(
    Array.map(Array.fromIterable(HashMap.keys(yield* Ref.get(seen))), (kind) =>
      Array.headNonEmpty(String.split(kind, "?")),
    ),
  );
  return {
    problems: yield* Ref.get(problems),
    /** What goes and comes back once the script runs, in a browser that watches for it. Not every page is free of that yet. */
    reloads: yield* Ref.get(reloads),
    /** The pages on which something can be changed, each with where that was, and which page led there. */
    offering: yield* Ref.get(offering),
    unseen: Array.filter(Record.keys(side.routes), (tag) => isWanted(tag) && !HashSet.has(tags, tag)),
  };
}, Effect.scoped);

/** Staff at work, for all who need nothing but to be signed in, as nobody may sign in as often as there are tests. */
export class Office extends Context.Service<Office, BrowserContext>()("wsctl/test/Office") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "staff", staffEmail);
      return context;
    }),
  );
}

const Affiliate = Schema.Struct({ code: Schema.String });

/** The affiliate whom the sample has. */
export const affiliateOf = Effect.fn("affiliateOf")(function* (browser: Browser, url: string) {
  const context = yield* visitor(browser, { baseURL: url, locale: "en" });
  yield* signIn(context, url, "customer", lena);
  const response = yield* answerTo(context, at("/api/affiliate"));
  return yield* Schema.decodeUnknownEffect(Affiliate)(yield* asked(() => response.json()));
});

const Found = Schema.Struct({ entries: Schema.Array(Schema.Struct({ id: Schema.String })) });
const Paid = Schema.Struct({ payments: Schema.Array(Schema.Struct({ id: Schema.String })) });

/** Somebody who has just made an account and has nothing in it yet. Answers the address to sign in with. */
export const newcomer = Effect.fnUntraced(function* (name: string) {
  const { signUp } = yield* Installation;
  const email = `${String.toLowerCase(name)}@example.com`;
  yield* signUp({
    name,
    reading: "",
    company: "",
    email,
    phone: null,
    taxId: "",
    language: "en",
    currency: "EUR",
    timeZone: null,
    marketing: "none",
    answers: {},
    address: {
      country: "DE",
      area: "",
      locality: "Berlin",
      district: "",
      postcode: "10115",
      sortingCode: "",
      lines: ["Invalidenstraße 1"],
    },
  });
  return email;
});

/** The first that staff find in a list. */
export const firstOf = Effect.fn("firstOf")(function* (staff: BrowserContext, list: string) {
  const found = yield* answerTo(staff, at(`/api/staff/${list}`));
  const { entries } = yield* Schema.decodeUnknownEffect(Found)(yield* asked(() => found.json()));
  return yield* Effect.fromOption(Array.head(entries));
});

/** Where the link of a mail with news leads that went to an address. Nobody can read one here, so it is made as wsctl makes it. */
export const newsOf = Effect.fn("newsOf")(function* (address: string) {
  const { id } = yield* firstOf(yield* Office, `customers?search=${address}`);
  const subscriber = { _tag: "Customer", id: CustomerId.make(id), email: Email.make(address) } as const;
  const vault = yield* Layer.build(Layer.provide(Vault.layer, NodeCrypto.layer));
  return at(`/unsubscribe/${yield* Effect.provideContext(tokenOf(subscriber), vault)}`);
});

/** The quote of the sample that is for somebody without an account, as the link of its mail leads to it. */
export const quoteOf = Effect.fn("quoteOf")(function* () {
  const { id } = yield* firstOf(yield* Office, `quotes?search=${samir}`);
  const vault = yield* Layer.build(Layer.provide(Vault.layer, NodeCrypto.layer));
  const token = yield* Effect.provideContext(tokenFor(QuoteId.make(id), { email: Email.make(samir) }), vault);
  return at(`/quotes/${id}/${Redacted.value(token)}`);
});

const Servers = Schema.toCodecJson(Schema.Array(Schema.Struct({ id: ServerId, module: Schema.String })));

/**
 * The page of the server that the sample customer has ordered. No panel of machines answers here, so staff say that it is
 * at theirs already.
 */
export const serverOf = Effect.fn("serverOf")(function* () {
  const staff = yield* Office;
  const { id } = yield* firstOf(staff, "services?search=vps1.toechter.example");
  const address = at(`/api/staff/services/${id}`);
  const found = yield* answerTo(staff, address);
  const service = yield* Schema.decodeUnknownEffect(Schema.toCodecJson(StaffServiceView))(
    yield* asked(() => found.json()),
  );
  const listed = yield* answerTo(staff, at("/api/staff/servers"));
  const servers = yield* Schema.decodeUnknownEffect(Servers)(yield* asked(() => listed.json()));
  const { id: serverId } = yield* Effect.fromOption(Array.findFirst(servers, ({ module }) => module === "proxmox"));
  const data = yield* Schema.encodeEffect(Schema.toCodecJson(ServiceEdit))({
    ...service,
    serverId,
    username: "root",
    firstAmount: service.first.amount,
    status: "active",
  });
  const made = yield* asked(() => staff.request.put(address, { headers: { "sec-fetch-site": "same-origin" }, data }));
  assert.strictEqual(made.status(), 204, yield* asked(() => made.text()));
  return at(`/services/${id}`);
});

/** An invoice that the customer has not paid. */
export const firstUnpaid = Effect.fnUntraced(function* (customer: BrowserContext) {
  const found = yield* answerTo(customer, at("/api/invoices?status=unpaid"));
  const { entries } = yield* Schema.decodeUnknownEffect(Found)(yield* asked(() => found.json()));
  return yield* Effect.fromOption(Array.head(entries));
});

/** The page of a payment, to which only something that is paid leads. */
export const paymentOf = Effect.fn("paymentOf")(function* (customer: BrowserContext) {
  const ask = (call: string) => Effect.flatMap(answerTo(customer, at(call)), (found) => asked(() => found.json()));
  const { entries } = yield* Schema.decodeUnknownEffect(Found)(yield* ask("/api/invoices?status=paid"));
  const { id } = yield* Effect.fromOption(Array.head(entries));
  const { payments } = yield* Schema.decodeUnknownEffect(Paid)(yield* ask(`/api/invoices/${id}`));
  return at(`/payments/${(yield* Effect.fromOption(Array.head(payments))).id}`);
});

/** The page that says where the money for an unpaid invoice goes. The form to pay leads there, and no link. */
export const transferOf = Effect.fn("transferOf")(function* (customer: BrowserContext) {
  const { id } = yield* firstUnpaid(customer);
  return at(`/transfers/${id}/banktransfer`);
});

const Entry = Schema.Struct({ url: Schema.String });

/** A link with which somebody else pays an invoice of the sample customer. Nothing leads there but what they are sent. */
export const sharedOf = Effect.fn("sharedOf")(function* (browser: Browser, url: string) {
  const context = yield* visitor(browser, { baseURL: url, locale: "en" });
  yield* signIn(context, url, "customer", lena);
  const { id } = yield* firstUnpaid(context);
  const made = yield* asked(() =>
    context.request.post(at("/api/shared-payments"), {
      headers: { "sec-fetch-site": "same-origin" },
      data: { invoices: [id], recipient: null, note: "Thank you!", days: 14, language: "en", isEnclosed: false },
    }),
  );
  return new URL((yield* Schema.decodeUnknownEffect(Entry)(yield* asked(() => made.json()))).url).pathname;
});

/** A link with which a program of the operator lets the sample customer in. It works once. */
export const entryOf = Effect.fn("entryOf")(function* () {
  const staff = yield* Office;
  const headers = { "sec-fetch-site": "same-origin" };
  // The operator has to let programs make them first.
  yield* asked(() => staff.request.put(at("/api/staff/settings/safeguards"), { headers, data: { entryLinks: true } }));
  const customer = yield* firstOf(staff, `customers?search=${lena}`);
  const made = yield* asked(() =>
    staff.request.post(at(`/api/staff/customers/${customer.id}/entry-links`), {
      headers,
      data: { to: "/invoices" },
    }),
  );
  const { pathname, search } = new URL((yield* Schema.decodeUnknownEffect(Entry)(yield* asked(() => made.json()))).url);
  return `${pathname}${search}`;
});

const Added = Schema.Struct({ clientId: Schema.String });

/** Where an address leads whoever an application sends there. */
const ledFrom = Effect.fnUntraced(function* (customer: BrowserContext, url: string, address: string) {
  const sent = yield* answerTo(customer, at(address), { maxRedirects: 0 });
  const { pathname, search } = new URL(sent.headers()["location"] ?? "", url);
  return `${pathname}${search}`;
});

/** The page on which a customer allows an application, which staff add first, to learn who they are. */
export const consentOf = Effect.fn("consentOf")(function* (
  customer: BrowserContext,
  url: string,
  { address, name, prompt }: { readonly name: string; readonly address: string; readonly prompt?: "login" },
) {
  const staff = yield* Office;
  const back = `${address}/back`;
  const added = yield* asked(() =>
    staff.request.post(at("/api/staff/applications"), {
      headers: { "sec-fetch-site": "same-origin" },
      data: {
        name,
        address,
        returnAddresses: [back],
        signOutAddresses: [],
        noticeAddress: null,
        keepsSecret: true,
        groups: [],
      },
    }),
  );
  const { clientId } = yield* Schema.decodeUnknownEffect(Added)(yield* asked(() => added.json()));
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: back,
    response_type: "code",
    scope: "openid",
    ...(prompt === undefined ? {} : { prompt }),
  });
  return yield* ledFrom(customer, url, `/oauth/authorize?${query}`);
});

/** The page on which a customer signs out because an application asks for it. */
export const partingOf = (customer: BrowserContext, url: string) => ledFrom(customer, url, "/oauth/logout");

/** The box for the terms of service, which whoever orders ticks. */
const terms = (page: Pick<Page, "locator">) => page.locator('[name$="isAgreed"]');

/** Accepts the terms of service, without which nobody orders anything. */
export const agree = (page: Pick<Page, "locator">) => asked(() => terms(page).check());

/** Fills in the form of a page and sends it, which leads to another page. Whoever orders with it accepts the terms. */
export const send = Effect.fn("send")(function* (
  page: Page,
  values: Readonly<Record<string, string>>,
  next: string | RegExp,
) {
  yield* Effect.forEach(Record.toEntries(values), ([name, value]) =>
    asked(() => page.locator(`main form [name="${name}"]`).fill(value)),
  );
  const button = page.locator("main form button[type=submit]");
  // Whether there are terms is known once the form is there.
  yield* asked(() => button.waitFor());
  if ((yield* asked(() => terms(page).count())) > 0) yield* agree(page);
  yield* asked(() => button.click());
  yield* asked(() => page.waitForURL(next));
});

export const follow = Effect.fn("follow")(function* (page: Page, address: string) {
  yield* asked(() => page.locator(`main a[href="${address}"]`).first().click());
  yield* asked(() => page.waitForURL(`**${address}`));
});

export const boxOf = (part: Locator) =>
  Effect.flatMap(
    asked(() => part.boundingBox()),
    (box) => Effect.fromNullishOr(box),
  );

/** Puts a product with a domain into the cart, without which nothing leads to the checkout. */
export const fillCart = Effect.fn("fillCart")(function* (page: Page) {
  yield* follow(page, at("/store/web-hosting"));
  yield* follow(page, at("/store/web-hosting/starter"));
  yield* asked(() => page.locator("label", { has: page.locator('[name="domain.source"][value="own"]') }).click());
  yield* asked(() => page.locator('main form [name="domain.name"]').fill("flow.example"));
  // The other button leads to the checkout at once.
  yield* asked(() => page.locator("main .order-ways button[type=button]").click());
  yield* asked(() => page.locator(`dialog[open] a[href="${at("/checkout")}"]`).waitFor());
});

/** Goes on from the cart that is open in front of a page. */
export const checkOut = Effect.fn("checkOut")(function* (page: Page) {
  yield* asked(() => page.locator(`dialog[open] a[href="${at("/checkout")}"]`).click());
  yield* asked(() => page.waitForURL(`**${at("/checkout")}`));
});

/** An installation with the sample in it, and staff who are signed in. */
export const services = Office.layer.pipe(
  Layer.provideMerge(Installation.layer),
  Layer.provideMerge(Layer.merge(NodeHttpClient.layerNodeHttp, NodeCrypto.layer)),
);

/** Nothing stands in anybody's way and nothing is cut off, on a phone and on a large screen. */
export const looks = Effect.fnUntraced(function* (page: Page, problems: ReadonlyArray<string>) {
  for (const viewport of [narrow, wide]) {
    yield* asked(() => page.setViewportSize(viewport));
    assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], [], page.url());
  }
});
