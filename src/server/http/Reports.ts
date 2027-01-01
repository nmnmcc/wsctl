import { Array, Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { CurrentStaff } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { changingOf, needsOfExport } from "#domain/Exports";
import type { ExportId } from "#domain/Ids";
import { grants } from "#domain/Permission";
import { type AnyReport, isOwn, TalliedReport } from "#domain/Reports";

import * as BookFiles from "../BookFiles.ts";
import * as BooksByMonth from "../BooksByMonth.ts";
import { beyond } from "../database/Changes.ts";
import * as Datev from "../Datev.ts";
import * as DeliveryServer from "../DeliveryServer.ts";
import * as Dispatches from "../Dispatches.ts";
import { reportPdf } from "../documents/Documents.ts";
import * as Exports from "../Exports.ts";
import * as Headlines from "../Headlines.ts";
import * as Journal from "../Journal.ts";
import { inquiry, operation } from "../Operation.ts";
import * as PluginReports from "../PluginReports.ts";
import * as Reports from "../Reports.ts";
import * as TaxReturns from "../TaxReturns.ts";
import { permitted } from "./Access.ts";
import { send as sendDocument } from "./Documents.ts";
import { explained } from "./Elsewhere.ts";
import { send } from "./Sheets.ts";

/** Who asks for a report, if their role grants that one. */
const reader = (name: AnyReport) => permitted(`reports.${name}`);

/** An export that is kept, if whoever asks may see what it holds. */
const kept = (id: ExportId) => Effect.tap(inquiry(Exports.get(id)), (found) => permitted(...needsOfExport(found)));

export const ReportsLive = HttpApiBuilder.group(Api, "reports", (handlers) =>
  handlers.handleAll({
    figures: () =>
      Effect.flatMap(CurrentStaff, ({ session }) =>
        inquiry(
          Reports.figures(
            Array.filter(TalliedReport.literals, (name) => grants(session.permissions, `reports.${name}`)),
          ),
        ),
      ),
    get: ({ params: { name }, query }) => Effect.andThen(reader(name), inquiry(Reports.view(name, query))),
    choices: ({ params: { name } }) => Effect.andThen(reader(name), inquiry(Reports.choices(name))),
    fromPlugins: () =>
      Effect.flatMap(CurrentStaff, ({ session }) => inquiry(PluginReports.seenBy(session.permissions))),
    headlines: ({ params: { name }, query }) =>
      Effect.andThen(reader(name), isOwn(name) ? inquiry(Headlines.of(name, query)) : Effect.succeed([])),
    file: ({ params: { name }, query }) =>
      Effect.gen(function* () {
        const session = yield* reader(name);
        const file = yield* inquiry(Reports.file(name, query, session));
        yield* beyond;
        yield* operation(Reports.noteFile(name));
        return send(file);
      }),
    print: ({ params: { name }, query }) =>
      Effect.gen(function* () {
        const session = yield* reader(name);
        const file = yield* inquiry(reportPdf(name, query, session));
        yield* beyond;
        yield* operation(Reports.noteFile(name));
        return yield* sendDocument(file);
      }),
    exports: () => inquiry(Exports.list),
    exportFigures: () => inquiry(Exports.figures),
    previewExport: ({ payload }) =>
      Effect.andThen(permitted(...needsOfExport(payload)), inquiry(Exports.preview(payload))),
    export: ({ params }) => kept(params.id),
    addExport: ({ payload }) =>
      Effect.andThen(permitted(...needsOfExport(payload), changingOf(payload.kind)), operation(Exports.add(payload))),
    editExport: ({ params, payload }) =>
      Effect.flatMap(kept(params.id), ({ kind }) =>
        Effect.andThen(
          permitted(changingOf(kind), ...needsOfExport(payload), changingOf(payload.kind)),
          operation(Exports.edit(params.id, payload)),
        ),
      ),
    removeExport: ({ params }) =>
      Effect.flatMap(kept(params.id), ({ kind }) =>
        Effect.andThen(permitted(changingOf(kind)), operation(Exports.remove(params.id))),
      ),
    exportFile: ({ params }) =>
      Effect.andThen(
        Effect.all([kept(params.id), beyond, operation(Exports.noteDownload(params.id))]),
        Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Exports.file(params.id, session)), send)),
      ),
    dispatches: () => inquiry(Dispatches.list),
    deliveryServer: () => inquiry(DeliveryServer.view),
    saveDeliveryServer: ({ payload }) => explained(DeliveryServer.save(payload.server)),
    makeDeliveryKey: () => explained(DeliveryServer.makeKey()),
    dispatchRecipients: () => inquiry(Dispatches.recipients),
    addDispatch: ({ payload }) => operation(Dispatches.add(payload)),
    editDispatch: ({ params, payload }) => operation(Dispatches.edit(params.id, payload)),
    switchDispatch: ({ params, payload }) => operation(Dispatches.turn(params.id, payload.enabled)),
    sendDispatch: ({ params }) => operation(Dispatches.send(params.id)),
    removeDispatch: ({ params }) => operation(Dispatches.remove(params.id)),
    books: ({ query }) => inquiry(Datev.view(query)),
    booksTrial: () => Effect.flatMap(CurrentStaff, ({ session }) => inquiry(BooksByMonth.trial(session))),
    booksYear: ({ query }) => inquiry(BooksByMonth.year(query)),
    booksMonth: ({ params }) => inquiry(BooksByMonth.view(params.month)),
    booksEntries: ({ params, query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => inquiry(BooksByMonth.entries(params.month, query, session))),
    handOverBooks: ({ params }) => operation(BooksByMonth.handOver(params.month)),
    takeBooksBack: ({ params }) => operation(BooksByMonth.takeBack(params.id)),
    taxReturns: () => inquiry(TaxReturns.list),
    addTaxReturn: ({ payload }) => operation(TaxReturns.add(payload)),
    editTaxReturn: ({ params, payload }) => operation(TaxReturns.edit(params.id, payload)),
    removeTaxReturn: ({ params }) => operation(TaxReturns.remove(params.id)),
    fileTaxReturn: ({ params, payload }) => operation(TaxReturns.file(params.id, params.from, payload)),
    takeTaxFilingBack: ({ params }) => operation(TaxReturns.takeBack(params.id, params.from)),
    journal: ({ query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Journal.journal(query, session)), send)),
    booksExports: ({ query }) => explained(inquiry(BookFiles.view(query))),
    booksExport: ({ params, query }) => Effect.map(explained(inquiry(BookFiles.file(params.program, query))), send),
    datev: ({ query }) => Effect.map(inquiry(Datev.batch(query)), send),
    datevDebtors: ({ query }) => Effect.map(inquiry(Datev.debtors(query)), send),
    datevDocuments: ({ query }) => Effect.map(inquiry(Datev.documents(query)), send),
  }),
);
