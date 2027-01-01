/** The debits that the operator collects through their own bank: the mandates of customers, and what is taken with them. */
import { sql } from "drizzle-orm";
import { bigint, check, index, snakeCase, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { Address } from "#domain/Address";
import type { Amount } from "#domain/Amount";
import { Creditor, type DebitReturn, type DebitState } from "#domain/Debits";
import type { AdminId, CustomerId, DebitFileId, DebitId, MandateId, PayableId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { GatewayName } from "#domain/Modules";

import type { Placed } from "../../Places.ts";
import { day, id, instant, json, sealed } from "../columns.ts";
import { customers } from "./customers.ts";
import { gateways } from "./drivers.ts";
import { admins } from "./system.ts";

/**
 * What customers have agreed to. It outlives the payment method that it is for, as their bank can ask for it as long as they
 * can have money back.
 */
export const mandates = snakeCase.table(
  "mandates",
  {
    id: id<MandateId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .references(() => customers.id, { onDelete: "set null" }),
    gateway: text()
      .$type<GatewayName>()
      .notNull()
      .references(() => gateways.name),
    /** What the bank of the customer calls it. */
    reference: text().notNull().unique(),
    /** To whom it was given. Nobody else can take money with it. */
    creditor: json(Creditor).notNull(),
    holder: text().notNull(),
    /** The number of the account. */
    number: sealed("payment").notNull(),
    /** What is shown of it. */
    ending: text().notNull(),
    address: json(Address).$type<Placed<Address>>(),
    signedAt: instant().notNull(),
    /** From where it was given, and the words that whoever gave it has read. What was signed elsewhere has its own paper. */
    ip: text(),
    agreement: text(),
    language: text().$type<Language>().notNull(),
    /** The last day on which something was taken with it. */
    lastUsedOn: day(),
    endedAt: instant(),
  },
  (t) => [
    index().on(t.customerId),
    index().on(t.gateway),
    check("mandates_given_with_words", sql`(${t.ip} is null) = (${t.agreement} is null)`),
  ],
);

/** What was handed in at the bank together. */
export const debitFiles = snakeCase.table("debit_files", {
  id: id<DebitFileId>(),
  /** What the bank knows it by, which takes each name only once. */
  name: text().notNull().unique(),
  gateway: text()
    .$type<GatewayName>()
    .notNull()
    .references(() => gateways.name),
  /** Who takes the money, as it was when the file was made. */
  creditor: json(Creditor).notNull(),
  day: day().notNull(),
  /** The last day on which the bank takes the file. */
  handInBy: day().notNull(),
  madeAt: instant().notNull(),
  adminId: uuid()
    .$type<AdminId>()
    .references(() => admins.id, { onDelete: "set null" }),
  handedInAt: instant(),
  /** When its money was entered into the books. */
  collectedAt: instant(),
});

export const debits = snakeCase.table(
  "debits",
  {
    id: id<DebitId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    gateway: text()
      .$type<GatewayName>()
      .notNull()
      .references(() => gateways.name),
    mandateId: uuid()
      .$type<MandateId>()
      .references(() => mandates.id, { onDelete: "set null" }),
    /** An invoice, or several that are paid at once. */
    payableId: uuid().$type<PayableId>().notNull(),
    /** What the customer reads on the statement of their bank. */
    text: text().notNull(),
    /** In euros. */
    amount: bigint({ mode: "number" }).$type<Amount>().notNull(),
    dueOn: day().notNull(),
    fileId: uuid()
      .$type<DebitFileId>()
      .references(() => debitFiles.id),
    state: text().$type<DebitState>().notNull().default("waiting"),
    /** Why it came back, if it did. */
    returned: text().$type<DebitReturn>(),
    createdAt: instant().notNull(),
  },
  (t) => [
    index().on(t.customerId),
    index().on(t.mandateId),
    index().on(t.fileId),
    // As long as one is under way, what it pays for is not taken a second time.
    uniqueIndex("debits_under_way")
      .on(t.payableId)
      .where(sql`${t.state} in ('waiting', 'filed')`),
    check("debits_amount", sql`${t.amount} > 0`),
    check("debits_filed", sql`(${t.fileId} is null) = (${t.state} in ('waiting', 'dropped'))`),
    check("debits_returned", sql`(${t.returned} is not null) = (${t.state} = 'returned')`),
  ],
);
