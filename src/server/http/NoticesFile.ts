/** What was told of the expiry of a domain to whom and when, as the proof that registries ask for. */
import { Array, type Effect, Stream } from "effect";

import { mailStateOf } from "#domain/MailLog";
import { proofsOf } from "#staff/pages/sales/NoticeProofs";

import type { staffView } from "../Domains.ts";
import { type FileReader, pageFile } from "./PageFile.ts";

export const noticesFile = (
  { name, notices }: Pick<Effect.Success<ReturnType<typeof staffView>>, "name" | "notices">,
  reader: FileReader,
) =>
  pageFile(
    reader,
    `notices ${name}`,
    Stream.fromIterable(Array.flatMap(notices, proofsOf)),
    ({ texts: { logs, sales, titles }, timeOf, words }) => [
      [titles.Domain, () => words.format.host(name)],
      [sales.domain.notices.message, ({ message }) => sales.domain.notices.about[message]],
      [sales.domains.expiresOn, ({ expiresOn }) => expiresOn],
      [sales.domain.notices.days, ({ days }) => days],
      [logs.mails.to, ({ mail }) => mail.recipient],
      [logs.when, ({ createdAt, mail }) => timeOf(mail.sentAt ?? createdAt)],
      [logs.calls.result, ({ mail }) => logs.mails.states[mailStateOf(mail)]],
    ],
  );
