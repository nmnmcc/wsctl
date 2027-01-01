/** What people show besides the first thing at a service that a plugin brings, and how many show a second one at all. */
import { Schema } from "effect";

import { SecondStepId } from "./Ids.ts";
import { ModuleName } from "./Modules.ts";
import { RecoveryCodes } from "./Password.ts";
import { secretly } from "./Problem.ts";
import { Code, Line } from "./Text.ts";

/** How a service makes sure of somebody: with a code that they type here, or while they visit its own pages. */
export const StepShape = Schema.Literals(["code", "visit"]);
export type StepShape = typeof StepShape.Type;

/** Who can set up a second step at a service. */
export const Audience = Schema.Literals(["everyone", "staff", "customers"]);
export type Audience = typeof Audience.Type;

/** A service at which somebody can show a second step. */
export const StepService = Schema.Struct({ service: ModuleName, shape: StepShape });
export type StepService = typeof StepService.Type;

/** A second step that somebody has set up at a service. */
export const SecondStepView = Schema.Struct({
  id: SecondStepId,
  ...StepService.fields,
  /** What they call it: which key it is, if they have several, or else the name of the service. */
  name: Line,
  createdAt: Schema.DateTimeUtc,
  lastUsedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type SecondStepView = typeof SecondStepView.Type;

/** The code of a device or an app that a service knows, as somebody types it or a key does. */
export const ServiceCode = Schema.Redacted(Code).check(
  secretly((text) => text !== "", { expected: "a code", problem: { _tag: "Missing" } }),
  secretly((text) => text.length <= 200, {
    expected: "at most 200 characters",
    problem: { _tag: "TooLong", most: 200 },
  }),
);

/** What the pages of a service have sent back with somebody, by the names that it gives. */
export const ServiceAnswer = Schema.Record(
  Schema.String.check(Schema.isMaxLength(100)),
  Schema.String.check(Schema.isMaxLength(4000)),
);
export type ServiceAnswer = typeof ServiceAnswer.Type;

/** What somebody sets up at a service that looks at codes. The first code shows which key it is. */
export const NewSecondStep = Schema.Struct({ service: ModuleName, name: Line, code: ServiceCode });
export type NewSecondStep = typeof NewSecondStep.Type;

/** What has come of a visit to a service. */
export const StepReturn = Schema.TaggedUnion({
  /** They are signed in, and go on where they were. */
  Entered: { next: Schema.String },
  /** They were signed in already, and have shown again that it is them. */
  Confirmed: {},
  /** They have set it up. If it is their first second step, recovery codes come with it. */
  Added: { next: Schema.String, codes: RecoveryCodes },
});
export type StepReturn = typeof StepReturn.Type;

const Share = Schema.Struct({ some: Schema.Int, all: Schema.Int });

/** How many people show more than a password when they sign in, before that is demanded of all of them. */
export const SecondStepShares = Schema.Struct({
  /** Of the administrators whose account is not locked. */
  staff: Share,
  /** Of the people who sign in as customers or for them. */
  customers: Share,
});
export type SecondStepShares = typeof SecondStepShares.Type;
