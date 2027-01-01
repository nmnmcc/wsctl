/** The command `receive`: it takes in a message for the support departments. */
import { Effect, Stdio } from "effect";

import * as Inbound from "#server/Inbound";

import { storing } from "./Equipping.ts";

export const receive = Stdio.Stdio.use(({ stdin }) =>
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- A mail server has to be told as well that this failed.
  Inbound.receive(stdin).pipe(Effect.provide(storing), Inbound.forMailServers),
);
