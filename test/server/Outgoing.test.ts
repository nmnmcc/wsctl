/** What wsctl asks of others by itself, as the settings tell it. */
import { assert, layer } from "@effect/vitest";
import { DateTime, Effect } from "effect";

import { HostName } from "#domain/Text";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { inquiry, operation } from "#server/Operation";
import * as Outgoing from "#server/Outgoing";
import * as Servers from "#server/Servers";

import * as World from "../support/world.ts";

layer(World.layer, { buildPerTest: true })("What wsctl asks of others", (test) => {
  test.effect("is told with whom that is, and with when it was last", () =>
    Effect.gen(function* () {
      const checkedAt = DateTime.makeUnsafe("2025-01-14T03:00:00Z");
      const validUntil = DateTime.makeUnsafe("2025-06-01T00:00:00Z");
      yield* operation(
        Writer.use((writer) =>
          writer.insert(tables.looks).values({
            name: HostName.make("navy.example"),
            checkedAt,
            addresses: ["192.0.2.10"],
            nameservers: null,
            certificate: { _tag: "Shown", issuer: "An authority", validUntil, problem: null },
            certificateState: "valid",
          }),
        ),
      );
      assert.deepStrictEqual(yield* inquiry(Outgoing.view), {
        // Nobody wants to know of any server whether it is there.
        servers: { names: [], askedAt: null },
        domains: { names: 1, askedAt: checkedAt },
        releases: { askedAt: null },
        plugins: { names: [], askedAt: null },
        rates: { publishedOn: null },
        countries: { askedAt: null },
      });

      const [server] = yield* inquiry(Servers.list);
      assert(server !== undefined);
      yield* operation(
        Writer.use((writer) => writer.insert(tables.serverChecks).values({ serverId: server.id, check: "web" })),
      );
      const { servers } = yield* inquiry(Outgoing.view);
      assert.deepStrictEqual(servers.names, [server.name]);
    }),
  );
});
