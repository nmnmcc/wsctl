/** How something that was ordered comes to be. */
export const progress = {
  title: "Progress",
  task: "Task",
  by: "By",
  steps: { payment: "Payment", review: "Review", done: "Done" },
  payment: (amount: string) => `Payment of ${amount}`,
  review: (order: string) => `Review of order ${order}`,
  domain: (target: string) => `Pointing the domain to ${target}`,
  /** What nearly every domain has that comes from another registrar. */
  unlock: (domain: string) => `Removal of the transfer lock of ${domain} at the current registrar`,
  waiting: "Not started",
  /** What the customer still has to say. */
  missing: "Missing",
  underWay: "In progress",
  /** Who does it has failed at it, and knows that. */
  delayed: "Delayed",
  delayedBy: (company: string) => `Delayed; ${company} has been told and is looking into it`,
  done: "Done",
};
