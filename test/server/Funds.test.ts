import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Redacted, Ref, Struct } from "effect";

import { dollars } from "#demo/Registry";
import { CalendarDate } from "#domain/CalendarDate";
import type { Connection } from "#domain/Connections";
import type { DomainId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import type { Permission } from "#domain/Permission";
import * as Connections from "#server/Connections";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as ExtensionPrices from "#server/ExtensionPrices";
import * as Health from "#server/Health";
import * as Modules from "#server/Modules";
import { inquiry, operation } from "#server/Operation";

import { addAdmin, addClerk, asAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const namesilo: Connection = { _tag: "Module", kind: "registrar", name: "namesilo" };

/** What staff with some rights see of a registrar. */
const seen = Effect.fnUntraced(function* (name: string, ...permissions: ReadonlyArray<Permission>) {
  const account = inquiry(Connections.account("registrar", ModuleName.make("namesilo")));
  const { standing } = yield* account.pipe(asAdmin(yield* addClerk(name, permissions)));
  return standing?.funds ?? undefined;
});

/** Has the registrar hold so much, and tests it, which wsctl does each day. */
const holds = (amount: string) =>
  Effect.gen(function* () {
    yield* World.Outside.use(({ balance }) => Ref.set(balance, dollars(amount)));
    assert.deepStrictEqual(yield* Connections.test(namesilo), { _tag: "Works" });
  });

const change = (id: DomainId, values: Partial<typeof tables.domains.$inferInsert>) =>
  operation(Writer.use((writer) => writer.update(tables.domains).set(values).where(eq(tables.domains.id, id))));

const isShort = Effect.map(inquiry(Health.state), ({ findings, fine }) =>
  Array.some(findings, ({ _tag }) => _tag === "FundsShort") ? true : Array.contains(fine, "FundsShort") ? false : null,
);

layer(World.layer, { buildPerTest: true })("What a registrar holds", (test) => {
  test.effect("is compared with what the renewals of the next days cost", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({ name: "example.com" });
      const expiresOn = CalendarDate.make("2025-02-14");
      yield* change(domain.id, { expiresOn, years: 2 });
      // As long as nobody has told what is left, nothing is said of it.
      assert.isNull(yield* isShort);
      const before = yield* seen("Ada", "all");
      World.isWith(before, { balance: null, renewals: [], unknown: 1 });

      yield* ExtensionPrices.follow("namesilo");
      // What is left is never told as more than it is.
      yield* holds("20.889");
      assert.isFalse(yield* isShort);
      const named = { ...Struct.pick(domain, ["id", "name"]), expiresOn, autoRenew: true, cost: World.dollars(2088) };
      const funds = yield* seen("Bea", "all");
      World.isWith(funds, {
        renewals: [World.dollars(2088)],
        unknown: 0,
        domains: { count: 1, first: [named] },
        extensions: { count: 1, first: [{ extension: ".com", cost: World.dollars(1044) }] },
      });
      World.isWith(funds?.balance ?? undefined, World.dollars(2088));

      yield* holds("20.87");
      assert.isTrue(yield* isShort);

      // What is not renewed by itself takes nothing from there, and neither does what expires later.
      yield* change(domain.id, { autoRenew: false });
      assert.isFalse(yield* isShort);
      World.isWith(yield* seen("Cleo", "all"), {
        renewals: [],
        domains: { count: 1, first: [{ ...named, autoRenew: false }] },
      });
      yield* change(domain.id, { autoRenew: true, expiresOn: CalendarDate.make("2025-02-15") });
      assert.isFalse(yield* isShort);
      World.isWith(yield* seen("Dora", "all"), { renewals: [], domains: { count: 0, first: [] } });
    }),
  );

  test.effect("names domains and costs only to those who may see them", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({ name: "example.com" });
      yield* change(domain.id, { expiresOn: CalendarDate.make("2025-02-01") });
      assert.strictEqual((yield* seen("Ada", "all"))?.extensions?.count, 1);
      World.isWith(yield* seen("Bea", "settings"), { unknown: 1, domains: null, extensions: null });
      const more = yield* seen("Cleo", "settings", "services");
      assert.strictEqual(more?.domains?.count, 1);
      assert.isNull(more?.extensions);
    }),
  );

  test.effect("is a step of the test", () =>
    Effect.gen(function* () {
      const ada = asAdmin(yield* addAdmin("Ada"));
      const steps = Effect.gen(function* () {
        const { standing } = yield* inquiry(Connections.account("registrar", ModuleName.make("namesilo"))).pipe(ada);
        assert.isNull(standing?.test?.trouble);
        return Array.map(standing?.test?.steps ?? [], ({ said, step, trouble }) => [step, said, trouble]);
      });
      yield* holds("20.88");
      assert.deepStrictEqual(yield* steps, [
        ["access", null, null],
        ["balance", { _tag: "Money", money: World.dollars(2088) }, null],
      ]);
    }),
  );

  test.effect("is not asked of one that does not tell it", () =>
    Effect.gen(function* () {
      yield* Modules.save("registrar", {
        name: "centralnic",
        enabled: true,
        settings: { account: "ada", password: Redacted.make("secret"), sandbox: false },
      });
      yield* Connections.test({ ...namesilo, name: "centralnic" });
      assert.isNull(yield* isShort);
    }),
  );
});
