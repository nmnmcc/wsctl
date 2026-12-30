/** What the pages for customers and those for staff both need. */
import { HttpApi } from "effect/http-api";

import { SameOrigin } from "./Access.ts";
import { EntranceApi } from "./Entrance.ts";
import { ElsewhereApi } from "./Identities.ts";
import { PlacesApi } from "./Places.ts";
import { Protocol } from "./Protocol.ts";
import { SecondStepsApi } from "./SecondSteps.ts";

export class SharedSide extends HttpApi.make("shared")
  .add(EntranceApi, ElsewhereApi, SecondStepsApi, PlacesApi)
  .middleware(SameOrigin)
  .middleware(Protocol)
  .prefix("/api") {}
