/** What waits because a plugin has said so, although nobody has paid: the fee for that, and the suspension of a service. */
import { Effect, Option } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { PostponableTask } from "#domain/DailySchedule";
import type { Decided } from "#domain/Decisions";
import type { InvoiceId, ServiceId } from "#domain/Ids";
import type { Related } from "#domain/Matter";

import * as Decisions from "./Decisions.ts";
import * as Ledger from "./Ledger.ts";
import { Account, auditAccount, officeWording } from "./Operation.ts";
import * as Postponements from "./Postponements.ts";
import * as Services from "./Services.ts";

/** Has a service go on until a day, unless it is paid for until then. */
export const spare = (
  { id, overdueExempt, remindsWhileSpared, spareUntil }: Services.Service,
  day: CalendarDate.CalendarDate,
) =>
  Services.spare(id, {
    overdueExempt,
    spareUntil: CalendarDate.addDays(day, -1),
    // Its customer still hears of the invoice, unless staff have said before that they do not.
    remindsWhileSpared: spareUntil === null || remindsWhileSpared,
  });

/** Tells the log of the customer what waits, until when, and why. */
const told = Effect.fnUntraced(function* (
  task: PostponableTask,
  matter: Related,
  name: string,
  { reason, until }: Pick<Decided, "reason"> & { readonly until: CalendarDate.CalendarDate },
) {
  const { translate } = yield* officeWording;
  yield* auditAccount({ _tag: "TaskPostponed", matters: [matter], task, name, until, note: translate(reason) });
});

/** Puts the fee for paying an invoice late off, if a plugin wants that. Answers whether it has. */
export const ofFee = Effect.fn("Leniency.ofFee")(function* (id: InvoiceId) {
  const { customer } = yield* Account;
  const ask = yield* Decisions.asking("LateFee", Decisions.concernedOf(customer));
  const invoice = yield* Ledger.invoiceOf(id);
  const found = yield* ask({ invoice: id, dueOn: invoice.dueOn, open: Ledger.balanceOf(invoice) });
  if (Option.isNone(found)) return false;
  const { answer, by } = found.value;
  const { reason, until } = answer;
  yield* Postponements.put("late_fee", { invoiceId: id }, until);
  yield* Decisions.record([{ by, reason, decision: { _tag: "LateFee", until }, invoiceId: id }]);
  yield* told("late_fee", { _tag: "Invoice", id }, Ledger.reference(invoice).invoice, answer);
  return true;
});

/** Has a service go on that would be suspended as it is not paid for, if a plugin wants that. Answers whether it does. */
export const ofSuspension = Effect.fn("Leniency.ofSuspension")(function* (id: ServiceId) {
  const { customer } = yield* Account;
  const ask = yield* Decisions.asking("Suspension", Decisions.concernedOf(customer));
  const service = yield* Services.serviceOf(id);
  const found = yield* ask({ service: id, product: service.productId, dueOn: service.nextDue });
  if (Option.isNone(found)) return false;
  const { answer, by } = found.value;
  const { reason, until } = answer;
  yield* spare(service, until);
  yield* Decisions.record([{ by, reason, decision: { _tag: "Suspension", until }, serviceId: id }]);
  yield* told("suspend", { _tag: "Service", id }, (yield* Services.reference(service)).service, answer);
  return true;
});
