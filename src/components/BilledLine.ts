/** What the lines of invoices and quotes say on a page besides what they bill and what it costs. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import type { InvoiceLine } from "#domain/Invoices";
import type { Party } from "#domain/Party";
import { belowLine } from "#localization/Sums";

import type { Wording } from "./Words.ts";

/** Below what it bills: the code of that, and custom fields. */
export const BelowLine = <M>(
  h: Html.H<M>,
  words: Wording,
  line: Pick<InvoiceLine, "code" | "fields">,
  seller: Pick<Party, "country">,
) =>
  Array.map(belowLine(line, seller, words), (text, index) =>
    h.div.key(`below-${index}`).class("faint small").children(text),
  );

type Taxed = Pick<InvoiceLine, "taxRate">;

/** The column with the rate of each line, if they have different ones. */
export const RateColumn = ({ format, messages }: Wording, lines: ReadonlyArray<Taxed>) =>
  Array.some(lines, ({ taxRate }) => taxRate !== null)
    ? [
        {
          name: messages.document.anyTax,
          cell: ({ taxRate }: Taxed) => (taxRate === null ? null : format.rate(taxRate)),
          isNumber: true,
        },
      ]
    : [];
