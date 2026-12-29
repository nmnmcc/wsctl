/** What reports are called on the pages for staff: those of wsctl, and those that plugins bring. */
import type { Wording } from "#components/Words";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { describing } from "#localization/Reports";

export const describedIn = (
  { report }: Pick<StaffTexts, "report">,
  { reports, translate }: Pick<Wording, "reports" | "translate">,
) => describing(report, reports, translate);
