/** What a service is: one of the products, or something else in the words of the staff. */
import { Array } from "effect";

import type { Fields } from "#components/Fields";
import type * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { Item, ServicePlaces } from "#domain/Services";
import type { StaffVisit } from "#domain/Site";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { TaxClassField } from "../../TaxField.ts";

type Written = typeof Item.Encoded;

/** Something else than a product, before anybody has said what. */
export const blankItem: Written = { _tag: "Custom", custom: { name: {}, taxable: true, taxClassId: null } };

export const ItemFields = <M, Whole extends object>(
  words: Wording,
  { texts, visit }: { readonly texts: StaffTexts; readonly visit: Pick<StaffVisit, "taxClasses"> },
  fields: Fields<M, Whole>,
  { path, set, value }: Form.Cell<Written, Whole>,
  products: ServicePlaces["products"],
) => {
  const { catalog, sales, titles } = texts;
  const chosen = fields.optionalSelect<string>(
    {
      path: `${path}.productId`,
      value: value._tag === "Product" ? value.productId : null,
      set: (productId) => set(productId === null ? blankItem : { _tag: "Product", productId }),
    },
    {
      label: titles.Product,
      none: sales.service.noProduct,
      options: Array.map(products, ({ id, name }) => ({ value: id, label: words.translate(name) })),
    },
  );
  if (value._tag === "Product") return [chosen];
  const { custom } = value;
  const write = (next: Partial<typeof custom>) => set({ _tag: "Custom", custom: { ...custom, ...next } });
  const taxable = {
    path: `${path}.custom.taxable`,
    value: custom.taxable,
    set: (isTaxed: boolean) => write({ taxable: isTaxed }),
  };
  return [
    chosen,
    fields.translated(
      { path: `${path}.custom.name`, value: custom.name, set: (name) => write({ name }) },
      { label: catalog.name },
    ),
    fields.checkbox(taxable, { label: catalog.taxable }),
    TaxClassField(
      fields,
      { texts, visit },
      {
        taxable,
        taxClassId: {
          path: `${path}.custom.taxClassId`,
          value: custom.taxClassId,
          set: (taxClassId) => write({ taxClassId }),
        },
      },
    ),
  ];
};
