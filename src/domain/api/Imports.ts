/** Taking over the records of another system. Whoever does it brings customers with their passwords, so only who may do everything can. */
import { Schema } from "effect";
import { Multipart } from "effect/http";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { besideFiles } from "../Files.ts";
import { FormerAddressId } from "../Ids.ts";
import { ComparisonOrder, ImportComparison } from "../ImportComparison.ts";
import {
  FormerAddressInput,
  FormerAddressView,
  ImportFile,
  ImportMode,
  ImportNames,
  ImportPlan,
  ImportReport,
  ImportView,
  OriginRecord,
  OriginSearch,
  OriginView,
} from "../Imports.ts";
import { partOf } from "../Page.ts";
import { expects } from "../Problem.ts";
import { SystemView } from "../Reading.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";

const error = [Refused, NotFound];

/** How large the files of an import can be together. */
export const importMegabytes = 256;

/** How many files can come beside the tables. */
export const importEnclosures = 1000;

/** What is done with the files, and how they are read. */
export const ImportOrder = Schema.Struct({ plan: ImportPlan, ...ImportMode.fields });

const one = Schema.NonEmptyArray(Multipart.PersistedFileSchema).check(Schema.isMaxLength(1, expects("one_file")));
const file = Schema.optionalKey(one);

const tables = {
  currencies: file,
  groups: file,
  departments: file,
  statuses: file,
  taxes: file,
  products: file,
  options: file,
  values: file,
  prices: file,
  fields: file,
  extensions: file,
  terms: file,
  fees: file,
  promotions: file,
  replies: file,
  announcements: file,
  categories: file,
  articles: file,
  downloads: file,
  customers: file,
  contacts: file,
  methods: file,
  mandates: file,
  affiliates: file,
  services: file,
  choices: file,
  domains: file,
  invoices: file,
  lines: file,
  payments: file,
  quotes: file,
  items: file,
  tickets: file,
  messages: file,
  attachments: file,
  answers: file,
} satisfies Record<ImportFile, typeof file>;

/** A form with `input` as JSON, the files of an import, and the invoices that the other system has written since. */
const withLater = Schema.Struct({
  input: besideFiles(ComparisonOrder),
  ...tables,
  laterInvoices: one,
  laterLines: file,
}).pipe(
  HttpApiSchema.asMultipart({
    maxParts: 1 + ImportFile.literals.length + 2,
    maxFieldSize: "4 MiB",
    maxTotalSize: `${importMegabytes} MiB`,
  }),
);

/** A form with `input` as JSON, a CSV file for each kind of record that comes, and the files that these name. */
const withTables = Schema.Struct({
  input: besideFiles(ImportOrder),
  ...tables,
  files: Schema.optionalKey(Schema.NonEmptyArray(Multipart.PersistedFileSchema)),
}).pipe(
  HttpApiSchema.asMultipart({
    maxParts: 1 + ImportFile.literals.length + importEnclosures,
    maxFieldSize: "4 MiB",
    maxTotalSize: `${importMegabytes} MiB`,
  }),
);

export class ImportsApi extends HttpApiGroup.make("imports")
  .add(
    /** The imports that were done, the newest first, with how many records came and what they add up to. */
    HttpApiEndpoint.get("imports", "/imports", { success: Schema.Array(ImportView), error }),
    /**
     * Takes over the records of another system, or tries to. The form has the field `input`, and for each kind of record
     * a CSV file in a field of its name. What is on sale comes in `currencies`, `groups`, `departments`, `statuses`,
     * `taxes`, `products`, `options`, `values`, `prices`, `fields`, `extensions`, `terms`, `fees` and `promotions`, what
     * staff have written in `replies`, `announcements`, `categories`, `articles` and `downloads`, and what customers have in
     * `customers`, `contacts`, `methods`, `mandates`, `affiliates`, `services`, `choices`, `domains`, `invoices`, `lines`,
     * `payments`, `quotes`, `items`, `tickets`, `messages`, `attachments` and `answers`. The files that `attachments` and
     * `downloads` name come in the field `files`, each under that name. Everything is taken over at once or nothing is, and
     * nothing comes twice. The answer says of every record what became of it. Whether it is done says `isDone`, not the
     * status of the answer. Payment providers are asked afterwards about what they have kept for the customers: what they do
     * not know is a failed job.
     */
    HttpApiEndpoint.post("import", "/imports", { payload: withTables, success: ImportReport, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /**
     * Lets wsctl invoice some days for the customers of another system, and compares that with what the other system has
     * invoiced in them. The form has the field `input`, the files of an import as they were on the day `from`, and
     * `laterInvoices` and `laterLines`, which are `invoices` and `lines` as they were on the day `until`. Nothing stays of
     * it, and nobody gets a mail. An invoice with the same total and the same taxes is counted, and every other one is told.
     */
    HttpApiEndpoint.post("compare", "/imports/comparisons", { payload: withLater, success: ImportComparison, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /**
     * The systems of which a plugin reads everything, and what each has to be told for that. The command line reads them, with
     * `wsctl import from`, and writes the files of an import.
     */
    HttpApiEndpoint.get("systems", "/imports/systems", { success: Schema.Array(SystemView), error }),
    /** What is here that the files of an import can name, such as products and servers. Their plan can say that a name there means one of these. */
    HttpApiEndpoint.get("names", "/imports/names", { success: ImportNames, error }),
    /** A file as an import wants it, with every column that it can have and a line or two that show what belongs there. */
    HttpApiEndpoint.get("sample", "/imports/samples/:file", {
      params: { file: ImportFile },
      success: HttpApiSchema.StreamUint8Array({ contentType: "text/csv" }),
      error,
    }).annotate(TakesAway, "nobody"),
    /** The addresses that pages had in other systems and that lead on to what came from there, by the system. */
    HttpApiEndpoint.get("formerAddresses", "/imports/addresses", { success: Schema.Array(FormerAddressView), error }),
    /**
     * Lets an address of another system lead on. Whoever follows it comes to the record that came from there, or to a
     * page that is always the same. Records of customers are only found by whoever gets into their account, after they
     * have signed in.
     */
    HttpApiEndpoint.post("addFormerAddress", "/imports/addresses", {
      payload: FormerAddressInput,
      success: FormerAddressId,
      error,
    }).annotate(NeedsOfStaff, "all"),
    /** Changes an address of another system, or where it leads. */
    HttpApiEndpoint.put("editFormerAddress", "/imports/addresses/:id", {
      params: { id: FormerAddressId },
      payload: FormerAddressInput,
      error,
    }).annotate(NeedsOfStaff, "all"),
    /** Takes an address of another system away. Whoever follows it finds nothing then. */
    HttpApiEndpoint.delete("removeFormerAddress", "/imports/addresses/:id", {
      params: { id: FormerAddressId },
      error,
    }).annotate(NeedsOfStaff, "all"),
    /** Which record of another system the records here were, the newest record here first. */
    HttpApiEndpoint.get("origins", "/imports/origins", {
      query: OriginSearch,
      success: partOf(OriginView, OriginRecord),
      error,
    }),
  )
  .annotate(AreaOfStaff, "all")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
