/** What npm says of newer versions of the plugins that come from there. */
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, HashMap, Layer, Option, Struct } from "effect";

import { Http } from "#server/modules/Http";
import { inquiry } from "#server/Operation";
import * as PluginReleases from "#server/PluginReleases";
import * as Plugins from "#server/Plugins";
import * as Loader from "#server/plugins/Loader";

import packageJson from "../../package.json" with { type: "json" };
import { simulate } from "../support/http.ts";
import * as World from "../support/world.ts";

/** What npm knows, by the path that is asked for. */
const known: Readonly<Record<string, string>> = {
  "/%40acme%2Fwsctl-points/latest": `{"version":"1.10.0","peerDependencies":{"@nmnmcc/wsctl":"${packageJson.version}"}}`,
  "/wsctl-old/latest": `{"version":"2.0.0","peerDependencies":{"@nmnmcc/wsctl":"^99.0.0"}}`,
};
const gone = "/wsctl-gone/latest";

/** The plugins that come with wsctl, and some that somebody has installed. */
const withOthers = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const all = yield* Loader.Plugins;
    const [first] = all;
    assert.isDefined(first);
    const installed = (origin: string, source: "archive" | "directory" | "npm"): Loader.Loaded => ({
      ...first,
      origin,
      source,
      version: "1.9.0",
    });
    return yield* Effect.provideService(effect, Loader.Plugins, [
      installed("@acme/wsctl-points", "npm"),
      installed("wsctl-old", "npm"),
      installed("wsctl-gone", "npm"),
      // Somebody else may have a package of that name at npm.
      installed("wsctl-ours", "archive"),
      installed("/srv/wsctl-here", "directory"),
    ]);
  });

/** Asks npm for all of them, and says what was asked for and what is known then. */
const looked = Effect.gen(function* () {
  const { http, received } = yield* simulate(({ url: { pathname } }) => {
    const body = known[pathname];
    return body === undefined ? { status: pathname === gone ? 502 : 404, body: "" } : { status: 200, body };
  });
  const services = yield* Layer.build(http);
  const newest = yield* PluginReleases.look.pipe(Effect.provideService(Http, Context.get(services, Http)), withOthers);
  return { newest, asked: Array.map(yield* received, ({ url }) => url.href) };
});

layer(World.layer, { buildPerTest: true })("Newer versions of plugins", (test) => {
  test.effect("are asked of npm for what comes from there, and told of beside what is loaded", () =>
    Effect.gen(function* () {
      const { asked, newest } = yield* looked;
      assert.deepStrictEqual(asked, [
        "https://registry.npmjs.org/%40acme%2Fwsctl-points/latest",
        "https://registry.npmjs.org/wsctl-old/latest",
        "https://registry.npmjs.org/wsctl-gone/latest",
      ]);
      const listed = yield* inquiry(Plugins.list).pipe(
        Effect.provideService(PluginReleases.PluginReleases, {
          newest: Effect.succeed(newest),
          askedAt: Effect.succeed(null),
        }),
        withOthers,
      );
      assert.deepStrictEqual(Array.map(listed.plugins, Struct.get("newer")), [
        { version: "1.10.0", isFit: true },
        { version: "2.0.0", isFit: false },
        null,
        null,
        null,
      ]);
      // What is newer already than what npm has is no reason to go back.
      assert.isNull(PluginReleases.newerOf(newest, { origin: "@acme/wsctl-points", version: "1.10.0" }));
      assert.isNull(PluginReleases.newerOf(newest, { origin: "@acme/wsctl-points", version: "2.0.0-beta.1" }));
    }),
  );

  test.effect("are not asked for while the operator does not want it", () =>
    Effect.gen(function* () {
      yield* World.setRules({ askForPlugins: false });
      const { asked, newest } = yield* looked;
      assert.deepStrictEqual(asked, []);
      assert.isTrue(HashMap.isEmpty(newest));
      assert.isTrue(Option.isNone(HashMap.get(newest, "wsctl-old")));
    }),
  );
});
