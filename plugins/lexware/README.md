# @nmnmcc/wsctl-lexware

Enters invoices, credit notes and debit notes into Lexware Office, which was called lexoffice before.

## Settings

- **API key**: from <https://app.lexware.de/addons/public-api>. It needs access to contacts, vouchers, files and the profile.

## What it enters

Every document becomes a voucher in the list of vouchers, with its PDF. It is open until the payment is assigned to it in
Lexware Office, which wsctl cannot do. Whoever pays becomes a contact, or is found among the contacts by the email address
and the name. Each document brings the contact up to date with the name, VAT number, address, email address and phone number
that wsctl has.

The category of the revenue follows from the taxes:

| Sold to                                                                 | Category                                                |
| ----------------------------------------------------------------------- | ------------------------------------------------------- |
| anyone, by a small business                                             | Einnahmen als Kleinunternehmer                          |
| Germany, or with German taxes outside the European Union                | Dienstleistungen                                        |
| companies elsewhere in the European Union, who owe the tax              | Fremdleistungen §13b                                    |
| others elsewhere in the European Union, if you tax them as in Germany   | Elektronische Dienstleistungen                          |
| others elsewhere in the European Union, if you tax them where they live | Elektronische Dienstleistung in EU-Land steuerpflichtig |
| outside the European Union, without taxes                               | Dienstleistungen an Drittländer                         |

Which of the two rows for others elsewhere in the European Union it is, depends on the settings of Lexware Office for
taxes on sales to private persons there.

## What it does not enter

Documents in another currency than the euro, as Lexware Office keeps books in no other. Documents with two different taxes,
with a payment in advance beside other things, or for which a company in Germany owes the tax are not entered either. They
are among the failed jobs, and you enter them there by hand.
