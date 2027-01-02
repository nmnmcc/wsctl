/**
 * Connectors: systems that a plugin tells of what happens in wsctl, such as a
 * CRM. One is made with `make`: the settings that staff fill in, how it is
 * opened with them, and what it does when it hears of something. wsctl keeps the
 * settings and their secrets, lists it among the connections, tries it when the
 * settings are saved, and notes how each call went.
 *
 * **Example** (A CRM that learns of new customers)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Connector, Failure, Http, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, heard, ok, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const crm = Connector.make({
 *   settings: Schema.Struct({ key: Setting.Secret }),
 *   open: ({ key }) =>
 *     Effect.map(Http.Http, ({ verifying }) => ({
 *       trial: null,
 *       add: Effect.fnUntraced(function*(customer: string) {
 *         const request = HttpClientRequest.post(`https://crm.example/customers/${customer}`)
 *         const answer = yield* Http.exchange(verifying, HttpClientRequest.bearerToken(request, key))
 *         // It is told again in a while.
 *         if (!Http.isSuccess(answer)) yield* Failure.unreachable(`The CRM answers with the status ${answer.status}.`)
 *       })
 *     })),
 *   listens: {
 *     AccountCreated: ({ customerId }, { add }) => add(`${customerId}`)
 *   }
 * })
 *
 * const told = Effect.gen(function*() {
 *   const { calls, opened } = yield* open(crm, { key: "a key" }, () => ok(""))
 *   yield* opened.hear(yield* heard({ _tag: "AccountCreated" }))
 *   return yield* calls
 * })
 *
 * deepStrictEqual((await Effect.runPromise(told.pipe(Effect.scoped, Effect.provide(database())))).length, 1)
 * ```
 *
 * @since 0.1.0
 */
import { Effect, Option } from "effect";

import { Lent } from "#server/modules/Connector";
import type { ModuleError } from "#server/modules/ModuleError";

import { type Listens, tell } from "./Activity.ts";
import { type ConnectorKind, opening, type Services, type Settings } from "./Kinds.ts";

/**
 * What wsctl itself asks of an opened connector. Everything else of it is for its
 * own listeners.
 *
 * @since 0.1.0
 */
export interface Opened {
  /**
   * Finds out whether the settings work, before they are saved and when staff test the connection, and changes nothing.
   * `null` if there is nothing that could be asked.
   */
  readonly trial: Effect.Effect<void, ModuleError> | null;
}

/**
 * A connector with what its plugin has of it on its pages and in its commands:
 * `opened` is what `open` gave, for a page that says `by` which connector it
 * shows something.
 *
 * @since 0.1.0
 */
export interface Lending<O> {
  readonly opened: Effect.Effect<O, never, Lent>;
}

/**
 * Makes a connector. `open` gives what its listeners get beside the activity,
 * such as a client that has the key already, and is kept until the settings
 * change. The types of that reach the listeners if `open` is a function that
 * returns an effect, such as one of `Effect.gen`, and not if it is made with
 * `Effect.fn`.
 *
 * @since 0.1.0
 */
export const make = <S extends Settings, O extends Opened>({
  listens,
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<O, ModuleError, Services>;
  readonly listens: Listens<NoInfer<O>>;
}): ConnectorKind<S> & Lending<O> => {
  // What was opened is found by what is lent of it, so nobody else gets to it, and the types of both stay.
  const lent = new WeakMap<object, O>();
  return {
    settings,
    listens,
    open: opening(settings, (given) =>
      Effect.gen(function* () {
        const opened = yield* open(given);
        const services = yield* Effect.context<Services>();
        const loan = {};
        lent.set(loan, opened);
        return {
          trial: opened.trial,
          hear: (heard) =>
            Effect.suspend(() => tell(listens, heard.activity._tag, heard, opened)).pipe(
              Effect.provideContext(services),
            ),
          lend: Effect.provideService(Lent, loan),
        };
      }),
    ),
    opened: Effect.flatMap(Lent, (loan) =>
      Option.match(Option.fromUndefinedOr(lent.get(loan)), {
        onNone: () => Effect.die(new TypeError("The page or the command names another connector with `by`.")),
        onSome: Effect.succeed,
      }),
    ),
  };
};
