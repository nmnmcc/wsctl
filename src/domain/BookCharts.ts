/**
 * The accounts that charts of accounts have for what wsctl books, for the countries where most companies share one. They
 * are where the form for the accounts can begin. Which ones a company uses is up to its accountant.
 */
import type { BookAccounts } from "./Settings.ts";

/** What payment providers owe has no account of its own in them, so it arrives where all other money does. */
const money = {};

export const bookCharts = {
  /** The chart of DATEV by processes, which most small companies in Germany have. */
  "SKR 03": {
    receivable: "1400",
    credit: "1710",
    grants: "8700",
    revenue: [
      { rate: 19_000, account: "8400" },
      { rate: 7000, account: "8300", tax: "1771" },
    ],
    untaxed: "8200",
    reverseCharge: "8336",
    tax: "1776",
    money,
    elsewhere: "1360",
    noted: "1590",
    fees: "4970",
    expenses: "4900",
    commission: "4760",
    commissionAbroad: "3123",
    inputTax: "1576",
  },
  /** The chart of DATEV in the order of the annual accounts. */
  "SKR 04": {
    receivable: "1200",
    credit: "3250",
    grants: "4700",
    revenue: [
      { rate: 19_000, account: "4400" },
      { rate: 7000, account: "4300", tax: "3801" },
    ],
    untaxed: "4200",
    reverseCharge: "4336",
    tax: "3806",
    money,
    elsewhere: "1460",
    noted: "1370",
    fees: "6855",
    expenses: "6300",
    commission: "6770",
    commissionAbroad: "5923",
    inputTax: "1406",
  },
  /** The plan comptable général, which the law prescribes in France, with six digits. */
  PCG: {
    receivable: "411000",
    credit: "419100",
    grants: "709000",
    revenue: [{ rate: 20_000, account: "706000" }],
    untaxed: "706000",
    reverseCharge: "706000",
    tax: "445710",
    money,
    elsewhere: "512000",
    noted: "471000",
    fees: "627000",
    expenses: "628000",
    commission: "622200",
    commissionAbroad: "622200",
    inputTax: "445660",
  },
} satisfies Readonly<Record<string, typeof BookAccounts.Encoded>>;
