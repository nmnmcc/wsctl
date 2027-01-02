# @nmnmcc/wsctl-minfraud

Asks minFraud of MaxMind how likely an order is a fraud. What it finds suspicious waits for staff.

## Settings

- **Account ID** and **License key**: from the page "Manage License Keys" of your account at MaxMind. The key needs access to
  minFraud.
- **Service**: Score, Insights or Factors, as MaxMind sells them. All of them give a score. Factors says what made it higher.
- **Suspicious from**: the score from which an order waits for staff. MaxMind gives 0.01 to 99, which is meant as the
  probability in percent. A custom rule that you make at MaxMind comes before it: "Accept" lets an order through, "Reject"
  and "Manual review" have it wait.

## What MaxMind learns

The number, the time and the sum of the order, the IP address from which it was placed, the postal address and the phone number
of the customer, the domain of the email address and an MD5 hash of the whole, whether it was confirmed, and an ID that says
nothing of who the customer is. It is not told the name of the customer, nor what was ordered.

Every order that is checked is a query that MaxMind charges.

Its [terms](https://www.maxmind.com/en/minfraud-service-terms-of-use) forbid to tell customers or anybody else what minFraud said
of an order, unless the law gives somebody a right to it. wsctl shows it to staff only.
