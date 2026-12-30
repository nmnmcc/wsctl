/** The orders of a customer, and one of them. */
import { type Count, pluralOf } from "../../../Plural.ts";

const plural = pluralOf("en");

export const orders = {
  order: "Number",
  all: "All",
  part: "Status",
  parts: { open: "In progress", done: "Completed", withdrawn: "Cancelled" },
  /** What can be searched for, in the field itself. */
  search: "Number, contents",
  contents: "Contents",
  product: "Product",
  /** The day on which somebody ordered, beside the others in time. */
  placed: "Ordered",
  /** Said on the day of the order. */
  received: "Order received",
  /** What the money of a transfer is waited for. */
  afterTransfer: (amount: string): string => `Carried out once ${amount} has arrived`,
  cycle: "Term",
  invoice: "Invoice",
  empty: "No orders",
  title: (number: string) => `Order ${number}`,
  /** What becomes of an order that is not paid yet. */
  onceArrived: "Set up once the payment has arrived",
  /** The same of one that begins only once nobody can withdraw from it any more. */
  onceWaited: (days: Count): string =>
    plural(days, {
      one: `Set up once ${days.text} day has passed since the payment`,
      other: `Set up once ${days.text} days have passed since the payment`,
    }),
  /** The stage after the payment. */
  setup: "Setup",
  review: "Review",
  checking: "Waiting",
  notes: "Notes",
  edit: "Edit",
  saved: "Notes saved",
  cancel: "Cancel order",
  /** What follows from cancelling an order. */
  withInvoice: "Its invoice is cancelled too",
  cancelled: "Order cancelled",
  /** What happens on a day if nobody pays until then. */
  givenUp: "Cancelled automatically",
  /** Whether a change of a service was made. */
  made: "Applied",
  unmade: "Not applied yet",
  /** What can be done as long as the money of a transfer is waited for. */
  otherWay: "Change payment method",
  receipt: "Receipt",
  /** When somebody tried to pay it the last time. */
  triedAt: "Tried on",
  /** The day on which it is cancelled if nobody pays it until then. */
  by: "Ordered by",
  keptUntil: "Kept until",
  /** When something in it is paid again, and how much. */
  next: "Next payment",
  nextPayment: (day: string, amount: string) => `${day}, ${amount}`,
  /** What leads to where a password or a passkey is added. */
  setUp: "Set up",
};
