/**
 * Tells Acme of what happens in wsctl. The API that this speaks to is made up:
 * change it to that of the other system, and the answers in the test as well.
 */
import { Connector, Failure, Http, Plugin, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

import { name, texts } from "./texts.ts";

export const connector = Connector.make({
  settings: Schema.Struct({ address: Setting.Address, apiKey: Setting.Secret }),
  open: ({ address, apiKey }) =>
    Effect.gen(function* () {
      const { verifying: client } = yield* Http.Http;
      const ask = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
        const answer = yield* Http.exchange(
          client,
          request.pipe(HttpClientRequest.prependUrl(`${address}`), HttpClientRequest.bearerToken(apiKey)),
        );
        if (Http.isSuccess(answer)) return undefined;
        // It may be away for a while, and is told again then. What it does not want, it would not want later either.
        return yield* answer.status >= 500 ? Failure.unreachable(answer.text) : Failure.refused(answer.text);
      });
      return {
        // Runs before the settings are saved, and when staff press Test.
        trial: ask(HttpClientRequest.get("/self")),
        tell: (what: string, about: Readonly<Record<string, unknown>>) =>
          ask(HttpClientRequest.post("/events").pipe(HttpClientRequest.bodyJsonUnsafe({ what, ...about }))),
      };
    }),
  listens: {
    // The ID stays the same if it is told once more, so that Acme can tell that it knows this already.
    InvoicePaid: ({ activity, customerId, id }, { tell }) =>
      tell("invoice paid", { id, customerId, invoiceId: activity.invoiceId }),
  },
});

export default Plugin.make({ name, texts, provides: { connectors: { [name]: connector } } });
