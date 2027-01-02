import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { mayAccess, personIn } from "#domain/Access";
import { CurrentCustomer } from "#domain/api/Access";
import { Api } from "#domain/api/Api";

import * as Keys from "../Keys.ts";
import { inquiry, ofAccount } from "../Operation.ts";
import { changeOwn, readOwn } from "./Account.ts";
import { change } from "./Customers.ts";

export const CustomerKeysLive = HttpApiBuilder.group(Api, "customerKeys", (handlers) =>
  handlers.handleAll({
    list: ({ params }) => inquiry(ofAccount(params.id)(Keys.listOfAccount())),
    remove: (request) => change(Keys.removeOfAccount(request.params.keyId))(request),
  }),
);

const person = Effect.map(CurrentCustomer, ({ session }) => personIn(session));

/** Whose keys somebody sees: only their own, unless they decide who gets into the account. */
const seen = Effect.map(CurrentCustomer, ({ session }) =>
  mayAccess(session, "contacts") ? undefined : personIn(session),
);

export const OwnKeysLive = HttpApiBuilder.group(Api, "ownKeys", (handlers) =>
  handlers.handleAll({
    list: () => Effect.flatMap(seen, (maker) => readOwn(Keys.listOfAccount(maker))),
    add: ({ payload }) => Effect.flatMap(person, (id) => changeOwn(Keys.addForCustomer(id, payload))),
    replace: ({ params, payload }) =>
      Effect.flatMap(person, (id) => changeOwn(Keys.replaceOfAccount(id, params.id, payload))),
    remove: ({ params }) => Effect.flatMap(seen, (maker) => changeOwn(Keys.removeOfAccount(params.id, maker))),
  }),
);
