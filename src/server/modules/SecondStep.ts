/** Services at which people show the second step of signing in: a key whose codes they know, or pages of their own. */
import type { Effect, Redacted } from "effect";

import type { Audience, ServiceAnswer, StepShape } from "#domain/SecondSteps";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** What wsctl knows of a service before the operator has an account there. */
export interface Nature {
  readonly shape: StepShape;
}

/** What every service says, whichever way it makes sure of somebody. */
interface Common {
  /** Who can set it up, as the operator has chosen it. */
  readonly audience: Audience;
  /** Finds out whether the service lets wsctl in. */
  readonly trial?: Effect.Effect<void, ModuleError>;
}

/** A code that somebody shows, and the address with which they sign in. */
export interface ShownCode {
  readonly email: string;
  readonly code: Redacted.Redacted;
}

/** A service that knows the codes of a key or of an app. */
export interface ByCode extends Common {
  readonly shape: "code";
  /**
   * As whom the service knows whoever has this code: by the number of their key, for example. It is the same each time, as
   * wsctl keeps it when somebody sets this up and compares it afterwards. `null` if the code is not good, or was used before.
   */
  readonly whose: (shown: ShownCode) => Effect.Effect<string | null, ModuleError>;
}

/** Somebody who leaves for the pages of the service. */
export interface Departure {
  /** As whom the service knows them: the address with which they signed in when they set this up. */
  readonly holder: string;
  /** What the service sends back as `state`, by which wsctl knows that it is an answer to this. */
  readonly state: string;
  /** Where the service sends them back to. */
  readonly back: URL;
}

/** Somebody who has come back from the pages of the service. */
export interface Arrival extends Omit<Departure, "state"> {
  /** What was kept when they left. */
  readonly kept: Redacted.Redacted;
  /** What stood in the address with which they came back. */
  readonly answer: ServiceAnswer;
}

/** A service that asks people on pages of its own. */
export interface ByVisit extends Common {
  readonly shape: "visit";
  /** Where somebody goes, and what has to be kept until they are back. Their browser keeps it sealed. */
  readonly depart: (
    departure: Departure,
  ) => Effect.Effect<{ readonly url: URL; readonly kept: Redacted.Redacted }, ModuleError>;
  /** Whether the service has made sure of them. It is asked itself, as anybody can write an address. */
  readonly arrive: (arrival: Arrival) => Effect.Effect<boolean, ModuleError>;
}

export type SecondStepService = ByCode | ByVisit;

export type SecondStepModule = AccountModule<Nature, SecondStepService>;
