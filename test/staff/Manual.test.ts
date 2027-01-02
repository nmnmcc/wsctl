import { NodeServices } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Number, Option, pipe, Record, Result, String, Struct } from "effect";

import { limitsOf } from "#domain/Files";
import { manualAddress } from "#domain/Manual";
import { type PluginPage, PluginPageName } from "#domain/PluginPages";
import { texts } from "#localization/catalogs/en/staff/index";
import { vocabulary } from "#localization/catalogs/en/vocabulary";
import { isPlugin } from "#plugin/Plugin";
import { labelOf } from "#server/Modules";
import { decodeSettings } from "#server/Operation";
import { bundled } from "#server/plugins/Bundled";
import { brought } from "#server/plugins/Loader";
import * as Navigation from "#staff/Navigation";
import { StaffRoute } from "#staff/routes";

const all = { permissions: ["all"], needsSecondStep: false, needsService: false } as const;
const calls: PluginPage = {
  name: PluginPageName.make("our-phones:calls"),
  on: null,
  area: null,
  title: { en: "Calls" },
  about: { en: "Who has called." },
};
const everything = { projects: true, pluginPages: [calls] };

/** Where the menu leads, as the manual says it, such as "Operations → Servers", or "Operations → Records → Sent mails". */
const places: ReadonlyArray<string> = Array.flatMap(Navigation.sectionsFor(all, everything), ({ area, pages }) =>
  Array.flatMap(pages, ({ beside, group, tag }) => {
    const place = `${texts.frame.areas[area]} → ${group === undefined ? texts.titles[tag] : texts.frame.groups[group]}`;
    return [
      place,
      ...Array.map(beside, (other) => `${place} → ${texts.titles[other.tag]}`),
      // What each log has is a view of the page that has all of them.
      ...(tag === "Log" ? Array.map(Record.values(texts.logs.views), (view) => `${place} → ${view}`) : []),
    ];
  }),
);

/** What is set up. The manual goes on from there to what a page calls a choice of its own. */
const settings: ReadonlyArray<string> = Array.flatMap(Navigation.setupFor(all, everything), ({ places: set }) =>
  Array.map(set, (place) => `${texts.frame.areas.setup} → ${Navigation.placeName(texts, place)}`),
);

/** What the menu of new things has on every page, such as "New → Order". */
const makings: ReadonlyArray<string> = pipe(
  Navigation.madeBy(all, StaffRoute.Queue()),
  ({ entered, made }) => [...made, ...entered],
  Array.map(({ tag }) => `${texts.frame.create} → ${Navigation.nounOf(texts, tag)}`),
);

describe("The manual", () => {
  layer(NodeServices.layer)((it) => {
    it.effect("names every way to pay that comes with wsctl, and no other", () =>
      Effect.gen(function* () {
        const index = yield* FileSystem.FileSystem.use((files) => files.readFileString("docs/index.md"));
        const [, listed = ""] = /\*\*It comes with these ways to pay:\*\*([^.]*(?:\.net[^.]*)*)\./.exec(index) ?? [];
        assert.sameMembers(
          Array.map(String.split(String.replace(/\s+/g, " ")(listed), /, | and /), String.trim),
          Array.filterMap(brought(bundled), ({ kind, label, name }) =>
            kind === "gateway" ? Result.succeed(labelOf(label, name, "en")) : Result.failVoid,
          ),
        );
      }),
    );

    it.effect("has the part to which each plugin leads that wants to be told something", () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const plugins = Array.flatMap(bundled, ({ exported }) =>
          Array.filter(Option.toArray(Result.getSuccess(exported)), isPlugin),
        );
        const wrong = yield* Effect.filter(plugins, ({ manual, provides }) =>
          Effect.gen(function* () {
            // There is nothing to set up of these.
            if (manual === undefined) return Struct.keys(Struct.omit(provides, ["languages", "themes"])).length > 0;
            const [, guide = "", part = ""] =
              /^([\w-]+)\/#(.+)$/u.exec(String.replace(manualAddress, "")(manual)) ?? [];
            const text = yield* files.readFileString(`docs/${guide}.md`);
            const parts = Array.map(Array.fromIterable(String.matchAll(/^#{2,4} (.+)$/gmu)(text)), ([, title = ""]) =>
              pipe(String.toLowerCase(title), String.replaceAll(/[^\w\- ]/gu, ""), String.replaceAll(" ", "-")),
            );
            return !Array.contains(parts, part);
          }),
        );
        assert.deepStrictEqual(Array.map(wrong, Struct.get("name")), []);
      }),
    );

    it.effect("has a part about every system that wsctl reads, and of no other", () =>
      Effect.gen(function* () {
        const guide = yield* FileSystem.FileSystem.use((files) => files.readFileString("docs/moving-in.md"));
        const parts = Array.map(Array.fromIterable(String.matchAll(/^## From an? (\S+)$/gm)(guide)), ([, name = ""]) =>
          String.toLowerCase(name),
        );
        assert.sameMembers(
          parts,
          Array.filterMap(brought(bundled), ({ kind, name }) =>
            kind === "importer" ? Result.succeed<string>(name) : Result.failVoid,
          ),
        );
      }),
    );

    it.effect("lets through uploads as large as those that wsctl takes, wherever it shows a web server", () =>
      Effect.gen(function* () {
        const guide = yield* FileSystem.FileSystem.use((files) => files.readFileString("docs/installation.md"));
        const sizes = Array.map(
          Array.fromIterable(String.matchAll(/client_max_body_size (\d+)m;/g)(guide)),
          ([, size]) => Number.Number(size),
        );
        const { downloads, messages } = limitsOf(yield* decodeSettings([]));
        // The text around the files takes a little too.
        const needed = Math.max(downloads.megabytes, messages.megabytes * messages.most) + 1;
        assert.isNotEmpty(sizes);
        assert.deepStrictEqual(Array.filter(sizes, Number.isLessThan(needed)), []);
      }),
    );

    it.effect("calls each permission as the pages do", () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const names: ReadonlyArray<string> = [
          ...Record.values(texts.permissions.special),
          ...Record.values(vocabulary.contactPermission),
        ];
        const unknown = yield* Effect.forEach(yield* files.readDirectory("docs"), (guide) =>
          Effect.map(files.readFileString(`docs/${guide}`), (text) =>
            pipe(
              Array.fromIterable(String.matchAll(/permission\s\*\*([^*]+)\*\*/g)(text)),
              Array.map(([, name = ""]) => String.replace(/\s+/g, " ")(name)),
              Array.filter((name) => !Array.contains(names, name)),
              Array.map((name) => `${guide}: ${name}`),
            ),
          ),
        );
        assert.deepStrictEqual(Array.flatten(unknown), []);
      }),
    );

    it.effect("leads only to places that are in the menu", () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const guides = yield* files.readDirectory("docs");
        const lost = yield* Effect.forEach(guides, (guide) =>
          Effect.map(files.readFileString(`docs/${guide}`), (text) =>
            pipe(
              Array.fromIterable(String.matchAll(/\*\*([^*]+ →\s[^*]+)\*\*/g)(text)),
              Array.map(([, path]) =>
                Option.getOrElse(Option.map(Option.fromUndefinedOr(path), String.replace(/\s+/g, " ")), () => ""),
              ),
              Array.filter(
                (path) =>
                  !Array.contains(places, path) &&
                  !Array.contains(makings, path) &&
                  !Array.some(settings, (place) => path === place || String.startsWith(`${place} → `)(path)),
              ),
              Array.map((path) => `${guide}: ${path}`),
            ),
          ),
        );
        assert.deepStrictEqual(Array.flatten(lost), []);
      }),
    );
  });
});
