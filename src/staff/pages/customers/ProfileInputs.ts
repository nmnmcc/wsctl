/** The fields for what is written down about a customer, part by part, whether the account is new or changes. */
import type { Html } from "effect/ui/html";

import { WhereFields } from "#components/Address";
import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { dialled } from "#components/Phone";
import { currencies, languages, newsChoices, ReadingField, ZoneField } from "#components/Profile";
import { Settled } from "#components/Settled";
import { type CustomerView, NewCustomer } from "#domain/Accounts";
import { reachable } from "#domain/Phone";
import { withQuestions } from "#domain/Questions";
import type { Reading, SiteView } from "#domain/Site";
import { taxIdField } from "#localization/TaxId";

import type { Reads as Shared } from "./Frame.ts";

interface Reads extends Shared {
  readonly visit: Shared["visit"] & { readonly site: SiteView; readonly reading: Reading };
}

/** What staff write down about a customer, with the custom fields in place of the answers that are sent. */
export const StaffProfile = reachable(withQuestions(NewCustomer.to.fields));

/** The place in a form that holds one part of it. */
type Part<Whole, Name extends keyof typeof StaffProfile.Encoded> = Form.Cell<
  Pick<typeof StaffProfile.Encoded, Name>,
  Whole
>;

/** What the customer is called, and where they are called. The address says from where a number is dialled. */
export const ContactInputs = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: Reads,
  fields: Fields.Fields<M, Whole>,
  part: Part<Whole, "address" | "company" | "name" | "phone" | "reading">,
  /** How the name is read, as far as that is known. */
  said?: string,
) => {
  const own = texts.customers.fields;
  return h.div.class("stack").children(
    fields.text(Form.at(part, "name"), { label: own.name }),
    ReadingField(
      fields,
      Form.at(part, "reading"),
      part.value.address,
      { label: own.reading, hint: own.readingHint },
      said,
    ),
    fields.text(Form.at(part, "company"), { label: own.company }),
    fields.optionalText(Form.at(part, "phone"), {
      label: own.phone,
      ...dialled(words, part.value.phone, part.value.address),
    }),
  );
};

export const AddressInputs = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: Reads,
  fields: Fields.Fields<M, Whole>,
  part: Part<Whole, "address">,
) =>
  WhereFields(h, words, fields, Form.at(part, "address"), {
    isDemanded: false,
    label: texts.customers.fields.hasAddress,
  });

export const BillingInputs = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  fields: Fields.Fields<M, Whole>,
  part: Part<Whole, "currency" | "taxId">,
  {
    country,
    known,
  }: {
    /** Where the customer is, which decides what the tax number is called. */
    readonly country: string | undefined;
    /** What is settled about an account that is there already. */
    readonly known?: Pick<typeof CustomerView.Type, "isCurrencyFinal" | "taxId" | "taxIdState">;
  },
) => {
  const { fields: own, taxIds } = texts.customers;
  // What an authority has said holds for the number that is kept, and for no other that somebody enters.
  const state = known !== undefined && part.value.taxId === known.taxId ? known.taxIdState : null;
  return h.div.class("stack").children(
    fields.text(Form.at(part, "taxId"), {
      ...taxIdField(country, { label: own.taxId, hint: own.taxIdHint }),
      ...(state === null ? {} : { unit: taxIds.state[state] }),
    }),
    known?.isCurrencyFinal === true
      ? Settled(h, words, {
          name: "currency",
          label: own.currency,
          value: part.value.currency,
          unit: own.currencyLocked,
        })
      : fields.select(Form.at(part, "currency"), {
          label: own.currency,
          hint: own.currencyHint,
          options: currencies(words, visit.site.currencies),
        }),
  );
};

/** How the customer is written to. */
export const CommunicationInputs = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: Reads,
  fields: Fields.Fields<M, Whole>,
  part: Part<Whole, "language" | "marketing" | "timeZone">,
) => {
  const own = texts.customers.fields;
  return h.div.class("stack").children(
    fields.select(Form.at(part, "language"), {
      label: own.language,
      hint: own.languageHint,
      options: languages,
    }),
    ZoneField(h, words, fields, Form.at(part, "timeZone"), { label: own.timeZone, none: own.timeZoneNone }),
    fields.select(Form.at(part, "marketing"), {
      label: own.marketing,
      hint: own.marketingHint,
      options: newsChoices(words),
    }),
  );
};
