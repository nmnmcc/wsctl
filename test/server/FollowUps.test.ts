/** Mails that go out by themselves: who gets one next, what became of the others, and who answered. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Result, Schema, String, Struct } from "effect";

import { anyCustomer, anyService } from "#domain/Conditions";
import { FollowUpInput, type FollowUpPlan, type Moment } from "#domain/FollowUps";
import type { FollowUpId } from "#domain/Ids";
import { RecordId } from "#domain/Matter";
import { usualSender } from "#domain/Message";
import { Line } from "#domain/Text";
import * as Carts from "#server/Carts";
import * as FollowUps from "#server/FollowUps";
import * as Holds from "#server/Holds";
import * as Incoming from "#server/Incoming";
import { inquiry, known, operation, withAccount } from "#server/Operation";

import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const input = (moment: Moment, values: Partial<FollowUpInput> = {}): FollowUpInput => ({
  name: "Welcome",
  enabled: true,
  conditions: { moment, customers: anyCustomer },
  draft: { en: { subject: "News", body: "{{greeting}}\n\nSomething is new." } },
  sender: usualSender,
  substitute: null,
  kind: "notice",
  ...values,
});

const registered = (days: number, values: Partial<FollowUpInput> = {}) => input({ _tag: "Registered", days }, values);

/** Whom a mail is planned for, and on which day. */
const said = ({ mails }: FollowUpPlan) => Array.map(mails, ({ customer, on }) => `${on} ${customer.name}`);
const planOf = (id: FollowUpId) => Effect.map(inquiry(FollowUps.plan(id)), said);

/** What became of the mails, with the day of each. */
const historyOf = (id: FollowUpId, filter: Parameters<typeof FollowUps.history>[1] = {}) =>
  Effect.map(inquiry(FollowUps.history(id, filter)), ({ entries }) =>
    Array.map(entries, ({ customer, on, passedOver, state }) => [on, customer.name, state, passedOver]),
  );

/** With what an operation ends that cannot be done. */
const tagOf = <A, R>(effect: Effect.Effect<A, { readonly _tag: string }, R>) =>
  Effect.map(Effect.flip(effect), ({ _tag }) => _tag);

const at = (day: string) => ({ createdAt: DateTime.makeUnsafe(`${day}T12:00:00Z`) });

layer(Post.layer, { buildPerTest: true })("The plan of a follow-up", (test) => {
  test.effect("has everybody whose day comes, by what is known today", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Grace", at("2025-01-14"));
      yield* World.addCustomer("Alan", at("2025-01-10"));
      yield* World.addCustomer("Old", at("2024-12-01"));
      const id = yield* operation(FollowUps.add(registered(7)));
      assert.deepStrictEqual(yield* planOf(id), ["2025-01-17 Alan", "2025-01-21 Grace"]);

      // The next renewal is known, and those after it are not.
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const ada = yield* World.addCustomer("Ada", at("2024-01-01"));
      yield* World.running(ada.id, plan);
      const soon = yield* operation(FollowUps.add(input({ _tag: "Renewal", days: 5, of: anyService })));
      const { mails, number } = yield* inquiry(FollowUps.plan(soon));
      assert.strictEqual(number, 1);
      World.isWith(mails[0], { on: "2025-02-10" });
      assert.isNotNull(mails[0]?.service);

      yield* World.liveThrough("2025-01-17");
      assert.deepStrictEqual(yield* planOf(id), ["2025-01-21 Grace"]);
      assert.deepStrictEqual(yield* historyOf(id), [["2025-01-17", "Alan", "sent", null]]);
    }),
  );

  test.effect("asks for the money of an order only as long as it is missing, and leads to its invoice", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const other = yield* World.addProduct({ prices: { monthly: 1000 } });
      const ordering = Effect.fnUntraced(function* (name: string, product: typeof plan = plan) {
        const { id: customerId, email } = yield* World.addCustomer(name);
        const { invoice } = yield* World.order(customerId, { products: [World.cartProduct(product)] });
        return { email, invoice };
      });
      const draft = { en: { subject: "Still there?", body: "{{greeting}}\n\n{{invoice}}: {{balance}}\n\n{{link}}" } };
      const of = { ...anyService, products: [plan] };
      const id = yield* operation(FollowUps.add(input({ _tag: "Unpaid", days: 3, of }, { draft })));
      const grace = yield* ordering("Grace");
      const alan = yield* ordering("Alan");
      const ada = yield* ordering("Ada");
      yield* ordering("Mary", other);
      assert.deepStrictEqual(yield* planOf(id), ["2025-01-18 Grace", "2025-01-18 Alan", "2025-01-18 Ada"]);

      yield* World.pay(alan.invoice, "alan");
      yield* operation(withAccount(ada.invoice.customerId)(Holds.put(ada.invoice.id, { _tag: "Collections" })));
      yield* Post.clear;
      yield* World.liveThrough("2025-01-18");
      assert.deepStrictEqual(yield* historyOf(id), [["2025-01-18", "Grace", "sent", null]]);
      const asking = Array.filter(yield* Post.letters, ({ subject }) => subject === "Still there?");
      assert.deepStrictEqual(Array.map(asking, Struct.get("recipient")), [grace.email]);
      assert.include(asking[0]?.text, `/invoices/${grace.invoice.id}`);

      // Each order brings one mail, however long it stays unpaid.
      yield* World.liveThrough("2025-01-19");
      assert.lengthOf(yield* historyOf(id), 1);
    }),
  );

  test.effect("reminds of a cart that its owner has left, once, and only whoever wants such mails", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const filling = Effect.fnUntraced(function* (name: string, marketing: "all" | "none" = "all") {
        const { id: customerId, email } = yield* World.addCustomer(name, { marketing });
        const { id: ownerId } = yield* World.ownerOf(customerId);
        const { domain: _, ...product } = World.cartProduct(plan);
        const fill = (quantity: number) =>
          World.onAccount(
            customerId,
            Carts.keep(ownerId, {
              items: [
                {
                  id: "one",
                  product: { ...product, domain: null, quantity },
                  shelf: null,
                  name: { text: Line.make("Starter"), language: "en" },
                },
              ],
              domains: [Struct.omit(World.cartDomain(`${String.toLowerCase(name)}.com`), ["authCode"])],
              promotion: null,
            }),
          );
        yield* fill(1);
        return { customerId, email, fill };
      });
      const moment = { _tag: "CartLeft", days: 2 } as const;
      // A cart is no contract, so that the mail about it is an offer and never a notice.
      assert.isTrue(Result.isFailure(Schema.decodeResult(Schema.toType(FollowUpInput))(input(moment))));
      const draft = { en: { subject: "Still interested?", body: "{{greeting}}\n\n{{holdings}}\n\n{{link}}" } };
      const id = yield* operation(FollowUps.add(input(moment, { draft, kind: "offer" })));
      const grace = yield* filling("Grace");
      const alan = yield* filling("Alan");
      const ada = yield* filling("Ada");
      yield* filling("Mary", "none");
      assert.deepStrictEqual(yield* planOf(id), ["2025-01-17 Grace", "2025-01-17 Alan", "2025-01-17 Ada"]);

      yield* World.liveThrough("2025-01-16");
      // Whoever goes on with it is not reminded yet, and whoever orders not at all.
      yield* alan.fill(2);
      yield* World.asCustomer(ada.customerId)(
        World.order(ada.customerId, {
          products: [{ ...World.cartProduct(plan), domain: null }],
          domains: [World.cartDomain("ada.com")],
        }),
      );
      yield* Post.clear;
      yield* World.liveThrough("2025-01-17");
      assert.deepStrictEqual(yield* historyOf(id), [["2025-01-17", "Grace", "sent", null]]);
      const { subject, text } = yield* Post.letterTo(grace.email);
      assert.strictEqual(subject, "Still interested?");
      assert.include(text, "Plan 1 and grace.com");
      assert.include(text, "/checkout?own=yes");

      yield* grace.fill(3);
      yield* World.liveThrough("2025-01-18");
      yield* World.liveThrough("2025-01-25");
      assert.deepStrictEqual(yield* historyOf(id), [
        ["2025-01-18", "Alan", "sent", null],
        ["2025-01-17", "Grace", "sent", null],
      ]);
    }),
  );

  test.effect("reaches whoever has no text in their language in the one that stands in", () =>
    Effect.gen(function* () {
      const { email } = yield* World.addCustomer("Hanako", { ...at("2025-01-15"), language: "ja" });
      const draft = { en: { subject: "News", body: "New." }, de: { subject: "Neues", body: "Neu." } };
      yield* operation(FollowUps.add(registered(1, { draft, substitute: "de" })));
      yield* World.liveThrough("2025-01-16");
      World.isWith(yield* Post.letterTo(email), { language: "de", subject: "Neues" });
    }),
  );

  test.effect("is that of a form before it is saved, without what has gone out already", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Grace", at("2025-01-14"));
      const outlook = (days: number, id: FollowUpId | null) => {
        const { conditions, kind } = registered(days);
        return Effect.map(inquiry(FollowUps.outlook({ conditions, kind, id })), said);
      };
      assert.deepStrictEqual(yield* outlook(2, null), ["2025-01-16 Grace"]);
      assert.isEmpty(yield* outlook(90, null), "nobody looks further than sixty days");
      const id = yield* operation(FollowUps.add(registered(2)));
      yield* World.liveThrough("2025-01-16");
      assert.deepStrictEqual(yield* outlook(4, null), ["2025-01-18 Grace"]);
      assert.isEmpty(yield* outlook(4, id));
    }),
  );

  test.effect("leaves out whom staff skip, until they take that back or the day has passed", () =>
    Effect.gen(function* () {
      const grace = yield* World.addCustomer("Grace", at("2025-01-14"));
      yield* World.addCustomer("Alan", at("2025-01-15"));
      const id = yield* operation(FollowUps.add(registered(3)));
      const skip = (event: string) => operation(FollowUps.skip(id, event));

      yield* skip(grace.id);
      assert.deepStrictEqual(yield* planOf(id), ["2025-01-18 Alan"]);
      const { entries } = yield* inquiry(FollowUps.history(id, {}));
      const { id: mail } = yield* known(Effect.succeed(entries[0]));
      assert.deepStrictEqual(yield* historyOf(id), [["2025-01-17", "Grace", "skipped", "staff"]]);
      assert.strictEqual(yield* tagOf(skip(grace.id)), "NotFound");
      assert.strictEqual(yield* tagOf(skip("somebody")), "NotFound");

      yield* operation(FollowUps.restore(id, mail));
      assert.lengthOf(yield* planOf(id), 2);
      yield* skip(grace.id);
      yield* World.liveThrough("2025-01-18");
      const skipped = yield* inquiry(FollowUps.history(id, { state: "skipped" }));
      const late = yield* known(Effect.succeed(skipped.entries[0]));
      assert.strictEqual(yield* tagOf(operation(FollowUps.restore(id, late.id))), "NotFound");
      assert.deepStrictEqual(
        Array.map(yield* Post.letters, ({ to }) => to.name),
        ["Alan"],
      );
      World.isWith(yield* inquiry(FollowUps.find(id)), {
        progress: { ordered: 0, sent: 1, returned: 0, failed: 0, skipped: 1 },
        answered: 0,
      });
    }),
  );

  test.effect("is empty as long as the mail is off, and begins anew once it is on again", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Grace", at("2025-01-14"));
      const id = yield* operation(FollowUps.add(registered(3)));
      const turn = (enabled: boolean) => operation(FollowUps.turn(id, enabled));
      yield* turn(false);
      assert.isEmpty(yield* planOf(id));
      yield* World.liveThrough("2025-01-17");
      yield* World.liveThrough("2025-01-18");
      yield* World.addCustomer("Alan", at("2025-01-18"));
      yield* turn(true);
      assert.deepStrictEqual(yield* planOf(id), ["2025-01-21 Alan"], "Grace is not made up for");
      World.isWith(yield* inquiry(FollowUps.find(id)), { since: "2025-01-18", enabled: true });
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("An answer to a follow-up", (test) => {
  test.effect("stands beside the mail, for whoever may see the ticket", () =>
    Effect.gen(function* () {
      yield* Desk.addDepartment("Support", { email: Post.desk });
      yield* World.addCustomer("Grace", at("2025-01-14"));
      yield* World.addCustomer("Alan", at("2025-01-14"));
      const id = yield* operation(FollowUps.add(registered(1)));
      yield* World.liveThrough("2025-01-15");
      const letter = yield* known(Effect.succeed((yield* Post.letters)[0]));
      yield* Post.receive({ from: letter.recipient, subject: "Re: News", headers: Post.answering(letter) });

      const answered = yield* inquiry(FollowUps.history(id, { only: "answered" }));
      assert.lengthOf(answered.entries, 1);
      const entry = yield* known(Effect.succeed(answered.entries[0]));
      const arrived = yield* inquiry(Incoming.list({}));
      const arrival = yield* known(Effect.succeed(arrived.entries[0]));
      World.isWith(entry.answer ?? undefined, { ...arrival.ticket });
      const { entry: read } = yield* inquiry(Incoming.view(RecordId.make(arrival.id)));
      assert.deepStrictEqual(read.answers?.id, entry.mailId);
      World.isWith(yield* inquiry(FollowUps.find(id)), { answered: 1 });

      // Somebody has to be allowed everything.
      yield* Desk.addAdmin("Root");
      const seller = Desk.asAdmin(yield* Desk.addColleague("Sally", ["customers"]));
      assert.isEmpty((yield* seller(inquiry(FollowUps.history(id, { only: "answered" })))).entries);
      World.isWith(yield* seller(inquiry(FollowUps.find(id))), { answered: 0 });
    }),
  );

  test.effect("is none if a header names a mail that never was", () =>
    Effect.gen(function* () {
      yield* Desk.addDepartment("Support", { email: Post.desk });
      const grace = yield* World.addCustomer("Grace");
      const headers = [`In-Reply-To: ${Post.named(`${Post.someMail}.YWRh`)}`];
      yield* Post.receive({ from: grace.email, headers });
      const [entry] = (yield* inquiry(Incoming.list({}))).entries;
      World.isWith(entry, { outcome: "opened" });
    }),
  );
});
