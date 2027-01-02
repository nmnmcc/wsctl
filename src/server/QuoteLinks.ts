/**
 * Links with which somebody who has no account reads and answers the quote that staff have sent them. Whoever has one gets
 * at this quote and at nothing else, until it belongs to an account.
 */
import { Effect, Predicate, Redacted, Result } from "effect";
import { Base64Url } from "effect/encoding";

import { NotFound } from "#domain/Errors";
import type { QuoteId } from "#domain/Ids";
import type { SharedQuote, StrangerAcceptance } from "#domain/QuoteLinks";
import type { Prospect, QuoteMessageInput } from "#domain/Quotes";
import type { Stranger } from "#domain/Store";

import * as Accounts from "./Accounts.ts";
import { Actor, asThemselves, columns } from "./Actor.ts";
import { Arrival } from "./Arrivals.ts";
import { Database } from "./database/Database.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { Account, auditAccount, inquiry, operation, withAccount } from "./Operation.ts";
import * as QuoteMessages from "./QuoteMessages.ts";
import * as Quotes from "./Quotes.ts";
import { Vault } from "./security/Vault.ts";
import * as Sessions from "./Sessions.ts";
import * as TaxIds from "./TaxIds.ts";

/** What a link says of which quote it is. */
export interface Link {
  readonly id: QuoteId;
  readonly token: Redacted.Redacted;
}

/** What is marked. So a link opens the quote only as long as that is for whom it was mailed to. */
const markedFor = (id: QuoteId, { email }: Pick<Prospect, "email">): string => `${id} ${email}`;

/** What lets somebody without an account get at a quote. Nothing is kept of it, as wsctl knows its own marks again. */
export const tokenFor = Effect.fnUntraced(function* (id: QuoteId, prospect: Pick<Prospect, "email">) {
  const mark = yield* Vault.use((vault) => vault.mark("quote", markedFor(id, prospect)));
  return Redacted.make(Base64Url.encode(mark));
});

/** What a link leads to. Nobody gets at what staff have not sent, or what is for somebody else by now. */
const find = Effect.fnUntraced(function* ({ id, token }: Link) {
  const { read } = yield* Database;
  const quote = yield* read.query.quotes.findFirst({
    where: { id, stage: { in: Quotes.sent } },
    columns: { prospect: true },
  });
  if (quote === undefined) return "Over";
  const { prospect } = quote;
  // Whoever makes up a link to it learns nothing else of it, and would have to know its ID.
  if (Predicate.isNull(prospect)) return "Taken";
  const shown = Base64Url.decode(Redacted.value(token));
  const isOurs =
    Result.isSuccess(shown) &&
    (yield* Vault.use((vault) => vault.isMark("quote", markedFor(id, prospect), shown.success)));
  return isOurs ? "Found" : "Over";
});

/** Refuses a link that leads to no quote any more. */
export const admit = Effect.fn("QuoteLinks.admit")(function* (link: Link) {
  return (yield* find(link)) === "Found" ? undefined : yield* Ledger.refuse("link_expired");
});

/** What somebody finds who has a link, with the taxes of somebody else than the quote speaks of if that is asked. */
const look = Effect.fnUntraced(function* (link: Link, stranger?: Parameters<typeof Quotes.strangerView>[1]) {
  const _tag = yield* find(link);
  return _tag === "Found"
    ? ({ _tag, ...(yield* Quotes.strangerView(link.id, stranger)) } satisfies SharedQuote)
    : ({ _tag } satisfies SharedQuote);
});

export const view = (link: Link) => inquiry(look(link)).pipe(Effect.withSpan("QuoteLinks.view"));

/** The same for somebody who is at another address, or has another tax number. An authority is asked about that first. */
export const price = Effect.fn("QuoteLinks.price")(function* (link: Link, { taxId, ...address }: Stranger) {
  yield* inquiry(admit(link));
  const { stranger } = yield* TaxIds.vouch({ address, taxId });
  return yield* inquiry(look(link, stranger));
});

/** Does something with the quote of a link, which is for nobody with an account yet. */
const withLinked = Effect.fnUntraced(function* <A, E, R>(
  link: Link,
  work: (quote: Quotes.Quote) => Effect.Effect<A, E, R>,
) {
  yield* admit(link);
  return yield* Quotes.withQuote(
    link.id,
    Effect.fnUntraced(function* (quote) {
      // Somebody may have taken it into an account at the same moment.
      return yield* Predicate.isNull(quote.customerId) ? work(quote) : new NotFound();
    }),
  );
});

/** Keeps that the quote was opened. A link that leads to none any more has opened nothing. */
export const opened = Effect.fn("QuoteLinks.opened")(function* (link: Link) {
  const { ip } = columns(yield* Actor);
  return (yield* find(link)) === "Found"
    ? yield* withLinked(link, (quote) => Quotes.noteOpening(quote, Limits.visitorOf(ip)))
    : undefined;
});

export const decline = Effect.fn("QuoteLinks.decline")((link: Link) => withLinked(link, Quotes.turnDown));

/** Writes to the staff about the quote. Each message is a mail to them, and whoever has the link may be anybody. */
export const write = Effect.fn("QuoteLinks.write")((link: Link, input: QuoteMessageInput) =>
  withLinked(link, (quote) =>
    Effect.andThen(
      Limits.allow(["quoteMessage", quote.id], { limit: 20, window: "1 hour" }),
      QuoteMessages.ask(quote, input),
    ),
  ),
);

export const askAgain = Effect.fn("QuoteLinks.askAgain")((link: Link) => withLinked(link, QuoteMessages.askOnceMore));

/**
 * Accepts the quote for somebody new, who gets an account with it and is signed in. There is all of it or nothing, so that
 * nobody has an account because of a quote that was refused. Answers the invoice and the token of the session.
 */
export const accept = Effect.fn("QuoteLinks.accept")(function* (
  link: Link,
  { acceptance, account }: StrangerAcceptance,
) {
  yield* inquiry(admit(link));
  yield* Accounts.admit(account.email);
  // An authority is asked about the tax number before anything is written.
  yield* TaxIds.vouch(account);
  const { from } = yield* Arrival;
  const { ip } = columns(yield* Actor);
  return yield* operation(
    withLinked(
      link,
      Effect.fnUntraced(function* ({ currency, id }) {
        // The database makes sure that such a quote has one.
        if (Predicate.isNull(currency)) return yield* new NotFound();
        const { customerId, person } = yield* Accounts.receive(
          { ...account, currency },
          { passwordHash: null, verifiedAt: null },
          { way: { _tag: "Mail" }, from },
        );
        yield* Quotes.assign(id, customerId);
        const invoice = yield* withAccount(customerId)(
          Effect.flatMap(Quotes.accept(id, acceptance, Effect.void), Ledger.invoiceOf),
        ).pipe(asThemselves(person, ip));
        return { invoice, token: yield* Sessions.begin(person, []) };
      }),
    ),
  );
});

/** Takes the quote of a link into the account, where it is answered like any other. */
export const take = Effect.fn("QuoteLinks.take")(function* (link: Link) {
  const { customer } = yield* Account;
  return yield* withLinked(
    link,
    Effect.fnUntraced(function* (quote) {
      if (quote.currency !== customer.currency) return yield* Ledger.refuse("quote_currency");
      yield* Quotes.assign(quote.id, customer.id);
      return yield* auditAccount({ _tag: "QuoteTaken", ...Quotes.nameOf(quote) });
    }),
  );
});
