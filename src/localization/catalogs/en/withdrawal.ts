/** What private customers read of their right to withdraw from a contract. The words are those that the law of the European Union proposes in its model. */
import { Array } from "effect";

import type { Messages } from "../../Messages.ts";
import { pluralOf } from "../../Plural.ts";

const plural = pluralOf("en");

export const withdrawal: Messages["document"]["withdrawal"] = {
  instructions: (days, company, page) => {
    const period = plural(days, { one: `${days.text} day`, other: `${days.text} days` });
    return Array.join(
      [
        "## Right of withdrawal",
        `You have the right to withdraw from this contract within ${period} without giving any reason.`,
        `The withdrawal period will expire after ${period} from the day of the conclusion of the contract.`,
        `To exercise the right of withdrawal, you must inform us of your decision to withdraw from this contract by an unequivocal statement (e.g. a letter sent by post or email). You may use the attached model withdrawal form, but it is not obligatory.\n${company}`,
        `You can also exercise your right of withdrawal online at <${page}>. If you use this online feature, we will send you an acknowledgement of receipt of the withdrawal on a durable medium (e.g. by email), including its content and the date and time of its submission, without undue delay.`,
        "To meet the withdrawal deadline, it is sufficient for you to send your communication concerning your exercise of the right of withdrawal before the withdrawal period has expired.",
        "## Effects of withdrawal",
        "If you withdraw from this contract, we shall reimburse to you all payments received from you, including the costs of delivery (with the exception of the supplementary costs resulting from your choice of a type of delivery other than the least expensive type of standard delivery offered by us), without undue delay and in any event not later than 14 days from the day on which we are informed about your decision to withdraw from this contract. We will carry out such reimbursement using the same means of payment as you used for the initial transaction, unless you have expressly agreed otherwise; in any event, you will not incur any fees as a result of such reimbursement.",
        "If you requested to begin the performance of services during the withdrawal period, you shall pay us an amount which is in proportion to what has been provided until you have communicated us your withdrawal from this contract, in comparison with the full coverage of the contract.",
        "You lose the right of withdrawal once we have fully performed a service, if you requested that it begin during the withdrawal period and acknowledged this.",
        "## Model withdrawal form",
        "(complete and return this form only if you wish to withdraw from the contract)",
        `– To: ${company}\n– I/We (\\*) hereby give notice that I/We (\\*) withdraw from my/our (\\*) contract for the provision of the following service:\n– Ordered on:\n– Name of consumer(s):\n– Address of consumer(s):\n– Signature of consumer(s) (only if this form is notified on paper):\n– Date:`,
        "(\\*) Delete as appropriate.",
      ],
      "\n\n",
    );
  },
  request:
    "I request that performance begin before the withdrawal period ends. If I withdraw, I pay for what was provided until then. I acknowledge that I lose my right of withdrawal once the contract has been fully performed.",
  confirmed: (request) => `You stated with this order: “${request}”`,
  waits:
    "Performance begins after the withdrawal period, as you did not request an earlier start. You can request it on the page of the order.",
  unreserved: (names) => `Neither registered nor reserved until then: ${names}`,
  setup:
    "The setup fee is for the setup, which is performed in full at the start. It is not refunded after a withdrawal.",
  subject: "Withdrawal from",
  refund: "Refund",
  provider: "To the original payment method",
  credit: "As credit",
  toBank: "Refund to a bank account",
  toBankLater: "A bank transfer names no account for refunds. It is asked for after the withdrawal.",
  ends: "Services end at once",
};
