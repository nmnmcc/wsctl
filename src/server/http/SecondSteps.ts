import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { Unauthorized } from "#domain/Errors";

import * as StepVisits from "../StepVisits.ts";
import { asStranger, enter, underWay } from "./Entrance.ts";
import { away, keep, note, signedIn } from "./Notes.ts";

export const SecondStepsLive = HttpApiBuilder.group(Api, "secondSteps", (handlers) =>
  handlers.handleAll({
    setOutToEnter: ({ params: { realm, service }, payload }) =>
      Effect.flatMap(underWay, (token) => away(asStranger(StepVisits.setOut(realm, token, service, payload.next)))),
    setOutToConfirm: ({ params: { realm, service }, payload }) =>
      Effect.gen(function* () {
        const here = yield* signedIn(realm);
        if (here === null) return yield* new Unauthorized();
        return yield* away(asStranger(StepVisits.setOutToConfirm(here.person, service, payload.next)));
      }),
    arrive: ({ params: { realm }, payload }) =>
      Effect.gen(function* () {
        const returning = { note: yield* note, begun: yield* underWay, here: yield* signedIn(realm) };
        const { answer, session } = yield* asStranger(StepVisits.arrive(realm, payload, returning));
        yield* keep(null);
        if (session !== null) yield* enter(realm, session);
        return answer;
      }),
  }),
);
