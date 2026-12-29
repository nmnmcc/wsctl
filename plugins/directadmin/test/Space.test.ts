import { assert, layer } from "@effect/vitest";
import { database, Panels } from "@nmnmcc/wsctl/plugin/testing";
import { DateTime, Effect } from "effect";

import { directadmin } from "../src/DirectAdmin.ts";

const { account, play, server } = Panels;

layer(database())("The space at DirectAdmin", (it) => {
  it.effect("is told by kinds, by databases and by the folders of the website", () =>
    Effect.gen(function* () {
      const { calls, driver } = yield* play(directadmin, {
        usage: { body: '{"dbQuotaBytes":5242880,"emailQuotaBytes":20971520,"otherQuotaBytes":83886080}' },
        databases: { body: '[{"database":"joshop_wp","sizeBytes":5242880,"tableCount":4}]' },
        list: {
          body: `{"files":[{"name":"uploads","type":"dir","modifyTime":"2026-12-28T03:15:00Z"},
            {"name":"index.php","type":"file","modifyTime":"2026-12-28T03:15:00Z"}]}`,
        },
        "disk-usage": { body: '{"sizeBytes":52428800,"filesTotal":4812}' },
      });
      const { space } = yield* driver.open(server, { package: "basic", ip: "", reseller: false });
      assert(space !== undefined);
      assert.deepStrictEqual(yield* space(account), {
        files: 80,
        databases: 5,
        mail: 20,
        eachDatabase: [{ name: "joshop_wp", megabytes: 5 }],
        folders: [
          {
            path: "/uploads",
            megabytes: 50,
            files: 4812,
            changedAt: DateTime.makeUnsafe("2026-12-28T03:15:00Z"),
          },
        ],
      });
      assert.deepInclude(yield* calls, ["disk-usage", { path: "/domains/example.com/public_html/uploads" }]);
    }),
  );
});
