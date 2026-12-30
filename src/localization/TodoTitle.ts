/** What a to-do is called. */
import { Predicate } from "effect";

import type { Activity } from "#domain/Activity";
import type { TodoTitle } from "#domain/Todos";

import type { Format } from "./Format.ts";
import type { Vocabulary } from "./Messages.ts";

interface TodoWords {
  readonly format: Pick<Format, "host">;
  readonly messages: { readonly vocabulary: Pick<Vocabulary, "leftWork"> };
}

/** What is to be done: in the words of whoever wrote it down, or in those of the reader if wsctl did. */
export const todoTitle = ({ format, messages }: TodoWords, title: TodoTitle): string =>
  Predicate.isString(title)
    ? title
    : messages.vocabulary.leftWork[title.work]("domain" in title ? format.host(title.domain) : title.service);

/** The same for a to-do that the log names. */
export const todoNamed = (
  words: TodoWords,
  { left, todo }: Pick<Extract<Activity, { readonly todoId: unknown }>, "left" | "todo">,
): string => todoTitle(words, left ?? todo);
