/** The scripts of other makers, from the address of the pages, where the policy lets them in. */
import { Array, Effect, Option, String } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { countingScript, type OthersView, ownScriptAs, running } from "#domain/Others";
import type { Settings } from "#domain/Settings";
import { addressIn } from "#domain/Site";

import { office } from "../Operation.ts";
import { statisticsScript } from "../Others.ts";
import { answer, versioned } from "./Look.ts";

const paths = { statistics: "/look/statistics.js", own: "/look/own.js" } as const;

const javascript = "text/javascript; charset=utf-8";

/** What a page for customers runs of other makers. Each address says which version it is of. */
export const othersOf = Effect.fnUntraced(function* (
  url: string,
  { ownScripts, statistics, statisticsAsks, statisticsOrders }: Settings,
): Effect.fn.Return<OthersView> {
  const at = (path: string, code: string) => addressIn({ url }, versioned(path, [code]));
  return {
    scripts: [
      ...(statistics === null
        ? []
        : [
            {
              ...countingScript(statistics, { asks: statisticsAsks, orders: statisticsOrders }),
              src: at(paths.statistics, yield* statisticsScript(statistics)),
            },
          ]),
      ...Array.map(running(ownScripts), (script) => ({ ...ownScriptAs(script), src: at(paths.own, script.code) })),
    ],
  };
});

const statistics = Effect.gen(function* () {
  const { settings } = yield* office;
  return yield* answer(settings.statistics === null ? "" : yield* statisticsScript(settings.statistics), javascript);
});

/** The one of which the address has the version, so that a page never runs another one in its place. */
const own = Effect.gen(function* () {
  const { settings } = yield* office;
  const { url } = yield* HttpServerRequest.HttpServerRequest;
  return yield* Option.match(
    Array.findFirst(running(settings.ownScripts), ({ code }) => String.endsWith(versioned(paths.own, [code]))(url)),
    {
      onNone: () => Effect.succeed(HttpServerResponse.text("Not found", { status: 404 })),
      onSome: ({ code }) => answer(code, javascript),
    },
  );
});

export const layer = HttpRouter.addAll([
  HttpRouter.route("GET", paths.statistics, statistics),
  HttpRouter.route("GET", paths.own, own),
]);
