# @nmnmcc/wsctl-sdi

Sends every invoice, credit note and debit note of a company in Italy through the Sistema di Interscambio (SdI) of the tax
administration, as a file of FatturaPA for private customers (FPR12). Without that no invoice there is issued. The files go
by certified mail (PEC), the only automatic way that needs no accreditation.

**Neither SdI nor a provider of certified mail has ever been asked for real.** The files are valid by the published schemas
1.2.3, in force now, and 1.2.4, in force from 11 January 2027. How receipts come back is read from the specifications of SdI
and from RFC 6109.

## Settings

- **Codice fiscale**: of the company, by which SdI knows who sends. A sole trader has one of 16 letters and digits.
- **Tax scheme**: `RF01` for nearly all. With `RF02` and `RF19` nothing is taxed, and with `RF17` VAT is owed once an invoice is
  paid. The others are for trades that sell no services of the internet.
- **VAT of other EU countries through the one-stop shop**: lines for buyers in other states of the Union have the nature `N7`
  then, with the foreign rate and VAT beside them.
- **Number in the register of companies**: the office and the number, such as `MI-1234567`.
- **PEC address of SdI**: `sdi01@pec.fatturapa.it` for the first file. SdI names another one in its first answer, which is to be
  entered here for all that follow.
- **PEC address, username, password, SMTP and IMAP server**: the certified mailbox of the company, with TLS on the ports 465 and 993. Keep it for SdI alone if you can, and delete no mail in it before the documents of that day are settled.

## What SdI is told

The names, numbers and addresses of both sides, each line with its period, its rate or the reason why it has none, the
sums, the stamp duty, the invoice that a note corrects, the order of the buyer, the notes, and how the rest is paid.
Everything is in euros. It is not told the PDF, the codes of goods, or the capital and the shareholders of the company.
First and last name are not known apart, so that a person stands there by one name (`Denominazione`), as a company does.
Letters outside of Latin-1 become the ones that are most like them, or a question mark.

Documents for public administrations are not covered: they need a signature.

| Category in wsctl    | Buyer in Italy                      | Buyer abroad                       |
| -------------------- | ----------------------------------- | ---------------------------------- |
| Taxed                | 4, 5, 10 or 22 %                    | the same, or `N7` with the setting |
| Reverse charge       | `N6.9`                              | `N2.1`                             |
| Exempt               | `N4`, with `RF02` and `RF19` `N2.2` | the same                           |
| Outside of the scope | `N2.2`                              | `N2.1`                             |

Italy has no rate of zero, so a line of that kind is refused before anything is sent.

## How files are told apart

SdI takes the name of a file once and never again, not even after it has refused the file. The five signs at its end count up with
every file, whatever became of it: each one remembers its place, and wsctl gives the last one to whoever writes the next, in a
transaction in which nobody else writes. So they need no table and no chance. They begin at `W0001`, since other programs
begin near zero. After a database was restored from a backup, names can come twice. SdI refuses those with 00002, and
**Try again** goes on to the next.

## What counts as an answer

A receipt counts if the providers of certified mail vouch that it was sent from `@pec.fatturapa.it`, and if it has the name and the
SHA-256 of our file. Nobody but the company and SdI knows that hash before the document is issued. The signature (XAdES) in
the receipt is not checked.

- **RC** and **MC**: issued. The document gets the IdentificativoSdI. With MC the original could not be delivered, and the copy
  says that it lies in the reserved area of the buyer.
- **NS**: refused, with the codes of SdI. The next try has another name.
- **00002** and **00404** only say that SdI has had the name or the number before. If that can be an earlier mail or an earlier
  try of ours, wsctl waits five days for the receipt of that one. After that 00404 proves that SdI has issued the document,
  which is accepted without its number, and 00002 is left to staff, who find out in "Fatture e corrispettivi".
- No answer for five days, or a notice that the mail could not be delivered: the same file goes once more.
