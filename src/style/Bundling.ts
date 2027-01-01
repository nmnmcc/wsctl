/** What every bundle with pages of wsctl needs to know. */
import * as zlib from "node:zlib";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Array, Effect, FileSystem, Order, Path, Predicate, Record, Result, Schema, String } from "effect";
import type { Plugin } from "vite";

import { digestOf, Sources, sourcesFile } from "./Sources.ts";

/**
 * The browsers that the pages are made for: Baseline 2025, all that every browser could do at the end of that year. What
 * came later may only make a page nicer. A build writes its scripts and styles for them, but adds no function that a
 * browser lacks.
 */
export const browsers = ["chrome141", "edge141", "firefox145", "safari26.2", "ios26.2"];

/** What decides beside the source about what is in a build. */
const versions = "pnpm-lock.yaml";

/** Notes from which source the pages are built, for whoever serves them. */
export const noted: Plugin = {
  name: "wsctl:noted",
  generateBundle: {
    order: "post",
    handler() {
      const root = process.cwd();
      return Effect.gen({ self: this }, function* () {
        const path = yield* Path.Path;
        const system = yield* FileSystem.FileSystem;
        const modules = Array.map([...this.getModuleIds()], (id) =>
          path.relative(root, String.replace(/\?.*$/u, "")(id)),
        );
        // A style sheet is no module where another one brings it in.
        const sheets = Array.map(
          yield* system.readDirectory(path.join(root, "src/style")),
          (name) => `src/style/${name}`,
        );
        const own = [
          ...Array.filter(modules, String.startsWith("src/")),
          ...Array.filter(sheets, String.endsWith(".css")),
        ];
        const files = Array.sort(Array.dedupe([...own, versions]), Order.String);
        const source = yield* Schema.encodeEffect(Sources)({ files, digest: yield* digestOf(root, files) });
        this.emitFile({ type: "asset", fileName: sourcesFile, source });
      }).pipe(Effect.provide([NodeServices.layer, NodeCrypto.layer]), Effect.runPromise);
    },
  },
};

const brotli = (text: string) =>
  Effect.callback<Uint8Array, Error>((resume) => {
    zlib.brotliCompress(text, (error, smaller) => {
      resume(error === null ? Effect.succeed(smaller) : Effect.fail(error));
    });
  });

/** Adds each script and each style sheet once more below `br`, as small as they get. That takes too long for an answer. */
export const smaller: Plugin = {
  name: "wsctl:smaller",
  generateBundle: {
    order: "post",
    handler(_, bundle) {
      const texts = Array.filterMap(Record.toEntries(bundle), ([name, file]) => {
        const text = file.type === "chunk" ? file.code : file.source;
        return Predicate.isString(text) && /\.(js|css)$/.test(name) ? Result.succeed({ name, text }) : Result.failVoid;
      });
      return Effect.forEach(
        texts,
        ({ name, text }) =>
          Effect.map(brotli(text), (source) => this.emitFile({ type: "asset", fileName: `br/${name}`, source })),
        {
          concurrency: "unbounded",
          discard: true,
        },
      ).pipe(Effect.runPromise);
    },
  },
};
