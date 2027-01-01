# Approved platforms of France for wsctl

Companies in France send their invoices to each other through approved platforms (plateformes agréées). The state has no
interface of its own for that: every company chooses a platform, and the platform tells the state. wsctl hands each invoice,
credit note and debit note to the platform as it is issued, and gives it to the customer once the platform has taken it.
wsctl is no such platform, has no approval, and comes with no access to one.

It speaks the Flow Service of the standard XP Z12-013 of AFNOR. A platform need not offer that. Ask yours before you
begin.

A document carries the ID that wsctl gave it. If an answer is lost, wsctl looks among the flows of the platform for that ID
before it sends anything again.

## Settings

- **Address of the Flow Service**: up to and including the name of the service, and without the version, such as
  `https://api.flow.example.com/flow-service`.
- **Address for tokens (OAuth 2.0)**, **Client ID** and **Client secret**: wsctl signs in with the client credentials flow, and
  shows ID and secret in the header of the request (HTTP Basic).
- **Organisation ID**: for platforms that let one program in for several companies.
- **Address of the company in the directory**: where the seller receives, if that is not the SIREN alone.
- **VAT on services**: whether the tax is due on payment, on invoicing by option, or not charged as in the franchise en base.
- **Notes** on late payment (PMD), on the costs of recovery (PMT) and on early payment (AAB): every invoice in France has
  to have all three. They go into the file as they are entered here.
- **Send invoices to private individuals and abroad as well**: these sales are no matter of e-invoicing. The state wants
  reports of them, and some platforms make the reports of the invoices.

The SIREN of the company is taken from its tax number. The test button signs in and looks for a flow, and sends nothing.

## What it is told

The file is UBL 2.1 in the profile EN 16931 with the French rules (BR-FR) of XP Z12-012, version 1.5.

- Whoever has an address in mainland France, Guadeloupe, Martinique or Réunion and a SIREN is a company in France (B2B). The SIREN
  comes from the tax number, or from the address at the national invoice system. The invoice goes to that address, or to the SIREN
  alone.
- A company there without a SIREN is rejected here, with words that say what lacks.
- Everybody else is told only if the setting says so: private individuals (B2C, B2CINT) and companies elsewhere (B2BINT). French
  Guiana, Mayotte and the other parts overseas count as elsewhere, as the VAT of France does not hold there.
- Everything is sold as a service (S1).
- A debit note is a further invoice that names the one before it.
- What is reverse charged is AE. What is not taxed and sold outside of the Union is G. What is exempt needs a reason from
  the settings of e-invoices, or is the franchise en base.
- For an invoice in another currency the VAT also stands in euros. A note is converted with the rate of its invoice.

## How answers count

| The platform says                                        | The document is                                              |
| -------------------------------------------------------- | ------------------------------------------------------------ |
| `Pending`                                                | sent, and asked for again                                    |
| `Ok`                                                     | accepted under the ID of its flow                            |
| `Error`                                                  | rejected, with the reasons of the platform and their codes   |
| `Error` with `ChecksumMismatch` or `OtherTechnicalError` | sent again, up to three times in all                         |
| `AlreadyExistingFlow`                                    | what its first flow is, or rejected if that is not from here |
| 400, 413 or 422 to a file                                | rejected                                                     |
| 401, 403, 429, 5xx, anything unknown, or nothing         | waiting                                                      |

The copy that the customer gets of an invoice between companies in France says that it is one (duplicata), as the original is
the electronic one.

## What it cannot do

- It does not read what is said of an invoice after `Ok`, such as that the buyer refuses it (210) or that a platform rejects it later (213).
- It does not tell of payments (212, encaissée). The seller owes that for services whose VAT is due on payment.
- It makes no reports (e-reporting), fetches no invoices of suppliers and does not search the directory.
- It knows no goods, deposits, self-billing, subcontractors, VAT groups or public buyers.

It was never tried with a platform. It was written from version 1.4.0 of the Flow Service and version 1.5 of XP Z12-012, both
[published by FNFE-MPE](https://fnfe-mpe.org/ressources/). The files in `test/files` were checked against the schemas of UBL
2.1 and the rules of EN 16931, and the French rules are tested one by one in `test/rules.ts`.
