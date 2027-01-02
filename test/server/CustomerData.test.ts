import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Brand, DateTime, Effect, Record, Redacted, Schema, String } from "effect";

import { Activity } from "#domain/Activity";
import * as Amount from "#domain/Amount";
import { DataPart, openParts } from "#domain/CustomerData";
import type { CustomerId } from "#domain/Ids";
import { messages as en } from "#localization/catalogs/en/index";
import * as CustomerData from "#server/CustomerData";
import * as CustomerNotes from "#server/CustomerNotes";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Documents from "#server/documents/Documents";
import * as Invoices from "#server/Invoices";
import { operation, withAccount } from "#server/Operation";
import * as PaymentTokens from "#server/security/PaymentTokens";
import type { Sealed } from "#server/security/Sealed";
import * as Support from "#server/Support";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const Written = Schema.Struct({
  customer: Schema.String,
  parts: Schema.Record(
    Schema.String,
    Schema.Record(Schema.String, Schema.Array(Schema.Record(Schema.String, Schema.Unknown))),
  ),
});

const fileOf = (id: CustomerId, parts: ReadonlyArray<DataPart> = DataPart.literals) =>
  Effect.map(operation(withAccount(id)(CustomerData.file(parts))), ({ content }) => new TextDecoder().decode(content));

const invoiced = (id: CustomerId, amount: number) =>
  World.onAccount(
    id,
    Invoices.raise({
      lines: [
        { kind: "manual", description: "Work", amount: Amount.Amount.make(amount), taxable: false, taxClassId: null },
      ],
      due: World.begin,
    }),
  );

/** Stands for what is sealed, as only its bytes matter here. */

layer(World.layer, { buildPerTest: true })("What is kept about a customer", (test) => {
  test.effect("is one file of the parts that are asked for, with nothing of other customers", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const other = yield* World.addCustomer("Grace Hopper");
      const own = yield* invoiced(id, 1000);
      yield* invoiced(other.id, 2000);

      const all = yield* Effect.orDie(Schema.decodeEffect(Schema.fromJsonString(Written))(yield* fileOf(id)));
      assert.deepStrictEqual(Record.keys(all.parts), [
        "profile",
        "orders",
        "services",
        "domains",
        "billing",
        "support",
        "projects",
        "mails",
        "activity",
        "notes",
        "assessments",
      ]);
      assert.deepStrictEqual(
        Array.map(all.parts["billing"]?.["invoices"] ?? [], (invoice) => invoice["id"]),
        [own.id],
      );
      assert.deepStrictEqual(
        Array.map(all.parts["profile"]?.["customer"] ?? [], (customer) => customer["id"]),
        [id],
      );

      const some = yield* Effect.orDie(
        Schema.decodeEffect(Schema.fromJsonString(Written))(yield* fileOf(id, ["billing"])),
      );
      assert.deepStrictEqual(Record.keys(some.parts), ["billing"]);
    }),
  );

  test.effect("is a document as well, with the main facts of each record", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const other = yield* World.addCustomer("Grace Hopper");
      yield* invoiced(id, 1000);
      yield* invoiced(other.id, 2000);
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { order } = yield* World.order(id, { products: [World.cartProduct(plan)] });
      const departmentId = yield* Desk.addDepartment("Support");
      const ticket = yield* World.onAccount(
        id,
        Support.open({ ...Desk.question, message: "Is **this** all?", departmentId }, []),
      );
      yield* World.onAccount(id, CustomerNotes.add({ text: "Pays late", sticky: false }));

      const { name, printable } = yield* World.onAccount(id, Documents.dataSheet(openParts));
      assert.strictEqual(name, "Ada-Lovelace-2025-01-15");
      const sheet = printable.sheets[0];
      assert.deepStrictEqual(
        Array.map(sheet.items?.rows ?? [], ([part]) => part),
        Array.map(openParts, (part) => en.vocabulary.dataPart[part]),
      );
      const rowsOf = (title: string) =>
        Array.flatMap(sheet.further, (one) => (one.title === title ? one.table.rows : []));
      const today = "15 Jan 2025";
      assert.deepStrictEqual(rowsOf("Orders"), [[order.number, today, "Pending", "US$10.00"]]);
      assert.deepStrictEqual(rowsOf("Services"), [["Plan 1", "example.com", "Pending", today, "US$10.00"]]);
      assert.deepStrictEqual(
        Array.map(rowsOf("Invoices"), ([, ...facts]) => facts),
        Array.replicate([today, today, "Unpaid", "US$10.00"], 2),
        "nothing of the other customer",
      );
      assert.deepStrictEqual(rowsOf("Tickets"), [[ticket.number, "No mail", "Unanswered", today]]);
      assert.deepStrictEqual(
        Array.map(sheet.talk, ({ name: who, text }) => [who, text]),
        [[`${ticket.number} · Ada Lovelace`, "Is this all?"]],
      );
      assert.isFalse(String.includes("Pays late")(yield* Schema.encodeEffect(World.Printed)(printable)));
    }),
  );

  test.effect("never has a secret, and the log says who took which parts", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const owner = yield* World.ownerOf(id);
      yield* operation(
        Effect.gen(function* () {
          const writer = yield* Writer;
          yield* writer
            .update(tables.users)
            .set({
              passwordHash: "hash-of-the-password",
              passwordSince: yield* DateTime.now,
              totpSecret: Brand.nominal<Sealed<"totp">>()(new TextEncoder().encode("totp-secret")),
              totpSince: yield* DateTime.now,
              phonePin: Brand.nominal<Sealed<"phonePin">>()(new TextEncoder().encode("pin-4711")),
            })
            .where(eq(tables.users.id, owner.id));
          const stored = yield* PaymentTokens.stored(Redacted.make("pm_secret_token"));
          yield* writer
            .insert(tables.payMethods)
            .values({ customerId: id, gateway: "stripe", ...stored, label: "Visa •••• 4242", position: 0 });
        }),
      );

      const text = yield* fileOf(id, ["profile"]);
      const secrets = [
        "hash-of-the-password",
        "totp-secret",
        "pin-4711",
        "pm_secret_token",
        "password",
        "token",
        "totp_secret",
      ];
      for (const secret of secrets) {
        assert.isFalse(String.includes(secret)(text), secret);
      }
      assert.isTrue(String.includes("Visa •••• 4242")(text));
      assert.isTrue(String.includes(owner.id)(text));

      const { read } = yield* Database;
      const logged = yield* read.query.activities.findMany({ where: { customerId: id } });
      assert.isTrue(
        Array.some(
          logged,
          ({ activity }) =>
            Schema.is(Activity)(activity) &&
            activity._tag === "CustomerDataExported" &&
            Array.join(activity.parts, ",") === "profile",
        ),
      );
    }),
  );
});
