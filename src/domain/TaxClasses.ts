/**
 * What is taxed alike and reported alike: a class has the code that authorities know such things by, and tax rules can be
 * for it. What has no class is taxed as everything else.
 */
import { Schema } from "effect";

import { TaxClassId } from "./Ids.ts";
import { Line, OptionalCode } from "./Text.ts";

/**
 * The code of a list of goods and services, such as the SAC `998315` for hosting in India, or a number of the
 * Combined Nomenclature. Empty if no authority asks for one.
 */
export const CommodityCode = OptionalCode.check(Schema.isMaxLength(20));

export const TaxClassInput = Schema.Struct({
  /** For staff alone. */
  name: Line,
  code: CommodityCode,
  /**
   * By what a service for sales taxes knows such things, such as `SW050300` for domain names at Avalara. If it is empty, the
   * service takes them for what the operator usually sells.
   */
  serviceCode: OptionalCode.check(Schema.isMaxLength(40)),
});
export type TaxClassInput = typeof TaxClassInput.Type;

/** A class to choose from. */
export const TaxClassName = Schema.Struct({ ...TaxClassInput.fields, id: TaxClassId });
export type TaxClassName = typeof TaxClassName.Type;

export const TaxClassView = Schema.Struct({
  ...TaxClassName.fields,
  /** How many products are of it. */
  products: Schema.Int,
  /** How many domain extensions are of it. */
  extensions: Schema.Int,
});
export type TaxClassView = typeof TaxClassView.Type;
