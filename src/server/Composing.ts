/** Invoices that staff put together themselves. */
import { Array, Effect, Struct } from "effect";

import type { Composition } from "#domain/Composing";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import type { DraftEdit, Issuance } from "#domain/Invoices";

import * as Billables from "./Billables.ts";
import * as Billing from "./Billing.ts";
import { Writer } from "./database/Database.ts";
import * as Invoices from "./Invoices.ts";
import * as Ledger from "./Ledger.ts";
import { Account, asked, lockAccounts, withAccount } from "./Operation.ts";
import * as Renewals from "./Renewals.ts";
import * as Transactions from "./Transactions.ts";

/** Puts everything that is chosen on one invoice, or on the draft of one. */
export const compose = Effect.fn("Composing.compose")(function* ({
  billables,
  domains,
  due,
  isDraft,
  lines,
  notes,
  notify,
  services,
}: Composition) {
  yield* Invoices.requireAhead(due);
  const { lines: renewed, ...way } = yield* Renewals.billNext({ domains, services });
  const beside = Array.flatten(yield* Effect.forEach(billables, Billables.now));
  const all: ReadonlyArray<Invoices.Line> = [
    ...renewed,
    ...Array.map(beside, Struct.get("line")),
    ...Array.map(lines, (line) => ({ kind: "manual" as const, ...line })),
  ];
  if (Array.isReadonlyArrayEmpty(all)) return yield* Ledger.refuse("nothing_to_invoice");
  const { id } = yield* Invoices.raise({
    ...way,
    lines: all,
    due,
    notes,
    owed: true,
    draft: isDraft,
    announce: notify,
  });
  return id;
});

/** Writes a draft for another customer, with their taxes and in their language, and deletes the one that there was. */
const giveTo = Effect.fnUntraced(function* (id: InvoiceId, customerId: CustomerId) {
  const { currency } = yield* Account;
  const draft = yield* Ledger.invoiceOf(id);
  if (draft.status !== "draft") return yield* Ledger.refuse("invoice_not_draft");
  if (!Billing.isForOthers(draft)) return yield* Ledger.refuse("draft_not_for_others");
  const other = yield* withAccount(customerId)(
    Effect.gen(function* () {
      const { currency: theirs } = yield* Account;
      if (theirs.code !== currency.code) return yield* Ledger.refuse("accounts_currency_differs");
      return yield* Invoices.raise({
        ...Struct.pick(draft, ["notes", "owed"]),
        lines: Array.map(draft.items, (item) => ({ kind: "manual" as const, ...Invoices.contentOf(item) })),
        due: draft.dueOn,
        draft: true,
      });
    }),
  );
  yield* Billing.removeDraft(id);
  return other.id;
});

/** Writes anew what has no number yet. Answers which one it is then, as another customer gets another draft. */
export const rewrite = Effect.fn("Composing.rewrite")(function* (id: InvoiceId, { customer, ...edit }: DraftEdit) {
  if (customer !== undefined) {
    const writer = yield* Writer;
    const { customerId } = yield* asked(
      writer.query.invoices.findFirst({ where: { id }, columns: { customerId: true } }),
    );
    yield* lockAccounts([customerId, customer]);
  }
  return yield* Billing.withOwnerOf(id)(
    Effect.gen(function* () {
      yield* Billing.edit(id, edit);
      const { customer: owner } = yield* Account;
      return customer === undefined || customer === owner.id ? id : yield* giveTo(id, customer);
    }),
  );
});

/** Issues a draft, as it is or as it shall be first. */
export const issue = Effect.fn("Composing.issue")(function* (id: InvoiceId, { announce, edit, usesCredit }: Issuance) {
  const issued = edit === undefined ? id : yield* rewrite(id, edit);
  yield* Billing.withOwnerOf(issued)(Invoices.publish(issued, announce, { isUsed: usesCredit }));
  return issued;
});

/** The invoice as it would be issued. It is put together as in earnest, and taken back. */
export const preview = Effect.fn("Composing.preview")(function* (customerId: CustomerId, composition: Composition) {
  const { seen } = yield* Transactions.witnessed(
    customerId,
    [],
    Effect.flatMap(compose({ ...composition, isDraft: false }), Billing.staffView),
  );
  return seen;
});
