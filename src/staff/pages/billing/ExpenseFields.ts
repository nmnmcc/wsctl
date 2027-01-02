/** The fields of something that the operator has paid. */
import { Array, Option } from "effect";
import type { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { currencyChoices } from "#components/Profile";
import type { Wording } from "#components/Words";
import type { ExpenseInput } from "#domain/Expenses";
import type { Currency } from "#domain/Money";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { wayFields } from "./MoneyFields.ts";

type Written = typeof ExpenseInput.Encoded;

export const ExpenseFields = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  fields: Fields.Fields<M, Whole>,
  expense: Form.Cell<Written, Whole>,
  offered: ReadonlyArray<Currency>,
) => {
  const { billing } = texts;
  const own = billing.expenses;
  const [usual] = offered;
  const currency = Option.getOrElse(
    Array.findFirst(offered, ({ code }) => code === expense.value.currency),
    () => usual,
  );
  return h.div.class("stack").children(
    h.div
      .class("columns columns-s")
      .children(
        fields.text(Form.at(expense, "supplier"), { label: billing.suppliers.supplier }),
        fields.text(Form.at(expense, "description"), { label: own.purpose }),
        fields.text(Form.at(expense, "reference"), { label: own.reference }),
      ),
    h.div
      .class("columns columns-s")
      .children(
        fields.day(Form.at(expense, "paidOn"), { label: billing.money.days.out }),
        currency !== undefined && [
          fields.amount(Form.at(expense, "amount"), currency, { label: own.amount, hint: own.amountHint }),
          fields.amount(Form.at(expense, "tax"), currency, { label: own.tax }),
        ],
      ),
    h.div.class("columns columns-s").children(
      offered.length > 1 &&
        fields.select(Form.at(expense, "currency"), {
          label: billing.balances.currency,
          options: currencyChoices(words, offered),
        }),
      ...wayFields({ texts, words }, fields, Form.at(expense, "gateway")),
      fields.optionalText(Form.at(expense, "account"), {
        label: texts.setup.settings.books.account,
        hint: own.accountHint,
      }),
    ),
    fields.text(Form.at(expense, "note"), { label: billing.internalNote }),
  );
};
