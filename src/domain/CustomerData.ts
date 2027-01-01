/**
 * Everything that is kept about a customer, as one file in parts that staff
 * choose, such as for a customer who asks what is known about them.
 */
import { Array, Schema, String } from "effect";

import { expects } from "./Problem.ts";

export const DataPart = Schema.Literals([
  "profile",
  "orders",
  "services",
  "domains",
  "billing",
  "support",
  "projects",
  "mails",
  "activity",
  /** What staff noted about the customer for themselves, and what the customer's own pages keep from them. */
  "notes",
  /** How likely a service took a fraud to be. Its terms can forbid to tell that whom it is about. */
  "assessments",
]);
export type DataPart = typeof DataPart.Type;

/** How much there is of each part: customers and contacts, orders, invoices or mails. Of the notes it is everything. */
export const DataCounts = Schema.Record(DataPart, Schema.Int);
export type DataCounts = typeof DataCounts.Type;

/** What there is of somebody who was erased. */
export const nothingKept: DataCounts = {
  profile: 0,
  orders: 0,
  services: 0,
  domains: 0,
  billing: 0,
  support: 0,
  projects: 0,
  mails: 0,
  activity: 0,
  notes: 0,
  assessments: 0,
};

/** What customers can load of it whenever they want: all but what staff noted for themselves and what was said of a fraud. */
export const openParts = Array.filter(DataPart.literals, (part) => part !== "notes" && part !== "assessments");

/** How a copy leaves: its customer gets a link to it by mail, or staff load it. */
export const DataWay = Schema.Literals(["link", "download"]);
export type DataWay = typeof DataWay.Type;

const isPart = Schema.is(DataPart);

/** Parts as an address writes them: their names between commas, each once. */
const PartList = Schema.String.check(
  Schema.makeFilter((text) => {
    const names = text === "" ? [] : String.split(text, ",");
    return Array.every(names, isPart) && new Set(names).size === names.length;
  }, expects("data_parts")),
);

/** Which parts are wanted. Without any named, those are that customers can load by themselves. */
export const DataQuery = Schema.Struct({ parts: Schema.optional(PartList) });
export type DataQuery = typeof DataQuery.Type;

export const partsOf = ({ parts }: DataQuery): ReadonlyArray<DataPart> =>
  parts === undefined ? openParts : Array.filter(String.split(parts, ","), isPart);
