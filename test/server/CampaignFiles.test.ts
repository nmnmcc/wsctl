/** Files that go along with the mails of a campaign, and campaigns that are templates for others. */
import { assert, layer } from "@effect/vitest";
import { Array, Deferred, Effect, Fiber, HashMap, Option, Ref, Stream, Struct } from "effect";
import { TestClock } from "effect/testing";

import type { CampaignFilter, CampaignInput } from "#domain/Campaigns";
import { anyCustomer } from "#domain/Conditions";
import type { CampaignId } from "#domain/Ids";
import { usualSender } from "#domain/Message";
import type { StoreInput } from "#domain/Stores";
import { maxAttachments } from "#domain/Support";
import * as Accounts from "#server/Accounts";
import { withFiles } from "#server/Attachments";
import * as Campaigns from "#server/Campaigns";
import { unreachable } from "#server/modules/ModuleError";
import { Scanner, type Scanning, type Verdict } from "#server/modules/Scanner";
import { inquiry, operation } from "#server/Operation";
import * as Scans from "#server/stores/Scans";
import * as Stores from "#server/stores/Stores";

import * as TestDatabase from "../support/database.ts";
import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as S3 from "../support/s3.ts";
import * as World from "../support/world.ts";

const input: CampaignInput = {
  name: "Spring",
  conditions: anyCustomer,
  draft: { en: { subject: "News", body: "{{greeting}}\n\nSomething is new." } },
  sender: usualSender,
  kind: "notice",
  substitute: null,
  promotionId: null,
  portion: 50,
  minutes: 5,
  failureLimit: null,
};

const add = operation(Campaigns.add(input));

const enclose = (id: CampaignId, ...names: ReadonlyArray<string>) =>
  withFiles(
    Array.map(names, (name) => Desk.upload(name, `This is ${name}`)),
    (files) => Campaigns.addFiles(id, files),
    "mails",
    "messages",
  );

const filesOf = (id: CampaignId) => Effect.map(inquiry(Campaigns.find(id)), Struct.get("files"));
const namesOf = (id: CampaignId) => Effect.map(filesOf(id), Array.map(Struct.get("name")));

const listed = (filter: CampaignFilter) =>
  Effect.map(inquiry(Campaigns.list(filter)), ({ entries }) => Array.map(entries, Struct.get("id")));

/** What each file of a campaign holds. */
const contentsOf = (id: CampaignId) =>
  Effect.flatMap(
    filesOf(id),
    Effect.forEach((file) =>
      Effect.flatMap(inquiry(Campaigns.file(id, file.id)), ({ content }) =>
        Stream.mkString(Stream.decodeText(content)),
      ),
    ),
  );

const advance = Effect.andThen(Campaigns.advance, World.work);
/** Starts a campaign, and lets all of it go out. */
const send = (id: CampaignId) =>
  Effect.gen(function* () {
    yield* operation(Campaigns.start(id, null));
    yield* TestClock.adjust("2 minutes");
    yield* advance;
  });

const enclosed = Effect.map(
  Post.letters,
  Array.map(({ enclosures, recipient }) => [
    recipient,
    ...Array.map(enclosures, ({ content, name }) => `${name}: ${new TextDecoder().decode(content)}`),
  ]),
);

const stateOf = (id: CampaignId) => Effect.map(inquiry(Campaigns.find(id)), Struct.get("status"));

const bucket: StoreInput = {
  name: "Frankfurt",
  service: "s3",
  settings: {
    ...S3.keys,
    endpoint: "https://s3.eu-central-1.example",
    region: "eu-central-1",
    pathStyle: false,
    bucket: "wsctl-files",
    prefix: "",
  },
};

layer(Post.layer, { buildPerTest: true })("The files of a campaign", (test) => {
  test.effect("go along with every mail, and stay as they are once it is sent", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const id = yield* add;
      yield* enclose(id, "plan.pdf", "old.pdf");
      yield* enclose(id, "prices.pdf");
      const [, old] = yield* filesOf(id);
      assert(old !== undefined);
      yield* operation(Campaigns.removeFile(id, old.id));
      yield* send(id);
      const both = ["plan.pdf: This is plan.pdf", "prices.pdf: This is prices.pdf"];
      assert.sameDeepMembers(yield* enclosed, [
        [ada.email, ...both],
        [bob.email, ...both],
      ]);

      const [plan] = yield* filesOf(id);
      assert(plan !== undefined);
      assert.strictEqual(yield* Desk.answerOf(enclose(id, "late.pdf")), "campaign_not_in_state");
      assert.strictEqual(yield* Desk.answerOf(operation(Campaigns.removeFile(id, plan.id))), "campaign_not_in_state");
      const other = yield* add;
      assert.strictEqual(yield* Desk.answerOf(inquiry(Campaigns.file(other, plan.id))), "NotFound");
      assert.strictEqual(yield* Desk.answerOf(operation(Campaigns.removeFile(other, plan.id))), "NotFound");
    }),
  );

  test.effect("are no more than go along with a mail", () =>
    Effect.gen(function* () {
      const id = yield* add;
      yield* enclose(id, ...Array.makeBy(maxAttachments, (index) => `${index}.pdf`));
      assert.strictEqual(yield* Desk.answerOf(enclose(id, "more.pdf")), "attachments_too_many");
      assert.lengthOf(yield* filesOf(id), maxAttachments);
      assert.lengthOf(yield* Desk.stored, maxAttachments);
    }),
  );

  test.effect("are there for a copy too, whatever becomes of the one before", () =>
    Effect.gen(function* () {
      const id = yield* add;
      yield* enclose(id, "plan.pdf");
      const copy = yield* operation(Campaigns.copy(id, { as: "draft" }));
      assert.lengthOf(yield* Desk.stored, 1);
      yield* operation(Campaigns.remove(id));
      yield* World.setDay("2090-01-01");
      yield* Stores.sweep;
      assert.deepStrictEqual(yield* contentsOf(copy), ["This is plan.pdf"]);

      yield* operation(Campaigns.remove(copy));
      yield* Stores.sweep;
      assert.deepStrictEqual(yield* Desk.stored, []);
    }),
  );

  test.effect("are found by a copy that is made while they move to another store", () =>
    Effect.gen(function* () {
      const id = yield* add;
      yield* enclose(id, "plan.pdf");
      const store = yield* Stores.add(bucket);
      const isCopied = yield* Deferred.make<void>();
      const isWaited = yield* Deferred.make<void>();
      const copying = yield* Effect.forkChild(
        operation(
          Effect.gen(function* () {
            const copy = yield* Campaigns.copy(id, { as: "draft" });
            yield* Deferred.succeed(isCopied, undefined);
            yield* Deferred.await(isWaited);
            return copy;
          }),
        ),
      );
      yield* Deferred.await(isCopied);
      yield* operation(
        Stores.saveHomes({
          attachments: null,
          mails: store,
          downloads: null,
          pictures: null,
          look: null,
          accounts: null,
          portraits: null,
          suppliers: null,
        }),
      );
      const moving = yield* Effect.forkChild(Stores.move("mails"));
      yield* TestDatabase.blocked;
      yield* Deferred.succeed(isWaited, undefined);
      const copy = yield* Fiber.join(copying);
      yield* Fiber.join(moving);
      assert.deepStrictEqual(yield* Desk.stored, []);
      assert.strictEqual(HashMap.size(yield* S3.ObjectStore.use(({ objects }) => Ref.get(objects))), 1);
      assert.deepStrictEqual(yield* contentsOf(id), ["This is plan.pdf"]);
      assert.deepStrictEqual(yield* contentsOf(copy), ["This is plan.pdf"]);
    }),
  );

  test.effect("have to be looked at before the campaign begins, as they would be missing in every mail", () =>
    Effect.gen(function* () {
      const says = yield* Ref.make<Option.Option<Verdict>>(Option.none());
      const scanning: Scanning = {
        scan: () =>
          Effect.flatMap(
            Ref.get(says),
            Option.match({ onNone: () => unreachable("ECONNREFUSED"), onSome: Effect.succeed }),
          ),
        about: Effect.succeed("Played 1.0"),
      };
      const scanned = Effect.provideService(Scanner, scanning);
      const ada = yield* World.addCustomer("Ada");
      const id = yield* add;
      yield* scanned(enclose(id, "plan.pdf"));
      const starting = operation(Campaigns.start(id, null));
      World.isWith(yield* Effect.flip(starting), { rule: "file_waiting", detail: "plan.pdf" });

      yield* Ref.set(says, Option.some({ _tag: "Found", what: "Win.Test.Harmful-1" }));
      yield* scanned(Scans.run);
      World.isWith(yield* Effect.flip(starting), { rule: "file_held", detail: "plan.pdf" });
      const { entries } = yield* inquiry(Scans.closed({}));
      assert.deepStrictEqual(Array.map(entries, Struct.get("place")), [{ _tag: "Campaign", id }]);

      yield* Effect.forEach(entries, ({ storedAs }) => operation(Scans.release(storedAs)));
      yield* send(id);
      assert.deepStrictEqual(yield* enclosed, [[ada.email, "plan.pdf: This is plan.pdf"]]);
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("A template for campaigns", (test) => {
  test.effect("is kept from any campaign, never goes out itself, and begins others with all that it has", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer("Ada");
      const sent = yield* add;
      yield* enclose(sent, "plan.pdf");
      yield* send(sent);
      const template = yield* operation(Campaigns.copy(sent, { as: "template" }));
      assert.strictEqual(yield* stateOf(template), "template");
      assert.strictEqual(yield* Desk.answerOf(operation(Campaigns.start(template, null))), "campaign_not_in_state");

      yield* operation(Campaigns.edit(template, { ...input, name: "Season" }));
      yield* enclose(template, "terms.pdf");
      const campaign = yield* operation(Campaigns.copy(template, { as: "draft" }));
      World.isWith(yield* inquiry(Campaigns.find(campaign)), { name: "Season", status: "draft" });
      yield* Post.clear;
      yield* send(campaign);
      assert.deepStrictEqual(yield* enclosed, [
        [ada.email, "plan.pdf: This is plan.pdf", "terms.pdf: This is terms.pdf"],
      ]);

      // What has begun with it stays when it is gone.
      yield* operation(Campaigns.remove(template));
      assert.deepStrictEqual(yield* namesOf(campaign), ["plan.pdf", "terms.pdf"]);
    }),
  );

  test.effect("is only listed for whoever looks for templates", () =>
    Effect.gen(function* () {
      const draft = yield* add;
      const template = yield* operation(Campaigns.copy(draft, { as: "template" }));
      assert.deepStrictEqual(yield* listed({}), [draft]);
      assert.deepStrictEqual(yield* listed({ stage: "draft" }), [draft]);
      assert.deepStrictEqual(yield* listed({ stage: "template" }), [template]);
      assert.deepStrictEqual(Array.map(yield* inquiry(Campaigns.newest({}, 5)), Struct.get("id")), [draft]);
    }),
  );

  test.effect("keeps what its conditions name", () =>
    Effect.gen(function* () {
      const { id: groupId } = yield* World.addGroup("Agencies", {});
      const draft = yield* operation(Campaigns.add({ ...input, conditions: { ...anyCustomer, groups: [groupId] } }));
      yield* operation(Campaigns.copy(draft, { as: "template" }));
      yield* operation(Campaigns.remove(draft));
      assert.strictEqual(yield* Desk.answerOf(operation(Accounts.removeGroup(groupId))), "in_use");
    }),
  );
});
