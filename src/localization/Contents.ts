/** What an invoice is for, and what a line of a statement is about, in the words of their reader. */
import { Array, String } from "effect";

import type { InvoiceContent } from "#domain/InvoiceContents";
import { Change, type StatementLine } from "#domain/Statements";

import { type Naming, paymentName } from "./Cells.ts";
import { counted } from "./Counted.ts";
import type { Messages } from "./Messages.ts";
import { firstOf } from "./Purchases.ts";
import type { Words } from "./Words.ts";

type Wording = Pick<Words<Pick<Messages, "document" | "statement">>, "format" | "messages" | "translate">;

/** So many things that an invoice is for are named. */
const mostNamed = 3;

/** What an invoice is for, in a few words. */
export const contentsText = (
  words: Pick<Words<Pick<Messages, "document">>, "format" | "messages" | "translate">,
  contents: ReadonlyArray<InvoiceContent>,
): string => {
  const { format, translate } = words;
  const names = Array.map(Array.take(contents, mostNamed), (content) => {
    if (content._tag === "Service") return counted(words, translate(content.product), content.quantity);
    // Below the first line stands what was chosen for it.
    return content._tag === "Domain" ? format.host(content.name) : String.split(content.description, "\n")[0];
  });
  return firstOf(words, names, contents.length);
};

/** What has happened, and what it was about besides: what an invoice is for, or how money has moved. */
export const lineText = (
  words: Wording,
  naming: Naming,
  { change, contents, paidBy }: StatementLine,
): { readonly text: string; readonly about: string } => ({
  text: Change.match(change, words.messages.statement.change(words.format)),
  about: paidBy === null ? contentsText(words, contents) : paymentName(paidBy, naming),
});

/** The same in one line. */
export const wholeLine = (...line: Parameters<typeof lineText>): string => {
  const { about, text } = lineText(...line);
  return about === "" ? text : `${text} · ${about}`;
};
