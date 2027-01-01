/** Whom a campaign is for and what became of the mail to each as a file, in the words of its page. */
import type { CampaignId } from "#domain/Ids";
import { endonymOf } from "#domain/Language";
import type { ReceiptSelection } from "#domain/Receipts";

import * as Campaigns from "../Campaigns.ts";
import { type FileReader, pageFile } from "./PageFile.ts";

export const receiptsFile = (id: CampaignId, filter: ReceiptSelection, reader: FileReader) =>
  pageFile(reader, "recipients", Campaigns.allReceipts(id, filter), ({ texts: { campaigns: own }, timeOf }) => [
    [own.customer, ({ customer }) => customer.name],
    [own.state, ({ state }) => own.receipts[state]],
    [own.error, ({ error }) => error],
    [own.reactions.ordered, ({ order }) => order?.number ?? null],
    [own.answer, ({ answer }) => answer?.number ?? null],
    [own.reactions.ended, ({ endedNewsAt }) => (endedNewsAt === null ? null : timeOf(endedNewsAt))],
    [own.language, ({ language }) => endonymOf(language)],
    [own.inPortion, ({ portion }) => (portion === null ? null : `${portion}`)],
    [own.followUps.moment, ({ at }) => (at === null ? null : timeOf(at))],
  ]);
