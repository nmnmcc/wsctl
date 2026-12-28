/** What a mail that staff write is: a notice, news or an offer. How one says it, and what follows from it. */
import { Array } from "effect";

import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import { MailingKind, needsConsent } from "#domain/Message";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

/** The kinds as something to choose from. */
export const kindsIn = ({ customers }: StaffTexts) =>
  Array.map(MailingKind.literals, (value) => ({ value, label: customers.mailing.kinds[value] }));

/** The choice of a kind. Below it stands who gets such mails, if those are not all. */
export const KindInput = <M, Whole extends object>(
  texts: StaffTexts,
  fields: Fields.Fields<M, Whole>,
  kind: Form.Cell<MailingKind, Whole>,
) => {
  const { mailing: own } = texts.customers;
  return fields.select(kind, {
    label: own.kind,
    options: kindsIn(texts),
    ...(needsConsent(kind.value) ? { hint: own.consentHint } : {}),
  });
};
