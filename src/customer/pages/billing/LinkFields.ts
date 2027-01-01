/** What is said of a link with which somebody else pays, wherever one is made. */
import type { Html } from "effect/ui/html";

import { LinkDaysField, WrittenDays } from "#components/domain/LinkDays";
import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import { languageOptions } from "#components/Profile";
import type { Wording } from "#components/Words";
import type { Language } from "#domain/Language";
import { PaymentLinkInput, usualDays } from "#domain/PaymentLinks";
import type { SiteView } from "#domain/Site";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

const { isEnclosed, language, note } = PaymentLinkInput.fields;

export const linkTerms = {
  note,
  days: WrittenDays,
  language,
  isEnclosed,
};

export const usualTerms = (words: Wording) => ({
  note: "",
  days: `${usualDays}`,
  language: words.language,
  isEnclosed: true,
});

const longestNote = 500;

export const NoteField = <M, Whole extends object>(
  { format }: Wording,
  { billing: { share } }: CustomerTexts,
  fields: Fields.Fields<M, Whole>,
  cell: Form.Cell<string, Whole>,
) => fields.area(cell, { label: share.note, hint: share.longest(format.number(longestNote)) });

/** For how long the link is good, and the language of the mails about it. */
export const TermsFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  { billing: { share } }: CustomerTexts,
  fields: Fields.Fields<M, Whole>,
  site: Pick<SiteView, "languages">,
  terms: { readonly days: Form.Cell<string, Whole>; readonly language: Form.Cell<Language, Whole> },
) =>
  h.div.class("form-pairs").children(
    h.div.class("stack").children(
      LinkDaysField(words, share, fields, terms.days),
      fields.select(terms.language, {
        label: words.messages.common.language,
        options: languageOptions(site.languages, [terms.language.value]),
      }),
    ),
  );
