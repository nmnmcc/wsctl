/** Reports about the business, to look at and as files, and the exports that staff put together. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import {
  BooksEntry,
  BooksEntryFilter,
  BooksExport,
  BooksFilter,
  BooksMonthView,
  BooksTrial,
  BooksView,
  BooksYear,
  BooksYearFilter,
} from "../Books.ts";
import { CalendarDate, Month } from "../CalendarDate.ts";
import { DeliveryServer, DeliveryServerInput, DispatchInput, DispatchRecipient, DispatchView } from "../Dispatches.ts";
import { Forbidden, NotFound, Refused } from "../Errors.ts";
import { ExportContents, ExportFigure, ExportInput, ExportPreview, ExportView } from "../Exports.ts";
import { BooksHandoverId, DispatchId, ExportId, TaxReturnId } from "../Ids.ts";
import { ModuleName } from "../Modules.ts";
import { Page } from "../Page.ts";
import { PluginReport } from "../PluginReports.ts";
import { AnyReport, Headline, ReportChoices, ReportFigure, ReportFilter, ReportView } from "../Reports.ts";
import { SpanFilter } from "../Spans.ts";
import { TaxFilingInput, TaxReturnInput, TaxReturnList } from "../TaxReturns.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";

/** Each report has a permission of its own. Without it the answer is `Forbidden`. */
const error = [Refused, NotFound, Forbidden];
const params = { name: AnyReport };
const anExport = { id: ExportId };
const dispatch = { id: DispatchId };
const month = { month: Month };
const taxReturn = { id: TaxReturnId };
/** A return with the first day of one of its periods. */
const taxPeriod = { ...taxReturn, from: CalendarDate };
const csv = HttpApiSchema.StreamUint8Array({ contentType: "text/csv" });
const archive = HttpApiSchema.StreamUint8Array({ contentType: "application/zip" });

export class ReportsApi extends HttpApiGroup.make("reports")
  .add(
    /**
     * What each report comes to that the administrator may see: one number for all of its rows, for the time that the
     * report is about unless somebody asks for another.
     */
    HttpApiEndpoint.get("figures", "/report-figures", { success: Schema.Array(ReportFigure), error }).annotate(
      NeedsOfStaff,
      "any",
    ),
    /**
     * A report for the days that are asked for. Without them it is about this month, or about this quarter if it is
     * about taxes or tickets, and about this year if it compares months. Most reports can be about the customers of one group or one
     * country alone, and those about services about one product or one server.
     */
    HttpApiEndpoint.get("get", "/reports/:name", { params, query: ReportFilter, success: ReportView, error }),
    /** The groups of customers, countries, products and servers that a report can be narrowed by. What it cannot be narrowed by is missing. */
    HttpApiEndpoint.get("choices", "/reports/:name/choices", { params, success: ReportChoices, error }),
    /**
     * The reports that plugins bring and the administrator may see, as long as their plugin is on: what each is called, the
     * days that it is about, and its columns. Their names are of the plugin and the report, such as `our-bank:charges`, and
     * go where those of the others go.
     */
    HttpApiEndpoint.get("fromPlugins", "/plugin-reports", { success: Schema.Array(PluginReport), error }).annotate(
      NeedsOfStaff,
      "any",
    ),
    /** The few figures that say the most about a report, for the same days and all of the business. Most reports have none but the sums of their columns. */
    HttpApiEndpoint.get("headlines", "/reports/:name/headlines", {
      params,
      query: SpanFilter,
      success: Schema.Array(Headline),
      error,
    }),
    /** The whole report for a spreadsheet, about the same as it is asked for, in the language of whoever asks. */
    HttpApiEndpoint.get("file", "/reports/:name/file", {
      params,
      query: ReportFilter,
      success: csv,
      error,
    }).annotate(TakesAway, "itself"),
    /**
     * The whole report on paper, with its sums, about the same as it is asked for. One with more than 500 rows is
     * refused: only the file for a spreadsheet has all of those.
     */
    HttpApiEndpoint.get("print", "/reports/:name/print", {
      params,
      query: ReportFilter,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/pdf" }),
      error,
    }).annotate(TakesAway, "itself"),
    /** The exports that the administrator may see. */
    HttpApiEndpoint.get("exports", "/exports", { success: Schema.Array(ExportView), error }),
    /** How many rows the file of each of these exports has now. */
    HttpApiEndpoint.get("exportFigures", "/export-figures", { success: Schema.Array(ExportFigure), error }),
    /** Shows the first rows that an export would have, and how many there are. Nothing is saved. */
    HttpApiEndpoint.post("previewExport", "/exports/preview", {
      payload: ExportContents,
      success: ExportPreview,
      error,
    }).annotate(NeedsOfStaff, "reports"),
    /** An export: which records it is about, its columns, and its filters. */
    HttpApiEndpoint.get("export", "/exports/:id", { params: anExport, success: ExportView, error }),
    /** Adds an export. It has what is there when somebody downloads it. */
    HttpApiEndpoint.post("addExport", "/exports", { payload: ExportInput, success: ExportId, error }).annotate(
      NeedsOfStaff,
      "reports",
    ),
    /** Changes an export. */
    HttpApiEndpoint.put("editExport", "/exports/:id", { params: anExport, payload: ExportInput, error }).annotate(
      NeedsOfStaff,
      "reports",
    ),
    /** Deletes an export. */
    HttpApiEndpoint.delete("removeExport", "/exports/:id", { params: anExport, error }).annotate(
      NeedsOfStaff,
      "reports",
    ),
    /** All rows of an export, in the language of whoever asks. The log and the export say who took them. */
    HttpApiEndpoint.get("exportFile", "/exports/:id/file", { params: anExport, success: csv, error }).annotate(
      TakesAway,
      "itself",
    ),
    /**
     * What goes out by itself: reports and exports as a mail, how often and to whom. Only those are in it of which the
     * administrator may see all that goes out.
     */
    HttpApiEndpoint.get("dispatches", "/dispatches", { success: Schema.Array(DispatchView), error }),
    /** The server that gets the files of what goes out by SFTP, and the key by which it knows wsctl. */
    HttpApiEndpoint.get("deliveryServer", "/delivery-server", { success: DeliveryServer, error }).annotate(
      NeedsOfStaff,
      "settings.change",
    ),
    /**
     * Says which server gets the files, or that none does. It is only saved once wsctl has written, read, listed and
     * removed a file there. It stays as long as something goes there regularly.
     */
    HttpApiEndpoint.put("saveDeliveryServer", "/delivery-server", { payload: DeliveryServerInput, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /** Makes a new key with which wsctl signs in to the server for reports, and answers the line that the server has to know. */
    HttpApiEndpoint.post("makeDeliveryKey", "/delivery-server/key", { success: Schema.String, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /** The administrators who can get reports, as they may see any. */
    HttpApiEndpoint.get("dispatchRecipients", "/dispatch-recipients", {
      success: Schema.Array(DispatchRecipient),
      error,
    }),
    /**
     * Has reports and exports go out again and again. Whoever adds it, and each administrator who gets it, must be allowed
     * to see all of it. An address of an administrator stands for them.
     */
    HttpApiEndpoint.post("addDispatch", "/dispatches", { payload: DispatchInput, success: DispatchId, error })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /** Changes what goes out, when and to whom. What was due until then does not go out any more. */
    HttpApiEndpoint.put("editDispatch", "/dispatches/:id", { params: dispatch, payload: DispatchInput, error })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
    /** Pauses it, or has it go on. What would have gone out in a pause does not. */
    HttpApiEndpoint.put("switchDispatch", "/dispatches/:id/enabled", {
      params: dispatch,
      payload: Schema.Struct({ enabled: Schema.Boolean }),
      error,
    }).annotate(NeedsOfStaff, "settings.change"),
    /** Sends it at once to all who get it. The next time stays as it is. */
    HttpApiEndpoint.post("sendDispatch", "/dispatches/:id/send", { params: dispatch, error }).annotate(
      NeedsOfStaff,
      "settings.change",
    ),
    /** Ends it. */
    HttpApiEndpoint.delete("removeDispatch", "/dispatches/:id", { params: dispatch, error }).annotate(
      NeedsOfStaff,
      "settings.delete",
    ),
    /** The books are what billing has posted, and belong to it. */
    HttpApiEndpoint.get("books", "/books", { query: BooksFilter, success: BooksView, error }).annotate(
      NeedsOfStaff,
      "billing",
    ),
    /** The months of a year with what was booked in them, and how much of it your accountant does not have yet. */
    HttpApiEndpoint.get("booksYear", "/books/months", { query: BooksYearFilter, success: BooksYear, error }).annotate(
      NeedsOfStaff,
      "billing",
    ),
    /** A month: what came in and went out, and what was handed over of it. */
    HttpApiEndpoint.get("booksMonth", "/books/months/:month", {
      params: month,
      success: BooksMonthView,
      error,
    }).annotate(NeedsOfStaff, "billing"),
    /** What was booked in a month with its postings, the newest first, in the language of whoever asks. */
    HttpApiEndpoint.get("booksEntries", "/books/months/:month/entries", {
      params: month,
      query: BooksEntryFilter,
      success: Page(BooksEntry),
      error,
    }).annotate(NeedsOfStaff, "billing"),
    /**
     * What the accounts that wait in the draft lead to: the rates of the last twelve months that have none, and how the
     * newest invoice would be booked. Entries that your accountant has already are left out.
     */
    HttpApiEndpoint.get("booksTrial", "/books/trial", { success: BooksTrial, error }).annotate(NeedsOfStaff, "billing"),
    /**
     * Notes that your accountant has everything of a month now. What is booked for these days later is then apart from
     * it, with a file of its own, so that nothing is imported twice. The month has to be over.
     */
    HttpApiEndpoint.post("handOverBooks", "/books/months/:month/handovers", {
      params: month,
      success: BooksHandoverId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Takes such a note back. What it was about counts as not handed over again. */
    HttpApiEndpoint.delete("takeBooksBack", "/books/handovers/:id", {
      params: { id: BooksHandoverId },
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * The tax returns that you file, each with its periods until today: what was charged in them, by when the return is
     * due, and whether it was filed. The figures are those of the report on taxes.
     */
    HttpApiEndpoint.get("taxReturns", "/tax-returns", { success: TaxReturnList, error }).annotate(
      NeedsOfStaff,
      "billing",
    ),
    /** Adds a return that you file again and again. Its periods until today are there at once. */
    HttpApiEndpoint.post("addTaxReturn", "/tax-returns", {
      payload: TaxReturnInput,
      success: TaxReturnId,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Changes a return. Once one of its periods was filed, its periods, its taxes and its beginning stay as they are. */
    HttpApiEndpoint.put("editTaxReturn", "/tax-returns/:id", {
      params: taxReturn,
      payload: TaxReturnInput,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Deletes a return of which nothing was filed. One that was can be given an end. */
    HttpApiEndpoint.delete("removeTaxReturn", "/tax-returns/:id", { params: taxReturn, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /**
     * Notes that the return about the period that begins on a day was filed, with its figures of now. The period has to be
     * over. wsctl itself files nothing.
     */
    HttpApiEndpoint.put("fileTaxReturn", "/tax-returns/:id/filings/:from", {
      params: taxPeriod,
      payload: TaxFilingInput,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Takes such a note back. */
    HttpApiEndpoint.delete("takeTaxFilingBack", "/tax-returns/:id/filings/:from", {
      params: taxPeriod,
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
    /**
     * The formats of files for other programs for accounting that are in use, each with what its file of some days has and
     * what it lacks.
     */
    HttpApiEndpoint.get("booksExports", "/books/exports", {
      query: BooksFilter,
      success: Schema.Array(BooksExport),
      error,
    }).annotate(NeedsOfStaff, "billing"),
    /**
     * The invoices and notes of some days in one of these formats, as CSV, with whoever pays them. If the program takes no
     * more at once, it is a ZIP file with several.
     */
    HttpApiEndpoint.get("booksExport", "/books/exports/:program", {
      params: { program: ModuleName },
      query: BooksFilter,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/octet-stream" }),
      error,
    })
      .annotate(TakesAway, { allOf: ["books", "customers"] })
      .annotate(NeedsOfStaff, "billing"),
    /** The postings of some days, in the language of whoever asks. */
    HttpApiEndpoint.get("journal", "/books/journal", { query: BooksFilter, success: csv, error })
      .annotate(TakesAway, "books")
      .annotate(NeedsOfStaff, "billing"),
    /** The postings of some days as a batch for DATEV, in German. */
    HttpApiEndpoint.get("datev", "/books/datev", { query: BooksFilter, success: csv, error })
      .annotate(TakesAway, "books")
      .annotate(NeedsOfStaff, "billing"),
    /**
     * The customers that such a batch is about, with their names and addresses of today, as the debtors of DATEV. It needs
     * that each customer has an account of their own, which the settings of the books say.
     */
    HttpApiEndpoint.get("datevDebtors", "/books/datev/debtors", { query: BooksFilter, success: csv, error })
      .annotate(TakesAway, "customers")
      .annotate(NeedsOfStaff, "billing"),
    /**
     * The invoices and notes of some days as PDFs for the archive of DATEV Unternehmen online, a ZIP file with the list
     * `document.xml`. There are 5,000 of them at most. The postings of the batch name them if the settings of the books say so.
     */
    HttpApiEndpoint.get("datevDocuments", "/books/datev/documents", { query: BooksFilter, success: archive, error })
      .annotate(TakesAway, "invoices")
      .annotate(NeedsOfStaff, "billing"),
  )
  .annotate(AreaOfStaff, "reports")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
