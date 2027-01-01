/** From whom mailings come, and whom they mean by conditions that staff have kept. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Duration, Effect, Struct } from "effect";
import { TestClock } from "effect/testing";

import type { CampaignInput } from "#domain/Campaigns";
import { anyCustomer } from "#domain/Conditions";
import { type Sender, usualSender } from "#domain/Message";
import { usualDelivery } from "#domain/Templates";
import { Email } from "#domain/Text";
import * as Campaigns from "#server/Campaigns";
import * as ConditionSets from "#server/ConditionSets";
import * as FollowUps from "#server/FollowUps";
import { inquiry, operation } from "#server/Operation";
import * as Senders from "#server/Senders";
import * as Templates from "#server/Templates";

import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const news: Sender = { name: "Host News", address: Email.make("news@host.example") };
const draft = { en: { subject: "News", body: "Something is new." } };

const campaign = (sender: Sender): CampaignInput => ({
  name: "Spring",
  sender,
  conditions: anyCustomer,
  draft,
  kind: "notice",
  substitute: null,
  promotionId: null,
  portion: 10,
  minutes: 5,
  failureLimit: null,
});

/** Lets the mails of a template come from somebody. */
const template = ({ address, name }: Sender) =>
  operation(
    Templates.deliver("Welcome", { ...usualDelivery, senderName: name, senderAddress: address, files: [] }, []),
  );

const sent = Effect.map(Post.letters, Array.map(Struct.get("from")));

layer(Post.layer, { buildPerTest: true })("Mailings", (test) => {
  test.effect("come from a sender that a mail template has, and from no other", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Ada");
      World.isWith(yield* Effect.flip(operation(Campaigns.add(campaign(news)))), { rule: "sender_not_offered" });
      yield* template(news);
      assert.deepStrictEqual(Array.map(yield* inquiry(Senders.offered), Struct.get("sender")), [usualSender, news]);

      const id = yield* operation(Campaigns.add(campaign(news)));
      // The template gets the usual sender back, but what a mailing has, it keeps.
      yield* template(usualSender);
      yield* operation(Campaigns.edit(id, campaign(news)));
      const copy = yield* operation(Campaigns.copy(id, { as: "draft" }));
      World.isWith(yield* inquiry(Campaigns.find(copy)), { sender: news });
      World.isWith(yield* Effect.flip(operation(Campaigns.edit(id, campaign({ ...news, name: "Boss" })))), {
        rule: "sender_not_offered",
      });

      yield* operation(Campaigns.start(id, null));
      yield* TestClock.adjust(Duration.minutes(2));
      yield* Campaigns.advance;
      yield* World.work;
      assert.deepStrictEqual(yield* sent, [news]);
      World.isWith(yield* Post.onlyLetter, { replyTo: news.address });
    }),
  );

  test.effect("that go out by themselves have a sender as well", () =>
    Effect.gen(function* () {
      yield* template(news);
      const followUp = {
        name: "Welcome",
        enabled: true,
        sender: news,
        conditions: { moment: { _tag: "Registered", days: 1 }, customers: anyCustomer },
        draft,
        substitute: null,
        kind: "notice",
      } as const;
      yield* operation(FollowUps.add(followUp));
      World.isWith(yield* Effect.flip(operation(FollowUps.add({ ...followUp, sender: { ...news, address: null } }))), {
        rule: "sender_not_offered",
      });
      yield* World.addCustomer("Ada", { createdAt: DateTime.makeUnsafe("2025-01-15T12:00:00Z") });
      yield* World.liveThrough("2025-01-16");
      assert.deepStrictEqual(yield* sent, [news]);
    }),
  );

  test.effect("can begin with conditions that were kept under a name", () =>
    Effect.gen(function* () {
      const list = inquiry(ConditionSets.list);
      const active = { ...anyCustomer, statuses: ["active"] } as const;
      const id = yield* operation(ConditionSets.keep({ name: "Active", conditions: anyCustomer }));
      yield* operation(ConditionSets.keep({ name: "Everybody", conditions: anyCustomer }));
      // The same name means the same conditions, and those of the last time.
      assert.strictEqual(yield* operation(ConditionSets.keep({ name: "Active", conditions: active })), id);
      assert.deepStrictEqual(
        Array.map(yield* list, ({ conditions, name }) => [name, conditions.statuses]),
        [
          ["Active", ["active"]],
          ["Everybody", []],
        ],
      );
      yield* operation(ConditionSets.remove(id));
      assert.deepStrictEqual(Array.map(yield* list, Struct.get("name")), ["Everybody"]);
      assert.strictEqual((yield* Effect.flip(operation(ConditionSets.remove(id))))._tag, "NotFound");
    }),
  );
});
