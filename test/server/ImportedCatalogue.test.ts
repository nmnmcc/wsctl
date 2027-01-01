/** What is on sale, as it comes from another system: written as staff would write it, with what customers have tied to it. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Record, Redacted, Struct } from "effect";

import type { ImportReport } from "#domain/Imports";
import { CurrencyCode, Extension } from "#domain/Text";
import type { Translated } from "#domain/Translated";
import * as CustomFields from "#server/CustomFields";
import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Extensions from "#server/Extensions";
import { inquiry, known, operation } from "#server/Operation";
import * as Products from "#server/Products";
import { Vault } from "#server/security/Vault";

import { addDepartment } from "../support/desk.ts";
import { inEarnest, outcomes, partly, problems, type Records, run, trial } from "../support/imports.ts";
import * as World from "../support/world.ts";

/** What somebody sold elsewhere, with one customer who has some of it. */
const sold = {
  currencies: [
    { code: "USD", rate: "2" },
    { code: "EUR", rate: "1" },
  ],
  groups: [{ name: "Resellers", discount: "12.5", taxExempt: "yes" }],
  departments: [{ name: "Support" }, { name: "Billing", offered: "yes" }, { name: "Abuse" }],
  statuses: [{ name: "In progress" }, { name: "On hold", meaning: "held" }],
  products: [
    {
      id: "12",
      productGroup: "Web hosting",
      name: "Large",
      description: "A lot of space.",
      kind: "hosting",
      quantities: "one",
      stock: "7",
    },
    { id: "20", parents: "12", name: "Own address" },
    { id: "21", productGroup: "web hosting", name: "Setup by hand", taxed: "no" },
    { id: "22", productGroup: "Help", name: "Advice", paid: "free", status: "retired" },
  ],
  options: [
    { id: "5", products: "12", optionGroup: "Large", name: "Backups", key: "backup", kind: "select" },
    {
      id: "6",
      products: "12",
      optionGroup: "Large",
      name: "Mailboxes",
      key: "mail",
      kind: "quantity",
      minimum: "1",
      maximum: "50",
    },
    { id: "7", products: "12 21", name: "Shell", key: "shell", kind: "toggle" },
  ],
  values: [
    { option: "5", id: "51", name: "Weekly", key: "week" },
    { option: "5", id: "52", name: "Daily", key: "day" },
    { option: "5", id: "53", name: "Hourly", key: "hour", hidden: "yes" },
    { option: "6", name: "mailbox" },
    { option: "7", name: "Yes", key: "1" },
  ],
  prices: [
    { product: "12", cycle: "monthly", price: "10.00", setupFee: "5.00" },
    { product: "12", currency: "EUR", cycle: "annually", price: "90.00" },
    { product: "20", cycle: "monthly", price: "2.00" },
    { product: "21", cycle: "onetime", price: "30.00" },
    { option: "5", value: "52", cycle: "monthly", price: "1.00" },
    { option: "5", value: "hourly", cycle: "monthly", price: "3.00" },
    { option: "6", cycle: "monthly", price: "0.50" },
    { option: "7", cycle: "monthly", price: "1.50" },
  ],
  fields: [
    {
      id: "1",
      name: "Trade",
      kind: "choice",
      choices: "Agency; Shop",
      internal: "no",
      atOrder: "yes",
      required: "yes",
    },
    { id: "2", product: "12", name: "Root password", kind: "password" },
    { id: "3", product: "12", name: "Newsletter", kind: "tick" },
    { id: "4", department: "Support", name: "Which server?" },
  ],
  extensions: [{ name: ".NET", registrar: "namesilo", graceDays: "30", label: "new" }, { name: ".com" }],
  terms: [
    { extension: ".NET", term: "1", register: "12.00", renew: "13.00" },
    { extension: ".NET", term: "1", group: "Resellers", register: "10.00" },
    { extension: ".com", term: "1", register: "1.00" },
  ],
  fees: [{ extension: ".NET", idProtection: "3.00", redemption: "80.00" }],
  customers: [
    {
      id: "7",
      email: "grace@navy.example",
      name: "Grace Hopper",
      group: "Resellers",
      address1: "1 Harbour Road",
      city: "New York",
      area: "NY",
      postcode: "10001",
      country: "US",
      phone: "(212) 555-0100",
    },
  ],
  services: [
    {
      id: "100",
      customer: "7",
      product: "12",
      status: "active",
      cycle: "monthly",
      recurringAmount: "18.00",
      registeredOn: "2019-03-01",
      paidUntil: "2025-02-01",
    },
    {
      id: "101",
      customer: "7",
      parent: "100",
      product: "20",
      status: "active",
      cycle: "monthly",
      recurringAmount: "2.00",
      registeredOn: "2019-03-01",
      paidUntil: "2025-02-01",
    },
  ],
  choices: [
    { service: "100", option: "5", value: "53" },
    { service: "100", option: "6", value: "12" },
    { service: "100", option: "7", value: "on" },
  ],
  domains: [
    {
      id: "3",
      customer: "7",
      name: "navy-yard.net",
      registrar: "namesilo",
      status: "active",
      recurringAmount: "16.00",
      registeredOn: "2019-03-01",
      expiresOn: "2025-03-01",
      extras: "idProtection, records",
    },
  ],
  tickets: [{ id: "600", customer: "7", department: "Support", subject: "It is slow", status: "In progress" }],
  messages: [{ id: "t600", ticket: "600", author: "customer", writtenAt: "2025-01-10 09:00", message: "Very slow." }],
  answers: [
    { field: "1", customer: "7", value: "Museum" },
    { field: "2", service: "100", value: "a secret of old" },
    { field: "3", service: "100", value: "on" },
    { field: "4", ticket: "600", value: "One" },
  ],
} satisfies Records;

/** What stands in the report beside the records of these IDs. */
const remarksOf = ({ entries }: ImportReport) =>
  Record.fromEntries(
    Array.flatMap(entries, ({ id, kind, remarks }) =>
      Array.isReadonlyArrayEmpty(remarks) ? [] : [[`${kind} ${id}`, Array.map(remarks, Struct.get("_tag"))] as const],
    ),
  );

/** The one of several that has a name. */
const called = <A extends { readonly name: Translated }>(all: ReadonlyArray<A>, name: string): A =>
  Option.getOrThrow(Array.findFirst(all, (one) => one.name.en === name));

const productNamed = (name: string) =>
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { id } = called(yield* read.query.products.findMany(), name);
    return yield* inquiry(Products.view(id));
  });

/** The service that costs so much. */
const costing = (amount: number) =>
  Database.use(({ read }) =>
    Effect.map(read.query.services.findMany(), (all) =>
      Option.getOrThrow(Array.findFirst(all, ({ recurringAmount }) => recurringAmount === amount)),
    ),
  );

const optionsHere = Database.use(({ read }) =>
  read.query.options.findMany({
    orderBy: { groupId: "asc", position: "asc" },
    with: {
      group: { with: { products: { columns: { name: true } } } },
      values: { orderBy: { position: "asc" }, with: { prices: true } },
    },
  }),
);

/** How many of everything that is on sale there are. */
const goods = Database.use(({ read }) =>
  Effect.all({
    currencies: read.$count(tables.currencies),
    groups: read.$count(tables.customerGroups),
    departments: read.$count(tables.departments),
    statuses: read.$count(tables.ticketStatuses),
    shelves: read.$count(tables.productGroups),
    products: read.$count(tables.products),
    options: read.$count(tables.options),
    prices: read.$count(tables.prices),
    fields: read.$count(tables.fields),
    extensions: read.$count(tables.tlds),
    origins: read.$count(tables.origins),
    activities: read.$count(tables.activities),
  }),
);

/** What is wrong and why, for files that are right but for what is changed of them. */
const wrongWith = (changed: Records) => Effect.map(run({ ...sold, ...changed }, trial), problems);

layer(World.layer, { buildPerTest: true })("What is on sale", (it) => {
  it.effect("comes as drafts, with its prices", () =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      yield* addDepartment("Support");
      const report = yield* run(sold);
      assert.deepEqual<unknown>(problems(report), []);
      assert.isTrue(report.isDone);
      assert.deepEqual<unknown>(remarksOf(report), {});

      const large = yield* productNamed("Large");
      const shelf = called(yield* read.query.productGroups.findMany(), "Web hosting");
      assert.strictEqual<string>(shelf.slug, "web-hosting");
      assert.deepEqual<unknown>(shelf.name, { en: "Web hosting" });
      assert.deepEqual<unknown>(large.place, { groupId: shelf.id, slug: "large" });
      assert.deepEqual<unknown>(
        Struct.pick(large, ["status", "kind", "stock", "requireDomain", "taxable", "description"]),
        {
          status: "draft",
          kind: "hosting",
          stock: 7,
          requireDomain: true,
          taxable: true,
          description: { en: "A lot of space." },
        },
      );
      assert.strictEqual(large.payment._tag, "Recurring");
      assert.deepEqual<unknown>(large.payment._tag === "Recurring" ? large.payment.prices : [], [
        { currency: "EUR", cycle: "annually", price: 9000, setupFee: 0 },
        { currency: "USD", cycle: "monthly", price: 1000, setupFee: 500 },
      ]);

      const address = yield* productNamed("Own address");
      assert.isNull(address.place);
      assert.deepEqual<unknown>(address.parents, [{ id: large.id, atOrder: true }]);

      const byHand = yield* productNamed("Setup by hand");
      assert.strictEqual(byHand.place?.groupId, shelf.id);
      assert.isFalse(byHand.taxable);
      assert.strictEqual(byHand.payment._tag, "Onetime");

      const advice = yield* productNamed("Advice");
      assert.strictEqual(advice.payment._tag, "Free");
      assert.strictEqual(advice.status, "retired");

      const departments = yield* read.query.departments.findMany();
      assert.isTrue(called(departments, "Abuse").hidden);
      assert.isFalse(called(departments, "Billing").hidden);
      assert.strictEqual(called(yield* read.query.ticketStatuses.findMany(), "On hold").meaning, "held");

      const euro = yield* known(read.query.currencies.findFirst({ where: { code: CurrencyCode.make("EUR") } }));
      assert.deepEqual<unknown>([euro.decimals, euro.rate], [2, 0.5]);
      const resellers = yield* known(read.query.customerGroups.findFirst());
      assert.deepEqual<unknown>(
        [resellers.discount, resellers.taxExempt, resellers.lateFeeExempt],
        [12_500, true, false],
      );

      const net = yield* inquiry(Extensions.view(Extension.make(".net")));
      assert.isFalse(net.isOnSale);
      assert.deepEqual<unknown>(Struct.pick(net, ["registrar", "graceDays", "label"]), {
        registrar: "namesilo",
        graceDays: 30,
        label: "new",
      });
      assert.sameDeepMembers<unknown>(
        [...net.prices],
        [
          { currency: "USD", groupId: null, years: 1, register: 1200, transfer: null, renew: 1300 },
          { currency: "USD", groupId: resellers.id, years: 1, register: 1000, transfer: null, renew: null },
        ],
      );
      assert.deepEqual<unknown>(net.fees, [
        {
          currency: "USD",
          groupId: null,
          idProtection: 300,
          records: null,
          forwards: null,
          grace: null,
          redemption: 8000,
        },
      ]);
      // It was here already, and nobody has asked for other prices.
      const com = yield* inquiry(Extensions.view(Extension.make(".com")));
      assert.isTrue(com.isOnSale);
      assert.isFalse(Array.some(com.prices, ({ register }) => register === 100));
    }),
  );

  it.effect("has the options of its products, with what each of their values costs", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      yield* run(sold);
      const options = Record.fromEntries(
        Array.map(yield* optionsHere, ({ group, kind, maximum, minimum, moduleKey, name, unit, values }) => [
          name.en ?? "",
          {
            group: group.name.en,
            products: Array.map(group.products, (product) => product.name.en),
            kind,
            moduleKey,
            range: [minimum, maximum],
            unit: unit.en,
            values: Array.map(values, ({ hidden, moduleValue, name: words, prices }) => [
              words.en,
              moduleValue,
              hidden,
              Array.map(prices, ({ price }) => price),
            ]),
          },
        ]),
      );
      assert.deepEqual<unknown>(options["Backups"], {
        group: "Large",
        products: ["Large"],
        kind: "select",
        moduleKey: "backup",
        range: options["Backups"]?.range ?? [],
        unit: undefined,
        values: [
          ["Weekly", "week", false, []],
          ["Daily", "day", false, [100]],
          ["Hourly", "hour", true, [300]],
        ],
      });
      assert.deepInclude(options["Mailboxes"], { group: "Large", kind: "quantity", range: [1, 50], unit: "mailbox" });
      assert.sameMembers<unknown>([...(options["Shell"]?.products ?? [])], ["Large", "Setup by hand"]);
      assert.deepEqual<unknown>(options["Shell"]?.values, [["Shell", "1", false, [150]]]);
    }),
  );

  it.effect("is what the services are of, with what was chosen and filled in for them", () =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      yield* addDepartment("Support");
      yield* run(sold);
      const large = yield* productNamed("Large");
      const address = yield* productNamed("Own address");
      const services = yield* read.query.services.findMany({ orderBy: { recurringAmount: "desc" } });
      const [service, addon] = services;
      assert.deepEqual<unknown>(Array.map(services, Struct.get("productId")), [large.id, address.id]);
      assert.deepEqual<unknown>(Array.map(services, Struct.get("custom")), [null, null]);
      const values = new Map(
        Array.flatMap(yield* optionsHere, (option) =>
          Array.map(option.values, ({ id, name }) => [id, `${option.name.en ?? ""}: ${name.en ?? ""}`] as const),
        ),
      );
      assert.deepEqual<unknown>(
        Array.map(service?.choices ?? [], ({ quantity, value }) => [values.get(value), quantity]),
        [
          ["Backups: Hourly", 1],
          ["Mailboxes: Mailboxes", 12],
          ["Shell: Shell", 1],
        ],
      );
      assert.deepEqual<unknown>(addon?.choices, []);

      const kept = yield* read
        .select()
        .from(tables.fieldValues)
        .innerJoin(tables.fields, eq(tables.fields.id, tables.fieldValues.fieldId));
      const vault = yield* Vault;
      const told = yield* Effect.forEach(kept, ({ field_values: { secret, value }, fields: { key } }) =>
        Effect.map(
          secret === null ? Effect.succeed(value) : Effect.map(vault.open("field", secret), Redacted.value),
          (said) => [key, said] as const,
        ),
      );
      assert.deepEqual<unknown>(Record.fromEntries(told), {
        // A choice that is gone since is still what somebody has answered.
        trade: "Museum",
        root_password: "a secret of old",
        newsletter: true,
        which_server: "One",
      });

      const extras = yield* read.query.domainExtras.findMany();
      assert.sameDeepMembers<unknown>(Array.map(extras, Struct.pick(["extra", "status", "recurringAmount"])), [
        { extra: "idProtection", status: "active", recurringAmount: 0 },
        { extra: "records", status: "active", recurringAmount: 0 },
      ]);
      const fields = yield* inquiry(CustomFields.list());
      assert.sameDeepMembers<unknown>(
        Array.map(fields, ({ asked, key, required, shape, staffOnly }) => [
          key,
          shape._tag,
          staffOnly,
          required,
          asked,
        ]),
        [
          ["trade", "Choice", false, true, true],
          ["root_password", "Password", true, false, false],
          ["newsletter", "Tick", true, false, false],
          ["which_server", "Line", true, false, true],
        ],
      );
    }),
  );

  it.effect("comes once, and is found again by what comes later", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      yield* run(sold);
      const before = yield* goods;
      const again = yield* run(sold);
      assert.isFalse(again.isDone);
      assert.isTrue(Array.every(again.entries, ({ outcome }) => outcome === "known"));
      assert.deepEqual<unknown>(yield* goods, before);

      const large = yield* productNamed("Large");
      const { id, retirement: _retirement, waits: _waits, ...edited } = large;
      yield* operation(Products.edit(id, { ...edited, name: { en: "Huge" } }));
      const [first] = sold.services;
      const later = yield* run({
        services: [{ ...first, id: "102", recurringAmount: "7.00" }],
        choices: [{ service: "102", option: "6", value: "3" }],
        answers: [{ field: "2", service: "102", value: "another secret" }],
      });
      assert.deepEqual<unknown>(outcomes(later), { "services 102": "added" });
      const service = yield* costing(700);
      assert.strictEqual(service.productId, id);
      assert.deepEqual<unknown>(Array.map(service.choices, Struct.get("quantity")), [3]);

      // Nobody is told what a secret is, nor whether it is another one.
      const changed = yield* run({
        ...sold,
        answers: [{ field: "2", service: "100", value: "changed" }, ...sold.answers.slice(2)],
      });
      assert.strictEqual(outcomes(changed)["services 100"], "known");
    }),
  );

  it.effect("leaves what is here under the same name as it is, and ties services to that", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      const id = yield* World.addProduct({ prices: { monthly: 777 }, values: { name: { en: "LARGE" } } });
      const before = yield* inquiry(Products.view(id));
      const report = yield* run(sold);
      assert.deepEqual<unknown>(problems(report), []);
      assert.deepEqual<unknown>(remarksOf(report), {
        "products 12": ["Met"],
        // Customers would see them at once.
        "options 5": ["Hidden"],
        "options 6": ["Hidden"],
        "options 7": ["Hidden"],
      });
      const after = yield* inquiry(Products.view(id));
      assert.deepEqual<unknown>(
        { ...after, optionGroups: [], addons: [] },
        { ...before, optionGroups: [], addons: [] },
      );
      assert.isTrue(Array.every(yield* optionsHere, ({ hidden }) => hidden));
      const service = yield* costing(1800);
      assert.strictEqual(service.productId, id);
      assert.strictEqual(service.choices.length, 3);
    }),
  );

  it.effect("does not guess which product is meant if several have the name", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      const id = yield* World.addProduct({ prices: { monthly: 777 }, values: { name: { en: "Large" } } });
      const twin = { id: "13", productGroup: "Windows", name: "Large" };
      const report = yield* run({ products: [...sold.products, twin] });
      assert.deepEqual<unknown>(problems(report), []);
      const { read } = yield* Database;
      const named = Array.filter(yield* read.query.products.findMany(), ({ name }) => name.en === "Large");
      assert.strictEqual(named.length, 3);
      assert.isTrue(Array.every(named, (product) => product.id === id || product.status === "draft"));
    }),
  );

  it.effect("stays only if everything comes, or if that was asked for", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      const before = yield* goods;
      yield* run(sold, trial);
      assert.deepEqual<unknown>(yield* goods, before);

      const broken = { ...sold, customers: [{ ...sold.customers[0], country: "Atlantis" }] };
      const refused = yield* run(broken, inEarnest);
      assert.isFalse(refused.isDone);
      assert.strictEqual(outcomes(refused)["products 12"], "added");
      assert.deepEqual<unknown>(yield* goods, before);

      const some = yield* run(broken, partly);
      assert.isTrue(some.isDone);
      const after = yield* goods;
      assert.strictEqual(after.products, before.products + 4);
      assert.strictEqual(after.options, before.options + 3);
    }),
  );

  it.effect("tells what cannot be ordered yet, and what staff set up", () =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      const report = yield* run({
        products: [
          { id: "1", productGroup: "Hosting", name: "Unpriced" },
          { id: "2", productGroup: "Hosting", name: "Packed", kind: "hosting", panel: "cPanel", package: "gold" },
          { id: "3", productGroup: "Hosting", name: "Unpacked", kind: "hosting", panel: "cpanel" },
          { id: "4", productGroup: "Hosting", name: "Elsewhere", panel: "nobody knows it" },
        ],
        prices: [
          { product: "2", cycle: "monthly", price: "1.00" },
          { product: "3", cycle: "monthly", price: "1.00" },
          { product: "4", cycle: "monthly", price: "1.00" },
        ],
      });
      assert.deepEqual<unknown>(problems(report), []);
      assert.deepEqual<unknown>(remarksOf(report), {
        "products 1": ["Unpriced"],
        "products 3": ["NoPackage"],
        "products 4": ["LeftOut"],
      });
      assert.deepEqual<unknown>(report.unassigned, [{ file: "products", column: "panel", value: "nobody knows it" }]);
      const unpriced = yield* productNamed("Unpriced");
      assert.strictEqual(unpriced.payment._tag, "Recurring");
      const packed = yield* productNamed("Packed");
      assert.deepInclude(packed.delivery, { _tag: "Account", serverGroup: "" });
      const row = yield* known(read.query.products.findFirst({ where: { id: packed.id } }));
      assert.strictEqual(row.module, "cpanel");
      assert.deepInclude(row.moduleSettings, { package: "gold" });
      assert.strictEqual((yield* productNamed("Unpacked")).delivery._tag, "Staff");
    }),
  );

  it.effect("brings promotions that nobody can use before staff have looked at them", () =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      yield* addDepartment("Support");
      const report = yield* run({
        ...sold,
        promotions: [
          {
            code: "spring",
            kind: "percent",
            value: "12.5",
            recurring: "yes",
            renewals: "2",
            products: "12 20",
            notes: "For fairs",
          },
          { code: "FIVE", kind: "amount", value: "5.00", cycles: "monthly annually", maxUses: "40", running: "yes" },
          { code: "NAMES", kind: "price", value: "1.00", currency: "EUR", extensions: ".net", endsOn: "2030-01-01" },
          { code: "SETUP", kind: "setup", oncePerCustomer: "yes" },
        ],
      });
      assert.deepEqual(problems(report), []);
      const large = yield* productNamed("Large");
      const address = yield* productNamed("Own address");
      const all = yield* read.query.promotions.findMany({ orderBy: { code: "asc" } });
      assert.deepEqual<unknown>(
        Array.map(
          all,
          Struct.pick(["code", "discount", "isStopped", "recurring", "renewals", "cycles", "maxUses", "subject"]),
        ),
        [
          {
            code: "FIVE",
            // As much in every currency.
            discount: { _tag: "Fixed", amounts: { USD: 500, JPY: 750, EUR: 250 } },
            isStopped: false,
            recurring: false,
            renewals: null,
            cycles: ["monthly", "annually"],
            maxUses: 40,
            subject: { _tag: "Products" },
          },
          {
            code: "NAMES",
            discount: { _tag: "Override", amounts: { USD: 200, JPY: 300, EUR: 100 } },
            isStopped: true,
            recurring: false,
            renewals: null,
            cycles: [],
            maxUses: null,
            subject: { _tag: "Domains", extensions: [".net"], kinds: ["register", "transfer"], years: [] },
          },
          {
            code: "SETUP",
            discount: { _tag: "FreeSetup" },
            isStopped: true,
            recurring: false,
            renewals: null,
            cycles: [],
            maxUses: null,
            subject: { _tag: "Products" },
          },
          {
            code: "SPRING",
            discount: { _tag: "Percent", rate: 12_500 },
            isStopped: true,
            recurring: true,
            renewals: 2,
            cycles: [],
            maxUses: null,
            subject: { _tag: "Products" },
          },
        ],
      );
      const spring = called(
        Array.map(yield* read.query.promotions.findMany({ with: { products: true } }), (one) => ({
          ...one,
          name: { en: one.code },
        })),
        "SPRING",
      );
      assert.sameMembers<unknown>(Array.map(spring.products, Struct.get("id")), [large.id, address.id]);

      assert.deepEqual(
        yield* wrongWith({
          promotions: [
            { code: "A", kind: "percent", value: "120" },
            { code: "B", kind: "amount" },
            { code: "C", kind: "setup", products: "99" },
            { code: "D", kind: "setup", startsOn: "2030-02-01", endsOn: "2030-01-01" },
            { code: "E", kind: "setup", products: "12", extensions: ".net" },
          ],
        }),
        [
          ["promotions:2 value", "Field"],
          ["promotions:3 value", "Field"],
          ["promotions:4 products", "NoRecord"],
          ["promotions:5 endsOn", "Field"],
          ["promotions:6 extensions", "Field"],
        ],
      );
    }),
  );

  it.effect("brings what staff have written for many", () =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      const texts: Records = {
        replies: [
          { name: "Slow", category: "Hosting", message: "Hello {{name}}" },
          { name: "Strange", message: "Hello {{who}}" },
        ],
        announcements: [
          { id: "1", title: "New servers", body: "They are **fast**.", publishedAt: "2024-05-02 09:00" },
          { id: "2", title: "New servers", body: "Not yet." },
        ],
      };
      assert.deepEqual(problems(yield* run(texts)), [["replies:3 message", "Rule"]]);
      const report = yield* run(texts, partly);
      assert.isTrue(report.isDone);
      const kept = yield* read.query.cannedReplies.findMany();
      assert.deepEqual<unknown>(Array.map(kept, Struct.pick(["name", "category", "message"])), [
        { name: "Slow", category: "Hosting", message: { en: "Hello {{name}}" } },
      ]);
      const news = yield* read.query.announcements.findMany({ orderBy: { id: "asc" } });
      assert.deepEqual<unknown>(
        Array.map(news, ({ body, publishedAt }) => [
          body.en,
          publishedAt === null ? null : DateTime.formatIso(publishedAt),
        ]),
        [
          ["They are **fast**.", "2024-05-02T09:00:00.000Z"],
          ["Not yet.", null],
        ],
      );
      const again = yield* run(texts, partly);
      assert.isFalse(again.isDone);
      assert.lengthOf(yield* read.query.announcements.findMany(), 2);
    }),
  );

  it.effect("has services end as was asked for there", () =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      yield* addDepartment("Support");
      const [hosting] = sold.services;
      const report = yield* run({
        ...Struct.omit(sold, ["choices", "answers"]),
        services: [
          { ...hosting, endsOn: "2025-02-01", endsFor: "Too expensive" },
          { ...hosting, id: "102", status: "terminated", endsOn: "2025-02-01", recurringAmount: "7.00" },
        ],
      });
      assert.deepEqual(problems(report), []);
      assert.deepEqual(remarksOf(report), { "services 102": ["LeftOut"] });
      const service = yield* costing(1800);
      const asked = yield* read.query.cancelRequests.findMany();
      assert.deepEqual<unknown>(
        Array.map(asked, Struct.pick(["serviceId", "endsOn", "reason", "cause", "askedBy", "done"])),
        [
          {
            serviceId: service.id,
            endsOn: "2025-02-01",
            reason: "Too expensive",
            cause: "wish",
            askedBy: "customer",
            done: false,
          },
        ],
      );
    }),
  );

  it.effect("says of every line what is wrong with it", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      const strange = yield* wrongWith({ currencies: [{ code: "EUR", rate: "1" }] });
      assert.deepEqual<unknown>(Array.take(strange, 2), [
        ["currencies:2 rate", "NoRecord"],
        ["prices:3 currency", "Unassigned"],
      ]);
      assert.deepEqual<unknown>(
        yield* wrongWith({ prices: [...sold.prices, { product: "12", cycle: "onetime", price: "1.00" }] }),
        [
          ["prices:10 cycle", "OtherCycle"],
          ["products:3 parents", "Dependent"],
          ["options:2 products", "Dependent"],
          ["options:3 products", "Dependent"],
          ["options:4 products", "Dependent"],
          ["fields:3 product", "Dependent"],
          ["fields:4 product", "Dependent"],
          ["services:2 product", "Dependent"],
          ["services:3 product", "Dependent"],
        ],
      );
    }),
  );

  it.effect("names the parts of what is not there", () =>
    Effect.gen(function* () {
      const report = yield* run(
        {
          prices: [
            { product: "99", cycle: "monthly", price: "1.00" },
            { cycle: "monthly", price: "1.00" },
          ],
          values: [{ option: "98", name: "Blue" }],
          terms: [
            { extension: ".org", term: "1", register: "1.00" },
            { extension: ".com", term: "1", register: "1.00" },
          ],
          choices: [{ service: "97", option: "98", value: "Blue" }],
          answers: [{ field: "1", customer: "96", value: "?" }],
        },
        trial,
      );
      assert.deepEqual<unknown>(problems(report), [
        ["prices:2 product", "NoRecord"],
        ["prices:3 product", "Field"],
        ["values:2 option", "NoRecord"],
        ["terms:2 extension", "NoRecord"],
        ["answers:2 customer", "NoRecord"],
        ["choices:2 service", "NoRecord"],
      ]);
      assert.isTrue(Array.every(report.entries, ({ line, outcome }) => line === null && outcome === "refused"));
    }),
  );
});
