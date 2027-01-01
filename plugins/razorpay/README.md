# @nmnmcc/wsctl-razorpay

Customers pay on a page of Razorpay by card, UPI, net banking and whatever else is switched on there. With kept payment
methods, a customer gives a mandate along with a payment, and renewals are debited from it without them. Refunds go back
through Razorpay, and wsctl hears when one fails later. Disputes are answered or given up from wsctl, with files as
evidence. What Razorpay has sent to your bank is listed with the payments in it.

This is for an account of Razorpay in India.

## Settings

- **Keep payment methods for renewals**: customers can agree to be charged for renewals, with a card or through UPI.
- **International payments are activated**: whether your account takes other currencies than INR. Without it, everything is paid
  in INR, and what is owed in another currency is converted as you set it for this way to pay.
- **Name on the payment page**: who is paid, as Razorpay shows it to customers.
- **Key ID** and **Key secret**: in the Razorpay Dashboard under Account & Settings › API Keys. A key that begins with
  `rzp_test_` makes payments that are only tried.
- **Webhook secret**: a long random text of your choice, which you enter for the webhook as well.

## At Razorpay

Add a webhook in the Dashboard under Account & Settings › Webhooks, once for the test mode and once for the live mode if
you use both, with the address `<site>/api/gateways/razorpay/notifications`, the secret, and these events:

`payment.authorized`, `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`,
`payment.dispute.created`, `payment.dispute.action_required`, `payment.dispute.under_review`, `payment.dispute.won`,
`payment.dispute.lost`, `payment.dispute.closed`.

The address must be reachable from the internet on port 443. Razorpay switches a webhook off that has failed for 24 hours,
and writes to the address for alerts that you give there.

Razorpay activates ways to pay, international payments and recurring payments for each account. Ask it for what is missing.

## Renewals by mandate

The rules of the Reserve Bank of India are kept like this:

- A mandate is for debits of up to ₹15,000, whenever they are due, for ten years or until the card ends. The customer
  sees that and confirms it as they pay. Above that amount the bank would have them confirm every single debit, so wsctl
  debits nothing then, and the customer pays the invoice on the page.
- Razorpay and the banks tell the customer of each debit at least a day before. So a renewal is paid one to three days
  after wsctl has charged it, and waits until then. Have renewals charged some days before services end.
- After a debit that failed, Razorpay allows the next one 36 hours later. wsctl tries none before.
- Customers can pause or end a mandate with their bank. wsctl learns of it with the next debit.
- A mandate needs the telephone number that the customer enters at Razorpay, which wsctl keeps sealed with it.

Mandates that another program has had customers give at the same account can be brought along with the import.

## Good to know

- Razorpay keeps its fee, with the tax on it, when a payment is paid back. It pays back from the balance that you have
  there, for payments of the last six months, and not while a dispute is open.
- Evidence for a dispute is text of up to 1,000 characters and files, of which Razorpay wants one at least.
- Razorpay takes the money for an order once, and gives a second payment for it back by itself. Paying with a mandate and
  without one are two orders, so whoever finishes both has paid twice, and the second payment is credit in wsctl.

wsctl is not certified by Razorpay.
