/**
 * Asks the services for sales taxes what is to be charged, while somebody waits. One that does not answer holds nobody up
 * for long, and is left alone for a while.
 */
import { Array, Cache, Context, Effect, Layer, Option, Schema } from "effect";
import type { RateLimiter } from "effect/persistence";

import type { ModuleName } from "#domain/Modules";

import type { Database } from "./database/Database.ts";
import { inTime } from "./InTime.ts";
import * as Modules from "./Modules.ts";
import { isRefusal, ModuleError, undocumented } from "./modules/ModuleError.ts";
import type { Assessed, Question } from "./modules/TaxService.ts";
import { incurious, Inquirer } from "./Operation.ts";
import type { Registry } from "./plugins/Registry.ts";
import type { Vault } from "./security/Vault.ts";
import type { Tallies } from "./Tallies.ts";

const isOfModule = Schema.is(ModuleError);

const silently: (service: ModuleName) => Effect.Effect<void> = () => Effect.void;

/** The services that have just not answered, for which nobody waits for a while, whomever they would be asked about. */
class Silent extends Context.Service<Silent, Cache.Cache<ModuleName, void>>()("wsctl/server/TaxServices/Silent") {
  static readonly layer = Layer.effect(this, Cache.make({ lookup: silently, capacity: 10, timeToLive: "1 minute" }));
}

/** Whether these can be the taxes on what was asked about. */
const isSound = ({ isIncluded, sold }: Question, { taxes }: Assessed): boolean =>
  taxes.length === sold.length &&
  Array.every(Array.zip(sold, taxes), ([{ amount }, tax]) => tax >= 0 && (!isIncluded || tax <= amount));

/** What the service for a country says while somebody waits for it. */
const ask = Effect.fn("TaxServices.ask")(function* (question: Question) {
  const found = yield* Modules.taxServiceFor(question.to.country);
  if (Option.isNone(found)) return null;
  const service = found.value;
  const silent = yield* Silent;
  if (yield* Cache.has(silent, service)) return null;
  const fallSilent = Cache.set(silent, service, undefined);
  const said = yield* Modules.chosen("taxService", service).pipe(
    Effect.flatMap(({ assess }) => assess(question)),
    Effect.filterOrElse(
      (one) => isSound(question, one),
      () => undocumented,
    ),
    Modules.logged(service, "assess", question.to.postcode, { customerId: question.customer, matters: [] }),
    // That it does not know an address is an answer as well, and keeps nobody else from asking.
    Effect.tapError((error) => (isOfModule(error) && !isRefusal(error) ? fallSilent : Effect.void)),
    Effect.onInterrupt(() => fallSilent),
    inTime("A service for sales taxes"),
  );
  return Option.getOrNull(Option.map(said, (one) => ({ ...one, service })));
});

/** Has whatever settles a document get the answers of the services that are in use. */
export const inquirer = Layer.effect(
  Inquirer,
  Effect.gen(function* () {
    const services = yield* Effect.context<Database | RateLimiter.RateLimiter | Registry | Silent | Tallies | Vault>();
    return Inquirer.of({
      // What keeps a log of the question asks nothing itself.
      ask: (question) =>
        ask(question).pipe(Effect.orDie, Effect.provideService(Inquirer, incurious), Effect.provide(services)),
    });
  }),
).pipe(Layer.provide(Silent.layer));
