/** What the logs have as a file, a line for each entry, in the words of the page about them. */
import type { TimelineSelection } from "#domain/Logs";
import { actorOf, entryName, outcomeOf } from "#staff/pages/logs/EntryTexts";

import * as Timeline from "../Timeline.ts";
import { type FileReader, pageFile } from "./PageFile.ts";

export const logFile = (filter: TimelineSelection, reader: FileReader) =>
  pageFile(reader, "log", Timeline.all(filter), (reads) => {
    const { texts, timeOf } = reads;
    const { logs, titles } = texts;
    return [
      [logs.when, ({ createdAt }) => timeOf(createdAt)],
      [logs.kind, ({ _tag }) => logs.kinds[_tag]],
      [logs.entry, entryName(reads)],
      [titles.Customer, ({ customer }) => customer?.name ?? null],
      [logs.by, (entry) => actorOf(reads, entry)],
      [logs.calls.result, (entry) => outcomeOf(texts, entry)],
    ];
  });
