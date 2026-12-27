import { assert, layer } from "@effect/vitest";
import { Array, Effect, Predicate, Ref } from "effect";

import type { CustomerId } from "#domain/Ids";
import type { SiteRedirect } from "#domain/SiteRedirects";
import { Actor } from "#server/Actor";
import { Database } from "#server/database/Database";
import * as Provisioning from "#server/Provisioning";
import * as SiteRedirects from "#server/SiteRedirects";

import * as World from "../support/world.ts";

/** Acts as the person who owns the account. */
const asCustomer =
  (customerId: CustomerId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(World.ownerOf(customerId), ({ id }) =>
      Effect.provideService(effect, Actor, { _tag: "User", id, contactId: null, ip: "" }),
    );

const calls = Effect.flatMap(World.Outside, (outside) => Ref.get(outside.calls));

const to = (path: string, url: string): SiteRedirect => ({
  path,
  url: new URL(url),
  isPermanent: true,
  withRest: true,
});
const catalogue = to("/catalogue", "https://shop.example.org/2027");

const setting = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const service = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  return { customerId, subject: { customerId, id: service.id }, as: asCustomer(customerId) };
});

layer(World.layer, { buildPerTest: true })("The redirects of a website", (test) => {
  test.effect("are those of its panel, and change there, with an entry in the log", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      assert.isTrue((yield* Provisioning.abilities(subject)).redirects);
      assert.deepStrictEqual(yield* as(SiteRedirects.view(subject)), { redirects: [], canBeAlone: true });

      yield* as(SiteRedirects.change(subject, { removed: null, added: catalogue }));
      const moved = { ...catalogue, url: new URL("https://shop.example.org/2028"), isPermanent: false };
      yield* as(SiteRedirects.change(subject, { removed: catalogue, added: moved }));
      assert.deepStrictEqual((yield* as(SiteRedirects.view(subject)))?.redirects, [moved]);
      yield* as(SiteRedirects.change(subject, { removed: moved, added: null }));
      assert.deepStrictEqual((yield* as(SiteRedirects.view(subject)))?.redirects, []);

      assert.deepStrictEqual(Array.takeRight(yield* calls, 4), [
        "redirect example.com/catalogue",
        "redirect example.com/catalogue removed",
        "redirect example.com/catalogue",
        "redirect example.com/catalogue removed",
      ]);
      const logged = yield* Database.use(({ read }) =>
        read.query.activities.findMany({ orderBy: { id: "desc" }, limit: 3 }),
      );
      assert.deepStrictEqual(
        Array.map(logged, ({ activity, actor }) => [activity._tag, actor]),
        [
          ["SiteRedirectsChanged", "customer"],
          ["SiteRedirectsChanged", "customer"],
          ["SiteRedirectsChanged", "customer"],
        ],
      );
    }),
  );

  test.effect("neither stand in each other's way nor lead back to where they begin", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteRedirects.change(subject, { removed: null, added: catalogue }));
      const before = yield* calls;
      const failures = yield* Effect.forEach(
        [to("/catalogue", "https://example.org"), to("/", "https://www.example.com/start")],
        (added) => Effect.flip(as(SiteRedirects.change(subject, { removed: null, added }))),
      );
      assert.deepStrictEqual(
        Array.map(failures, (failure) => (Predicate.isTagged(failure, "Refused") ? failure.rule : failure._tag)),
        ["redirect_exists", "redirect_in_circle"],
      );
      assert.deepStrictEqual(yield* calls, before);
    }),
  );

  test.effect("stay as they are if the panel does not take the new one", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteRedirects.change(subject, { removed: null, added: catalogue }));
      const refused = { ...catalogue, url: new URL("https://refused.example") };
      const failure = yield* Effect.flip(as(SiteRedirects.change(subject, { removed: catalogue, added: refused })));
      assert.strictEqual(failure._tag, "ModuleError");
      assert.deepStrictEqual((yield* as(SiteRedirects.view(subject)))?.redirects, [catalogue]);
    }),
  );

  test.effect("are not there for others, nor is one that the panel does not list", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      const { id: other } = yield* World.addCustomer();
      const theirs = { customerId: other, id: subject.id };
      const before = yield* calls;
      const failures = yield* Effect.all([
        Effect.flip(as(SiteRedirects.change(subject, { removed: catalogue, added: null }))),
        Effect.flip(asCustomer(other)(SiteRedirects.view(theirs))),
        Effect.flip(asCustomer(other)(SiteRedirects.change(theirs, { removed: null, added: catalogue }))),
      ]);
      assert.deepStrictEqual(
        Array.map(failures, ({ _tag }) => _tag),
        ["NotFound", "NotFound", "NotFound"],
      );
      assert.deepStrictEqual(yield* calls, before);
    }),
  );
});
