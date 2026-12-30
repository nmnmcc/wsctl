import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import * as DebitFiles from "../DebitFiles.ts";
import * as Limits from "../Limits.ts";
import * as Mandates from "../Mandates.ts";
import { inquiry, operation } from "../Operation.ts";
import { summarized } from "./Elsewhere.ts";
import { visitor } from "./Gateways.ts";
import { send } from "./Sheets.ts";

export const DebitsLive = HttpApiBuilder.group(Api, "debits", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(DebitFiles.list(query)),
    waiting: () => inquiry(DebitFiles.waiting),
    leaveOut: ({ params }) => DebitFiles.leaveOut(params.id),
    giveBack: ({ params, payload }) => summarized(DebitFiles.giveBack(params.id, payload.reason)),
    files: ({ query }) => inquiry(DebitFiles.files(query)),
    make: ({ payload }) => summarized(DebitFiles.make(payload)),
    file: ({ params }) => inquiry(DebitFiles.view(params.id)),
    content: ({ params }) => Effect.map(inquiry(DebitFiles.content(params.id)), send),
    handIn: ({ params }) => operation(DebitFiles.handIn(params.id)),
    withdraw: ({ params }) => operation(DebitFiles.withdraw(params.id)),
  }),
);

/** Whoever has the address of a page may try as often as somebody who mistypes the number of their account. */
const tries = { limit: 30, window: "1 hour" } as const;

export const MandatesLive = HttpApiBuilder.group(Api, "mandates", (handlers) =>
  handlers.handleAll({
    view: ({ params }) => summarized(Mandates.look(params.token)),
    give: Effect.fnUntraced(function* ({ params, payload: { language, mandate } }) {
      const { ip } = yield* visitor;
      yield* Limits.allow(["mandate", Limits.visitorOf(ip)], tries);
      return yield* summarized(Mandates.give(params.token, mandate, language, ip));
    }),
  }),
);
