/** Files in a directory of the machine, and what is said if none can be written there. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Path, Stream } from "effect";

import type { Place } from "#server/modules/FileStore";
import { unreachable } from "#server/modules/ModuleError";
import * as Directory from "#server/stores/Directory";

const text = (content: string) => Stream.succeed(new TextEncoder().encode(content));
const read = (place: Place, name: string) => Stream.mkString(Stream.decodeText(place.read(name)));
const names = (place: Place) =>
  Effect.map(
    Stream.runCollect(place.list),
    Array.map(({ name }) => name),
  );

const temporary = FileSystem.FileSystem.use((files) => files.makeTempDirectoryScoped());
const detailOf = <A, R>(effect: Effect.Effect<A, Effect.Error<ReturnType<typeof unreachable>>, R>) =>
  Effect.map(Effect.flip(effect), ({ detail, reason }) => [reason, detail]);

layer(NodeServices.layer)("A directory for files", (test) => {
  test.effect("of wsctl is made with the first file, and nobody else can read what is there", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const { join } = yield* Path.Path;
      const directory = join(yield* temporary, "data", "attachments");
      const place = yield* Directory.placeOf(directory, { isOwn: true });
      yield* place.look;
      assert.deepStrictEqual(yield* names(place), []);
      assert.isFalse(yield* files.exists(directory), "whoever only looks makes nothing");

      assert.strictEqual(yield* place.write("a", text("kept")), 4);
      assert.strictEqual(yield* read(place, "a"), "kept");
      assert.strictEqual((yield* files.stat(directory)).mode & 0o777, 0o700);
      assert.strictEqual((yield* files.stat(join(directory, "a"))).mode & 0o777, 0o600);
      yield* place.remove("a");
      yield* place.remove("a");
      assert.deepStrictEqual(yield* detailOf(read(place, "a")), ["Refused", "a is not there."]);
    }),
  );

  test.effect("that is for copies has to be there, and shows no copy before it is whole", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const { join } = yield* Path.Path;
      const mounted = yield* temporary;
      const missing = join(mounted, "nobody", "mounted");
      const absent = yield* Directory.placeOf(missing, { isOwn: false });
      const refusal = ["Refused", `${missing} is not there.`];
      assert.deepStrictEqual(yield* detailOf(absent.look), refusal);
      assert.deepStrictEqual(yield* detailOf(absent.write("a", text("a"), "draft")), refusal);
      assert.isFalse(yield* files.exists(missing), "or a copy would lie beside the disk and not on it");

      const place = yield* Directory.placeOf(mounted, { isOwn: false });
      yield* files.makeDirectory(join(mounted, "lost+found"));
      yield* place.write("a", text("whole"), "draft");
      const broken = Stream.concat(text("ha"), Stream.fromEffect(unreachable("It broke off.")));
      assert.deepStrictEqual(yield* detailOf(place.write("a", broken, "draft")), ["Unreachable", "It broke off."]);
      assert.strictEqual(yield* read(place, "a"), "whole");
      assert.deepStrictEqual(yield* names(place), ["a"]);
    }),
  );

  test.effect("says what to do if it cannot be written into, and never to give away what is above it", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const { join } = yield* Path.Path;
      const above = yield* temporary;
      const directory = join(above, "it's here");
      yield* files.chmod(above, 0o500);
      const place = yield* Directory.placeOf(directory, { isOwn: true });
      const [reason, advice = ""] = yield* detailOf(place.look);
      assert.strictEqual(reason, "Refused");
      assert.strictEqual(
        advice,
        `${directory} is not there, and wsctl cannot make it in ${above}. Make it for the user that runs wsctl, such as with \`install -d -o wsctl -m 0700 '${above}/it'\\''s here'\`.`,
      );

      yield* files.chmod(above, 0o700);
      yield* files.makeDirectory(directory);
      yield* files.chmod(directory, 0o500);
      const closed = `wsctl cannot write into ${directory}. Give it to the user that runs wsctl.`;
      assert.deepStrictEqual(yield* detailOf(place.look), ["Refused", closed]);
      assert.deepStrictEqual(yield* detailOf(place.write("a", text("a"))), ["Refused", closed]);
      yield* files.chmod(directory, 0o700);
      yield* place.look;
      yield* files.remove(directory);
      yield* files.writeFileString(directory, "");
      assert.deepStrictEqual(yield* detailOf(place.look), ["Refused", `${directory} is not a directory.`]);
    }),
  );
});
