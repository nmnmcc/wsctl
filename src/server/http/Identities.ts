import { Effect, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import type { Realm } from "#domain/Access";
import { CurrentVisitor } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { Unauthorized } from "#domain/Errors";
import type { Person } from "#domain/Person";

import * as Connections from "../Connections.ts";
import * as FirstOrders from "../FirstOrders.ts";
import * as Identities from "../Identities.ts";
import { inquiry, operation } from "../Operation.ts";
import * as Sessions from "../Sessions.ts";
import * as SignInServices from "../SignInServices.ts";
import { explained } from "./Elsewhere.ts";
import { asStranger, enter, goOn, keepUnderWay, sessionIn, underWay } from "./Entrance.ts";
import { keep, note } from "./Notes.ts";
import { told } from "./Orders.ts";

/** Who is signed in in the browser, as only they may connect an account there to themselves, or show there that it is them. */
const signedIn = Effect.fnUntraced(function* (realm: Realm) {
  const token = yield* sessionIn(realm);
  const { ip } = yield* CurrentVisitor;
  const person: Option.Option<Person> =
    realm === "staff"
      ? Option.map(yield* Sessions.staffOf(token, ip), ({ id }) => ({ _tag: "Admin", id }))
      : Option.map(yield* Sessions.userOf(token), ({ id }) => ({ _tag: "User", id }));
  return Option.getOrNull(Option.map(person, (known) => ({ person: known, token })));
});

/** Has the browser keep the note for the way, and answers where that begins. */
const away = <E, R>(departure: Effect.Effect<{ readonly note: string; readonly url: string }, E, R>) =>
  Effect.flatMap(departure, ({ note: text, url }) => Effect.as(keep(text), { url }));

export const ElsewhereLive = HttpApiBuilder.group(Api, "elsewhere", (handlers) =>
  handlers.handleAll({
    setOut: ({ params: { realm, slug }, payload }) => away(asStranger(Identities.setOut(realm, slug, payload.next))),
    setOutToJoin: ({ params, payload }) => away(asStranger(Identities.setOutToJoin(params.slug, payload))),
    setOutToConfirm: ({ params: { realm, slug } }) =>
      Effect.gen(function* () {
        const here = yield* signedIn(realm);
        if (here === null) return yield* new Unauthorized();
        return yield* away(asStranger(Identities.setOutToConfirm(here.person, slug)));
      }),
    arrive: ({ params: { realm, slug }, payload }) =>
      Effect.gen(function* () {
        const here = yield* signedIn(realm);
        const { answer, begun, passed, ...kept } = yield* asStranger(
          Identities.arrive(yield* note, realm, slug, payload, here),
        );
        yield* keep(kept.note);
        if (passed !== null) yield* goOn(realm, passed);
        if (begun !== null) yield* keepUnderWay(begun);
        return answer;
      }),
    newcomer: ({ params }) => Effect.flatMap(note, (text) => inquiry(Identities.newcomer(params.realm, text))),
    register: ({ payload }) =>
      Effect.gen(function* () {
        const { next, token } = yield* asStranger(Identities.register(yield* underWay, yield* note, payload));
        yield* keep(null);
        yield* enter("customer", token);
        return { next };
      }),
    order: ({ payload }) =>
      Effect.gen(function* () {
        const { token, ...placed } = yield* asStranger(FirstOrders.placeFromElsewhere(yield* note, payload));
        yield* keep(null);
        yield* enter("customer", token);
        return told(placed);
      }),
  }),
);

export const IdentityProvidersLive = HttpApiBuilder.group(Api, "identityProviders", (handlers) =>
  handlers.handleAll({
    list: () => inquiry(Identities.providers),
    get: ({ params }) => inquiry(Connections.signIn(params.id)),
    people: ({ params, query }) => inquiry(SignInServices.people(params.id, query)),
    colleagues: ({ params }) => inquiry(SignInServices.colleagues(params.id)),
    add: ({ payload }) => explained(Identities.addProvider(payload)),
    edit: ({ params, payload }) => explained(Identities.editProvider(params.id, payload)),
    offer: ({ params }) => operation(SignInServices.offer(params.id)),
    withdraw: ({ params, payload }) => operation(SignInServices.withdraw(params.id, payload)),
    remove: ({ params }) => operation(Identities.removeProvider(params.id)),
  }),
);
