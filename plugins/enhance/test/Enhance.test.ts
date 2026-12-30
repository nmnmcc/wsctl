import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Option, Predicate, Schema, Stream, String } from "effect";

import { enhance } from "../src/Enhance.ts";

const { account, addressUnproven, givePassword, play, server, unproven } = Panels;

const main = "8b7f2a51-6c3e-4f0a-9d2b-1e4c5a6b7c8d";
const customer = "3d1c9e72-0b4a-4c8e-a5f1-6e2d7b9a0c13";
const login = "c5a0e4d9-2f7b-4b61-8e3c-9a1d0f6b2e47";
const member = "f2b8d6a3-7e1c-4d59-b0a4-3c6e9f1d8b25";
const website = "a9e3c1f7-5d2b-4e80-9c6a-1b7f4d0e2a68";

const enhanced = { ...server, username: main };

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const written = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

/** What the API answers: JSON, or nothing for a status that has no content. */
const json = (body: unknown, status = 200): Reply => ({
  status,
  headers: { "Content-Type": "application/json" },
  body: written(body),
});

const none = (status: number): Reply => ({ status, body: null });

const listing = (items: ReadonlyArray<unknown>, total = items.length) => json({ items, total });

const plans = listing([
  { id: 3, name: "Basic", orgId: main, resources: [], allowances: [], selections: [], subscriptionsCount: 4 },
  { id: 5, name: "Gold", orgId: main, resources: [], allowances: [], selections: [], subscriptionsCount: 1 },
]);

/** An organization as the API shows one. */
const org = (values: object = {}) => ({
  id: customer,
  parentId: main,
  name: "Jo",
  status: "active",
  owner: "Jo",
  ownerEmail: "jo@example.org",
  ownerId: member,
  ownerLoginId: login,
  subscriptionsCount: 1,
  websitesCount: 1,
  createdAt: "2025-04-02T10:15:02Z",
  locale: "en",
  ...values,
});

const subscription = (values: object = {}) => ({
  id: 42,
  planId: 3,
  planName: "Basic",
  subscriberId: customer,
  vendorId: main,
  status: "active",
  resources: [{ name: "websites", total: 1, usage: 1 }],
  allowances: [],
  selections: [],
  planType: "shared",
  allowedPhpVersions: ["php83"],
  defaultPhpVersion: "php83",
  redisAllowed: false,
  friendlyName: account.id,
  persistentAppsAllowed: false,
  allowGithub: false,
  ...values,
});

const site = (domain: string, values: object = {}) => ({
  id: website,
  domain: { id: website, domain, documentRoot: "public_html", kind: "primary", cloudflareStatus: "Disconnected" },
  aliases: [],
  subdomains: [],
  subscriptionId: 42,
  planId: 3,
  plan: "Basic",
  status: "active",
  colorCode: "#2e7d32",
  size: 1048576,
  orgId: customer,
  kind: "normal",
  serverIps: [
    { ip: "192.0.2.21", isPrimary: false },
    { ip: "192.0.2.20", isPrimary: true },
  ],
  ...values,
});

type Answer = Reply | ((request: Received) => Reply);

/** An Enhance that answers each request by its method and path, and the requests that it was given. */
const playing = Effect.fnUntraced(function* (answers: Readonly<Record<string, Answer>>) {
  const { driver, received } = yield* play(enhance, (request) => {
    const answer = answers[`${request.method} ${request.url.pathname}`] ?? none(404);
    return Predicate.isFunction(answer) ? answer(request) : answer;
  });
  return {
    driver,
    received,
    requests: Effect.map(
      received,
      Array.map(({ body, method, url }) =>
        Array.filter([`${method} ${url.pathname}${url.search}`, body], (part) => part !== ""),
      ),
    ),
  };
});

const open = (answers: Readonly<Record<string, Answer>>) =>
  Effect.gen(function* () {
    const { driver, requests } = yield* playing(answers);
    return { requests, panel: yield* driver.open(enhanced, { plan: "Basic" }) };
  });

const placed = { ...account, data: { orgId: customer, subscriptionId: "42" } };

const page = "offset=0&limit=100";

/** The organization of the customer who had a service before, and a website where changes are tried out. */
const before = "2f6c1d7a-93be-4b0e-8f25-6a0d4e9b7c18";
const staging = "c4e8a5b1-7d20-4f3a-9b66-1e5f0d2a8c97";
const handOver = ({ handOver: give }: Panel.Panel, given: Panel.Account) =>
  give === undefined ? Effect.die("It gives nothing away.") : give(given);

const backupsOf = ({ backups }: Panel.Panel) =>
  backups === undefined ? Effect.die("There are no backups.") : Effect.succeed(backups);

/** How it brings back what is in them. */
const restoringOf = (panel: Panel.Panel) =>
  Effect.flatMap(backupsOf(panel), ({ restoring }) =>
    restoring === undefined ? Effect.die("Nothing can be brought back.") : Effect.succeed(restoring),
  );

/** The website of the subscription, beside that of another one, and where its backups are. */
const sites = {
  [`GET /api/orgs/${customer}/websites`]: listing([
    site("other.example", { id: "0d6b9f24-8a1e-4c37-b5f2-7e3a9c1d4b60", subscriptionId: 41 }),
    site("example.com"),
  ]),
};
const shelf = `/api/orgs/${customer}/websites/${website}/backups`;
const status = `/api/orgs/${customer}/websites/${website}/status/backup`;
/** What goes on there now. */
const going = (action: string) => json({ id: 1, websiteId: website, startedAt: "2025-01-15T12:00:00Z", action });
const make = (answers: Readonly<Record<string, Answer>>) =>
  Effect.gen(function* () {
    const { panel, requests } = yield* open({ ...sites, ...answers });
    const backups = yield* backupsOf(panel);
    return { made: backups.make?.(placed) ?? Effect.die("No backup can be made."), requests };
  });
const one = { id: 7, startedAt: "2025-01-14T02:00:00Z", finishedAt: "2025-01-14T02:03:00Z", size: 314572800 };

layer(database())("Enhance", (it) => {
  it.effect("asks the API of the control panel with the token of the main organization", () =>
    Effect.gen(function* () {
      const { driver, received } = yield* playing({ [`GET /api/orgs/${main}`]: json(org({ id: main })) });
      yield* driver.test(enhanced);
      yield* driver.test({ ...enhanced, port: 8443, verified: false });
      const [usual, other] = yield* received;
      assert.strictEqual(usual?.url.href, `https://panel.example.net/api/orgs/${main}`);
      assert.strictEqual(usual?.headers["authorization"], "Bearer TOKEN123");
      assert.isTrue(usual?.isVerified);
      assert.strictEqual(other?.url.host, "panel.example.net:8443");
      assert.isFalse(other?.isVerified);
    }),
  );

  it.effect("says what a status means, and when it may work later", () =>
    Effect.gen(function* () {
      const test = Effect.fnUntraced(function* (answer: Reply) {
        const { driver } = yield* playing({ [`GET /api/orgs/${main}`]: answer });
        return yield* failureOf(driver.test(enhanced));
      });
      assert.deepStrictEqual(yield* test(none(401)), {
        reason: "Refused",
        detail: "Enhance answered with status 401: Invalid session.",
      });
      assert.deepStrictEqual(yield* test(none(404)), {
        reason: "Refused",
        detail: "Enhance answered with status 404: Not found.",
      });
      assert.deepStrictEqual(yield* test(none(503)), {
        reason: "Unreachable",
        detail: "Enhance answered with status 503.",
      });
      assert.deepStrictEqual(yield* test({ headers: { "content-type": "text/html" }, body: "<html></html>" }), {
        reason: "Unreachable",
        detail:
          "Expected JSON from an API and got text/html with status 200. Check the host name and the port, and what answers there.",
      });
    }),
  );

  it.effect("makes an organization for a new customer, owned by a login, with a subscription and a website", () =>
    Effect.gen(function* () {
      const { panel, requests } = yield* open({
        [`GET /api/orgs/${main}/plans`]: plans,
        [`GET /api/orgs/${main}/customers`]: listing([org({ ownerEmail: "bo@example.org" })]),
        [`POST /api/orgs/${main}/customers`]: json({ id: customer }, 201),
        "POST /api/logins": json({ id: login }, 201),
        [`POST /api/orgs/${customer}/members`]: json({ id: member }, 201),
        [`PUT /api/orgs/${customer}/owner`]: none(200),
        [`PATCH /api/orgs/${customer}`]: none(204),
        [`GET /api/orgs/${customer}/subscriptions`]: listing([]),
        [`POST /api/orgs/${main}/customers/${customer}/subscriptions`]: json({ id: 42 }, 201),
        [`POST /api/orgs/${customer}/websites`]: json({ id: website }, 201),
      });
      const made = yield* panel.create({ ...account, owner: { ...account.owner, language: "zh-Hant" } });
      assert.deepStrictEqual(made, {
        username: "jo@example.org",
        data: { orgId: customer, subscriptionId: "42" },
        isUserKnown: false,
      });
      assert.deepStrictEqual(yield* requests, [
        [`GET /api/orgs/${main}/plans?${page}`],
        [`GET /api/orgs/${main}/customers?${page}`],
        [`POST /api/orgs/${main}/customers`, '{"name":"Jo"}'],
        [`POST /api/logins?orgId=${customer}`, '{"email":"jo@example.org","password":"s3cret&=x","name":"Jo"}'],
        [`POST /api/orgs/${customer}/members`, `{"loginId":"${login}","roles":["Owner"]}`],
        [`PUT /api/orgs/${customer}/owner`, `{"memberId":"${member}"}`],
        [`PATCH /api/orgs/${customer}`, '{"locale":"zh-TW"}'],
        [`GET /api/orgs/${customer}/subscriptions?${page}`],
        [`POST /api/orgs/${main}/customers/${customer}/subscriptions`, `{"planId":3,"friendlyName":"${account.id}"}`],
        [`POST /api/orgs/${customer}/websites`, '{"domain":"example.com","subscriptionId":42}'],
      ]);
    }),
  );

  it.effect("finds the organization of a customer, and what it made of a service if the answer got lost", () =>
    Effect.gen(function* () {
      const { panel, requests } = yield* open({
        [`GET /api/orgs/${main}/plans`]: plans,
        [`GET /api/orgs/${main}/customers`]: listing([org({ ownerEmail: "Jo@Example.org" })]),
        [`GET /api/orgs/${customer}/subscriptions`]: listing([
          subscription({ id: 41, friendlyName: "" }),
          subscription(),
        ]),
        [`POST /api/orgs/${customer}/websites`]: none(409),
        [`GET /api/orgs/${customer}/websites`]: listing([site("example.com")]),
      });
      const made = yield* panel.create({ ...account, options: { plan: "Gold" } });
      assert.deepStrictEqual(made.data, { orgId: customer, subscriptionId: "42" });
      assert.deepStrictEqual(
        Array.map(yield* requests, ([request]) => request),
        [
          `GET /api/orgs/${main}/plans?${page}`,
          `GET /api/orgs/${main}/customers?${page}`,
          `GET /api/orgs/${customer}/subscriptions?${page}`,
          `POST /api/orgs/${customer}/websites`,
          `GET /api/orgs/${customer}/websites?subscriptionId=42&${page}`,
        ],
      );
    }),
  );

  it.effect("knows the subscription that an earlier attempt has left, and makes no organization for that", () =>
    Effect.gen(function* () {
      const earlier = Effect.fnUntraced(function* (ownerEmail: string, friendlyName: string) {
        const { panel } = yield* open({
          [`GET /api/orgs/${main}/customers`]: listing([org({ ownerEmail })]),
          [`GET /api/orgs/${customer}/subscriptions`]: listing([subscription({ friendlyName })]),
        });
        return yield* panel.earlier(account);
      });
      const data = { orgId: customer, subscriptionId: "42" };
      const own = Option.some({ username: "jo@example.org", data, isUserKnown: true });
      assert.deepStrictEqual(yield* earlier("jo@example.org", account.id), own);
      assert.deepStrictEqual(yield* earlier("jo@example.org", ""), Option.none());
      assert.deepStrictEqual(yield* earlier("bo@example.org", account.id), Option.none());
    }),
  );

  it.effect("reads a list page by page", () =>
    Effect.gen(function* () {
      const { panel, requests } = yield* open({
        [`GET /api/orgs/${main}/plans`]: ({ url }) =>
          url.searchParams.get("offset") === "0"
            ? listing(
                Array.makeBy(100, (index) => ({ id: index + 10, name: `Plan ${index}` })),
                101,
              )
            : listing([{ id: 5, name: "Gold" }], 101),
      });
      yield* Effect.flip(panel.create({ ...account, options: { plan: "Silver" } }));
      assert.deepStrictEqual(yield* requests, [
        [`GET /api/orgs/${main}/plans?${page}`],
        [`GET /api/orgs/${main}/plans?offset=100&limit=100`],
      ]);
    }),
  );

  it.effect(
    "takes the login of a customer that exists already, and deletes an organization that it could not finish",
    () =>
      Effect.gen(function* () {
        const answers = {
          [`GET /api/orgs/${main}/plans`]: plans,
          [`GET /api/orgs/${main}/customers`]: listing([]),
          [`POST /api/orgs/${main}/customers`]: json({ id: customer }, 201),
          "POST /api/logins": none(409),
          [`GET /api/v2/orgs/${main}/customers/logins`]: listing([
            { id: "0b6e", email: "bo@example.org", name: "Bo" },
            { id: login, email: "jo@example.org", name: "Jo" },
          ]),
          [`POST /api/orgs/${customer}/members`]: json({ id: member }, 201),
          [`PUT /api/orgs/${customer}/owner`]: none(200),
          [`PATCH /api/orgs/${customer}`]: none(204),
          [`GET /api/orgs/${customer}/subscriptions`]: listing([]),
          [`POST /api/orgs/${main}/customers/${customer}/subscriptions`]: json({ id: 42 }, 201),
        };
        const known = yield* open(answers);
        yield* known.panel.create({ ...account, domain: null });
        const asked = yield* known.requests;
        assert.deepStrictEqual(asked[4], [`GET /api/v2/orgs/${main}/customers/logins?${page}`]);
        assert.deepStrictEqual(asked[5], [
          `POST /api/orgs/${customer}/members`,
          `{"loginId":"${login}","roles":["Owner"]}`,
        ]);

        const stranger = yield* open({
          ...answers,
          [`GET /api/v2/orgs/${main}/customers/logins`]: listing([]),
          [`DELETE /api/orgs/${customer}`]: none(204),
        });
        assert.deepStrictEqual(yield* failureOf(stranger.panel.create(account)), {
          reason: "Refused",
          detail: "Enhance has a login with this address, but not among the customers.",
        });
        assert.deepStrictEqual(
          Array.last(yield* stranger.requests),
          Option.some([`DELETE /api/orgs/${customer}?force=true`]),
        );
      }),
  );

  it.effect("gives nobody the organization or the login of an address that may be a stranger's", () =>
    Effect.gen(function* () {
      const answers = {
        [`GET /api/orgs/${main}/plans`]: plans,
        [`GET /api/orgs/${main}/customers`]: listing([org()]),
        "GET /api/orgs/2f7c/subscriptions": listing([subscription()]),
      };
      const { panel, requests } = yield* open(answers);
      assert.deepStrictEqual(yield* failureOf(panel.create(unproven(account))), addressUnproven);
      assert.strictEqual((yield* requests).length, 2);

      // Nor is anybody made with it, for whom the one who has the address would be taken later.
      const alone = yield* open({ ...answers, [`GET /api/orgs/${main}/customers`]: listing([]) });
      assert.deepStrictEqual(yield* failureOf(alone.panel.create(unproven(account))), addressUnproven);
      assert.strictEqual((yield* alone.requests).length, 2);

      const again = yield* open({
        ...answers,
        [`GET /api/orgs/${main}/customers`]: listing([org(), org({ id: "2f7c", ownerEmail: "old@example.org" })]),
      });
      const made = yield* again.panel.create(unproven({ ...account, domain: null }, ["2f7c"]));
      assert.deepStrictEqual(made.data, { orgId: "2f7c", subscriptionId: "42" });
    }),
  );

  it.effect("refuses a plan that the main organization does not have", () =>
    Effect.gen(function* () {
      const { panel } = yield* open({ [`GET /api/orgs/${main}/plans`]: plans });
      assert.deepStrictEqual(yield* failureOf(panel.create({ ...account, options: { plan: "Silver" } })), {
        reason: "Refused",
        detail: "Enhance has no plan named Silver.",
      });
    }),
  );

  it.effect("suspends, changes and deletes the subscription, which may be gone already", () =>
    Effect.gen(function* () {
      const path = `/api/orgs/${customer}/subscriptions/42`;
      const { panel, requests } = yield* open({
        [`GET /api/orgs/${main}/plans`]: plans,
        [`PATCH ${path}`]: none(204),
        [`DELETE ${path}`]: none(404),
      });
      yield* panel.suspend(placed, "Unpaid");
      yield* panel.unsuspend(placed);
      yield* panel.change({ ...placed, options: { plan: "Gold" } });
      yield* panel.terminate(placed);
      assert.deepStrictEqual(yield* requests, [
        [`PATCH ${path}`, '{"isSuspended":true}'],
        [`PATCH ${path}`, '{"isSuspended":false}'],
        [`GET /api/orgs/${main}/plans?${page}`],
        [`PATCH ${path}`, '{"planId":5}'],
        [`DELETE ${path}?force=true`],
      ]);
      assert.deepStrictEqual(yield* failureOf(panel.suspend(account, "Unpaid")), {
        reason: "Refused",
        detail: "The service does not know its subscription in Enhance.",
      });
    }),
  );

  it.effect("gives a subscription with its websites to another customer, and ends the one that is left empty", () =>
    Effect.gen(function* () {
      const old = { orgId: before, subscriptionId: "17" };
      const left = [
        site("example.com", { subscriptionId: 17 }),
        site("other.example", { id: login, subscriptionId: 16 }),
      ];
      const trial = site("try.example.com", { id: staging, subscriptionId: 17, kind: "staging" });
      /** What has gone by now. The next list of websites is without it. */
      const gone = new Set<string>();
      const goes = (id: string) => () => {
        gone.add(id);
        return none(204);
      };
      const { panel, requests } = yield* open({
        [`GET /api/orgs/${main}/customers`]: listing([org({ ownerEmail: "jo@example.org" })]),
        [`GET /api/orgs/${before}/subscriptions/17`]: json(subscription({ id: 17, planId: 5, suspendedBy: main })),
        [`GET /api/orgs/${customer}/subscriptions`]: listing([]),
        [`POST /api/orgs/${main}/customers/${customer}/subscriptions`]: json({ id: 42 }, 201),
        [`GET /api/orgs/${before}/websites`]: ({ url }) =>
          listing(Array.filter(url.searchParams.get("kind") === "staging" ? [trial] : left, ({ id }) => !gone.has(id))),
        [`PATCH /api/orgs/${before}/websites/${website}`]: goes(website),
        [`PATCH /api/orgs/${before}/websites/${staging}`]: goes(staging),
        [`PATCH /api/orgs/${customer}/subscriptions/42`]: none(204),
        [`DELETE /api/orgs/${before}/subscriptions/17`]: none(204),
      });
      const given = yield* handOver(panel, { ...account, data: old });
      assert.deepStrictEqual(given, {
        username: "jo@example.org",
        data: { orgId: customer, subscriptionId: "42" },
        isUserKnown: true,
      });
      const target = `{"orgId":"${customer}","subscriptionId":42}`;
      assert.deepStrictEqual(
        Array.filter(yield* requests, ([request = ""]) => !String.startsWith("GET ")(request)),
        [
          [`POST /api/orgs/${main}/customers/${customer}/subscriptions`, `{"planId":5,"friendlyName":"${account.id}"}`],
          [`PATCH /api/orgs/${before}/websites/${website}`, target],
          [`PATCH /api/orgs/${before}/websites/${staging}`, target],
          // It was suspended before, and Enhance keeps what is deleted without force.
          [`PATCH /api/orgs/${customer}/subscriptions/42`, '{"isSuspended":true}'],
          [`DELETE /api/orgs/${before}/subscriptions/17`],
        ],
      );
    }),
  );

  it.effect("deletes no subscription in which a website is left", () =>
    Effect.gen(function* () {
      const { panel, requests } = yield* open({
        [`GET /api/orgs/${main}/customers`]: listing([org({ ownerEmail: "jo@example.org" })]),
        [`GET /api/orgs/${before}/subscriptions/17`]: json(subscription({ id: 17 })),
        [`GET /api/orgs/${customer}/subscriptions`]: listing([subscription()]),
        [`GET /api/orgs/${before}/websites`]: listing([site("example.com", { subscriptionId: 17 })]),
        [`PATCH /api/orgs/${before}/websites/${website}`]: none(204),
      });
      const failure = yield* failureOf(handOver(panel, { ...account, data: { orgId: before, subscriptionId: "17" } }));
      assert.include(failure.detail, "has left a website");
      assert.isFalse(Array.some(yield* requests, ([request = ""]) => String.startsWith("DELETE ")(request)));
    }),
  );

  it.effect("finds what it has given away if the answer got lost, and gives nothing that does not exist", () =>
    Effect.gen(function* () {
      const old = { ...account, data: { orgId: before, subscriptionId: "17" } };
      const customers = { [`GET /api/orgs/${main}/customers`]: listing([org({ ownerEmail: "jo@example.org" })]) };
      const ended = { [`GET /api/orgs/${before}/subscriptions/17`]: json(subscription({ id: 17, status: "deleted" })) };
      const done = yield* open({
        ...customers,
        ...ended,
        [`GET /api/orgs/${customer}/subscriptions`]: listing([subscription()]),
      });
      const given = yield* handOver(done.panel, old);
      assert.deepStrictEqual(given.data, { orgId: customer, subscriptionId: "42" });
      const never = yield* open({
        ...customers,
        ...ended,
        [`GET /api/orgs/${customer}/subscriptions`]: listing([]),
      });
      const failure = yield* failureOf(handOver(never.panel, old));
      assert.include(failure.detail, "does not exist any more");
      const theirs = yield* open(customers);
      const stays = yield* handOver(theirs.panel, placed);
      assert.deepStrictEqual(stays.data, placed.data);
      assert.lengthOf(yield* theirs.requests, 1);
    }),
  );

  it.effect("gives the owner a new password, and signs them in once", () =>
    Effect.gen(function* () {
      const link = "https://cp.example.net/otp/login?token=4f9a1c";
      const { panel, requests } = yield* open({
        [`GET /api/orgs/${customer}`]: json(org()),
        [`PUT /api/v2/logins/${login}/password`]: none(200),
        [`GET /api/orgs/${customer}/members/${member}/sso`]: json(link, 201),
      });
      yield* givePassword(panel, placed);
      const url = yield* panel.login?.(placed, null) ?? Effect.die("There is no login.");
      assert.strictEqual(url.href, link);
      assert.deepStrictEqual(yield* requests, [
        [`GET /api/orgs/${customer}`],
        [`PUT /api/v2/logins/${login}/password`, '{"newPassword":"s3cret&=x"}'],
        [`GET /api/orgs/${customer}`],
        [`GET /api/orgs/${customer}/members/${member}/sso`],
      ]);

      const ownerless = yield* open({ [`GET /api/orgs/${customer}`]: json(org({ ownerId: undefined })) });
      assert.deepStrictEqual(yield* failureOf(givePassword(ownerless.panel, placed)), {
        reason: "Refused",
        detail: "The organization of the service has no owner in Enhance.",
      });
    }),
  );

  it.effect("lists the subscriptions of all customers, with their resellers and websites", () =>
    Effect.gen(function* () {
      const reseller = "6e4a2c80-1d9f-4b37-a5c2-8f0b3e7d1a94";
      const { driver, requests } = yield* playing({
        [`GET /api/orgs/${main}/customers`]: listing([
          org(),
          org({ id: reseller, name: "Partner", owner: "Pat", ownerEmail: "pat@example.net" }),
          org({ id: "2f", parentId: reseller, name: "Bo", owner: undefined, ownerEmail: undefined }),
          org({ id: "gone", status: "deleted" }),
        ]),
        [`GET /api/orgs/${main}/websites`]: listing([site("example.com"), site("example.net", { subscriptionId: 7 })]),
        [`GET /api/orgs/${customer}/subscriptions`]: listing([
          subscription(),
          subscription({ id: 43, status: "deleted" }),
          subscription({ id: 44, planName: "Gold", suspendedBy: main }),
        ]),
        [`GET /api/orgs/${reseller}/subscriptions`]: listing([]),
        "GET /api/orgs/2f/subscriptions": listing([subscription({ id: 7, subscriberId: "2f" })]),
      });
      const listed = yield* driver.accounts?.(enhanced) ?? Effect.die("There is no list.");
      assert.deepStrictEqual(listed, [
        {
          id: "42",
          username: "jo@example.org",
          domain: Domain.HostName.make("example.com"),
          name: "Jo",
          company: "",
          email: Domain.Email.make("jo@example.org"),
          plan: "Basic",
          ip: "192.0.2.20",
          suspended: false,
          since: Domain.CalendarDate.make("2025-04-02"),
          reseller: null,
          data: { orgId: customer, subscriptionId: "42" },
        },
        {
          id: "44",
          username: "jo@example.org",
          domain: null,
          name: "Jo",
          company: "",
          email: Domain.Email.make("jo@example.org"),
          plan: "Gold",
          ip: "",
          suspended: true,
          since: Domain.CalendarDate.make("2025-04-02"),
          reseller: null,
          data: { orgId: customer, subscriptionId: "44" },
        },
        {
          id: "7",
          username: "",
          domain: Domain.HostName.make("example.net"),
          name: "Bo",
          company: "",
          email: null,
          plan: "Basic",
          ip: "192.0.2.20",
          suspended: false,
          since: Domain.CalendarDate.make("2025-04-02"),
          reseller: "Partner",
          data: { orgId: "2f", subscriptionId: "7" },
        },
      ]);
      const asked = Array.map(yield* requests, ([request]) => request);
      assert.deepStrictEqual(Array.take(asked, 2), [
        `GET /api/orgs/${main}/customers?recursive=true&${page}`,
        `GET /api/orgs/${main}/websites?recursion=infinite&kind=normal&showDeleted=false&${page}`,
      ]);
    }),
  );

  it.effect("tells its plans, where a resource without a total has no limit", () =>
    Effect.gen(function* () {
      const { driver } = yield* playing({
        [`GET /api/orgs/${main}/plans`]: listing([
          {
            id: 3,
            name: "Basic",
            planType: "shared",
            resources: [
              { name: "diskspace", total: 10_737_418_240 },
              { name: "transfer" },
              { name: "websites", total: 1 },
              { name: "mailboxes", total: 5 },
            ],
            allowances: [],
            selections: [],
          },
        ]),
      });
      const packages = yield* driver.packages?.(enhanced) ?? Effect.die("There are no packages.");
      assert.deepStrictEqual(packages, [
        { name: "Basic", limits: { disk: 10240, traffic: null, websites: 1, mailboxes: 5, databases: undefined } },
      ]);
    }),
  );

  it.effect("tells the backups of the website of a subscription, without those that came to nothing", () =>
    Effect.gen(function* () {
      const { panel, requests } = yield* open({
        ...sites,
        [`GET ${shelf}`]: json({
          items: [
            {
              ...one,
              homeDirStatus: "successful",
              mysqlDbsStatus: "successful",
              emailsStatus: "failed",
              filesSize: 262_144_000,
              mysqlDbsSize: 52_428_800,
            },
            { ...one, id: 8, homeDirStatus: "failed" },
            { ...one, id: 9, finishedAt: undefined, homeDirStatus: "started" },
          ],
        }),
      });
      assert.deepStrictEqual<unknown>(yield* (yield* backupsOf(panel)).all(placed), {
        backups: [
          {
            id: "7",
            madeAt: DateTime.makeUnsafe("2025-01-14T02:00:00Z"),
            parts: ["files", "databases"],
            megabytes: 300,
            partMegabytes: { files: 250, databases: 50 },
          },
        ],
        most: null,
      });
      assert.deepStrictEqual(yield* requests, [[`GET /api/orgs/${customer}/websites?${page}`], [`GET ${shelf}`]]);
      const empty = yield* open({ [`GET /api/orgs/${customer}/websites`]: listing([]) });
      const failure = yield* failureOf((yield* backupsOf(empty.panel)).all(placed));
      assert.strictEqual(failure.reason, "Refused");
    }),
  );

  it.effect("keeps the SSH keys of the website", () =>
    Effect.gen(function* () {
      const at = `/api/orgs/${customer}/websites/${website}/ssh/keys`;
      const { panel, requests } = yield* open({
        ...sites,
        [`GET ${at}`]: json({
          items: [{ id: "k1", createdAt: "2026-12-20T09:00:00Z", value: "ssh-ed25519 AAAA", name: "laptop" }],
        }),
        [`POST ${at}`]: json({ id: "k2" }, 201),
        [`DELETE ${at}/k1`]: none(204),
      });
      const { keys } = panel;
      assert(keys !== undefined);
      assert.deepStrictEqual(yield* keys.all(placed), [
        {
          id: "k1",
          name: "laptop",
          addedAt: DateTime.makeUnsafe("2026-12-20T09:00:00Z"),
          said: { key: "ssh-ed25519 AAAA" },
        },
      ]);
      yield* keys.add(placed, { key: "ssh-ed25519 BBBB", name: "phone" });
      yield* keys.remove(placed, "k1");
      const made = Array.filter(yield* requests, ([line = ""]) => !String.startsWith("GET ")(line));
      assert.deepStrictEqual(made, [
        [`POST ${at}`, written({ value: "ssh-ed25519 BBBB", name: "phone" })],
        [`DELETE ${at}/k1`],
      ]);
    }),
  );

  it.effect(
    "tells what a subscription uses of all that its plan names, with the traffic of the month as it is now",
    () =>
      Effect.gen(function* () {
        const at = `GET /api/orgs/${customer}/subscriptions/42`;
        const { panel, requests } = yield* open({
          [at]: json({
            resources: [
              { name: "diskspace", usage: 1_572_864_000, total: 10_737_418_240 },
              { name: "transfer", usage: 0, total: 107_374_182_400 },
              { name: "websites", usage: 2, total: 5 },
              { name: "mailboxes", usage: 7 },
            ],
          }),
          [`${at}/bandwidth`]: json(3_221_225_472),
        });
        assert.deepStrictEqual(yield* panel.usage?.(placed) ?? Effect.die("Nothing is told."), {
          disk: { used: 1500, limit: 10_240 },
          traffic: { used: 3072, limit: 102_400 },
          websites: { used: 2, limit: 5 },
          mailboxes: { used: 7, limit: null },
          databases: undefined,
        });
        assert.deepStrictEqual(yield* requests, [[at], [`${at}/bandwidth?refreshCache=true`]]);
      }),
  );

  it.effect("tells how much each database takes", () =>
    Effect.gen(function* () {
      const { panel } = yield* open({
        ...sites,
        [`GET /api/orgs/${customer}/websites/${website}/mysql-dbs`]: json({
          items: [{ name: "shop", size: 5_242_880 }],
        }),
      });
      assert.deepStrictEqual(yield* panel.space?.(placed) ?? Effect.die("Nothing is told."), {
        files: null,
        mail: null,
        databases: 5,
        eachDatabase: [{ name: "shop", megabytes: 5 }],
        folders: null,
      });
    }),
  );

  it.effect("hands out the website or its mail as it is now, and says so if it does not", () =>
    Effect.gen(function* () {
      const packed = `GET /api/websites/${website}/backup/download`;
      const { panel, requests } = yield* open({ ...sites, [packed]: { body: "archive" } });
      const { pack } = yield* backupsOf(panel);
      assert(pack !== undefined);
      const { content, name } = yield* pack(placed, "website");
      assert.strictEqual(name, "example.com-website.tar.gz");
      assert.strictEqual(yield* Stream.mkString(Stream.decodeText(content)), "archive");
      yield* pack(placed, "mail");
      assert.deepStrictEqual(
        Array.filter(yield* requests, ([line = ""]) => String.startsWith(packed)(line)),
        [[`${packed}?backupDownloadKind=website`], [`${packed}?backupDownloadKind=email`]],
      );
      const other = yield* open({ ...sites, [packed]: none(403) });
      const refused = (yield* backupsOf(other.panel)).pack?.(placed, "mail") ?? Effect.void;
      assert.strictEqual((yield* failureOf(refused)).reason, "Refused");
    }),
  );

  it.effect("makes a backup with the mail, and goes on if that takes longer than anybody waits", () =>
    Effect.gen(function* () {
      const usual = yield* make({ [`POST ${shelf}`]: none(200) });
      yield* usual.made;
      assert.deepStrictEqual(Array.drop(yield* usual.requests, 1), [[`POST ${shelf}?includeEmails=true`, "{}"]]);
      const long = yield* make({ [`POST ${shelf}`]: none(504), [`GET ${status}`]: going("backup") });
      yield* long.made;
      const other = yield* make({ [`POST ${shelf}`]: none(504), [`GET ${status}`]: going("restore") });
      assert.strictEqual((yield* failureOf(other.made)).reason, "Unreachable");
      const nothing = yield* make({ [`POST ${shelf}`]: none(504) });
      assert.strictEqual((yield* failureOf(nothing.made)).reason, "Unreachable");
    }),
  );

  it.effect("brings back files or all mailboxes of a backup, and tells what has become of it", () =>
    Effect.gen(function* () {
      const answers = {
        ...sites,
        [`GET ${shelf}/7`]: json({ ...one, emails: ["info@example.com", "jo@example.com"] }),
        [`PUT ${shelf}/7`]: none(204),
      };
      const { panel, requests } = yield* open(answers);
      const { restore } = yield* restoringOf(panel);
      yield* restore(placed, "7", ["files", "databases"]);
      yield* restore(placed, "7", ["databases", "mail"]);
      // What has changed in the databases since is not lost with the files.
      yield* restore(placed, "7", ["files"]);
      assert.deepStrictEqual(
        Array.filter(yield* requests, ([line = ""]) => String.startsWith("PUT")(line)),
        [
          [`PUT ${shelf}/7`, '{"restoreFiles":true,"restoreEmails":[]}'],
          [`PUT ${shelf}/7`, '{"restoreFiles":false,"restoreEmails":["info@example.com","jo@example.com"]}'],
          [
            `PUT ${shelf}/7`,
            '{"restoreFiles":true,"restoreEmails":[],"restoreDatabases":[],"restorePostgresqlDatabases":[]}',
          ],
        ],
      );
      const since = DateTime.makeUnsafe("2025-01-15T12:00:00Z");
      const outcome = (answer: Reply) =>
        Effect.gen(function* () {
          const asked = yield* open({ ...answers, [`GET ${shelf}/7/restore_status`]: answer });
          return yield* (yield* restoringOf(asked.panel)).restored(placed, "7", since);
        });
      const ran = {
        startedAt: "2025-01-15T12:00:05Z",
        finishedAt: "2025-01-15T12:04:00Z",
        homeDirStatus: "successful",
      };
      assert.strictEqual(yield* outcome(json(ran)), "done");
      assert.strictEqual(yield* outcome(json({ ...ran, mysqlDbsStatus: "failed" })), "failed");
      assert.strictEqual(yield* outcome(json({ ...ran, finishedAt: undefined })), "running");
      assert.strictEqual(yield* outcome(json({ ...ran, startedAt: "2025-01-10T12:00:00Z" })), "running");
      assert.strictEqual(yield* outcome(none(404)), "running");
    }),
  );
});
