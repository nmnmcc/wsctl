/** What the status of a ticket or a project is called. */
import type { TicketStatus } from "#domain/TicketStatus";

import type { SharedMessages } from "./Messages.ts";
import type { Words } from "./Words.ts";

/** A status by what it is known by: one that wsctl has a word for has no name. */
interface Named extends Pick<TicketStatus, "name"> {
  readonly id: string;
}

/** The name that the operator gave to a status, or else the word of wsctl for it. */
export const statusName = (
  { find, messages }: Pick<Words<Pick<SharedMessages, "vocabulary">>, "find" | "messages">,
  { id, name }: Named,
): string => {
  const usual: Readonly<Record<string, string>> = messages.vocabulary.ticketStatus;
  return find(name)?.text ?? usual[id] ?? "";
};

/** The same for the status of a project. */
export const projectStatusName = (
  { find, messages }: Pick<Words<Pick<SharedMessages, "vocabulary">>, "find" | "messages">,
  { id, name }: Named,
): string => {
  const usual: Readonly<Record<string, string>> = messages.vocabulary.projectStatus;
  return find(name)?.text ?? usual[id] ?? "";
};
