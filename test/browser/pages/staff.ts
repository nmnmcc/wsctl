/** The pages for staff, in parts of which each has an installation of its own, so that they can be looked at beside each other. */
import { assert } from "@effect/vitest";
import { Array, Effect, HashMap, pipe, Record, Redacted, Schema, String } from "effect";
import type { BrowserContext } from "playwright-core";

import { given, open, password, signIn as enter } from "#demo/Browser";
import { lena, staffEmail } from "#demo/Sample";
import { PasswordReset } from "#domain/Credentials";
import { looks, OwnPermission } from "#domain/Permission";
import { Invitations, RoleInput } from "#domain/Staff";
import { needs, StaffRoute } from "#staff/routes";

import { failedSetup } from "../failing.ts";
import { Installation } from "../installation.ts";
import { asked, browsers, signIn, visitor } from "../person.ts";
import { answerTo, at, firstOf, Office, walk } from "../walk.ts";

/**
 * What somebody needs to see a page says what the page is about. Every walk also reads the pages of all others, as they lead to
 * its own, but looks at none of them.
 */
const parts = {
  customers: ["customers"],
  sales: ["services", "orders"],
  money: ["billing"],
  catalog: ["catalog", "reports"],
  desk: ["support", "projects"],
  work: ["any", "self", "content", "logs"],
  setup: ["settings", "admins", "all"],
} as const;

/** The pages of a part, by their names. */
const pagesOf = (part: keyof typeof parts): ReadonlyArray<string> =>
  Record.keys(
    Record.filter(needs, (needed) => {
      const [first = ""] = Array.ensure<string>(needed);
      return Array.contains<string>(parts[part], Array.headNonEmpty(String.split(first, ".")));
    }),
  );

/**
 * Only mails and what the server writes lead to the first two. `Updating.test.ts` goes on from there. The sample has no plugin
 * that brings a page, and `PluginPages.test.ts` has one.
 */
const unlinked = ["ChoosePassword", "Installation", "LettingIn", "NotFound", "PluginPage", "PluginPages"];

const Products = Schema.Array(
  Schema.Struct({ id: Schema.String, place: Schema.NullOr(Schema.Struct({ slug: Schema.String })) }),
);

/** The product whose setup was tried when the installation was made. Only from there a link leads to a trial. */
const triedProduct = Effect.fnUntraced(function* (staff: BrowserContext) {
  const found = yield* answerTo(staff, at("/api/staff/products"));
  const products = yield* Schema.decodeUnknownEffect(Products)(yield* asked(() => found.json()));
  return yield* Effect.fromOption(Array.findFirst(products, ({ place }) => place?.slug === "starter"));
});

const TaxReturns = Schema.Struct({
  returns: Schema.Array(
    Schema.Struct({ id: Schema.String, periods: Schema.Array(Schema.Struct({ from: Schema.String })) }),
  ),
});

/** Where only pages lead on which somebody has chosen something, while a walk goes past those of other parts. */
const chosen = Effect.fnUntraced(function* (staff: BrowserContext) {
  const found = yield* answerTo(staff, at("/api/staff/tax-returns"));
  const { returns } = yield* Schema.decodeUnknownEffect(TaxReturns)(yield* asked(() => found.json()));
  const { id, periods } = yield* Effect.fromOption(Array.head(returns));
  const { from } = yield* Effect.fromOption(Array.head(periods));
  return [
    // A day of the calendar.
    at(`/admin/tax-returns?open=${id}&from=${from}`),
    // A plugin whose calls have failed.
    at("/admin/records?kind=Call&only=failed&module=cpanel"),
  ];
});

/** What an administrator finds wrong with the pages of a part, and that a link leads to each of them. */
export const everything = Effect.fn("everything")(function* (part: keyof typeof parts) {
  const { url } = yield* Installation;
  const browser = yield* browsers;
  const wanted = pagesOf(part);
  const isWanted = (tag: string) => Array.contains(wanted, tag);
  const strangers = yield* walk(
    yield* visitor(browser, { baseURL: url, locale: "en" }),
    StaffRoute,
    [
      at("/admin/login"),
      at("/admin/login/with/aoi-staff?error=server_error"),
      at("/admin/login/step/duo"),
      at("/admin/password/token"),
      at("/admin/installation/token"),
    ],
    { isWanted },
  );
  const context = yield* visitor(browser, { baseURL: url, locale: "en" });
  yield* signIn(context, url, "staff", staffEmail);
  // What can be done with a service depends on whether it runs.
  const { id } = yield* firstOf(context, "services?status=active");
  const product = yield* triedProduct(context);
  yield* failedSetup(context, { customer: lena, domain: "taken.example" });
  const staff = yield* walk(
    context,
    StaffRoute,
    [
      at(`/admin/services/${id}`),
      at(`/admin/products/${product.id}/delivery`),
      at("/admin"),
      at("/admin/search?q=lena"),
      // To these only a list leads, once something is chosen in it.
      at("/admin/extensions/prices?extensions=.com&extensions=.org"),
      at("/admin/extensions?several=.com&several=.org"),
      at("/admin/extensions?edit=new"),
      ...(yield* chosen(context)),
    ],
    { isWanted },
  );
  assert.deepStrictEqual([...strangers.problems, ...staff.problems], []);
  assert.deepStrictEqual([...strangers.reloads, ...staff.reloads], []);
  assert.deepStrictEqual(Array.difference(Array.intersection(strangers.unseen, staff.unseen), unlinked), []);
});

/**
 * These are about whoever looks, and the planning of their own work, which every colleague does, and takes back as well. Whoever sees a list may
 * keep views of it, whoever sees a record may watch it, and whoever sees what payment providers hold also has them asked
 * anew, which changes nothing there. Whoever sees a role that may do no more than they do may look at the pages as it does.
 */
const own = [
  "Announcements",
  "Articles",
  "Balances",
  "Billables",
  "Calendar",
  "Changes",
  "Corrections",
  "Customer",
  "CustomerBilling",
  "CustomerFiles",
  "CustomerHistory",
  "CustomerMails",
  "CustomerNotes",
  "CustomerProducts",
  "CustomerProfile",
  "Customers",
  "Disputes",
  "Domain",
  "DomainPart",
  "Domains",
  "Done",
  "Invoice",
  "Invoices",
  "Mailings",
  "NetworkIssues",
  "NewKey",
  "Note",
  "Notes",
  "Order",
  "Orders",
  "PriceChanges",
  "Products",
  "Profile",
  "Projects",
  "Promotions",
  "Queue",
  "Quote",
  "Quotes",
  "Role",
  "Security",
  "Service",
  "Services",
  "Tasks",
  "Tickets",
  "Todo",
  "Todos",
  "Transactions",
  "Users",
];

/** A colleague who may see everything, and change nothing. */
export const auditor = Effect.fn("auditor")(function* () {
  const { recover, url } = yield* Installation;
  const office = yield* open(url);
  yield* enter(office, "staff", staffEmail);
  const { admins } = office.staff;
  const roleId = yield* admins.addRole({
    payload: yield* given(RoleInput, {
      name: "Auditors",
      permissions: Array.filter(OwnPermission.literals, looks),
      leavesOut: [],
    }),
  });
  const email = "nia@example.com";
  yield* admins.invite({
    payload: yield* given(Invitations, { emails: [email], language: "en", roleId, departments: [], days: 7 }),
  });
  const token = pipe(yield* recover(email), String.trim, String.split("/"), Array.lastNonEmpty);
  yield* office.shared.entrance.resetPassword({
    payload: yield* given(PasswordReset, {
      token: Redacted.make(token),
      key: { password: Redacted.make(password) },
      endsOthers: true,
      language: "en",
    }),
  });
  const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
  yield* signIn(context, url, "staff", email);
  return context;
});

/** What somebody finds wrong with the pages of a part who may change nothing, and that nothing else is offered to them. */
export const nothingToChange = Effect.fn("nothingToChange")(function* (part: keyof typeof parts) {
  const wanted = pagesOf(part);
  const context = yield* auditor();
  const { offering, problems } = yield* walk(context, StaffRoute, [at("/admin"), ...(yield* chosen(context))], {
    isWanted: (tag) => Array.contains(wanted, tag),
    // The other test has looked at what they see.
    beside: yield* Office,
  });
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(Array.fromIterable(HashMap.values(HashMap.removeMany(offering, own))), []);
  assert.deepStrictEqual(
    Array.filter(Array.intersection(own, wanted), (tag) => !HashMap.has(offering, tag)),
    [],
  );
});
