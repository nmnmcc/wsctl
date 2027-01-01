/** What becomes of the invoice for something that staff order: a mail, none, or a kept payment method that is charged at once. */
import { Array, Option } from "effect";

import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import { hasEnded } from "#domain/Payments";
import type { Assortment, Invoicing } from "#domain/Selling";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

/** What needs no payment method. */
type Way = Exclude<Invoicing["_tag"], "Charged">;

type Billed<Own extends Way> = { readonly _tag: Own } | Extract<typeof Invoicing.Encoded, { readonly _tag: "Charged" }>;

/** Each is known by one name. No payment method is called like the others. */
const nameOf = ({ _tag, payMethodId = _tag }: { readonly _tag: string; readonly payMethodId?: string }): string =>
  payMethodId;

export const InvoicingField = <M, Whole extends object, Own extends Way>(
  fields: Fields.Fields<M, Whole>,
  { today }: Wording,
  { billing, sales: { sell: own }, titles }: StaffTexts,
  { path, set, value }: Form.Cell<Billed<Own>, Whole>,
  {
    methods,
    ways,
  }: {
    readonly methods: Assortment["payMethods"];
    readonly ways: ReadonlyArray<Own>;
  },
) =>
  fields.radios<string>(
    {
      path: `${path}._tag`,
      value: nameOf(value),
      set: (name) =>
        set(
          Option.match(
            Array.findFirst(ways, (way) => way === name),
            {
              onNone: () => ({ _tag: "Charged", payMethodId: name }),
              onSome: (_tag) => ({ _tag }),
            },
          ),
        ),
    },
    {
      label: titles.Invoice,
      options: [
        // One that has expired is refused by most banks, but not by all.
        ...Array.map(methods, (method) => ({
          value: method.id,
          label: own.charging(hasEnded(method, today) ? billing.invoices.ended(method.label) : method.label),
        })),
        ...Array.map(ways, (way: Way) => ({
          value: way,
          label: own.invoicings[way],
          ...(way === "None" ? { about: own.invoicingHint } : {}),
        })),
      ],
    },
  );
