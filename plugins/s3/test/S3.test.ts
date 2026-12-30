import { assert, layer } from "@effect/vitest";
import { database, open, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Stream } from "effect";

import plugin from "../src/index.ts";
import { s3 } from "../src/S3.ts";

const settings = {
  endpoint: "https://s3.eu-central-1.example",
  region: "eu-central-1",
  bucket: "files",
  prefix: "wsctl/",
  pathStyle: false,
  accessKey: "key",
  secretKey: "secret",
};

const told = (code: string, message: string) => `<Error><Code>${code}</Code><Message>${message}</Message></Error>`;

const failing = (status: number, body: string) =>
  Effect.flatMap(
    open(s3, settings, () => ({ status, body })),
    ({ opened }) => Effect.flip(opened.remove("a")),
  );

/** What S3 lists: a file of the store, and one that lies deeper. */
const listed = `<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>${Array.join(
  Array.map(
    ["wsctl/a", "wsctl/backups/b"],
    (key) =>
      `<Contents><Key>${key}</Key><LastModified>2025-01-02T03:04:05.000Z</LastModified><Size>3</Size></Contents>`,
  ),
  "",
)}</ListBucketResult>`;

layer(database())("Amazon S3", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("keeps a folder apart from the files of the store", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* open(s3, settings, () => ({ body: listed }));
      const files = yield* Stream.runCollect(opened.list);
      assert.deepStrictEqual(
        Array.map(files, ({ name, size }) => [name, size]),
        [["a", 3]],
      );
      const inFolder = yield* Stream.runCollect(opened.folder("backups").list);
      assert.deepStrictEqual(
        Array.map(inFolder, ({ name }) => name),
        ["b"],
      );
      assert.deepStrictEqual(
        Array.map(yield* received, ({ url }) => `${url.host} ${url.searchParams.get("prefix")}`),
        ["files.s3.eu-central-1.example wsctl/", "files.s3.eu-central-1.example wsctl/backups/"],
      );
    }),
  );

  it.effect("tells a refusal from a service that cannot do anything now", () =>
    Effect.gen(function* () {
      const denied = yield* failing(403, told("AccessDenied", "No."));
      assert.deepStrictEqual([denied.reason, denied.detail], ["Refused", "AccessDenied: No."]);
      assert.strictEqual((yield* failing(503, told("SlowDown", "Later."))).reason, "Unreachable");
      assert.strictEqual((yield* failing(502, "<html></html>")).reason, "Unreachable");
    }),
  );
});
