/**
 * Where files lie: on the machine that runs wsctl, or in buckets of object
 * stores that speak the API of Amazon S3. The operator chooses for each kind
 * of file where it goes, and what is there already follows.
 */
import { Schema } from "effect";

import { CannedReplyId, CustomerId, DownloadId, ProjectId, QuoteId, StoreId, TemplateId, TicketId } from "./Ids.ts";
import { Secret } from "./Modules.ts";
import { expects } from "./Problem.ts";
import { FileKind, Scan, StoredAs } from "./StoredFile.ts";
import { TemplateName } from "./Templates.ts";
import { Line, OptionalLine, WebAddress } from "./Text.ts";

const BucketName = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]{2,254}$/u, expects("bucket")));

/** How to reach a bucket. */
const reach = {
  /** The address of the service, such as `https://s3.eu-central-1.amazonaws.com`. */
  endpoint: WebAddress,
  region: Line,
  /** Whether the bucket is named in the path of an address and not in its host, as many services other than AWS want. */
  pathStyle: Schema.Boolean,
  accessKey: Line,
};

/** Where the objects of wsctl are in a bucket. */
const place = {
  bucket: BucketName,
  /** What their names begin with, so that a bucket can hold other things beside them. */
  prefix: OptionalLine,
};

/** A bucket with everything that is needed to use it. */
export const Bucket = Schema.Struct({ ...reach, ...place, secretKey: Secret });
export type Bucket = typeof Bucket.Type;

/** What a form shows of a bucket: its secret only by being there. */
export const BucketView = Schema.Struct({ ...reach, ...place });
export type BucketView = typeof BucketView.Type;

/** A bucket for files, as staff know it. */
export const StoreInput = Schema.Struct({ name: Line, ...Bucket.fields });
export type StoreInput = typeof StoreInput.Type;

/**
 * What can be changed of a store. Its bucket and its prefix are where its files
 * lie, so they stay. A secret that is not sent stays as it is.
 */
export const StoreEdit = Schema.Struct({ name: Line, ...reach, secretKey: Schema.optionalKey(Secret) });
export type StoreEdit = typeof StoreEdit.Type;

export const StoreView = Schema.Struct({
  id: StoreId,
  name: Line,
  ...BucketView.fields,
  /** How many files lie there. */
  files: Schema.Int,
});
export type StoreView = typeof StoreView.Type;

/** Where the files of each kind go: into a store, or onto the machine itself without one. */
export const Homes = Schema.Record(FileKind, Schema.NullOr(StoreId));
export type Homes = typeof Homes.Type;

export const KindView = Schema.Struct({
  kind: FileKind,
  home: Schema.NullOr(StoreId),
  files: Schema.Int,
  /** How large all of them are together. */
  bytes: Schema.Int,
  /** How many of them lie elsewhere still, and are being moved. */
  elsewhere: Schema.Int,
});
export type KindView = typeof KindView.Type;

/** What a file belongs to, and with that where staff find it. */
export const FilePlace = Schema.TaggedUnion({
  Ticket: { id: TicketId },
  Project: { id: ProjectId },
  Quote: { id: QuoteId },
  CannedReply: { id: CannedReplyId },
  Customer: { id: CustomerId },
  Download: { id: DownloadId },
  Template: {
    id: TemplateId,
    /** The message of wsctl that it says, unless it is one of the operator's own. */
    message: Schema.NullOr(TemplateName),
  },
});
export type FilePlace = typeof FilePlace.Type;

/** A file that nobody can load, and why. */
export const ClosedFile = Schema.Struct({
  storedAs: StoredAs,
  name: Schema.String,
  size: Schema.Int,
  kind: FileKind,
  scan: Scan,
  place: FilePlace,
});
export type ClosedFile = typeof ClosedFile.Type;

/** The program that looks at each file before it can be loaded, as `WSCTL_SCANNER` names it. */
export const ScannerState = Schema.TaggedUnion({
  /** None is named. */
  None: {},
  Answering: {
    /** What it says of itself, such as its version. */
    about: Schema.String,
  },
  /** Files wait until it answers. */
  Silent: { detail: Schema.String },
});
export type ScannerState = typeof ScannerState.Type;

export const FilesView = Schema.Struct({
  stores: Schema.Array(StoreView),
  kinds: Schema.Array(KindView),
  scanner: ScannerState,
  /** At most 100 of them. */
  closed: Schema.Array(ClosedFile),
});
export type FilesView = typeof FilesView.Type;
