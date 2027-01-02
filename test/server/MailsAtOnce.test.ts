/** What a mail and its document say while others change what they are about, at whichever moment that falls. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Layer, Option, Schema, String, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CurrencyCode } from "#domain/Text";
import * as BankTransfers from "#server/BankTransfers";
import * as Currencies from "#server/Currencies";
import { enclosures, invoicePdf } from "#server/documents/Documents";
import * as Invoices from "#server/Invoices";
import { inquiry, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import { Postman } from "#server/Postman";

import * as Post from "../support/mail.ts";
import { failing, meanwhile, queriesOf } from "../support/queries.ts";
import * as World from "../support/world.ts";

const way = "banktransfer";
const euro = CurrencyCode.make("EUR");

/** Has the operator take transfers in euros, for which there is a code to scan as well. */
const open = Effect.andThen(
  Payments.saveGateway({ name: way, enabled: true, settings: World.bankAccount }),
  operation(Currencies.add({ code: euro, decimals: 2, rate: 0.9 })),
);

/** An invoice of somebody new, as nobody can announce so many transfers in an hour as a mail has queries. */
const raised = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer("Asha Rao", { currency: euro });
  const { id } = yield* World.onAccount(
    customerId,
    Invoices.raise({
      lines: [{ kind: "manual", description: "Work", amount: Amount.make(1000), taxable: false, taxClassId: null }],
      due: World.begin,
    }),
  );
  return {
    customerId,
    id,
    mailed: Post.deliver({ _tag: "Customer", id: customerId }, { _tag: "InvoiceCreated", invoiceId: id }),
    announced: World.onAccount(customerId, BankTransfers.announce(id, way)),
  };
});

/** Does something as long as the mail is not out, after which it is too late to be in it. */
const inTime = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Post.letters, (sent) => (Array.isReadonlyArrayEmpty(sent) ? Effect.asVoid(effect) : Effect.void));

const sheetIn = ({ content }: { readonly content: Uint8Array }) =>
  Effect.map(Schema.decodeEffect(World.Printed)(new TextDecoder().decode(content)), ({ sheets }) => sheets[0]);

/** Whether the mail that went out, if one did, says of an invoice that is to be paid where the money goes, and its file too. */
const isWhole = Effect.gen(function* () {
  const letter = Array.head(yield* Post.letters);
  // Nobody is told of an invoice that is paid by now, or of one that the database did not answer for.
  if (Option.isNone(letter)) return true;
  const { aside, mark } = yield* sheetIn(yield* Effect.fromOption(Array.head(letter.value.enclosures)));
  const values = Array.map(aside?.rows ?? [], Struct.get("value"));
  return (
    String.startsWith("Balance due")(mark) &&
    Array.contains(values, World.bankAccount.account) &&
    String.startsWith("BCD")(aside?.code?.text ?? "") &&
    Array.every(values, (value) => String.includes(value)(letter.value.text))
  );
});

/** Has something happen at each query of a mail in turn, and answers with the queries at which the mail came out wrong. */
const wrongAt = <E, R>(round: (query: number) => Effect.Effect<unknown, E, R>) =>
  Effect.gen(function* () {
    const queries = yield* queriesOf((yield* raised).mailed);
    yield* Post.onlyLetter;
    assert.isTrue(yield* isWhole);
    return yield* Effect.filter(Array.range(1, queries), (query) =>
      Effect.gen(function* () {
        yield* Post.clear;
        yield* round(query);
        return !(yield* isWhole);
      }),
    );
  });

layer(Layer.provideMerge(Postman.layer, Layer.provideMerge(enclosures, World.layer)), { buildPerTest: true })(
  "A mail about an invoice",
  (test) => {
    test.effect("tells where the money goes whenever the customer says that they have sent it", () =>
      Effect.gen(function* () {
        yield* open;
        const wrong = yield* wrongAt((query) =>
          Effect.flatMap(raised, ({ announced, mailed }) => meanwhile(query, inTime(announced))(mailed)),
        );
        assert.deepStrictEqual(wrong, []);
      }),
    );

    test.effect("has the document that the customer loads later", () =>
      Effect.gen(function* () {
        yield* open;
        const { announced, id, mailed } = yield* raised;
        yield* mailed;
        const [file] = (yield* Post.onlyLetter).enclosures;
        assert(file !== undefined);
        yield* announced;
        assert.deepStrictEqual(yield* sheetIn(yield* inquiry(invoicePdf(id))), yield* sheetIn(file));
      }),
    );

    test.effect("says the same as its document of what is left to pay, whenever money comes", () =>
      Effect.gen(function* () {
        yield* open;
        const wrong = yield* wrongAt((query) =>
          Effect.flatMap(raised, ({ mailed, ...invoice }) =>
            meanwhile(query, inTime(World.pay(invoice, `T-${query}`)))(mailed),
          ),
        );
        assert.deepStrictEqual(wrong, []);
      }),
    );

    test.effect("goes out whole or not at all if the database does not answer", () =>
      Effect.gen(function* () {
        yield* open;
        const wrong = yield* wrongAt((query) =>
          Effect.flatMap(raised, ({ mailed }) => Effect.exit(failing(query)(mailed))),
        );
        assert.deepStrictEqual(wrong, []);
      }),
    );
  },
);
