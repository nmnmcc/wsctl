import { Array, Effect, Order } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { calledToday } from "#domain/Zones";

import { countries, currencies, placeOf } from "../Places.ts";

/** The time zones that browsers and servers know by name, with the one that has no place. */
const timeZones = Array.sort(
  Array.dedupe(["UTC", ...Array.map(Intl.supportedValuesOf("timeZone"), calledToday)]),
  Order.String,
);

export const PlacesLive = HttpApiBuilder.group(Api, "places", (handlers) =>
  handlers.handleAll({
    list: () => Effect.succeed({ countries, currencies, timeZones }),
    get: ({ params: { country } }) => Effect.succeed(placeOf(country)),
  }),
);
