/** Who of an account reads a mail that goes to one of them alone. */
import { Effect } from "effect";

import type { Addressee } from "#domain/Job";

import { Database } from "./database/Database.ts";
import { Account, asked } from "./Operation.ts";

/** Somebody of the account, as they read their mails. */
export const readerOf = Effect.fn("Addressees.readerOf")(function* (to: Addressee) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  if (to._tag === "Owner") return { email: customer.email, language: customer.language };
  return yield* asked(
    read.query.contacts.findFirst({
      columns: { email: true, language: true },
      where: { id: to.id, customerId: customer.id },
    }),
  );
});
