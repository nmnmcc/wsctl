import { creditSaid, type Messages, type Taken } from "@nmnmcc/wsctl/plugin/catalog";

import { credit } from "./records.ts";

export const statement: Messages["statement"] = {
  title: "Extracto de la cuenta",
  period: "Periodo",
  what: "Descripción",
  opening: "Saldo inicial",
  closing: "Saldo final",
  debit: "Debe",
  credit: "Haber",
  balance: "Saldo",
  inFavour: "Un saldo negativo es a su favor.",
  fee: (payment) => `Comisión por el pago ${payment}`,
  spent: (supplier, description) => `${supplier}: ${description}`,
  change: (format) => {
    const names = (invoices: ReadonlyArray<{ readonly invoice: string }>) =>
      format.list(invoices.map(({ invoice }) => invoice));
    // What the payment provider took in another currency stands beside what it settled.
    const rated = (taken: Taken | undefined, text: string) =>
      taken === undefined
        ? text
        : `${text} (${format.money(taken.amount)} con un tipo de cambio de ${format.exchangeRate(taken.rate)})`;
    return {
      Invoiced: ({ invoice: n }) => `Factura ${n}`,
      Debited: ({ invoice: n, note }) => `Nota de débito ${note} de la factura ${n}`,
      Credited: ({ invoice: n, note }) => `Factura rectificativa ${note} de la factura ${n}`,
      Paid: ({ invoices, taken }) =>
        rated(
          taken,
          invoices.length === 0
            ? "Pago"
            : invoices.length === 1
              ? `Pago de la factura ${names(invoices)}`
              : `Pago de las facturas ${names(invoices)}`,
        ),
      PaidBack: ({ invoices, taken }) =>
        rated(
          taken,
          invoices.length === 0
            ? "Reembolso a su favor"
            : invoices.length === 1
              ? `Reembolso de la factura ${names(invoices)}`
              : `Reembolso de las facturas ${names(invoices)}`,
        ),
      Struck: ({ invoices, taken }) =>
        rated(
          taken,
          invoices.length === 0
            ? "Pago anulado"
            : invoices.length === 1
              ? `Pago de la factura ${names(invoices)} anulado`
              : `Pago de las facturas ${names(invoices)} anulado`,
        ),
      Granted: ({ reason }) =>
        reason._tag === "Adjusted" ? `Ajuste de saldo: ${reason.note}` : creditSaid(reason, credit(format)),
    };
  },
};
