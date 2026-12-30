/**
 * What customers want to have done with everything that is kept about them, as the law gives them a right to it: to be
 * told what of it they cannot load themselves, or to have it erased. Each request has a day by which it is answered.
 */
import { Array, Schema, Struct } from "effect";

import * as CalendarDate from "./CalendarDate.ts";
import { CustomerId, DataRequestId } from "./Ids.ts";
import { inParts } from "./Page.ts";
import { fitting } from "./Problem.ts";
import { CustomerName } from "./Reference.ts";
import { Body, Notes } from "./Text.ts";

/** To be told what staff know of them besides, or to have everything erased. */
export const DataRequestKind = Schema.Literals(["access", "erasure"]);
export type DataRequestKind = typeof DataRequestKind.Type;

/** Why data cannot be erased yet, as far as the law allows a reason. */
export const ErasureGround = Schema.Literals([
  /** Something still runs that the customer has ordered. */
  "contract",
  /** Somebody owes something, or a dispute is open. */
  "claims",
  /** Another law wants all of it to be kept. */
  "law",
]);
export type ErasureGround = typeof ErasureGround.Type;

/** For so long somebody can load what staff noted about them, once they were given it. */
export const releasedFor = 30;

/** How many times as long as usual a request can take at most, as the law of the European Union has it. */
const longest = 3;

/** The last day to which a request can be put off that was made on a day. */
export const lastDayOf = (askedOn: CalendarDate.CalendarDate, days: number): CalendarDate.CalendarDate =>
  CalendarDate.addDays(askedOn, longest * days);

/** How a request came to its end by what somebody said. That data are erased is said by the account alone. */
export const DataAnswer = Schema.TaggedUnion({
  /** Staff have told what was asked for, and perhaps let the customer load what they had noted. */
  Told: { words: Notes, withNotes: Schema.Boolean },
  Declined: { grounds: Schema.Array(ErasureGround), words: Notes },
  /** Its customer does not want it any more. */
  Withdrawn: {},
});
export type DataAnswer = typeof DataAnswer.Type;

/** Where a request stands. An erasure is planned while the account has a day for it, and is not if that is taken back. */
export const DataRequestState = Schema.Literals(["waiting", "planned", "told", "declined", "withdrawn", "erased"]);
export type DataRequestState = typeof DataRequestState.Type;

const byAnswer: Readonly<Record<DataAnswer["_tag"], DataRequestState>> = {
  Told: "told",
  Declined: "declined",
  Withdrawn: "withdrawn",
};

export const stateOf = ({
  answer,
  erasesOn,
  isErased,
  kind,
}: {
  readonly kind: DataRequestKind;
  readonly answer: DataAnswer | null;
  /** The day on which the account of the customer is erased, if it has one. */
  readonly erasesOn: CalendarDate.CalendarDate | null;
  readonly isErased: boolean;
}): DataRequestState =>
  answer !== null
    ? byAnswer[answer._tag]
    : isErased
      ? "erased"
      : kind === "erasure" && erasesOn !== null
        ? "planned"
        : "waiting";

export const DataWish = Schema.Struct({
  kind: DataRequestKind,
  /** What they want to say or to know besides. */
  words: Notes,
});
export type DataWish = typeof DataWish.Type;

const request = {
  id: DataRequestId,
  kind: DataRequestKind,
  words: Schema.String,
  state: DataRequestState,
  askedAt: Schema.DateTimeUtc,
  /** By this day it is answered. */
  dueOn: CalendarDate.CalendarDate,
  /** Why it takes longer, if it does. */
  postponedFor: Schema.NullOr(Schema.String),
  /** The day on which the data are erased, if there is one. */
  erasesOn: Schema.NullOr(CalendarDate.CalendarDate),
  answered: Schema.NullOr(Schema.Struct({ at: Schema.DateTimeUtc, answer: DataAnswer })),
};

/** A request as its customer sees it. */
export const OwnDataRequest = Schema.Struct(request);
export type OwnDataRequest = typeof OwnDataRequest.Type;

/** What somebody can do about what is kept about them. */
export const OwnData = Schema.Struct({
  /** Within so many days a request is answered. */
  days: Schema.Int,
  /** What they can ask for now. What waits is not asked for once more. */
  open: Schema.Array(DataRequestKind),
  /** The latest first. */
  requests: Schema.Array(OwnDataRequest),
  /** Until when they can load what staff noted as well. */
  notesUntil: Schema.NullOr(Schema.DateTimeUtc),
});
export type OwnData = typeof OwnData.Type;

/** Whether the file has what staff noted, for whoever was given it. */
export const OwnFileQuery = Schema.Struct({
  /** Whether what staff noted for themselves is in it as well, which only they allow, and for 30 days. */
  notes: Schema.optionalKey(Schema.Literal("yes")),
});
export type OwnFileQuery = typeof OwnFileQuery.Type;

export const DataRequestView = Schema.Struct({
  ...request,
  customer: CustomerName,
  /** Whether nobody gets into the account any more, so that a day is all that its erasure needs. */
  isClosed: Schema.Boolean,
  /** Who answered it, if that was somebody of the staff who is still there. */
  answeredBy: Schema.NullOr(Schema.String),
  /** To which day it can be put off at most. */
  latest: CalendarDate.CalendarDate,
  /** What of the account speaks against erasing it now. */
  grounds: Schema.Array(ErasureGround),
  /** How much staff have noted that only they see. */
  notes: Schema.Int,
});
export type DataRequestView = typeof DataRequestView.Type;

export const DataRequestFilter = Schema.Struct({
  /** Only those that wait for staff, or only the others. */
  state: Schema.optionalKey(Schema.Literals(["open", "over"])),
  kind: Schema.optionalKey(DataRequestKind),
  customerId: Schema.optionalKey(CustomerId),
  ...inParts(DataRequestId),
});
export type DataRequestFilter = typeof DataRequestFilter.Type;

export const DataRequestEntry = Schema.Struct({
  ...Struct.pick(request, ["id", "kind", "state", "askedAt", "dueOn"]),
  customer: CustomerName,
});
export type DataRequestEntry = typeof DataRequestEntry.Type;

/** What staff tell somebody who has asked what they know. */
export const Telling = Schema.Struct({
  words: Notes,
  /** Whether what staff noted about the customer can be loaded for some days. */
  withNotes: Schema.Boolean,
});
export type Telling = typeof Telling.Type;

/** Why nothing is erased now. The law wants a reason. */
export const ErasureRefusal = Schema.Struct({
  grounds: Schema.UniqueArray(ErasureGround),
  words: Notes,
}).check(fitting("grounds", "some_ground", ({ grounds }) => Array.isReadonlyArrayNonEmpty(grounds)));
export type ErasureRefusal = typeof ErasureRefusal.Type;

/** A later day for the answer, and why it takes longer. */
export const Postponement = Schema.Struct({ until: CalendarDate.CalendarDate, reason: Body });
export type Postponement = typeof Postponement.Type;
