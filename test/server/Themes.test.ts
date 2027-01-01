/** Themes, and the look as a file: what comes of them for whoever sees the pages, and what is turned down. */
import { NodeServices } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import {
  Array,
  Cause,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Path,
  Redacted,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { Base64 } from "effect/encoding";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { SqlClient } from "effect/sql";

import { staffCookie } from "#domain/api/Access";
import type { AdminId } from "#domain/Ids";
import type { Grounds, GroundsByMode } from "#domain/Look";
import { ModuleName } from "#domain/Modules";
import { previewOf } from "#domain/Preview";
import * as Plugin from "#plugin/Plugin";
import { problemsOf } from "#plugin/Testing";
import * as Theme from "#plugin/Theme";
import { Changes } from "#server/database/Changes";
import * as Answers from "#server/http/Answers";
import { Assets } from "#server/http/Assets";
import { Backend } from "#server/http/Backend";
import * as Look from "#server/Look";
import * as LookPackages from "#server/LookPackages";
import { inquiry, office, operation } from "#server/Operation";
import * as Plugins from "#server/Plugins";
import { bundled } from "#server/plugins/Bundled";
import * as Enrolment from "#server/plugins/Enrolment";
import * as Installed from "#server/plugins/Installed";
import { Registry } from "#server/plugins/Registry";
import * as Sessions from "#server/Sessions";
import * as Settings from "#server/Settings";
import * as Themes from "#server/Themes";
import { schemeOf } from "#style/Colors";

import { addAdmin, answerOf, asAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const paper = ModuleName.make("paper");
const harbour = ModuleName.make("harbour");

const plain: GroundsByMode = {
  light: { base: "#eeeeee", surface: "#ffffff", ink: "#111111" },
  dark: { base: "#111111", surface: "#222222", ink: "#ffffff" },
};
const shop = (theme: Partial<Parameters<typeof Theme.make>[0]>) =>
  Plugin.make({
    name: "shop",
    texts: { en: { about: "The shop", themes: { shop: { label: "Shop", about: "Like the shop" } } } },
    provides: { themes: { shop: Theme.make({ color: "#7a3e1d", grounds: plain, ...theme }) } },
  });
const lightOn = (grounds: Partial<Grounds>) => shop({ grounds: { ...plain, light: { ...plain.light, ...grounds } } });

describe("A theme", () => {
  it("has a text that can be read on both of its grounds, and a typeface below its folder", () => {
    assert.isEmpty(problemsOf(shop({ typeface: "fonts/shop.woff2" })));
    assert.deepStrictEqual(problemsOf(lightOn({ ink: "#777777" })).length, 2);
    assert.include(Array.join(problemsOf(lightOn({ surface: "#999999" })), " "), "It needs 10 to 1.");
    for (const typeface of ["../shop.woff2", "/etc/shop.woff2", "fonts/shop.ttf", "https://example.com/a.woff2"]) {
      assert.lengthOf(problemsOf(shop({ typeface })), 1, typeface);
    }
  });

  layer(NodeServices.layer)((test) => {
    test.effect("comes with the typeface that it names, as the ones do that wsctl has", () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* files.makeTempDirectoryScoped();
        const told = Effect.fnUntraced(function* (theme: Plugin.Plugin) {
          const exit = yield* Effect.exit(Installed.complete(root, theme));
          return Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";
        });
        const lettered = shop({ typeface: "shop.woff2" });
        assert.strictEqual(yield* told(shop({})), "");
        assert.include(yield* told(lettered), "There is no typeface at");
        yield* files.writeFileString(path.join(root, "shop.woff2"), "wOFF, the older one");
        assert.include(yield* told(lettered), "is no typeface in the format WOFF2");
        yield* files.writeFileString(path.join(root, "shop.woff2"), "wOF2 and so on");
        assert.strictEqual(yield* told(lettered), "");
        for (const { directory, exported } of yield* Installed.bundledHere) {
          yield* Installed.complete(directory, yield* Effect.fromResult(exported));
        }
      }),
    );
  });
});

/** Nothing is built here, and no browser asks for scripts. */
const services = Layer.mergeAll(Backend.layer, Changes.layer, Assets.none).pipe(
  // The files are real, as the typeface of a theme is one.
  Layer.provideMerge(NodeServices.layer),
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provideMerge(World.layer),
);

/** What visitors get, and what somebody does who is signed in as staff. */
const browser = Effect.gen(function* () {
  const answer = yield* HttpRouter.toHttpEffect(Answers.layer);
  return (path: string, id: AdminId | null = null) =>
    Effect.gen(function* () {
      const cookie =
        id === null
          ? ""
          : `${staffCookie.key}=${Redacted.value(yield* operation(Sessions.begin({ _tag: "Admin", id }, ["password"])))}`;
      const request = new Request(`https://my.example.com${path}`, { headers: { "accept-language": "en", cookie } });
      const response = HttpServerResponse.toWeb(
        yield* Effect.provideService(answer, HttpServerRequest.HttpServerRequest, HttpServerRequest.fromWeb(request)),
      );
      return { status: response.status, bytes: yield* Effect.promise(() => response.bytes()) };
    }).pipe(Effect.map(({ bytes, status }) => ({ bytes, status, text: new TextDecoder().decode(bytes) })));
});

const inUse = Effect.flatMap(office, ({ settings }) => Themes.groundsOf(settings));

const groundsNamed = (name: ModuleName) => Effect.map(Registry, ({ theme }) => theme.get(name)?.nature.grounds ?? null);

const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 60"><title>Aoi</title></svg>`;
const takeLogo = (kind: "darkLogo" | "logo") =>
  Look.take(kind, { name: "aoi.svg", content: Stream.encodeText(Stream.succeed(logo)) });

/** Migrates as if the plugin with the themes was removed. Says why not, if it is refused. */
const without = (...forgotten: ReadonlyArray<string>) => {
  const others = Array.filter(bundled, ({ origin }) => origin !== "@nmnmcc/wsctl-themes");
  return SqlClient.SqlClient.use((sql) => Effect.exit(sql.withTransaction(Enrolment.run(others, forgotten)))).pipe(
    Effect.map((exit) => (Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "")),
  );
};

/** What waits to be published, without who wanted it. */
const waiting = Effect.map(inquiry(Settings.drafted), ({ changes }) => Array.map(changes, Struct.get("rule")));

layer(services, { buildPerTest: true })("The theme of the pages", (test) => {
  test.effect("is seen in the preview of the draft first, and by everyone once it is published", () =>
    Effect.gen(function* () {
      const root = yield* addAdmin("Root");
      const open = yield* browser;
      const { dark, light } = yield* Effect.orDie(Effect.fromNullishOr(yield* groundsNamed(paper)));
      yield* operation(Settings.draft({ theme: paper })).pipe(asAdmin(root));

      const shown = yield* open(previewOf({ page: "home", language: "en", mode: "light" }), root);
      assert.include(shown.text, `--base:light-dark(${light.base},${dark.base})`);
      assert.include(shown.text, "@layer theme{");
      assert.notInclude((yield* open("/")).text, "/look/theme.css");
      assert.notInclude((yield* open("/look/colors.css")).text, light.base);

      yield* operation(Settings.save({ theme: paper })).pipe(asAdmin(root));
      const page = (yield* open("/")).text;
      assert.include(page, `media="(prefers-color-scheme: light)" content="${light.surface}"`);
      assert.include(page, "/look/theme.css?v=");
      assert.include((yield* open("/look/colors.css")).text, `--base:light-dark(${light.base},${dark.base})`);
      assert.include((yield* open("/look/theme.css")).text, ".display");
    }),
  );

  test.effect("is that of wsctl for as long as its plugin is off", () =>
    Effect.gen(function* () {
      const open = yield* browser;
      const before = yield* open("/look/colors.css");
      yield* operation(Settings.save({ theme: harbour }));
      assert.deepStrictEqual(yield* inUse, yield* groundsNamed(harbour));
      const dressed = yield* open("/look/colors.css");
      assert.notStrictEqual(dressed.text, before.text);
      yield* Plugins.switchTo("themes", false);
      assert.isNull(yield* inUse);
      assert.strictEqual((yield* open("/look/colors.css")).text, before.text);
      assert.strictEqual((yield* open("/look/theme.css")).text, "");
      assert.isEmpty(yield* inquiry(Themes.list));
      yield* Plugins.switchTo("themes", true);
      assert.strictEqual((yield* open("/look/colors.css")).text, dressed.text);
    }),
  );

  test.effect("is one that there is, and does not go away while the rules name it", () =>
    Effect.gen(function* () {
      const nowhere = ModuleName.make("nowhere");
      assert.strictEqual(yield* answerOf(operation(Settings.save({ theme: nowhere }))), "theme_missing");
      assert.strictEqual(yield* answerOf(operation(Settings.draft({ theme: nowhere }))), "theme_missing");
      yield* operation(Settings.draft({ theme: paper }));
      // Nothing takes the place of a theme, so no word lets go of one that is named.
      assert.include(yield* without(), "paper");
      assert.include(yield* without("paper"), "paper");
      yield* operation(Settings.undo("theme"));
      assert.strictEqual(yield* without(), "");
    }),
  );

  test.effect("sets the pages in its typeface, unless the operator has sent one", () =>
    Effect.gen(function* () {
      const directory = Array.findFirst(
        yield* Installed.bundledHere,
        ({ origin }) => origin === "@nmnmcc/wsctl-themes",
      );
      const path = `${Option.getOrThrow(directory).directory}/fonts/noto-serif.woff2`;
      const registry = yield* Registry;
      const lettered = {
        ...registry,
        theme: new Map(
          Array.map([...registry.theme], ([name, module]) => [
            name,
            name === paper ? { ...module, typeface: { path, version: "1.0.0" } } : module,
          ]),
        ),
      };
      yield* Effect.gen(function* () {
        const open = yield* browser;
        yield* operation(Settings.save({ theme: paper }));
        const address = `/look/themes/paper/typeface`;
        assert.include((yield* open("/look/colors.css")).text, `${address}?v=`);
        const { bytes } = yield* open(address);
        assert.deepStrictEqual(bytes, yield* FileSystem.FileSystem.use(({ readFile }) => readFile(path)));
        assert.strictEqual((yield* open("/look/themes/harbour/typeface")).status, 404);
        assert.strictEqual((yield* open("/look/themes/..%2F..%2Fpackage.json/typeface")).status, 404);
        const typeface = yield* Look.take("typeface", { name: "own.woff2", content: Stream.succeed(bytes) });
        yield* operation(Settings.save({ typeface }));
        const { text } = yield* open("/look/colors.css");
        assert.notInclude(text, address);
        assert.include(text, typeface.id);
      }).pipe(Effect.provideService(Registry, lettered));
    }),
  );

  test.effect("is that of the mails too", () =>
    Effect.gen(function* () {
      const root = yield* addAdmin("Root");
      const open = yield* browser;
      yield* operation(Settings.draft({ theme: harbour })).pipe(asAdmin(root));
      const grounds = yield* groundsNamed(harbour);
      const { settings } = yield* office;
      const drawn = schemeOf({ color: settings.brandColor, palette: settings.brandPalette, grounds }, false);
      const { text } = yield* open(previewOf({ page: "mail", language: "en", mode: "light" }), root);
      assert.include(text, `background: ${drawn.main}`);
      assert.include(text, drawn.base);
      assert.include(text, `padding: 48px; background: ${drawn.surface}`);
    }),
  );
});

const json = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

layer(services, { buildPerTest: true })("The look as a file", (test) => {
  test.effect("brings an installation to the same look, by way of the draft", () =>
    Effect.gen(function* () {
      yield* operation(
        Settings.save({ theme: paper, brandColor: "#0a6549", logo: yield* takeLogo("logo"), companyName: "Aoi" }),
      );
      // What waits counts as well: it is what whoever exports the look sees there.
      yield* operation(
        Settings.draft({ ownStyles: ".foot { color: red; }", startHeadline: { en: "Hosting in Oslo" } }),
      );
      const text = yield* LookPackages.written;
      assert.notInclude(text, "Aoi Hosting");

      const wanted = yield* inquiry(Settings.proposed);
      yield* operation(Settings.undo(null));
      yield* World.setRules({ companyName: "Bee" });
      yield* LookPackages.take(text);

      const { settings } = yield* office;
      assert.isNull(settings.theme);
      const proposed = yield* inquiry(Settings.proposed);
      const look = Struct.pick<typeof proposed, ["brandColor", "ownStyles", "startHeadline", "theme"]>([
        "brandColor",
        "ownStyles",
        "startHeadline",
        "theme",
      ]);
      assert.deepStrictEqual(look(proposed), look(wanted));
      // Whose installation it is stays as it was.
      assert.strictEqual(proposed.companyName, "Bee");
      assert.strictEqual(proposed.logo?.name, "aoi.svg");
      const { content } = yield* Look.content((yield* Effect.orDie(Effect.fromNullishOr(proposed.logo))).id);
      assert.strictEqual(yield* Stream.mkString(Stream.decodeText(content)), logo);
    }),
  );

  test.effect("changes nothing where it comes from", () =>
    Effect.gen(function* () {
      yield* operation(Settings.save({ theme: harbour, darkLogo: yield* takeLogo("darkLogo") }));
      yield* LookPackages.take(yield* LookPackages.written);
      assert.deepStrictEqual(
        Array.filter(yield* waiting, (rule) => rule !== "darkLogo"),
        [],
      );
    }),
  );

  test.effect("is turned down as a whole, with the place that is wrong in it, and with what no file may have", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeEffect(json);
      const encode = Schema.encodeEffect(json);
      const whole = yield* decode(yield* LookPackages.written);
      const changed = (parts: Readonly<Record<string, Schema.Json>>) =>
        Effect.flatMap(encode({ ...whole, ...parts }), LookPackages.take);
      const pictured = (content: string) =>
        changed({
          rules: { theme: "paper" },
          files: { logo: { name: "a.svg", content: Base64.encode(content) } },
        });

      World.isWith(yield* Effect.flip(changed({ rules: { brandColor: "red" } })), {
        rule: "look_unreadable",
        detail: "rules.brandColor",
      });
      assert.strictEqual(yield* answerOf(LookPackages.take("no JSON")), "look_unreadable");
      assert.strictEqual(yield* answerOf(changed({ wsctl: "something else" })), "look_unreadable");
      assert.strictEqual(yield* answerOf(changed({ rules: { theme: "nowhere" } })), "theme_missing");
      const harmful = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>1</script></svg>`;
      assert.strictEqual(yield* answerOf(pictured(harmful)), "picture_unsafe");
      assert.isEmpty(yield* waiting);
      assert.strictEqual(yield* answerOf(pictured(logo)), "done");
      assert.deepStrictEqual(Array.sort(yield* waiting, String.Order), ["logo", "theme"]);
    }),
  );
});
