/** What the rules of a form lead to, as they stand there at the moment. */
import { Array, Option, Schema, String } from "effect";
import type { Html } from "effect/ui/html";

import { WrittenAddress } from "#components/Address";
import { reached } from "#components/Show";
import { Address } from "#domain/Address";
import * as Phone from "#domain/Phone";
import type { SettingsForm } from "#domain/Settings";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

type Values = typeof SettingsForm.Encoded;

/** The name and the address of the company, as a document begins with them. */
export const Letterhead = <M>(
  h: Html.H<M>,
  { setup }: StaffTexts,
  { companyAddress, companyEmail, companyName, companyPhone, companyRegistration, companyTaxId }: Values,
) =>
  h.aside
    .class("card stack stays")
    .attrs(reached(setup.settings.letterhead))
    .children(
      h.h2(setup.settings.letterhead),
      h.div.class("stack").children(
        h.p(h.strong(companyName)),
        // What is not an address yet is not written.
        companyAddress !== null &&
          Option.match(Schema.decodeOption(Address)(companyAddress), {
            onNone: () => null,
            onSome: (address) => WrittenAddress(h, { props: { address } }),
          }),
        h.div
          .class("value-lines")
          .children(
            ...Array.map(
              Array.filter(
                [
                  companyEmail ?? "",
                  Phone.formatIn(companyAddress?.country, companyPhone ?? ""),
                  companyTaxId,
                  companyRegistration,
                ],
                String.isNonEmpty,
              ),
              (line, index) => h.div.key(`${index}`).children(line),
            ),
          ),
      ),
    );
