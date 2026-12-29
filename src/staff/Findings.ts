/** What the mail server of the operator has found out about the sender of a mail. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { type Mood, Status } from "#components/Show";
import type { Finding, Findings } from "#domain/Incoming";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

const moods: Readonly<Record<Finding, Mood>> = { pass: "good", fail: "bad", none: "quiet" };

/** A row for each proof. They have the names of the standards, which are the same in every language. */
export const findingFacts = <M>(h: Html.H<M>, texts: StaffTexts, findings: Findings | null) => {
  const { dkim, dmarc, spf } = findings ?? { spf: "none", dkim: "none", dmarc: "none" };
  const rows: ReadonlyArray<readonly [name: string, finding: Finding]> = [
    ["SPF", spf],
    ["DKIM", dkim],
    ["DMARC", dmarc],
  ];
  return Array.map(
    rows,
    ([name, finding]) => [name, Status(h, moods[finding], texts.support.ticket.held.findings[finding])] as const,
  );
};
