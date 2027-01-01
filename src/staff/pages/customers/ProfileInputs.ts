/** The fields for what is written down about a customer, part by part, whether the account is new or changes. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { WhereFields } from "#components/Address";
import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { dialled } from "#components/Phone";
import { currencies, languageOptions, newsChoices, ReadingField, ZoneField } from "#components/Profile";
import { Settled } from "#components/Settled";
import { type GroupView, located, NewCustomer } from "#domain/Accounts";
import { withQuestions } from "#domain/Questions";
import type { Reading, SiteView } from "#domain/Site";
import type { TaxIdState } from "#domain/TaxId";
import { taxIdField } from "#localization/TaxId";

import type { Reads as Shared } from "./Frame.ts";

interface Reads extends Shared {
  readonly visit: Shared["visit"] & { readonly site: SiteView; readonly reading: Reading };
}

/** What staff write down about a customer, with the custom fields in place of the answers that are sent. */
export const StaffProfile = located(withQuestions(NewCustomer.to.fields));

/** The place in a form that holds one part of it. */
type Part<Whole, Name extends keyof typeof StaffProfile.Encoded> = Form.Cell<
  Pick<typeof StaffProfile.Encoded, Name>,
  Whole
>;

/** What the customer is called, and where they are called. The address says from where a number is dialled. */
export const contactFields = <M, Whole extends object>(
  { texts, words }: Shared,
  fields: Fields.Fields<M, Whole>,
  part: Part<Whole, "address" | "company" | "name" | "phone" | "reading">,
  /** How the name is read, as far as that is known. */
  said?: string,
) => {
  const own = texts.customers.fields;
  return [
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
  ] as const;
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

export const billingFields = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  fields: Fields.Fields<M, Whole>,
  part: Part<Whole, "currency" | "taxId">,
  {
    country,
    isCurrencyFinal,
    state,
  }: {
    /** Where the customer is, which decides what the tax number is called. */
    readonly country: string | undefined;
    /** What an authority has said of the number that stands in the field. */
    readonly state: TaxIdState | null;
    /** Whether something is written in the currency already, so that it stays. */
    readonly isCurrencyFinal: boolean;
  },
) => {
  const { fields: own } = texts.customers;
  return [
    fields.text(Form.at(part, "taxId"), {
      ...taxIdField(country, { label: own.taxId, hint: own.taxIdHint }),
      ...(state === null ? {} : { unit: words.messages.document.taxIds.states[state] }),
    }),
    isCurrencyFinal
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
  ] as const;
};

export const GroupField = <M, Whole extends object>(
  fields: Fields.Fields<M, Whole>,
  { texts }: Pick<Shared, "texts">,
  cell: Form.Cell<string | null, Whole>,
  groups: ReadonlyArray<Pick<GroupView, "id" | "name">>,
) =>
  fields.optionalSelect(cell, {
    label: texts.customers.fields.group,
    options: Array.map(groups, ({ id, name }) => ({ value: id, label: name })),
  });

/** How the customer is written to. */
export const communicationFields = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: Reads,
  fields: Fields.Fields<M, Whole>,
  part: Part<Whole, "language" | "marketing" | "timeZone">,
) => {
  const own = texts.customers.fields;
  return [
    fields.select(Form.at(part, "language"), {
      label: own.language,
      hint: own.languageHint,
      options: languageOptions(words.languages, [part.value.language]),
    }),
    ZoneField(h, words, fields, Form.at(part, "timeZone"), { label: own.timeZone, none: own.timeZoneNone }),
    fields.select(Form.at(part, "marketing"), {
      label: own.marketing,
      hint: own.marketingHint,
      options: newsChoices(words),
    }),
  ] as const;
};
