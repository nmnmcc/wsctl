import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { CurrentStaff } from "#domain/api/Access";
import { Api } from "#domain/api/Api";

import * as Campaigns from "../Campaigns.ts";
import { choices } from "../Conditions.ts";
import * as ConditionSets from "../ConditionSets.ts";
import * as FollowUps from "../FollowUps.ts";
import { inquiry, operation } from "../Operation.ts";
import * as Senders from "../Senders.ts";
import { download, keeping } from "./Files.ts";
import { receiptsFile } from "./ReceiptsFile.ts";
import { send } from "./Sheets.ts";

export const CampaignsLive = HttpApiBuilder.group(Api, "campaigns", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(Campaigns.list(query)),
    get: ({ params }) => inquiry(Campaigns.find(params.id)),
    receipts: ({ params, query }) => inquiry(Campaigns.receipts(params.id, query)),
    receiptsFile: ({ params, query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(receiptsFile(params.id, query, session)), send)),
    readership: ({ params }) => inquiry(Campaigns.readership(params.id)),
    readers: ({ params, query }) => inquiry(Campaigns.readers(params.id, query)),
    exclude: ({ params }) => operation(Campaigns.exclude(params.id, params.customer, true)),
    include: ({ params }) => operation(Campaigns.exclude(params.id, params.customer, false)),
    add: ({ payload }) => operation(Campaigns.add(payload)),
    edit: ({ params, payload }) => operation(Campaigns.edit(params.id, payload)),
    copy: ({ params, payload }) => operation(Campaigns.copy(params.id, payload)),
    addFiles: ({ params, payload }) =>
      keeping({ input: null, ...payload }, (_, files) => Campaigns.addFiles(params.id, files), "mails"),
    file: ({ params }) => Effect.map(inquiry(Campaigns.file(params.id, params.fileId)), download),
    removeFile: ({ params }) => operation(Campaigns.removeFile(params.id, params.fileId)),
    start: ({ params, payload }) => operation(Campaigns.start(params.id, payload.at)),
    resume: ({ params, payload }) => operation(Campaigns.resume(params.id, payload)),
    step: ({ params, payload }) => operation(Campaigns.step(params.id, payload.step)),
    remove: ({ params }) => operation(Campaigns.remove(params.id)),
    reach: ({ payload }) => inquiry(Campaigns.reach(payload)),
    senders: () => inquiry(Senders.offered),
    conditionSets: () => inquiry(ConditionSets.list),
    keepConditions: ({ payload }) => operation(ConditionSets.keep(payload)),
    removeConditions: ({ params }) => operation(ConditionSets.remove(params.id)),
    choices: () => inquiry(choices),
  }),
);

export const FollowUpsLive = HttpApiBuilder.group(Api, "followUps", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(FollowUps.list(query)),
    get: ({ params }) => inquiry(FollowUps.find(params.id)),
    plan: ({ params }) => inquiry(FollowUps.plan(params.id)),
    mails: ({ params, query }) => inquiry(FollowUps.history(params.id, query)),
    outlook: ({ payload }) => inquiry(FollowUps.outlook(payload)),
    add: ({ payload }) => operation(FollowUps.add(payload)),
    edit: ({ params, payload }) => operation(FollowUps.edit(params.id, payload)),
    turn: ({ params, payload }) => operation(FollowUps.turn(params.id, payload.enabled)),
    skip: ({ params, payload }) => operation(FollowUps.skip(params.id, payload.event)),
    restore: ({ params }) => operation(FollowUps.restore(params.id, params.mail)),
    remove: ({ params }) => operation(FollowUps.remove(params.id)),
  }),
);
