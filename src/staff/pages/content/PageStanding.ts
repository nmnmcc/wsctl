/** Whether readers see a page, and whether there is something in it that they do not see yet. */
import type { Html } from "effect/ui/html";

import { Status } from "#components/Show";
import type { OwnPageEntry } from "#domain/OwnPages";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { Published } from "../../States.ts";

export const PageStanding = <M>(
  h: Html.H<M>,
  texts: StaffTexts,
  { isChanged, state }: Pick<OwnPageEntry, "isChanged" | "state">,
) => (state === "published" && isChanged ? Status(h, "warn", texts.content.pages.changed) : Published(h, texts, state));
