/** What a service that looks for fraud says of an order, and what becomes of the order by it. */
import { Schema } from "effect";

import { ModuleName } from "./Modules.ts";

/**
 * How it stands with an order about which a service is asked. As long as it has not answered, nothing of the order is set
 * up, nor if it finds something that staff have to look at. A service that cannot be reached never lets an order pass.
 */
export const AssessmentState = Schema.Literals(["waiting", "held", "passed"]);
export type AssessmentState = typeof AssessmentState.Type;

/** How likely a service takes a fraud to be: not at all at 0, and certain at 100. */
export const RiskScore = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 }));

/** What a service has found out. */
export const Finding = Schema.Struct({
  score: RiskScore,
  /** Why, in the words of the service, those that weigh most first. */
  reasons: Schema.Array(Schema.String),
  /** By what the service finds it again. */
  reference: Schema.String,
});
export type Finding = typeof Finding.Type;

export const OrderAssessment = Schema.Struct({
  /** The service that was asked. */
  by: ModuleName,
  state: AssessmentState,
  /** Nothing, as long as it has not answered. */
  answer: Schema.NullOr(Schema.Struct({ ...Finding.fields, answeredAt: Schema.DateTimeUtc })),
});
export type OrderAssessment = typeof OrderAssessment.Type;
