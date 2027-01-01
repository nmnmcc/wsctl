# RO e-Factura for wsctl

Companies in Romania hand their invoices to RO e-Factura, the system of the ministry of finance that ANAF runs. It checks each
one and seals it, and the sealed file is the original (OUG 120/2021, art. 4). wsctl sends each invoice, credit note and debit
note as it is issued, as UBL 2.1 in the form CIUS-RO 1.0.1, and gives it to the customer once ANAF has sealed it.

ANAF registers whatever comes, as often as it comes, and nothing can be taken out again. So wsctl notes each document before
it goes out, and sends none a second time of which nobody knows whether ANAF has it. If an answer is lost, it looks for the
document among all that ANAF has sealed for the company since then:

- If it is there, it is accepted with its number.
- If it is not there, wsctl asks again, for two days. Only then is the document sent once more.
- If ANAF cannot be asked, or an invoice that it lists cannot be read, the document waits.

## Settings

- **Environment**: production or test. Only production counts in law.
- **CIF**: the number of the company, the same as in its company details. With or without RO before it.
- **Client ID** and **Client secret**: those of an application that is registered at ANAF.
- **Refresh token**: what a person gets who signs in at ANAF with a qualified certificate.

## At ANAF

wsctl is not registered at ANAF. Whoever runs it registers it as an application of their own, and answers there for it. ANAF means
that registration for those who develop software, and not for all who use some.

1. Register as a developer of applications at anaf.ro: Servicii online, Înregistrare utilizatori, Dezvoltatori aplicații,
   Înregistrare pentru API-uri.
2. Under Editare profil Oauth, add an application for the service E-Factura, with `https://oauth.pstmn.io/v1/callback` as its
   address for answers, and press Generare Client ID. Enter the client ID and the client secret in wsctl.
3. Whoever has a qualified certificate that may act for the company in the virtual private space (SPV) signs in with the
   desktop app of Postman, as ANAF describes it: OAuth 2.0 with the grant type Authorization Code, the address
   `https://logincert.anaf.ro/anaf-oauth2/v1/authorize` for the sign-in and `https://logincert.anaf.ro/anaf-oauth2/v1/token` for the
   tokens, the client credentials as a Basic Auth header, and `token_content_type` with the value `jwt` in the requests for both.
4. Enter the refresh token in wsctl. It is valid for 365 days, so enter the day on which it ends as well.

wsctl fetches an access token with it, which is valid for 90 days, and another one after 45. With each comes a new refresh
token, which wsctl keeps and uses from then on. Both are in the database, sealed under a key made of the client secret. ANAF
does not say whether a new refresh token is valid for a year of its own. If ANAF lets wsctl in no more, staff are told that somebody
has to sign in again, and the documents wait. Tokens that
somebody else may have got have to be sent to ANAF, which blocks them.

The test button fetches new tokens and asks for the list of what ANAF has sealed. It sends nothing.

## What it writes

- A debit note is an invoice (380), as RO e-Factura knows no type of its own for it. A credit note is one (381), with positive
  amounts. Both name the invoice that they correct.
- The county of an address is told by its code, and in Bucharest the sector in place of the town. Both are read from what was
  entered, or from the postcode. An address that has neither is rejected in words that say what is missing.
- A company is named by its CUI. A private person is named by the CNP, if it was given, or by thirteen zeros.
- For an invoice in another currency the tax also stands in lei, converted with the rate that wsctl had on the day of issue.
  A note is converted with the rate of its invoice.
- A code of a line goes in as CPV if it looks like one, and else as the code of the seller.
- The last day to send a document is the fifth working day after its date.

## What it cannot do

- It cannot sign in for the person with the certificate, and cannot say long before that the refresh token ends.
- It does not keep the sealed files. ANAF lists them for 60 days, within which they can be fetched in SPV.
- It fetches no invoices from suppliers, and sends no messages to sellers or buyers.
- It writes no self-billed invoices and no attachments.
- Invoices to public authorities may need a contract number and CPV codes that wsctl does not ask for.

It was never tried with ANAF itself. It was written from the
[documentation](https://mfinante.gov.ro/ro/web/efactura/informatii-tehnice) of the ministry. The files in `test/files` were
checked against the schemas of UBL 2.1 and the rules of EN 16931, and `test/rules.ts` has the published rules of CIUS-RO (1.0.9) for
all that wsctl writes.
