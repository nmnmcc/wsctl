# KSeF for wsctl

Companies in Poland issue their invoices in KSeF (Krajowy System e-Faktur), the system of the ministry of finance. An
invoice exists in law once it has been sent there. wsctl sends each invoice, credit note and debit note as it is issued, in the
form FA(3), and gives it to the customer once KSeF has taken it. The PDF then has the number of KSeF and the code by which
anybody can look the invoice up.

KSeF knows an invoice by the NIP of the seller, its kind and its number, and never takes the same twice. If an answer is
lost, wsctl sends the invoice again, and KSeF names the first one. If that is the same file, the invoice is accepted under the
number of the first one. If it is another one, the document is refused.

## Settings

- **Environment**: production, demo or test. Each has tokens of its own. Only production counts in law. What is sent to the
  test environment can be seen by others, so use an invented NIP and invented customers there.
- **NIP**: the number of the company, the same as in its company details.
- **KSeF token**: made in KSeF with the permission to issue invoices, and with no other.
- **Invoices to private individuals**: the law leaves it to the seller whether these go to KSeF (art. 106ga of the act on
  VAT). Without this, they are issued as anywhere else. Whoever has a NIP or another VAT number counts as a business, also
  under their own name.
- **VAT of other member states through the OSS**: for sellers who declare the tax of buyers in other member states in the
  one-stop shop in Poland. What is taxed there then goes into the fields for it, also where the rate is one that Poland has as well.

## At KSeF

1. Sign in to the Aplikacja Podatnika KSeF for the company, with a qualified signature, a qualified seal or the national node.
2. Make a token with the permission to issue invoices, and enter it in wsctl. KSeF shows it once.
3. Make a new one before it ends, and enter that in place of the old one. A token made before 1 January 2027 is valid until 30 November
   2027 at the longest, and one made after that for a year at most. Whoever made the old one should also make the new one: KSeF shows
   what was sent only to them. If somebody else has to, add the permission to read invoices.

The test button signs in with the token and sends nothing.

## What it writes

- A note is an invoice of the kind KOR. Its sums and lines are the differences, those of a credit note below zero, and it
  names its invoice with the number of KSeF, or as one from outside KSeF.
- Sums are those of the document. For an invoice in another currency the tax also stands in zloty, converted with the rate
  that wsctl had on the day of issue. A note is converted with the rate of its invoice.
- What is not taxed is written by what the settings of e-invoices say of it: as exempt, which needs the law by which it is, as taxed
  with 0 % in Poland, or as not taxed in Poland. If the buyer owes the tax, it is a service to a company in the Union, one
  outside of it, or one with the reverse charge in Poland.
- A code of a line goes in as PKWiU if it looks like one, and else as the code of the seller.
- The last day to send an invoice is the next working day after its date.

## What it cannot do

- It signs in with a token only. KSeF also takes certificates, but wants a signature in XAdES for them, which wsctl does not
  write.
- It has no offline modes. They need a certificate of their own, whose code stands on the invoice before KSeF has it. While KSeF
  or the connection is down, invoices wait, and the customer gets them after that.
- It fetches no invoices from suppliers, and keeps no official receipts (UPO). KSeF has them.
- It knows no margin schemes, cash accounting, self-billing or split payment, and neither parts of municipalities nor VAT groups as
  buyers. What it sells is written as services.
- An invoice cannot be taken out of KSeF. It is corrected with a note.

It was never tried with KSeF itself. It was written from version 2.11 of the [API](https://api.ksef.mf.gov.pl/docs/v2/index.html)
and the [published schemas](https://github.com/CIRFMF/ksef-api), against which the files in `test/files` were checked.
