import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import { beyond } from "../database/Changes.ts";
import { inquiry, operation } from "../Operation.ts";
import * as Scans from "../stores/Scans.ts";
import * as Stores from "../stores/Stores.ts";
import { explained } from "./Elsewhere.ts";

export const StoresLive = HttpApiBuilder.group(Api, "stores", (handlers) =>
  handlers.handleAll({
    files: () =>
      inquiry(
        Effect.gen(function* () {
          // What the scanner says of itself is not in the database.
          yield* beyond;
          return { ...(yield* Stores.view), scanner: yield* Scans.state };
        }),
      ),
    closedFiles: ({ query }) => inquiry(Scans.closed(query)),
    addStore: ({ payload }) => explained(Stores.add(payload)),
    editStore: ({ params, payload }) => explained(Stores.edit(params.id, payload)),
    removeStore: ({ params }) => operation(Stores.remove(params.id)),
    saveHomes: ({ payload }) => operation(Stores.saveHomes(payload)),
    moveFiles: () => operation(Effect.asVoid(Stores.resume)),
    scanFile: ({ params }) => Scans.again(params.storedAs),
    releaseFile: ({ params }) => operation(Scans.release(params.storedAs)),
  }),
);
