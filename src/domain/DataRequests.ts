/**
 * What customers want to have done with everything that is kept about them, as the law gives them a right to it: to be
 * told what of it they cannot load themselves, or to have it erased. Each request has a day by which it is answered.
 */
import { Array, DateTime, Schema, Struct } from "effect";

import * as CalendarDate from "./CalendarDate.ts";
import { DataCounts, DataPart } from "./CustomerData.ts";
import { CustomerId, DataRequestId } from "./Ids.ts";
import { inParts } from "./Page.ts";
import { fitting } from "./Problem.ts";
import { CustomerName } from "./Reference.ts";
import { some } from "./Several.ts";
import { Body, Email, Notes } from "./Text.ts";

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

/** A copy that staff give out: these parts of what is kept, and for how many days the customer can load them. */
const Copy = {
  /** Also what staff noted for themselves, which no customer can load otherwise. */
  parts: Schema.UniqueArray(DataPart),
  days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 90 })),
};

/** Until when a copy can be loaded that went with an answer. */
export const loadableUntil = (answeredAt: DateTime.Utc, { days }: { readonly days: number }): DateTime.Utc =>
  DateTime.add(answeredAt, { days });

/** For so many days a copy can be loaded unless staff say otherwise. */
export const usualDays = 14;

/** How many times as long as usual a request can take at most, as the law of the European Union has it. */
const longest = 3;

/** The last day to which a request can be put off that was made on a day. */
export const lastDayOf = (askedOn: CalendarDate.CalendarDate, days: number): CalendarDate.CalendarDate =>
  CalendarDate.addDays(askedOn, longest * days);

/** How a request came to its end by what somebody said. That data are erased is said by the account alone. */
export const DataAnswer = Schema.TaggedUnion({
  /** Staff have told what was asked for, and perhaps given out a copy. */
  Told: { words: Notes, ...Copy },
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

/** A copy that staff have given out, by the request with which they did, and until when it can be loaded. */
export const GivenCopy = Schema.Struct({
  id: DataRequestId,
  parts: Schema.Array(DataPart),
  until: Schema.DateTimeUtc,
});
export type GivenCopy = typeof GivenCopy.Type;

/** What somebody can do about what is kept about them. */
export const OwnData = Schema.Struct({
  /** Within so many days a request is answered. */
  days: Schema.Int,
  /** What they can ask for now. What waits is not asked for once more. */
  open: Schema.Array(DataRequestKind),
  /** The latest first. */
  requests: Schema.Array(OwnDataRequest),
  /** What staff have given out that can still be loaded, the latest first. */
  copies: Schema.Array(GivenCopy),
});
export type OwnData = typeof OwnData.Type;

/** Which copy somebody loads of what is kept about them. */
export const OwnFileQuery = Schema.Struct({
  /** The copy that staff have given out with this request. Without one, it is everything but what staff noted for themselves. */
  request: Schema.optionalKey(DataRequestId),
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
  /** How much is kept about the customer. */
  counts: DataCounts,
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
  /** Parts of what is kept that the customer can load for some days. There may be none, as they can load most of it anyway. */
  ...Copy,
});
export type Telling = typeof Telling.Type;

/** A copy that staff give out to somebody who has asked for it elsewhere, such as on the phone or in a letter. */
export const DataSending = Schema.Struct({
  ...Telling.fields,
  parts: some(DataPart),
  /** The day on which they asked, from which the time for the answer runs. */
  askedOn: CalendarDate.CalendarDate,
});
export type DataSending = typeof DataSending.Type;

/** What staff know before they give a copy out. */
export const DataSurvey = Schema.Struct({
  counts: DataCounts,
  /** Within so many days somebody is answered who has asked. */
  days: Schema.Int,
  /** Where the customer hears that there is a copy. */
  email: Email,
  /** A request that waits for an answer, with which the copy goes. */
  waiting: Schema.NullOr(DataRequestId),
});
export type DataSurvey = typeof DataSurvey.Type;

/** Why nothing is erased now. The law wants a reason. */
export const ErasureRefusal = Schema.Struct({
  grounds: Schema.UniqueArray(ErasureGround),
  words: Notes,
}).check(fitting("grounds", "some_ground", ({ grounds }) => Array.isReadonlyArrayNonEmpty(grounds)));
export type ErasureRefusal = typeof ErasureRefusal.Type;

/** A later day for the answer, and why it takes longer. */
export const Postponement = Schema.Struct({ until: CalendarDate.CalendarDate, reason: Body });
export type Postponement = typeof Postponement.Type;
