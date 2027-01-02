/** What the pages about the keys for an account share. */
import { Array, Effect, Option } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { PermissionList } from "#components/Contact";
import { WatchKey } from "#components/FreshKey";
import type { Wording } from "#components/Words";
import { openapiPaths } from "#domain/api/StaffSide";
import type { CustomerKeyView } from "#domain/Keys";
import { addressIn, type SiteView } from "#domain/Site";

import { addresses, CustomerQuestions, queries } from "../../Client.ts";

export const group = "ownKeys";

export class ListOwnKeys extends UiHttpApi.QueryService<ListOwnKeys>()("customer/ListOwnKeys", {
  ...queries,
  group,
  endpoint: "list",
}) {}

/** What a key may do. */
export const permissionsOfKey =
  <M>(h: Html.H<M>, words: Wording) =>
  ({ permissions }: CustomerKeyView) =>
    PermissionList(h, words, permissions);

/** Where a key for an account can be tried, and where the calls are described that it can make. */
export const keyPlaces = (site: SiteView) => ({
  trial: addressIn(site, addresses.account.session()),
  reference: null,
  openapi: addressIn(site, openapiPaths.customers),
});

/** Looks for the last call with a key of whoever is signed in. */
export const watching = WatchKey.toLayer(
  Effect.map(
    CustomerQuestions,
    ({ ownKeys }) =>
      ({ id }) =>
        ownKeys.list().pipe(
          Effect.map((keys) =>
            Option.match(
              Array.findFirst(keys, (one) => one.id === id),
              { onNone: () => null, onSome: ({ lastUse }) => lastUse },
            ),
          ),
          HttpApiClientError.wrap,
        ),
  ),
);
