/**
 * What European banks are told to do with euros, in the forms of ISO 20022 that they take from their customers: an order of
 * transfers, and a collection of debits.
 *
 * @see https://www.iso20022.org/iso-20022-message-definitions?search=pain.001.001.09
 * @see https://www.iso20022.org/iso-20022-message-definitions?search=pain.008.001.08
 */
import { Array, DateTime, pipe, String } from "effect";

import type { Address } from "#domain/Address";
import * as Amount from "#domain/Amount";
import { inBankLetters } from "#domain/BankLetters";
import { compact } from "#domain/BankTransfers";
import type { CalendarDate } from "#domain/CalendarDate";
import type { Creditor } from "#domain/Debits";
import type { Money } from "#domain/Money";
import type { PayoutAccount } from "#domain/Payouts";

import { type Child, element, write } from "./Xml.ts";

/** What is sent, and where to. */
export interface Transfer {
  readonly account: PayoutAccount;
  readonly amount: Money;
}

const node = (name: string, ...children: ReadonlyArray<Child>) => element(name, {}, ...children);

/** The bank of an account. The one of whoever pays has to be written, even if only to say that it is not known. */
const bankOf = (name: string, bic: string, isRequired: boolean) =>
  bic === ""
    ? isRequired
      ? node(name, node("FinInstnId", node("Othr", node("Id", "NOTPROVIDED"))))
      : null
    : node(name, node("FinInstnId", node("BICFI", bic)));

const accountOf = (name: string, iban: string) => node(name, node("Id", node("IBAN", iban)));

/** As much as a bank takes of a text. */
const short = (text: string, length: number): string => pipe(inBankLetters(text), String.slice(0, length), String.trim);

const longestName = 70;
const longestRemittance = 140;

/** What all of the transfers have in common. */
interface Order {
  /** What the bank knows the file by, so that it takes each only once. */
  readonly id: string;
  readonly at: DateTime.Utc;
  readonly name: string;
  readonly iban: string;
  readonly bic: string;
  readonly on: CalendarDate;
  readonly reference: string;
}

const written = ({ amount, currency }: Money) => Amount.format(amount, currency.decimals);

/** How many there are, and what they come to together. */
const countOf = (amounts: ReadonlyArray<Money>) => [
  node("NbOfTxs", `${amounts.length}`),
  node(
    "CtrlSum",
    Array.match(amounts, {
      onEmpty: () => "0",
      onNonEmpty: (those) =>
        Amount.format(Amount.sumAll(Array.map(those, ({ amount }) => amount)), those[0].currency.decimals),
    }),
  ),
];

const instructed = (amount: Money) => element("InstdAmt", { Ccy: "EUR" }, written(amount));

/** The order of transfers. */
export const order = (
  { at, bic, iban, id, name, on, reference }: Order,
  transfers: ReadonlyArray<Transfer>,
): string => {
  const counted = countOf(Array.map(transfers, ({ amount }) => amount));
  return write(
    element(
      "Document",
      { xmlns: "urn:iso:std:iso:20022:tech:xsd:pain.001.001.09" },
      node(
        "CstmrCdtTrfInitn",
        node(
          "GrpHdr",
          node("MsgId", id),
          node("CreDtTm", DateTime.formatIso(at)),
          ...counted,
          node("InitgPty", node("Nm", short(name, longestName))),
        ),
        node(
          "PmtInf",
          node("PmtInfId", id),
          node("PmtMtd", "TRF"),
          ...counted,
          node("PmtTpInf", node("SvcLvl", node("Cd", "SEPA"))),
          node("ReqdExctnDt", node("Dt", on)),
          node("Dbtr", node("Nm", short(name, longestName))),
          accountOf("DbtrAcct", iban),
          bankOf("DbtrAgt", bic, true),
          node("ChrgBr", "SLEV"),
          ...Array.map(transfers, ({ account, amount }, index) =>
            node(
              "CdtTrfTxInf",
              node("PmtId", node("EndToEndId", `${id}-${index + 1}`)),
              node("Amt", instructed(amount)),
              bankOf("CdtrAgt", account.bic, false),
              node("Cdtr", node("Nm", short(account.holder, longestName))),
              accountOf("CdtrAcct", account.number),
              node("RmtInf", node("Ustrd", short(reference, longestRemittance))),
            ),
          ),
        ),
      ),
    ),
  );
};

/** An amount that is taken from the account of somebody, who has given a mandate for that. */
export interface Collection {
  /** What both banks call it, by which it is known again if it comes back. */
  readonly reference: string;
  readonly holder: string;
  readonly number: string;
  /** Where the holder lives, if one of the banks wants to know it. */
  readonly address: Address | null;
  readonly amount: Money;
  /** What the mandate is called, and the day on which it was given. */
  readonly mandate: string;
  readonly signedOn: string;
  /** What the holder reads on their statement. */
  readonly text: string;
}

/** In parts, as banks take no other addresses any more. */
const addressOf = ({ country, lines, locality, postcode }: Address) =>
  node(
    "PstlAdr",
    node("PstCd", short(postcode, 16)),
    node("TwnNm", short(locality, 35)),
    node("Ctry", country),
    ...Array.map(Array.take(lines, 2), (line) => node("AdrLine", short(line, longestName))),
  );

/** The collection of some debits, all of which are taken on one day. */
export const collection = (
  { at, creditor, id, on }: Pick<Order, "at" | "id" | "on"> & { readonly creditor: Creditor },
  debits: ReadonlyArray<Collection>,
): string => {
  const counted = countOf(Array.map(debits, ({ amount }) => amount));
  const name = short(creditor.name, longestName);
  return write(
    element(
      "Document",
      { xmlns: "urn:iso:std:iso:20022:tech:xsd:pain.008.001.08" },
      node(
        "CstmrDrctDbtInitn",
        node(
          "GrpHdr",
          node("MsgId", id),
          node("CreDtTm", DateTime.formatIso(at)),
          ...counted,
          node("InitgPty", node("Nm", name)),
        ),
        node(
          "PmtInf",
          node("PmtInfId", id),
          node("PmtMtd", "DD"),
          // The bank books one sum for all of them.
          node("BtchBookg", "true"),
          ...counted,
          node(
            "PmtTpInf",
            node("SvcLvl", node("Cd", "SEPA")),
            node("LclInstrm", node("Cd", "CORE")),
            // The first one of a mandate need not be told from the others.
            node("SeqTp", "RCUR"),
          ),
          node("ReqdColltnDt", on),
          node("Cdtr", node("Nm", name)),
          accountOf("CdtrAcct", compact(creditor.number)),
          bankOf("CdtrAgt", compact(creditor.bic), true),
          node("ChrgBr", "SLEV"),
          node(
            "CdtrSchmeId",
            node(
              "Id",
              node(
                "PrvtId",
                node("Othr", node("Id", compact(creditor.identifier)), node("SchmeNm", node("Prtry", "SEPA"))),
              ),
            ),
          ),
          ...Array.map(debits, ({ address, amount, holder, mandate, number, reference, signedOn, text }) =>
            node(
              "DrctDbtTxInf",
              node("PmtId", node("EndToEndId", reference)),
              instructed(amount),
              node("DrctDbtTx", node("MndtRltdInf", node("MndtId", mandate), node("DtOfSgntr", signedOn))),
              bankOf("DbtrAgt", "", true),
              node("Dbtr", node("Nm", short(holder, longestName)), address === null ? null : addressOf(address)),
              accountOf("DbtrAcct", number),
              node("RmtInf", node("Ustrd", short(text, longestRemittance))),
            ),
          ),
        ),
      ),
    ),
  );
};
