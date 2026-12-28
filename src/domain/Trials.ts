/**
 * Trials of products: the panel sets up an account as the settings of a product say, for nobody and without an invoice, so
 * that staff see whether a customer would get what was meant. An hour later the account is deleted.
 */
import { Schema } from "effect";

import { ModuleLogId, ServerId, ServiceId, TrialId } from "./Ids.ts";
import { HostName } from "./Text.ts";

/**
 * What is done in a trial, in this order: the panel is asked for each of these, and `mail` sends whoever tries the product
 * what a customer would read. What cannot be done is left out.
 */
export const TrialStep = Schema.Literals(["create", "usage", "login", "mail", "terminate"]);
export type TrialStep = typeof TrialStep.Type;

export const TrialInput = Schema.Struct({
  /** The domain of the account, or the host name of a machine. */
  domain: HostName,
  /** Without a server it is the one that would get the next service. */
  serverId: Schema.NullOr(ServerId),
});
export type TrialInput = typeof TrialInput.Type;

/** How a step of a trial went. */
export const StepTaken = Schema.Struct({
  step: TrialStep,
  at: Schema.DateTimeUtc,
  /** How many milliseconds it took. */
  took: Schema.Int,
  /** What the server said, in its own words, if it did not do it. */
  trouble: Schema.NullOr(Schema.String),
});
export type StepTaken = typeof StepTaken.Type;

export const TrialResult = Schema.Literals(["passed", "failed"]);
export type TrialResult = typeof TrialResult.Type;

export const TrialView = Schema.Struct({
  id: TrialId,
  server: Schema.Struct({ id: ServerId, name: Schema.String }),
  /** Who has tried it. Nobody if a program did, or whoever did is gone. */
  admin: Schema.NullOr(Schema.String),
  domain: HostName,
  /** The name of the account at the panel. */
  username: Schema.String,
  startedAt: Schema.DateTimeUtc,
  steps: Schema.Array(StepTaken),
  /** Nothing as long as the panel is at work. */
  result: Schema.NullOr(TrialResult),
  /** When the account will be deleted. Nothing once that has begun. */
  endsAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Since when nothing of the trial is left at the server. */
  goneAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type TrialView = typeof TrialView.Type;

/** A time that the panel was to set up a service of a product for a customer, as the log has it. */
export const SetupTaken = Schema.Struct({
  id: ModuleLogId,
  serviceId: ServiceId,
  at: Schema.DateTimeUtc,
  /** How many milliseconds it took. */
  took: Schema.Int,
  failed: Schema.Boolean,
});
export type SetupTaken = typeof SetupTaken.Type;
