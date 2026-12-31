/** A mail to many customers that is prepared, sent in portions, and can be stopped. */
import { Duration, Effect, Schema } from "effect";

import { orAllBut } from "./AllBut.ts";
import { CustomerConditions } from "./Conditions.ts";
import { AdminId, CampaignFileId, CampaignId, CustomerId, PromotionId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { MailingKind, Sender, Substitute, TranslatedDraft } from "./Message.ts";
import { Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import { PromotionCode } from "./Promotions.ts";
import { Scan } from "./StoredFile.ts";
import { Email, Line } from "./Text.ts";
import { Halt } from "./Trouble.ts";

/** Whom it is for is settled when it begins. Until then it can be changed. */
export const CampaignStatus = Schema.Literals([
  /** It never goes out itself. Others begin as a copy of it. */
  "template",
  "draft",
  "scheduled",
  "sending",
  "paused",
  "sent",
  "cancelled",
]);
export type CampaignStatus = typeof CampaignStatus.Type;

const pace = {
  /** How many customers get it at once, and how many minutes pass until the next do. */
  portion: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 })),
  minutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1440 })),
  /**
   * It pauses before the next portion if so many percent of its mails did not arrive, or never by itself. Mail servers
   * think less of a sender whose mails often reach nobody.
   */
  failureLimit: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
};

export const CampaignPace = Schema.Struct(pace);

export const CampaignInput = Schema.Struct({
  /** For the staff alone. */
  name: Line,
  /** One of those that wsctl offers. */
  sender: Sender,
  conditions: CustomerConditions,
  draft: TranslatedDraft,
  substitute: Substitute,
  /** Whether it is news or an offer, which only those get who want them. */
  kind: MailingKind,
  /** The promotion that it tells of, if there is one. What is ordered with its code after the mail counts as brought by it. */
  promotionId: Schema.NullOr(PromotionId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  ...pace,
});
export type CampaignInput = typeof CampaignInput.Type;

/** For so long whoever starts a campaign can take it back before the first mail goes out. */
export const undoWithin = Duration.minutes(2);

/** When a campaign begins. Without a time, or with one that is too near to take it back, it begins in two minutes. */
export const CampaignStart = Schema.Struct({ at: Schema.NullOr(Schema.DateTimeUtc) });

/** How a campaign that rests goes on. */
export const CampaignResumption = Schema.Struct({
  ...pace,
  /** Whether the mails that have failed are sent once more. */
  again: Schema.Boolean,
});
export type CampaignResumption = typeof CampaignResumption.Type;

/** What a copy of a campaign is: one to send, or a template for others. */
export const CampaignCopy = Schema.Struct({ as: CampaignStatus.pick(["draft", "template"]) });
export type CampaignCopy = typeof CampaignCopy.Type;

/** What becomes of a campaign by hand, besides that it begins and goes on. */
export const CampaignStep = Schema.Literals(["withdraw", "pause", "cancel", "retry"]);
export type CampaignStep = typeof CampaignStep.Type;

/** The states in which each step can be taken. */
export const stepsFrom: Readonly<Record<CampaignStep, ReadonlyArray<CampaignStatus>>> = {
  withdraw: ["scheduled"],
  pause: ["sending"],
  cancel: ["sending", "paused"],
  retry: ["paused", "sent", "cancelled"],
};

/** Those of which nothing is on its way. */
export const restingStatus = CampaignStatus.pick(["template", "draft", "sent", "cancelled"]);

/** Those of which everything can be changed. */
export const openStatus = CampaignStatus.pick(["template", "draft"]);

/** What became of the mail to a customer. */
export const ReceiptState = Schema.Literals([
  "waiting",
  /** It is handed to the mail server, or will be in a moment. */
  "ordered",
  "sent",
  /** A mail server has given it back, so that nobody has it. */
  "returned",
  "failed",
  /** They have closed their account or do not want news any more since it began. */
  "skipped",
]);
export type ReceiptState = typeof ReceiptState.Type;

/** The same of a mail that everybody gets for whom it is. */
export const MailState = ReceiptState.pick(["waiting", "ordered", "sent", "returned", "failed"]);
export type MailState = typeof MailState.Type;

export const CampaignProgress = Schema.Record(ReceiptState, Schema.Int);
export type CampaignProgress = typeof CampaignProgress.Type;

/** What somebody did after a mail to many: order with the code of its promotion, answer it, or want no more news. */
export const Reaction = Schema.Literals(["ordered", "answered", "ended"]);
export type Reaction = typeof Reaction.Type;

/**
 * What somebody looks for in the list: those that are planned, on their way or resting, those not sent yet, those that are
 * over, or the templates, which are only listed for whoever looks for them.
 */
export const CampaignStage = Schema.Literals(["ongoing", "draft", "over", "template"]);
export type CampaignStage = typeof CampaignStage.Type;

export const stageOf: Readonly<Record<CampaignStage, ReadonlyArray<CampaignStatus>>> = {
  ongoing: ["scheduled", "sending", "paused"],
  draft: ["draft"],
  over: ["sent", "cancelled"],
  template: ["template"],
};

/** What somebody looks for among the mails to many, whether they go out once or by themselves. */
export const MailingFilter = Schema.Struct({
  /** Part of its name or of its text. */
  search: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(orAllBut(MailingKind)),
  /** Who of the staff has written it. */
  author: Schema.optionalKey(orAllBut(AdminId)),
});
export type MailingFilter = typeof MailingFilter.Type;

/** The views of the mails to many: the campaigns that have come so far, or those that go out by themselves. */
export const MailingView = Schema.Literals([...CampaignStage.literals, "followUps"]);
export type MailingView = typeof MailingView.Type;

/** What the list of both is asked. */
export const MailingsFilter = Schema.Struct({ ...MailingFilter.fields, view: Schema.optionalKey(MailingView) });
export type MailingsFilter = typeof MailingsFilter.Type;

export const CampaignFilter = Schema.Struct({
  ...MailingFilter.fields,
  ...inParts(CampaignId),
  stage: Schema.optionalKey(CampaignStage),
});
export type CampaignFilter = typeof CampaignFilter.Type;

export const CampaignEntry = Schema.Struct({
  id: CampaignId,
  name: Schema.String,
  status: CampaignStatus,
  conditions: CustomerConditions,
  kind: MailingKind,
  /** Who of the staff has written it, as long as they are there. */
  by: Schema.NullOr(Schema.String),
  startsAt: Schema.NullOr(Schema.DateTimeUtc),
  endedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** How many customers it is for, once it has begun. */
  recipients: Schema.Int,
  /** Of how many of them the turn has come, and how many mails did not arrive. */
  handled: Schema.Int,
  failed: Schema.Int,
  /** What stopped it, if wsctl did and it has not gone on since. */
  halt: Schema.NullOr(Halt),
});
export type CampaignEntry = typeof CampaignEntry.Type;

/** A file that goes along with every mail of a campaign. */
export const CampaignFile = Schema.Struct({
  id: CampaignFileId,
  name: Schema.String,
  size: Schema.Int,
  scan: Scan,
});
export type CampaignFile = typeof CampaignFile.Type;

/** Mails that went out together. */
export const Portion = Schema.Struct({
  /** Which one it was, counted from one. */
  number: Schema.Int,
  at: Schema.DateTimeUtc,
  mails: Schema.Int,
  failed: Schema.Int,
});
export type Portion = typeof Portion.Type;

export const CampaignView = Schema.Struct({
  ...CampaignInput.fields,
  ...CampaignEntry.fields,
  files: Schema.Array(CampaignFile),
  progress: CampaignProgress,
  /** How many have ordered with the code of its promotion, how many have answered, and how many want no more news since. */
  reactions: Schema.Record(Reaction, Schema.Int),
  /** The promotion that it tells of. */
  promotion: Schema.NullOr(Schema.Struct({ id: PromotionId, code: PromotionCode })),
  /** What was paid for what they have ordered, in the default currency. Only for staff who may see that of promotions. */
  income: Schema.NullOr(Money),
  /** How many customers staff have left out by hand. */
  excluded: Schema.Int,
  /** The last portions that went out, and when the next one does. */
  portions: Schema.Array(Portion),
  nextAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type CampaignView = typeof CampaignView.Type;

/** A sender that a mailing can have, as its readers see it. Without a mail account nobody knows the usual address. */
export const OfferedSender = Schema.Struct({
  sender: Sender,
  name: Schema.String,
  address: Schema.NullOr(Email),
});
export type OfferedSender = typeof OfferedSender.Type;

/** Whom conditions mean now. */
export const Reach = Schema.Struct({ conditions: CustomerConditions, kind: MailingKind });

/** How many customers some conditions mean. */
export const Reached = Schema.Struct({
  /** Those who get the mail. */
  customers: Schema.Int,
  /** Those who are meant and get none. */
  skipped: Schema.Int,
});
export type Reached = typeof Reached.Type;

/** The same with what each condition leaves. */
export const ReachedInSteps = Schema.Struct({
  ...Reached.fields,
  /** Each condition by itself, with how many customers meet it and all before it, whether or not they get the mail. */
  steps: Schema.Array(Schema.Struct({ condition: CustomerConditions, customers: Schema.Int })),
});
export type ReachedInSteps = typeof ReachedInSteps.Type;

/** Why somebody who is meant gets no mail: they want no news, or the last mail to their address came back. */
export const SkipReason = Schema.Literals(["news", "quarter", "returned"]);
export type SkipReason = typeof SkipReason.Type;

/** Those who get a campaign, those who are passed over, or those whom staff have left out. */
export const ReaderKind = Schema.Literals(["readers", "skipped", "excluded"]);
export type ReaderKind = typeof ReaderKind.Type;

export const ReaderFilter = Schema.Struct({
  kind: ReaderKind,
  ...inParts(CustomerId),
  /** Part of a name or of an address. */
  search: Schema.optionalKey(Schema.String),
});
export type ReaderFilter = typeof ReaderFilter.Type;

/** Somebody whom a campaign means that has not begun. */
export const Reader = Schema.Struct({
  id: CustomerId,
  name: Schema.String,
  email: Email,
  /** The language that they read. */
  language: Language,
  skipped: Schema.NullOr(SkipReason),
});
export type Reader = typeof Reader.Type;

/** Who would get a campaign now. */
export const Readership = Schema.Struct({
  ...Reached.fields,
  excluded: Schema.Int,
  /** How many of them read which language, the most first. */
  languages: Schema.Array(Schema.Struct({ language: Language, customers: Schema.Int })),
});
export type Readership = typeof Readership.Type;
