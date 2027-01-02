/** What a document is to sevdesk: a receipt of something that was sold, with one tax rule for all of its positions. */
import { Bookkeeper, Domain, Failure, Money } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, pipe, Schema, String } from "effect";

const germany = Domain.CountryCode.make("DE");

/**
 * What sevdesk says of an account for revenue: by what it knows it, and under which tax rules it can be used. These
 * depend on the account and on whether the company is a small business, which charges no taxes.
 */
export const Guide = Schema.Struct({
  accountDatevId: Schema.Int,
  allowedTaxRules: Schema.Array(Schema.Struct({ id: Schema.Int })),
});
export type Guide = typeof Guide.Type;

/** The tax rules for revenue, by the numbers that they have for everybody. */
const rules = {
  taxed: 1,
  /** A company in Germany owes the tax. */
  reverseHere: 5,
  smallBusiness: 11,
  /** It is sold where Germany taxes nothing. */
  outside: 17,
  /** Services for private customers elsewhere in the European Union, with the tax of there. */
  oneStop: 19,
  /** A company elsewhere in the European Union owes the tax. */
  reverseInUnion: 21,
};

/** The tax rule for a document. There is none for the tax of a country for which sevdesk keeps no books. */
const ruleOf = ({ buyer, isReverseCharge, taxed, taxedIn }: Bookkeeper.Bill, isSmall: boolean): number | null => {
  const isInUnion = buyer !== null && Array.contains(Domain.memberStates, buyer);
  if (isReverseCharge) return buyer === germany ? rules.reverseHere : isInUnion ? rules.reverseInUnion : rules.outside;
  if (Array.some(taxed, ({ tax }) => tax !== 0)) {
    if (taxedIn === germany) return rules.taxed;
    return taxedIn !== null && Array.contains(Domain.memberStates, taxedIn) ? rules.oneStop : null;
  }
  if (isSmall) return rules.smallBusiness;
  return buyer === null || isInUnion ? rules.taxed : rules.outside;
};

const byHand = (reason: string) => Failure.refused(`${reason} Enter the document by hand.`);

/** A day as sevdesk writes it, such as 04.03.2026. */
export const dayOf = (day: Domain.CalendarDate) => pipe(day, String.split("-"), Array.reverse, Array.join("."));

/** A document as a receipt that is open until it is booked. What a credit note takes back is less than nothing. */
export const receiptOf = Effect.fnUntraced(function* (
  bill: Bookkeeper.Bill,
  contact: string,
  { accountDatevId, allowedTaxRules }: Guide,
) {
  const { corrects, currency, dueOn, issuedOn, kind, number, taxed, untaxed } = bill;
  const obstacle = Bookkeeper.obstacleOf(bill);
  if (obstacle !== null) return yield* Failure.refused(obstacle);
  if (bill.seller !== germany) return yield* byHand("sevdesk keeps books by the law of Germany only.");
  const allows = (rule: number) => Array.some(allowedTaxRules, ({ id }) => id === rule);
  const rule = ruleOf(bill, allows(rules.smallBusiness) && !allows(rules.taxed));
  if (rule === null) return yield* byHand("sevdesk has no tax rule for the tax of another country.");
  if (!allows(rule)) {
    return yield* byHand(`sevdesk does not take receipts with the tax rule ${rule} on the account for revenue.`);
  }
  const { Amount } = Money;
  const parts = Array.filter(
    [
      ...Array.map(taxed, ({ amount, percent, tax }) => ({ net: amount, tax, percent: percent ?? 0 })),
      { net: untaxed, tax: Amount.zero, percent: 0 },
    ],
    ({ net }) => net !== 0,
  );
  if (!Bookkeeper.isComputable(bill)) {
    return yield* byHand("The tax is rounded for each line, and sevdesk would come to another sum.");
  }
  const inEuros = (amount: Money.Amount.Amount) =>
    Effect.map(
      Money.toDecimal({ amount: kind === "credit_note" ? Amount.negate(amount) : amount, currency }, 2),
      (text) => Number(text),
    );
  return {
    voucher: {
      objectName: "Voucher",
      mapAll: true,
      voucherDate: dayOf(issuedOn),
      supplier: { id: Number(contact), objectName: "Contact" },
      description: number,
      status: 100,
      taxRule: { id: `${rule}`, objectName: "TaxRule" },
      creditDebit: "D",
      voucherType: "VOU",
      currency: currency.code,
      ...(dueOn !== null && { paymentDeadline: dayOf(dueOn) }),
    },
    voucherPosSave: yield* Effect.forEach(parts, ({ net, percent, tax }) =>
      Effect.all({
        objectName: Effect.succeed("VoucherPos"),
        mapAll: Effect.succeed(true),
        accountDatev: Effect.succeed({ id: accountDatevId, objectName: "AccountDatev" }),
        taxRate: Effect.succeed(percent),
        // sevdesk computes the tax from what is with it.
        net: Effect.succeed(false),
        sumNet: inEuros(net),
        sumGross: inEuros(Amount.sum(net, tax)),
        comment: Effect.succeed(corrects === null ? null : `Zu Rechnung ${corrects}`),
      }),
    ),
  };
});
