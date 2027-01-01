/** Showing a second step on the pages of a service that a plugin brings. */
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { Realm } from "../Access.ts";
import { NotFound, Refused, TooMany, Unauthorized } from "../Errors.ts";
import { Departure, Destination } from "../Identities.ts";
import { ModuleName } from "../Modules.ts";
import { ServiceAnswer, StepReturn } from "../SecondSteps.ts";
import { VisitorAccess } from "./Access.ts";

const error = [Refused, NotFound, TooMany];
const service = { realm: Realm, service: ModuleName };

/**
 * The way to a service with pages of its own, and back. The browser keeps a sealed note meanwhile, and nobody else can
 * come back with it.
 */
export class SecondStepsApi extends HttpApiGroup.make("secondSteps")
  .add(
    /** Answers where the browser goes for somebody who has shown the first thing. */
    HttpApiEndpoint.post("setOutToEnter", "/second-steps/:realm/services/:service", {
      params: service,
      payload: Departure,
      success: Destination,
      error,
    }),
    /** Answers where the browser goes for somebody who is signed in, and shows again that it is them. */
    HttpApiEndpoint.post("setOutToConfirm", "/second-steps/:realm/services/:service/confirmation", {
      params: service,
      payload: Departure,
      success: Destination,
      error: [...error, Unauthorized],
    }),
    /** Takes what the service has sent back with the browser, and answers what has come of it. */
    HttpApiEndpoint.post("arrive", "/second-steps/:realm/return", {
      params: { realm: Realm },
      payload: ServiceAnswer,
      success: StepReturn,
      error,
    }),
  )
  .middleware(VisitorAccess) {}
