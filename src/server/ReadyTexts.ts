/** What staff can put into an answer without writing it: canned replies, and links to articles of the help. */
import { Array, Effect, Order, pipe, Predicate, String } from "effect";

import type { CustomerId, TicketId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import { beginningOf, escaped } from "#domain/Markdown";
import { type Facts, partsOf } from "#domain/Placeholders";
import type { ReadyFilter, ReadyFilterFor, ReadyTexts, TicketToBe } from "#domain/Support";
import { find as findText } from "#domain/Translated";
import { folded } from "#domain/Unicode";

import * as Content from "./Content.ts";
import { Database } from "./database/Database.ts";
import { wordsOf } from "./database/Words.ts";
import { known, Office } from "./Operation.ts";
import { articlePage } from "./Site.ts";
import { cannedReplyList, colleague, sighted, speaking, speakingToBe } from "./Support.ts";

/** How much of an article staff see before they send a link to it. */
const glimpse = 600;

/** What the placeholders stand for in a ticket that the one who acts can see. */
export const factsOf = Effect.fn("ReadyTexts.factsOf")(function* (ticketId: TicketId) {
  const who = yield* colleague;
  const { facts } = yield* speaking(yield* sighted(who, ticketId), who.adminId);
  return facts;
});

/** The same in one that the one who acts is about to open. */
export const factsFor = Effect.fn("ReadyTexts.factsFor")(function* (ticket: TicketToBe) {
  const { adminId } = yield* colleague;
  const { facts } = yield* speakingToBe(ticket, adminId);
  return facts;
});

/** Whom a text is for, and what there is to be put into it. */
interface Reader {
  readonly customerId: CustomerId | null;
  readonly language: Language;
  readonly facts: Facts;
}

/** What can be said to somebody. Those come first of which the name has every word that is looked for. */
const findFor = Effect.fnUntraced(function* (search: string, { customerId, facts, language }: Reader) {
  const { settings } = yield* Office;
  const words = wordsOf(search);
  const fits = (text: string) => Array.every(words, (word) => String.includes(word)(folded(text)));
  const replies = pipe(
    yield* cannedReplyList,
    Array.flatMap(({ category, files, id: reply, message, name }) =>
      Array.map(Array.fromNullishOr(findText(message, [language, settings.language])), (written) => ({
        id: reply,
        category,
        files,
        name,
        ...written,
      })),
    ),
    Array.filter(({ category, name, text }) => fits(`${name} ${category} ${text}`)),
    Array.sortWith(({ name }) => fits(name), Order.flip(Order.Boolean)),
    Array.map(({ category, files, id: reply, language: written, name, text }) => ({
      id: reply,
      category,
      files,
      name,
      language: written,
      parts: partsOf(text, facts),
    })),
  );
  const articles = yield* Content.offered(search, {
    language,
    customer: Predicate.isNull(customerId) ? null : { id: customerId, seesServices: false, seesMoney: false },
  });
  return {
    replies,
    articles: yield* Effect.forEach(articles, ({ body, category, id: article, slug, title }) =>
      Effect.map(articlePage(slug), ({ href }) => ({
        id: article,
        title,
        category,
        beginning: beginningOf(body.text, glimpse),
        link: `[${escaped(title.text)}](${href})`,
      })),
    ),
  } satisfies ReadyTexts;
});

/** What can go into an answer in a ticket. */
export const inTicket = Effect.fn("ReadyTexts.inTicket")(function* (ticketId: TicketId, { search = "" }: ReadyFilter) {
  const { read } = yield* Database;
  const who = yield* colleague;
  const id = yield* sighted(who, ticketId);
  const reader = yield* known(
    read.query.tickets.findFirst({ where: { id }, columns: { customerId: true, language: true } }),
  );
  const { facts } = yield* speaking(id, who.adminId);
  return yield* findFor(search, { ...reader, facts });
});

/** What can go into the first message of a ticket that somebody is about to open. */
export const toBegin = Effect.fn("ReadyTexts.toBegin")(function* ({ search = "", ...ticket }: ReadyFilterFor) {
  const { adminId } = yield* colleague;
  const { facts, language } = yield* speakingToBe(ticket, adminId);
  return yield* findFor(search, { customerId: ticket.customerId ?? null, facts, language });
});
