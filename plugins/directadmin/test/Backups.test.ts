import { assert, layer } from "@effect/vitest";
import type { Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Stream } from "effect";

import { directadmin } from "../src/DirectAdmin.ts";

const { account, play, server } = Panels;

/** The backups of an account at a DirectAdmin that answers so. */
const open = (answers: Panels.Answers) =>
  Effect.gen(function* () {
    const { calls, driver, received } = yield* play(directadmin, answers);
    const { backups } = yield* driver.open(server, { package: "basic", ip: "", reseller: false });
    const { download, ...rest } = yield* Effect.orDie(Effect.fromNullishOr<Panel.PanelBackups | undefined>(backups));
    assert(download !== undefined);
    return { ...rest, calls, download, received };
  });

const file = (name: string, type = "file") =>
  `{"name":"${name}","type":"${type}","sizeBytes":3145728,"modifyTime":"2026-12-28T03:15:00Z"}`;

layer(database())("The backups at DirectAdmin", (it) => {
  it.effect("are the archives in the folder of the user, who alone is asked", () =>
    Effect.gen(function* () {
      const files = [file("backup-Dec-28-2026-1.tar.zst"), file("notes.txt"), file("old.tar.gz", "dir")];
      const { all, received } = yield* open({ list: { body: `{"files":[${Array.join(files, ",")}]}` } });
      assert.deepStrictEqual(yield* all(account), {
        backups: [
          {
            id: "backup-Dec-28-2026-1.tar.zst",
            madeAt: DateTime.makeUnsafe("2026-12-28T03:15:00Z"),
            parts: [],
            megabytes: 3,
          },
        ],
        most: null,
      });
      const [request] = yield* received;
      assert.strictEqual(request?.headers["authorization"], `Basic ${btoa("reseller|joshop:TOKEN123")}`);
      // Nobody has made one yet, so the folder is not there.
      const none = yield* open({ list: { status: 404, body: "" } });
      assert.deepStrictEqual((yield* none.all(account)).backups, []);
    }),
  );

  it.effect("are handed out from that folder and from no other", () =>
    Effect.gen(function* () {
      const { calls, download } = yield* open({ download: { body: "archive" } });
      const { content } = yield* download(account, "../../etc/shadow.tar");
      assert.strictEqual(yield* Stream.mkString(Stream.decodeText(content)), "archive");
      assert.deepStrictEqual(yield* calls, [["download", { path: "/backups/shadow.tar" }]]);
      const gone = yield* open({ download: { status: 404, body: "" } });
      assert.strictEqual((yield* failureOf(gone.download(account, "old.tar"))).reason, "Refused");
    }),
  );
});
