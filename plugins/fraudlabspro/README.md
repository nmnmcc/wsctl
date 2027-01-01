# @nmnmcc/wsctl-fraudlabspro

Asks FraudLabs Pro about each order, and has those wait for staff that its rules do not approve.

## Settings

- **API key**: from your account at FraudLabs Pro.

Which orders wait is decided by the rules that you make there. "Approve" lets an order through, "Review" and "Reject" have it
wait for staff. wsctl never rejects an order by itself. The rules that were met stand at the order, if your plan says them.

## What FraudLabs Pro learns

The number and the sum of the order, the IP address from which it was placed, the postal address and the phone number of the
customer, the domain of the email address and a SHA-256 hash of the whole. It is not told the name of the customer, nor what
was ordered. Its reference asks for an "SHA2 hash" and does not say which, so its own list of email addresses may not know
one again. Everything else works without that.

An order without an IP address cannot be checked and waits for staff. Every order that is checked counts as one of the queries
of your account. What FraudLabs Pro answers is shown to staff only, as its terms want it.
