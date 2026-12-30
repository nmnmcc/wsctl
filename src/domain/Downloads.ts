/**
 * Files that customers can have, such as programs, templates and documents. They stand in the sections of the help. Each has
 * one version or more, and the latest of them is what whoever wants the file gets.
 */
import { Option, Schema, String, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { CategoryId, DownloadId, DownloadVersionId, ProductId } from "./Ids.ts";
import { inParts } from "./Page.ts";
import { expects } from "./Problem.ts";
import { Scan } from "./StoredFile.ts";
import { Line, OptionalLine, WebAddress } from "./Text.ts";
import { FoundText, TranslatedLine, TranslatedNotes } from "./Translated.ts";

/** Who can have a file. */
export const DownloadAccess = Schema.TaggedUnion({
  Everyone: {},
  /** Whoever is signed in. */
  Customers: {},
  /** Customers with an active service of one of the products, which may be add-ons. */
  Owners: {
    products: Schema.UniqueArray(ProductId).check(
      Schema.makeFilter((products) => products.length > 0, expects("some_product")),
    ),
  },
  Nobody: {},
});
export type DownloadAccess = typeof DownloadAccess.Type;
const AccessName = Schema.Literals(Struct.keys(DownloadAccess.cases));

export const DownloadInput = Schema.Struct({
  categoryId: CategoryId,
  title: TranslatedLine,
  /** What it is for. */
  body: TranslatedNotes,
  access: DownloadAccess,
  /** Those with small numbers come first in their section, and equal ones by their titles. */
  position: Schema.Int,
});
export type DownloadInput = typeof DownloadInput.Type;

/** What is said of a version. */
export const VersionInput = Schema.Struct({
  /** What it is called, such as 2.1. Files that nobody numbers have none. No two that customers can have are called the same. */
  number: Schema.NullOr(Line),
  /** The day it came out. The version with the last day is the latest. */
  publishedOn: CalendarDate,
  /** What is new in it, as Markdown. */
  notes: TranslatedNotes,
  /**
   * Whether customers with a running service of the products get a mail about it, once. It goes out within a few minutes, and
   * not before the virus scanner has let the file through. Only for a file that is for certain products.
   */
  isAnnounced: Schema.Boolean,
});
export type VersionInput = typeof VersionInput.Type;

const place = {
  /** Where the file is, unless it is here. */
  url: Schema.NullOr(WebAddress),
};

/** A version that comes to those that are there. */
export const NewVersion = Schema.Struct({
  ...VersionInput.fields,
  ...place,
  /** Whether it takes the place of the latest one, which customers cannot have any more then. */
  isReplacing: Schema.Boolean,
});
export type NewVersion = typeof NewVersion.Type;

/** A file with its first version. */
export const NewDownload = Schema.Struct({
  ...DownloadInput.fields,
  version: Schema.Struct({ ...VersionInput.fields, ...place }),
});
export type NewDownload = typeof NewDownload.Type;

/** A file that is here. */
const StoredHere = Schema.Struct({ name: Schema.String, size: Schema.Int });
/** The same for staff. Nobody else sees one that cannot be loaded. */
const Scanned = Schema.Struct({ ...StoredHere.fields, scan: Scan });

/** Why a file cannot be downloaded. */
export const DownloadProblem = Schema.TaggedUnion({
  /** Its server answers without the file, such as with 404. */
  Refused: { status: Schema.Int },
  /** Its server does not answer, or is not on the internet. */
  Silent: {},
  /** It is not in its store any more. */
  Missing: {},
});
export type DownloadProblem = typeof DownloadProblem.Type;

export const VersionRecord = Schema.Struct({
  ...VersionInput.fields,
  ...place,
  id: DownloadVersionId,
  file: Schema.NullOr(Scanned),
  /** What was found when wsctl last looked whether it can be downloaded, which is once a day. Nothing before the first time. */
  checked: Schema.NullOr(Schema.Struct({ at: Schema.DateTimeUtc, problem: Schema.NullOr(DownloadProblem) })),
  /** How many customers got a mail about it, once that has gone out. */
  mailed: Schema.NullOr(Schema.Int),
  /** How often it was downloaded. Somebody who does so several times a day counts once. */
  downloads: Schema.Int,
  /** Customers cannot have it any more. Until then it can be offered again, and after that it is deleted. */
  keptUntil: Schema.NullOr(Schema.DateTimeUtc),
});
export type VersionRecord = typeof VersionRecord.Type;

/** For so many days a version is kept that was withdrawn. */
export const withdrawnFor = 30;

export const DownloadRecord = Schema.Struct({
  ...DownloadInput.fields,
  id: DownloadId,
  /** The latest of the versions that are offered, and how many of them there are. */
  latest: Schema.NullOr(VersionRecord),
  versions: Schema.Int,
  /**
   * For how many running services customers can have it, if it is for certain products. Nothing for others, and for staff
   * who may not see services.
   */
  services: Schema.NullOr(Schema.Int),
  /** How often it was downloaded in any version. Somebody who does so several times a day counts once. */
  downloads: Schema.Int,
});
export type DownloadRecord = typeof DownloadRecord.Type;

/** Whether wsctl has a file itself, or only the address of another server. */
export const DownloadPlace = Schema.Literals(["here", "elsewhere"]);
export type DownloadPlace = typeof DownloadPlace.Type;

export const DownloadFilter = Schema.Struct({
  /** Words in its titles or its descriptions, or the names and numbers of its versions. */
  search: Schema.optionalKey(OptionalLine),
  access: Schema.optionalKey(AccessName),
  categoryId: Schema.optionalKey(CategoryId),
  place: Schema.optionalKey(DownloadPlace),
  /** Only those that could be downloaded when wsctl last looked, or only the others. */
  link: Schema.optionalKey(Schema.Literals(["fine", "broken"])),
  ...inParts(DownloadId),
});
export type DownloadFilter = typeof DownloadFilter.Type;

/** How many files there are, and how many for whom. */
export const DownloadFigures = Schema.Struct({
  all: Schema.Int,
  access: Schema.Struct({
    Everyone: Schema.Int,
    Customers: Schema.Int,
    Owners: Schema.Int,
    Nobody: Schema.Int,
  } satisfies Record<DownloadAccess["_tag"], unknown>),
});
export type DownloadFigures = typeof DownloadFigures.Type;

/** Where a file is found below the address of the installation. */
export const pathOf = (id: DownloadId): string => `/api/downloads/${id}/file`;

/** Which file an address leads to, whatever name the installation has or had. */
export const downloadAt = (address: string): Option.Option<DownloadId> =>
  Option.flatMap(String.match(/\/api\/downloads\/([^/]+)\/file$/)(address), ([, id]) =>
    Schema.decodeUnknownOption(DownloadId)(id),
  );

/** A version as readers see it. */
export const VersionEntry = Schema.Struct({
  id: DownloadVersionId,
  number: Schema.NullOr(Schema.String),
  publishedOn: CalendarDate,
  /** Nothing is known of one that is elsewhere. */
  file: Schema.NullOr(StoredHere),
});
export type VersionEntry = typeof VersionEntry.Type;

/** A file as readers see it. */
export const DownloadEntry = Schema.Struct({
  id: DownloadId,
  title: FoundText,
  body: FoundText,
  latest: VersionEntry,
  /** How many versions there are to choose from. */
  versions: Schema.Int,
});
export type DownloadEntry = typeof DownloadEntry.Type;

/** A version with what is new in it. */
export const VersionView = Schema.Struct({ ...VersionEntry.fields, notes: FoundText });
export type VersionView = typeof VersionView.Type;
