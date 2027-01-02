/** What the pages about the keys of administrators share. */
import { Array, Effect, Option } from "effect";
import { HttpApiClientError } from "effect/http-api";
import type { Html } from "effect/ui/html";

import { WatchKey } from "#components/FreshKey";
import type { Wording } from "#components/Words";
import { openapiPath, referenceAddress } from "#domain/api/StaffSide";
import { addressIn, type SiteView } from "#domain/Site";
import type { ApiKeyView } from "#domain/Staff";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { addresses, StaffQuestions } from "./Client.ts";
import { PermissionList } from "./Permissions.ts";
import { StaffRoute } from "./routes.ts";

/** What programs did with a key. */
export const usesOf = ({ admin, description }: ApiKeyView): string =>
  StaffRoute.Log.href({ search: { kind: "Activity", adminId: admin.id, program: description } });

/** What a key may do. */
export const permissionsOfKey =
  <M>(h: Html.H<M>, words: Wording, texts: StaffTexts) =>
  ({ permissions }: ApiKeyView) =>
    PermissionList(h, words, texts, permissions, texts.profile.keys.asOwner);

/** Where a key of an administrator can be tried, and where the calls are described that it can make. */
export const keyPlaces = (site: SiteView) => ({
  trial: addressIn(site, addresses.staffSelf.get()),
  reference: referenceAddress,
  openapi: addressIn(site, openapiPath),
});

/** Looks for the last call with a key of whoever is signed in. */
export const watching = WatchKey.toLayer(
  Effect.map(
    StaffQuestions,
    ({ staffSignIn }) =>
      ({ id }) =>
        staffSignIn.keys().pipe(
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
