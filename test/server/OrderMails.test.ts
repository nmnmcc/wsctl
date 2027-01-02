/** What whoever has ordered something reads of it: one mail for one order, with where the money goes and what comes next. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, String, Struct } from "effect";

import { Amount } from "#domain/Amount";
import type { CartDomain } from "#domain/Cart";
import { Consequence } from "#domain/Consequences";
import type { CustomerId } from "#domain/Ids";
import type { Message } from "#domain/Message";
import { Email } from "#domain/Text";
import { foreseen } from "#server/Consequences";
import * as Ledger from "#server/Ledger";
import { Enclosures } from "#server/mail/Enclosures";
import { operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as Payments from "#server/Payments";
import * as ServiceChanges from "#server/ServiceChanges";
import * as Templates from "#server/Templates";

import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const payers = Email.make("buchhaltung@example.com");
const makers = Email.make("technik@example.com");

/** An invoice has a file of its own, as with the documents that wsctl makes. */
const enclosed = ({ _tag }: Message) =>
  Effect.succeed({
    awaits: [],
    make: Effect.succeed(
      _tag === "InvoiceCreated" ? [{ name: "invoice.pdf", type: "application/pdf", content: new Uint8Array() }] : [],
    ),
  });

const send = Effect.provideService(Post.send, Enclosures, enclosed);

/** An account with somebody for the money and somebody for the machines, which pays from its bank. */
const accountWith = Effect.fnUntraced(function* (values: Parameters<typeof World.addCustomer>[1]) {
  yield* Payments.saveGateway({ name: "banktransfer", enabled: true, settings: World.bankAccount });
  const customer = yield* World.addCustomer("Asha Rao", values);
  yield* Desk.addContact(customer.id, { email: payers, name: "Kim", copies: ["invoice"] });
  yield* Desk.addContact(customer.id, { email: makers, name: "Jo", copies: ["product"] });
  return customer;
});
const account = accountWith({});

const order = (id: CustomerId, domains: ReadonlyArray<CartDomain> = []) =>
  Effect.gen(function* () {
    const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
    return yield* World.onAccount(
      id,
      Orders.place({
        cart: {
          products: [World.cartProduct(plan)],
          domains,
          renewals: [],
          renewedServices: [],
          renewedNames: [],
          promotion: null,
        },
        registrant: World.registrant,
        gateway: "banktransfer",
        notes: "",
        referrer: null,
      }),
    );
  });

/** What each has got, by the beginning of its subject, and the files with it. */
const got = Effect.map(
  Post.letters,
  Array.map(({ enclosures, recipient, subject }) => ({
    recipient,
    about: String.replace(/[ ,].*$/u, "")(subject),
    files: Array.map(enclosures, Struct.get("name")),
  })),
);

layer(Post.layer, { buildPerTest: true })("Whoever has ordered something", (test) => {
  test.effect("gets one mail that says all of it, and who only pays gets the invoice", () =>
    Effect.gen(function* () {
      const { email, id } = yield* account;
      const { invoice, order: placed } = yield* order(id);
      yield* send;
      assert.sameDeepMembers(yield* got, [
        { recipient: email, about: "Order", files: ["invoice.pdf"] },
        { recipient: payers, about: "Invoice", files: ["invoice.pdf"] },
        { recipient: makers, about: "Order", files: [] },
      ]);
      const { text } = yield* Post.letterTo(email);
      const reference = `Payment reference: ${invoice.number ?? ""}`;
      for (const said of [
        "Hello Asha Rao,\n\nThank you for your order.",
        "Balance due: US$10.00",
        "Due date: ",
        "Account holder: Example Hosting\nIBAN: DE02 1203 0000 0000 2020 51\n",
        reference,
        "Setup follows as soon as the payment has arrived.",
        `/orders/${placed.id}`,
      ])
        assert.include(text, said);
      assert.include((yield* Post.letterTo(payers)).text, reference);
    }),
  );

  test.effect("gets one mail as well for a change that staff make, from which they can withdraw", () =>
    Effect.gen(function* () {
      const { email, id } = yield* accountWith({ address: addressIn("DE") });
      yield* World.setRules({ withdrawals: [{ countries: ["EU"], days: 14, text: {} }] });
      const small = yield* World.addProduct({ prices: { monthly: 1000 } });
      const big = yield* World.addProduct({ prices: { monthly: 4000 } });
      yield* World.makeExchangeable(small, big);
      const service = yield* World.running(id, small);
      const backups = yield* World.addAddon(small, 300, 0);
      const change = { cycle: "monthly", quantity: 1, choices: [], starts: "paid" } as const;
      const changes = [
        { ...change, productId: big, addons: [] },
        { ...change, productId: small, addons: [{ productId: backups, quantity: 1 }] },
      ];
      for (const wanted of changes) {
        yield* send;
        yield* Post.clear;
        const made = World.onAccount(id, ServiceChanges.decide(service.id, wanted));
        const mails = Array.filter(yield* foreseen([id], made), Consequence.guards.Mails);
        assert.deepStrictEqual(mails, [{ _tag: "Mails", count: 2 }], "one is for who pays");
        yield* made;
        yield* send;
        assert.sameDeepMembers(Array.map(yield* got, Struct.pick(["about", "recipient"])), [
          { recipient: email, about: "Order" },
          { recipient: payers, about: "Invoice" },
          { recipient: makers, about: "Order" },
        ]);
      }
    }),
  );

  test.effect("reads which names nobody keeps until then, and what is left to do before others move here", () =>
    Effect.gen(function* () {
      const { email, id } = yield* account;
      yield* order(id, [
        World.cartDomain("good-bread.com"),
        World.cartDomain("first-mill.com", { kind: "transfer", authCode: "made-up code" }),
        World.cartDomain("old-mill.com", { kind: "transfer" }),
      ]);
      yield* send;
      const { text } = yield* Post.letterTo(email);
      for (const said of [
        "Neither registered nor reserved until then: good-bread.com\n",
        "Before the transfer of first-mill.com and old-mill.com, any transfer lock has to be removed",
        "The transfer code of old-mill.com is still needed, on the page of the domain.",
      ])
        assert.include(text, said);
      yield* Post.clear;
      yield* order(id);
      yield* send;
      const { text: plain } = yield* Post.letterTo(email);
      assert.notInclude(plain, "reserved");
      assert.notInclude(plain, "transfer lock");
    }),
  );

  test.effect("is told of the invoice by itself if the operator confirms no orders", () =>
    Effect.gen(function* () {
      const { email, id } = yield* account;
      yield* operation(Templates.change({ change: "off", messages: ["OrderConfirmation"] }));
      yield* order(id);
      yield* send;
      assert.sameDeepMembers(yield* got, [
        { recipient: email, about: "Invoice", files: ["invoice.pdf"] },
        { recipient: payers, about: "Invoice", files: ["invoice.pdf"] },
      ]);
    }),
  );

  test.effect("reads nothing of an invoice where that is not mailed, and nothing is left to do once it is paid", () =>
    Effect.gen(function* () {
      const { email, id } = yield* account;
      yield* World.setRules({ mailFirstInvoice: false });
      yield* order(id);
      yield* send;
      assert.sameDeepMembers(yield* got, [
        { recipient: email, about: "Order", files: [] },
        { recipient: makers, about: "Order", files: [] },
      ]);
      yield* Post.clear;
      yield* World.onAccount(id, Ledger.grant(Amount.make(5000), { _tag: "Adjusted", note: "For the trouble" }));
      yield* order(id);
      yield* send;
      const { text } = yield* Post.letterTo(makers);
      assert.notInclude(text, "Balance due");
      assert.notInclude(text, "IBAN");
      assert.notInclude(text, "Setup follows");
    }),
  );
});
