/** Blobs in a container that a function plays, which keeps blocks and what is made of them as Azure documents it. */
import { assert, layer } from "@effect/vitest";
import { database, open, problemsOf, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Layer, Stream, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";
import { TestClock } from "effect/testing";

import { azureBlob } from "../src/Blobs.ts";
import plugin from "../src/index.ts";

const settings = {
  endpoint: "https://myaccount.blob.core.windows.net",
  account: "myaccount",
  key: "c2VjcmV0",
  container: "files",
  prefix: "wsctl/",
};

/** Keeps what it is sent, and lists one blob on each page. */
const container = () => {
  const blocks = new Map<string, string>();
  const blobs = new Map<string, string>();
  return ({ body, method, url }: Received): Reply => {
    const query = url.searchParams;
    const name = decodeURIComponent(String.replace("/files/", "")(url.pathname));
    if (query.get("comp") === "block") {
      blocks.set(`${name} ${query.get("blockid")}`, body);
      return { status: 201, body: null };
    }
    if (query.get("comp") === "blocklist") {
      const named = Array.map(
        Array.fromIterable(String.matchAll(/<Uncommitted>([^<]+)<\/Uncommitted>/g)(body)),
        ([, id = ""]) => blocks.get(`${name} ${id}`) ?? "",
      );
      blobs.set(name, Array.join(named, ""));
      return { status: 201, body: null };
    }
    if (query.get("comp") === "list") {
      const names = Array.filter(
        Array.fromIterable(blobs.keys()),
        (one) =>
          String.startsWith(query.get("prefix") ?? "")(one) &&
          !String.includes("/")(String.slice((query.get("prefix") ?? "").length)(one)),
      );
      const at = Number(query.get("marker") ?? "0");
      const shown = Array.join(
        Array.map(
          Array.take(Array.drop(names, at), 1),
          (one) =>
            `<Blob><Name>${one}</Name><Properties><Last-Modified>Wed, 01 Jan 2025 03:04:05 GMT</Last-Modified><Content-Length>${blobs.get(one)?.length}</Content-Length></Properties></Blob>`,
        ),
        "",
      );
      const next = at + 1 < names.length ? `<NextMarker>${at + 1}</NextMarker>` : "<NextMarker />";
      return {
        body: `\uFEFF<?xml version="1.0" encoding="utf-8"?><EnumerationResults><Blobs>${shown}</Blobs>${next}</EnumerationResults>`,
      };
    }
    const held = blobs.get(name);
    if (held === undefined) {
      return {
        status: 404,
        body: "<Error><Code>BlobNotFound</Code><Message>The specified blob does not exist.\nRequestId:1\nTime:2</Message></Error>",
      };
    }
    if (method === "DELETE") {
      blobs.delete(name);
      return { status: 202, body: null };
    }
    return { body: held };
  };
};

const bytes = (text: string) => new TextEncoder().encode(text);

const crypto = Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));

/** The header that belongs to these lines, with the key of the settings. */
const signed = Effect.fnUntraced(function* (lines: ReadonlyArray<string>) {
  const mac = yield* Mac.Mac;
  const key = yield* Mac.key(Mac.hmacSha256, bytes("secret"));
  return `SharedKey myaccount:${Base64.encode(yield* mac.sign(key, bytes(Array.join(lines, "\n"))))}`;
});

const textOf = <E>(content: Stream.Stream<Uint8Array, E>) => Stream.mkString(Stream.decodeText(content));

layer(Layer.merge(database(), crypto))("Azure Blob Storage", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("writes, reads, lists and removes files, and keeps a folder apart", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* open(azureBlob, settings, container());
      assert.strictEqual(yield* opened.write("a", Stream.make(bytes("one "), bytes("two"))), 7);
      yield* opened.write("b", Stream.empty);
      yield* opened.folder("backups").write("c", Stream.make(bytes("three")));
      assert.strictEqual(yield* textOf(opened.read("a")), "one two");
      assert.deepStrictEqual(
        Array.map(yield* Stream.runCollect(opened.list), ({ name, size }) => [name, size]),
        [
          ["a", 7],
          ["b", 0],
        ],
      );
      yield* opened.remove("a");
      // One that is gone already is removed as well.
      yield* opened.remove("a");
      const missing = yield* Effect.flip(textOf(opened.read("a")));
      assert.deepStrictEqual(
        [missing.reason, missing.detail],
        ["Refused", "BlobNotFound: The specified blob does not exist."],
      );
      const [first] = yield* received;
      assert.strictEqual(first?.url.pathname, "/files/wsctl/a");
    }),
  );

  it.effect("cuts a large file into blocks whose names are of one length", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* open(azureBlob, settings, container());
      const piece = new Uint8Array(3 * 1024 * 1024).fill(97);
      assert.strictEqual(yield* opened.write("large", Stream.make(piece, piece, piece, piece)), 12 * 1024 * 1024);
      const sent = yield* received;
      assert.deepStrictEqual(
        Array.map(sent, ({ url }) => url.searchParams.get("blockid")),
        ["MDAwMDAwMDA=", "MDAwMDAwMDE=", null],
      );
    }),
  );

  it.effect("signs what it sends as Azure documents it", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2015, 5, 26, 23, 39, 12));
      const { opened, received } = yield* open(azureBlob, settings, container());
      yield* opened.look;
      yield* opened.write("a", Stream.make(bytes("one")));
      const [asked, block] = yield* received;
      const ending = ["x-ms-date:Fri, 26 Jun 2015 23:39:12 GMT", "x-ms-version:2021-12-02"];
      const listing = ["/myaccount/files", "comp:list", "delimiter:/", "prefix:wsctl/", "restype:container"];
      assert.strictEqual(
        asked?.headers["authorization"],
        yield* signed(["GET", ...Array.replicate("", 11), ...ending, ...listing]),
      );
      const type = block?.headers["content-type"] ?? "";
      const writing = ["/myaccount/files/wsctl/a", "blockid:MDAwMDAwMDA=", "comp:block"];
      assert.strictEqual(
        block?.headers["authorization"],
        yield* signed(["PUT", "", "", "3", "", type, ...Array.replicate("", 6), ...ending, ...writing]),
      );
    }),
  );
});
