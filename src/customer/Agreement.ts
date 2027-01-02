/** What of the operator's own rules somebody accepts who orders or becomes a customer, unless there are none. */
import { Array, Schema, Struct } from "effect";

import type { Fields } from "#components/Fields";
import type { Cell } from "#components/Form";
import type { FrameView } from "#domain/Front";
import { expects } from "#domain/Problem";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

const isTrue = (value: boolean): boolean => value;

/** Whether they are accepted, without which nothing is sent. */
export const Agreed = Schema.Boolean.check(Schema.makeFilter(isTrue, expects("terms_accepted")));

/** Whether somebody else has agreed whose data is given away here. */
export const Allowed = Schema.Boolean.check(Schema.makeFilter(isTrue, expects("consent_given")));

/** Which terms the box is about, for what is sent once it is ticked. */
export const termsRead = ({ terms }: Pick<FrameView, "terms">) =>
  terms === null ? {} : { acceptedTerms: Struct.pick(terms, ["version", "language"]) };

export const Agreement = <M, Whole extends object>(
  { frame }: CustomerTexts,
  fields: Fields<M, Whole>,
  cell: Cell<boolean, Whole>,
  { privacyUrl = null, terms }: Pick<FrameView, "terms"> & Partial<Pick<FrameView, "privacyUrl">>,
) => {
  if (terms === null) return null;
  return fields.checkbox(cell, {
    label: Array.join(frame.accept(frame.terms, privacyUrl === null ? null : frame.privacy), ""),
    content: (h) => {
      const link = (label: string, url: string) => h.a.key(url).attrs({ href: url, target: "_blank" }).children(label);
      return frame.accept(link(frame.terms, terms.url), privacyUrl === null ? null : link(frame.privacy, privacyUrl));
    },
  });
};
