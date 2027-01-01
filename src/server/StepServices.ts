/**
 * The services at which people show a second step, as plugins bring them. What
 * was set up at one goes on when it is switched off, as nobody may get in with
 * less than they have chosen because of that. Only nothing new is set up there.
 */
import { Array, Duration, Effect, Option } from "effect";

import type { Realm } from "#domain/Access";
import { NotFound } from "#domain/Errors";
import type { ModuleName } from "#domain/Modules";
import type { Audience, StepShape } from "#domain/SecondSteps";

import { refuse } from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import { type ModuleError, unreachable } from "./modules/ModuleError.ts";
import type { ByVisit, SecondStepService, ShownCode } from "./modules/SecondStep.ts";
import { Registry } from "./plugins/Registry.ts";

const isFor = (audience: Audience, realm: Realm): boolean =>
  audience === "everyone" || (audience === "staff") === (realm === "staff");

/** So long somebody waits for a service at most. */
const longest = Duration.seconds(15);

/** Asks a service. What it says if it does not do its part is for the staff, who read it in the log of calls. */
const asking = <A, R>(
  name: ModuleName,
  action: string,
  ask: (opened: SecondStepService) => Effect.Effect<A, ModuleError, R>,
) =>
  Modules.chosen("secondStep", name).pipe(
    Effect.flatMap(ask),
    Effect.timeoutOrElse({ duration: longest, orElse: () => unreachable("There was no answer in 15 seconds.") }),
    Effect.tapCause(Modules.lapsed(name, action, { customerId: null, request: "" })),
    Effect.catchCause(() => refuse("elsewhere_failed")),
  );

/** How a service makes sure of somebody. The database names none that no plugin brings. */
export const shapeOf = (name: ModuleName) =>
  Registry.use(({ secondStep }) => Effect.orDie(Effect.fromNullishOr(secondStep.get(name)))).pipe(
    Effect.map(({ nature }) => nature.shape),
  );

/** Each of these services once, with what a page has to know to ask for it. */
export const known = (names: ReadonlyArray<ModuleName>) =>
  Effect.forEach(Array.dedupe(names), (service) => Effect.map(shapeOf(service), (shape) => ({ service, shape })));

/** The services at which somebody on a side can set up a second step. One that does not open is offered to nobody. */
export const offered = Effect.fn("StepServices.offered")(function* (realm: Realm) {
  const { secondStep: modules } = yield* Registry;
  const names = yield* Modules.offeredOf("secondStep", modules.values());
  const open = yield* Effect.filter(names, (name) =>
    Modules.chosen("secondStep", name).pipe(
      Effect.map(({ audience }) => isFor(audience, realm)),
      Effect.orElseSucceed(() => false),
    ),
  );
  return yield* known(open);
});

/** Finds no service that is not offered on a side. */
export const requireOffered = Effect.fnUntraced(function* (realm: Realm, name: ModuleName, shape: StepShape) {
  const isThere = Array.some(yield* offered(realm), (one) => one.service === name && one.shape === shape);
  return isThere ? undefined : yield* new NotFound();
});

const mismatched = unreachable("It is asked in another way.");

/** As whom a service knows whoever has a code, or nobody if the code is not good. */
export const whose = (name: ModuleName, shown: ShownCode) =>
  Effect.map(
    asking(name, "Code", (opened) => (opened.shape === "code" ? opened.whose(shown) : mismatched)),
    Option.fromNullOr,
  );

/** Asks a service with pages of its own. */
export const visiting = <A, R>(
  name: ModuleName,
  action: "Departure" | "Arrival",
  ask: (opened: ByVisit) => Effect.Effect<A, ModuleError, R>,
) => asking(name, action, (opened) => (opened.shape === "visit" ? ask(opened) : mismatched));
