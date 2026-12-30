/** What the first step of a new installation asks about the company, although it is kept in several places. */
import { Schema } from "effect";

import { Address } from "./Address.ts";
import { completed } from "./Completed.ts";
import { Color, LookFile } from "./Look.ts";
import { dialledIn, Phone } from "./Phone.ts";
import { Rate } from "./Rate.ts";
import { OwnTaxId } from "./TaxId.ts";
import { MemberState, UnionWay } from "./TaxRules.ts";
import { Email, Line, WebAddress } from "./Text.ts";

/** The value added tax that the company charges. */
export const OwnTaxes = Schema.Struct({
  /** The usual rate where the company is. */
  rate: Rate,
  /** Whether prices are entered with it in them. */
  inclusive: Schema.Boolean,
  /**
   * What private customers in the other states of the European Union are charged. With `null` the rules for these stay as
   * they are.
   */
  elsewhere: Schema.NullOr(UnionWay),
});
export type OwnTaxes = typeof OwnTaxes.Type;

const details = {
  companyName: Line,
  companyPhone: Schema.NullOr(Phone),
  companyWebsite: Schema.NullOr(WebAddress),
  /** The number under which the company pays taxes. */
  companyTaxId: OwnTaxId,
  /** Without them, nobody pays any. */
  taxes: Schema.NullOr(OwnTaxes),
  /** The logo that visitors see, which was sent before. */
  logo: Schema.NullOr(LookFile),
  /** The colour from which all others of the pages for customers follow. */
  brandColor: Color,
};

/** The company as it is entered so far. */
export const CompanySoFar = Schema.Struct({
  ...details,
  companyEmail: Schema.NullOr(Email),
  companyAddress: Schema.NullOr(Address),
});
export type CompanySoFar = typeof CompanySoFar.Type;

/** The company with all that somebody has to know of it before they can become a customer. */
export const CompanyStart = Schema.Struct({
  ...details,
  /** Where customers write to, which stands on every invoice. */
  companyEmail: Email,
  companyAddress: Address,
});
export type CompanyStart = typeof CompanyStart.Type;

/** The same in a form. The telephone may be written as it is dialled where the company is. */
export const CompanyForm = completed(CompanyStart, (form) => ({
  ...form,
  companyPhone: form.companyPhone === null ? null : dialledIn(form.companyAddress.country, form.companyPhone),
}));

/** The usual rate of a member state of the European Union, as it has published it for today. */
export const PublishedRate = Schema.Struct({ country: MemberState, rate: Rate });
