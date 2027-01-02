/** What was offered in the other system and not accepted, to customers and to others. */
import { Array, Effect, Option, Result } from "effect";

import { QuoteId } from "#domain/Ids";
import * as Rate from "#domain/Rate";

import * as Currencies from "../Currencies.ts";
import { Database } from "../database/Database.ts";
import type * as tables from "../database/schema/index.ts";
import { Office } from "../Operation.ts";
import { located } from "../Places.ts";
import { type Ground, oneOf } from "./Ground.ts";
import {
  all,
  cameBefore,
  candidates,
  judgeParts,
  judging,
  noonOf,
  partsIn,
  pass,
  repeats,
  wherePossible,
  withoutWhole,
} from "./Passing.ts";
import { addressOf, type Customers, priceIn } from "./People.ts";
import { readIn, type Tables } from "./Reading.ts";

type NewQuote = Omit<typeof tables.quotes.$inferInsert, "number"> & { readonly id: QuoteId };
type NewItem = Omit<typeof tables.quoteItems.$inferInsert, "quoteId">;

export const quotes = Effect.fn("Quotes.quotes")(function* (ground: Ground, files: Tables, owners: Customers) {
  const { now, settings } = yield* Office;
  const own = yield* Currencies.standard;
  const { read } = yield* Database;
  const { catalog } = ground;
  const rows = readIn(files.quotes);
  const numbers = Array.flatMap(rows, ({ number }) => Array.fromNullishOr(number));
  const known = yield* read.query.quotes.findMany({
    columns: { number: true },
    where: { RAW: (quote) => oneOf(quote.number, numbers) },
  });
  const taken = new Set(Array.map(known, ({ number }) => number));
  const isRepeated = repeats(rows, ({ number = null }) => number);
  const items = partsIn("items", "quotes", files.items);

  const given = yield* candidates(ground, "quotes", files.quotes, ({ sentOn = "" }) => sentOn, [items]);
  const passed = pass("quotes", given, (record, { recordId, row }) => {
    const line = judging("quotes", row.line);
    const { closing = "", company = "", introduction = "", notes = "", sentOn, stage, subject, validUntil } = record;
    const number = wherePossible("number", record.number, (text) =>
      Option.liftPredicate(text, (one) => !taken.has(one) && !isRepeated(record)),
    );
    const address = addressOf(record);
    return Result.gen(function* () {
      const owner = yield* line.may("customer", record.customer, owners.find);
      const { country, currency, guestEmail, guestName } = yield* all({
        // What a quote comes to is taxed by it.
        country: owner === null ? line.given("country", record.country) : Result.succeed(null),
        currency: line.must("currency", catalog.currency(record.currency ?? owner?.currency ?? own.code)),
        guestEmail: owner === null ? line.given("guestEmail", record.guestEmail) : Result.succeed(null),
        guestName: owner === null ? line.given("guestName", record.guestName) : Result.succeed(null),
      });
      // An account has one currency.
      if (owner !== null && currency.code !== owner.currency) {
        return yield* Result.fail([
          line.problem("currency", { _tag: "Field", problem: { _tag: "Unknown" }, value: currency.code }),
        ]);
      }
      const lines = yield* judgeParts(
        items,
        record.id,
        "quote",
        ({ description, details = "", discount = Rate.zero, price, quantity = 1, taxed }, about) =>
          Result.map(priceIn(about, currency.decimals)("price", price), (unitPrice) => ({
            at: about.line,
            item: { description, details, quantity, unitPrice, discount, taxable: taxed ?? true } satisfies NewItem,
          })),
        ({ at }) => `${at}`,
      );
      const sentAt = stage === "draft" || sentOn === undefined ? null : noonOf(sentOn);
      const quote: NewQuote = {
        id: QuoteId.make(recordId),
        subject,
        stage,
        validUntil,
        introduction,
        notes: closing,
        staffNotes: notes,
        sentAt,
        toldOn: sentAt === null ? null : (sentOn ?? null),
        createdAt: sentOn === undefined ? now : noonOf(sentOn),
        ...(owner === null && country !== null && guestEmail !== null && guestName !== null
          ? {
              customerId: null,
              currency: currency.code,
              prospect: {
                name: guestName,
                email: guestEmail,
                company,
                address: address.value ?? located({ country, area: record.area ?? "" }),
                taxId: record.taxId ?? "",
                language: record.language ?? settings.language,
              },
            }
          : { customerId: owner?.id ?? null, currency: null, prospect: null }),
      };
      return {
        value: { quote, number: number.value, items: Array.map(lines, ({ item }) => item) },
        remarks: [...number.remarks, ...(owner === null ? address.remarks : [])],
      };
    });
  });
  const lost = withoutWhole("quotes", cameBefore(ground, "quotes"), files.quotes, [items]);
  return { ...passed, entries: [...passed.entries, ...lost] };
});
export type Quotes = Effect.Success<ReturnType<typeof quotes>>;
