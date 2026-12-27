/** What the pages about the keys of an administrator share. */
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { openapiPath, referenceAddress } from "#domain/api/StaffSide";
import { addressIn } from "#domain/Site";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";

export const group = "staffSignIn";

export class ListOwnKeys extends UiHttpApi.QueryService<ListOwnKeys>()("staff/ListOwnKeys", {
  ...queries,
  group,
  endpoint: "keys",
}) {}

/** Where the calls are described that a key can make: for people, and for programs that make clients of it. */
export const Manuals = <M>(
  h: Html.H<M>,
  { profile: { keys: own } }: StaffTexts,
  site: Parameters<typeof addressIn>[0],
) =>
  h.p
    .class("row")
    .children(
      h.a.attrs({ href: referenceAddress, rel: "external" }).children(own.manual),
      h.a.attrs({ href: addressIn(site, openapiPath), rel: "external" }).children(own.openapi),
    );
