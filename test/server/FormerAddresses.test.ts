/** Where the addresses lead that pages had in another system. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Layer, Redacted } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";

import { CustomerRoute } from "#customer/routes";
import { customerCookie } from "#domain/api/Access";
import { Email, Slug } from "#domain/Text";
import { Database, Writer } from "#server/database/Database";
import { productGroups } from "#server/database/schema/index";
import * as FormerAddresses from "#server/FormerAddresses";
import { Assets } from "#server/http/Assets";
import { Backend } from "#server/http/Backend";
import * as Pages from "#server/http/Pages";
import { inquiry, known, operation } from "#server/Operation";
import * as Sessions from "#server/Sessions";

import { addDepartment } from "../support/desk.ts";
import { problems, run } from "../support/imports.ts";
import * as World from "../support/world.ts";

const services = Layer.merge(Backend.layer, Assets.none).pipe(
  Layer.provideMerge(HttpServer.layerServices),
  // As long as nobody has set it up, the site is closed.
  Layer.provideMerge(Layer.effectDiscard(World.setRules({}))),
  Layer.provideMerge(World.layer),
);

const site = "https://my.example";

/** Where somebody is sent, with the status of the answer. */
const asking = Effect.gen(function* () {
  const answer = yield* HttpRouter.toHttpEffect(Pages.layer);
  return (path: string, token?: Redacted.Redacted) =>
    Effect.gen(function* () {
      const headers = {
        "accept-language": "en",
        ...(token === undefined ? {} : { cookie: `${customerCookie.key}=${Redacted.value(token)}` }),
      };
      const request = HttpServerRequest.fromWeb(new Request(new URL(path, site), { headers }));
      const response = yield* Effect.provideService(answer, HttpServerRequest.HttpServerRequest, request);
      const { headers: said, status } = HttpServerResponse.toWeb(response);
      return [status, said.get("location")] as const;
    });
});

const records = {
  customers: [
    { id: "7", email: "grace@navy.example", name: "Grace Hopper" },
    { id: "8", email: "mary@math.example", name: "Mary Somerville" },
  ],
  invoices: [
    {
      id: "70",
      customer: "7",
      number: "2024-17",
      status: "unpaid",
      total: "12.00",
      issuedOn: "2024-05-01",
      dueOn: "2024-05-15",
    },
  ],
  lines: [{ invoice: "70", description: "Hosting", amount: "12.00" }],
  tickets: [
    {
      id: "9",
      customer: "7",
      department: "Support",
      number: "ABC-123456",
      subject: "Slow",
      status: "open",
      openedAt: "2024-05-02 09:00",
    },
  ],
  messages: [{ id: "90", ticket: "9", author: "customer", writtenAt: "2024-05-02 09:00", message: "It is slow." }],
  categories: [
    { id: "1", name: "Mail" },
    { id: "2", name: "Secrets", readers: "customers" },
  ],
  articles: [
    {
      id: "3",
      category: "1",
      title: "How to add a mailbox",
      slug: "add-a-mailbox",
      body: "So.",
      publishedAt: "2024-03-01 10:00",
    },
    { id: "4", category: "2", title: "For customers", body: "So.", publishedAt: "2024-03-01 10:00" },
    { id: "5", category: "1", title: "Not yet written", body: "So." },
  ],
  products: [
    { id: "11", productGroup: "Web hosting", name: "Large", kind: "hosting", status: "unlisted" },
    { id: "12", productGroup: "Web hosting", name: "Hidden", kind: "hosting", status: "draft" },
    { id: "13", productGroup: "Web hosting", name: "Small", kind: "hosting", status: "listed" },
    { id: "14", productGroup: "For friends", name: "Gift", kind: "hosting", status: "listed" },
  ],
};

const addresses = [
  { from: "/viewinvoice.php?id={id}", to: { _tag: "Record", kind: "invoices" } },
  { from: "/viewticket.php?tid={name}", to: { _tag: "Record", kind: "tickets" } },
  { from: "/ticket/{id}", to: { _tag: "Record", kind: "tickets" } },
  { from: "/knowledgebase/{id}/*", to: { _tag: "Record", kind: "articles" } },
  { from: "/kb/{name}", to: { _tag: "Record", kind: "articles" } },
  { from: "/cart.php?a=add&pid={id}", to: { _tag: "Record", kind: "products" } },
  { from: "/buy/{name}", to: { _tag: "Record", kind: "products" } },
  { from: "/cart.php", to: { _tag: "Page", page: "/store" } },
  { from: "/blog/*", to: { _tag: "Page", page: "https://blog.example.com/all" } },
] as const;

const moved = Effect.gen(function* () {
  yield* addDepartment("Support");
  const report = yield* run(records, undefined, { addresses });
  assert.deepEqual(problems(report), []);
  assert.isTrue(report.isDone);
  const { read } = yield* Database;
  const invoice = yield* known(read.query.invoices.findFirst({ where: { number: "2024-17" } }));
  const tokenOf = Effect.fnUntraced(function* (email: string) {
    const person = yield* known(read.query.users.findFirst({ where: { email: Email.make(email) } }));
    return yield* operation(Sessions.begin({ _tag: "User", id: person.id }, ["password"]));
  });
  return { ask: yield* asking, invoice, tokenOf, read };
});

const signIn = (next: string) => CustomerRoute.SignIn.href({ search: { next } });

layer(services, { buildPerTest: true })("The addresses of another system", (it) => {
  it.effect("lead whoever a record belongs to on to it, and tell nobody else that it is there", () =>
    Effect.gen(function* () {
      const { ask, invoice, tokenOf } = yield* moved;
      const old = "/whmcs/viewinvoice.php?id=70";
      const unknown = "/whmcs/viewinvoice.php?id=71";
      assert.deepEqual(yield* ask(old), [303, signIn(old)]);
      assert.deepEqual(yield* ask(unknown), [303, signIn(unknown)]);

      const grace = yield* tokenOf("grace@navy.example");
      const here = `${site}/invoices/${invoice.id}`;
      assert.deepEqual(yield* ask(old, grace), [303, here]);
      assert.deepEqual(yield* ask(unknown, grace), [404, null]);
      const mary = yield* tokenOf("mary@math.example");
      assert.deepEqual(yield* ask(old, mary), [404, null]);
      assert.deepEqual(yield* ask("/ticket/9", grace), [303, `${site}/tickets/ABC-123456`]);
      assert.deepEqual(yield* ask("/ticket/9", mary), [404, null]);
    }),
  );

  it.effect("lead into the account that has the record, if somebody has several", () =>
    Effect.gen(function* () {
      const { ask, invoice, read, tokenOf } = yield* moved;
      const grace = yield* known(read.query.users.findFirst({ where: { email: Email.make("grace@navy.example") } }));
      const { id: other } = yield* World.addCustomer("Navy", { ownerId: grace.id });
      const here = `${site}/invoices/${invoice.id}?account=${invoice.customerId}`;
      const token = yield* tokenOf("grace@navy.example");
      assert.deepEqual(yield* ask("/viewinvoice.php?id=70", token), [303, here]);
      yield* operation(Sessions.choose(grace.id, token, other));
      assert.deepEqual(yield* ask("/viewinvoice.php?id=70", token), [303, here]);
    }),
  );

  it.effect("lead whoever wrote a ticket to its page, where they can ask for a link to it", () =>
    Effect.gen(function* () {
      const { ask } = yield* moved;
      assert.deepEqual(yield* ask("/viewticket.php?tid=ABC-123456&c=secret"), [303, `${site}/tickets/ABC-123456`]);
      assert.deepEqual(yield* ask("/viewticket.php?tid=ZZZ-999999&c=secret"), [303, `${site}/tickets/ZZZ-999999`]);
    }),
  );

  it.effect("lead everybody for good to what everybody can see, and nobody to what nobody can", () =>
    Effect.gen(function* () {
      const { ask, tokenOf } = yield* moved;
      assert.deepEqual(yield* ask("/knowledgebase/3/How-to.html"), [301, `${site}/help/add-a-mailbox`]);
      assert.deepEqual(yield* ask("/kb/add-a-mailbox"), [301, `${site}/help/add-a-mailbox`]);
      assert.deepEqual(yield* ask("/knowledgebase/4/x"), [303, signIn("/knowledgebase/4/x")]);
      const reader = yield* tokenOf("mary@math.example");
      assert.deepEqual(yield* ask("/knowledgebase/4/x", reader), [301, `${site}/help/for-customers`]);
      assert.deepEqual(yield* ask("/knowledgebase/5/x", reader), [404, null]);
      assert.deepEqual(yield* ask("/cart.php?gid=1"), [301, `${site}/store`]);
      assert.deepEqual(yield* ask("/blog/2020/news"), [301, "https://blog.example.com/all"]);
      assert.deepEqual(yield* ask("/nowhere.php"), [404, null]);
    }),
  );

  it.effect("lead to a product by its number only if the store shows it, as anybody can count", () =>
    Effect.gen(function* () {
      const { ask } = yield* moved;
      yield* operation(
        Writer.use((writer) =>
          writer
            .update(productGroups)
            .set({ hidden: true })
            .where(eq(productGroups.slug, Slug.make("for-friends"))),
        ),
      );
      const numbered = (id: number) => ask(`/cart.php?a=add&pid=${id}`);
      assert.deepEqual(yield* numbered(13), [301, `${site}/store/web-hosting/small`]);
      assert.deepEqual(yield* Effect.forEach([11, 12, 14], numbered), [
        [404, null],
        [404, null],
        [404, null],
      ]);
      // Whoever knows its name has it from the operator.
      assert.deepEqual(yield* ask("/buy/large"), [301, `${site}/store/web-hosting/large`]);
      assert.deepEqual(yield* ask("/buy/gift"), [301, `${site}/store/for-friends/gift`]);
      assert.deepEqual(yield* ask("/buy/hidden"), [404, null]);
    }),
  );

  it.effect("stay as staff have changed them when more is imported", () =>
    Effect.gen(function* () {
      const { ask } = yield* moved;
      const all = yield* inquiry(FormerAddresses.list);
      assert.strictEqual(all.length, addresses.length);
      const cart = yield* Effect.fromOption(Array.findFirst(all, ({ from }) => from === "/cart.php"));
      const { id } = cart;
      yield* operation(
        FormerAddresses.edit(id, { source: "old", from: "/cart.php", to: { _tag: "Page", page: "/help" } }),
      );
      const more = { customers: [...records.customers, { id: "9", email: "emmy@ring.example", name: "Emmy Noether" }] };
      assert.isTrue((yield* run(more, undefined, { addresses })).isDone);
      assert.strictEqual((yield* inquiry(FormerAddresses.list)).length, addresses.length);
      assert.deepEqual(yield* ask("/cart.php"), [301, `${site}/help`]);

      yield* operation(FormerAddresses.remove(id));
      assert.deepEqual(yield* ask("/cart.php"), [404, null]);
      const [{ from, to }] = addresses;
      const twice = yield* Effect.flip(operation(FormerAddresses.add({ source: "old", from, to })));
      World.isWith(twice, { _tag: "Refused", rule: "former_addresses_taken" });
    }),
  );

  it.effect("are tried on everything that had the same one, as an order there can be a domain here", () =>
    Effect.gen(function* () {
      const { ask, tokenOf } = yield* moved;
      yield* operation(
        Effect.forEach(["services", "tickets"] as const, (kind) =>
          FormerAddresses.add({ source: "old", from: "/order/{id}", to: { _tag: "Record", kind } }),
        ),
      );
      const grace = yield* tokenOf("grace@navy.example");
      assert.deepEqual(yield* ask("/order/9", grace), [303, `${site}/tickets/ABC-123456`]);
      assert.deepEqual(yield* ask("/order/10", grace), [404, null]);
    }),
  );
});
