/** Events of other programs, such as a monitoring that has found something. wsctl notes them and passes them on. */
import { Schema } from "effect";

import { ActivityId, CustomerId } from "./Ids.ts";
import { Line, Notes, WebAddress } from "./Text.ts";

/** What has happened elsewhere, as the log of wsctl shall tell it. */
export const ReportedEvent = Schema.Struct({
  /** What has happened, in a few words. They are the subject of mails about it, and notifications can look for some of them. */
  name: Line,
  /** What there is to say of it, which may be nothing. It is shown as it is, without any markup. */
  text: Notes.check(Schema.isMaxLength(2000)),
  /** A page that says more. Notifications and mails lead there, and to wsctl without it. */
  address: Schema.NullOr(WebAddress),
  /** Whose account it is about. Customers do not see it there. */
  customerId: Schema.NullOr(CustomerId),
});
export type ReportedEvent = typeof ReportedEvent.Type;

/** The entry that the log has of it. */
export const EventNoted = Schema.Struct({ id: ActivityId });
