import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import { inquiry, operation } from "../Operation.ts";
import * as PriceChanges from "../PriceChanges.ts";
import * as PriceGuarantees from "../PriceGuarantees.ts";

export const PriceChangesLive = HttpApiBuilder.group(Api, "priceChanges", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(PriceChanges.list(query)),
    counts: ({ query }) => inquiry(PriceChanges.counts(query)),
    get: ({ params: { id } }) => inquiry(PriceChanges.view(id)),
    items: ({ params: { id }, query }) => inquiry(PriceChanges.entries(id, query)),
    guaranteed: ({ query }) => inquiry(PriceGuarantees.list(query)),
    choices: () => inquiry(PriceChanges.choices),
    preview: ({ payload }) => inquiry(PriceChanges.preview(payload)),
    share: ({ payload }) => inquiry(PriceChanges.share(payload)),
    addDraft: ({ payload }) => operation(PriceChanges.addDraft(payload)),
    editDraft: ({ params: { id }, payload }) => operation(PriceChanges.editDraft(id, payload)),
    removeDraft: ({ params: { id } }) => operation(PriceChanges.removeDraft(id)),
    plan: ({ payload }) => operation(PriceChanges.plan(payload)),
    edit: ({ params: { id }, payload }) => operation(PriceChanges.edit(id, payload)),
    withdraw: ({ params: { id } }) => operation(PriceChanges.withdraw(id)),
  }),
);
