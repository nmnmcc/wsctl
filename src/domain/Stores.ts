/**
 * Where files lie: on the machine that runs wsctl, or in stores at a service that a plugin brings, such as a bucket of
 * Amazon S3. The operator chooses for each kind of file where it goes, and what is there already follows.
 */
import { Schema } from "effect";

import {
  CampaignId,
  CannedReplyId,
  CustomerId,
  DownloadId,
  ExpenseId,
  ProjectId,
  QuoteId,
  StoreId,
  SupplierInvoiceId,
  TemplateId,
  TicketId,
} from "./Ids.ts";
import { RecordId } from "./Matter.ts";
import { FileStoreView, ModuleName, ModuleSettings, OpenSettings } from "./Modules.ts";
import { FileKind, Scan, StoredAs } from "./StoredFile.ts";
import { TemplateName } from "./Templates.ts";
import { Line } from "./Text.ts";

/** A store for files at a service. */
export const StoreInput = Schema.Struct({
  name: Line,
  /** The service, by the name that its plugin gives it. */
  service: ModuleName,
  /** What the service asks for. */
  settings: ModuleSettings,
});
export type StoreInput = typeof StoreInput.Type;

/**
 * What can be changed of a store. Its service stays, and so do the settings
 * that say where its files lie, which are not sent. A secret that is not sent
 * stays as it is, unless the address of the service is another one.
 */
export const StoreEdit = Schema.Struct({ name: Line, settings: ModuleSettings });
export type StoreEdit = typeof StoreEdit.Type;

export const StoreView = Schema.Struct({
  id: StoreId,
  name: Line,
  service: FileStoreView,
  /** Without the secrets. Nothing if they cannot be read any more, and have to be entered again. */
  settings: Schema.NullOr(OpenSettings),
  /** Which of its secrets are stored. */
  secrets: Schema.Array(Schema.String),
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
  Campaign: { id: CampaignId },
  SupplierInvoice: { id: SupplierInvoiceId },
  Expense: { id: ExpenseId },
  Template: {
    id: TemplateId,
    /** The message of wsctl that it says, unless it is one of the operator's own. */
    message: Schema.NullOr(TemplateName),
  },
});
export type FilePlace = typeof FilePlace.Type;

/** A file that nobody can load, and why. */
export const ClosedFile = Schema.Struct({
  id: RecordId,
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
  /** The services at which there can be stores. */
  services: Schema.Array(FileStoreView),
  kinds: Schema.Array(KindView),
  scanner: ScannerState,
});
export type FilesView = typeof FilesView.Type;
