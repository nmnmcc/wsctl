/** What is not well with this installation, in words and with the page where one sees more of it. */
import { UiHttpApi } from "effect/ui";

import type { Wording } from "#components/Words";
import type { Finding } from "#domain/Health";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { findingText } from "#localization/Findings";

import { queries } from "../../Client.ts";
import { placeOf } from "../../FindingPlaces.ts";

export class GetHealth extends UiHttpApi.QueryService<GetHealth>()("staff/GetHealth", {
  ...queries,
  group: "overview",
  endpoint: "health",
}) {}

export const findingsIn = (texts: StaffTexts, { format, messages, naming }: Wording) => {
  const textOf = findingText(texts, messages, format, naming);
  return (finding: Finding) => ({ text: textOf(finding), place: placeOf(finding) });
};
