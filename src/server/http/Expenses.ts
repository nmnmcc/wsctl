import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import * as Expenses from "../Expenses.ts";
import { inquiry, operation } from "../Operation.ts";
import { download, keeping } from "./Files.ts";

export const ExpensesLive = HttpApiBuilder.group(Api, "expenses", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(Expenses.list(query)),
    add: ({ payload }) => keeping(payload, Expenses.add, "suppliers"),
    expense: ({ params }) => inquiry(Expenses.view(params.id)),
    edit: ({ params, payload }) => operation(Expenses.edit(params.id, payload)),
    remove: ({ params }) => operation(Expenses.remove(params.id)),
    addFiles: ({ params, payload }) => keeping({ ...payload, input: params.id }, Expenses.addFiles, "suppliers"),
    file: ({ params }) => Effect.map(inquiry(Expenses.download(params.id)), download),
    removeFile: ({ params }) => operation(Expenses.removeFile(params.id)),
  }),
);
