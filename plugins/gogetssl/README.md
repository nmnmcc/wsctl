# @nmnmcc/wsctl-gogetssl

Sells certificates for websites of Sectigo, DigiCert, GeoTrust, Thawte, RapidSSL and GoGetSSL's own, which you buy of
[GoGetSSL](https://www.gogetssl.com). wsctl orders them, shows or enters what proves the names, has them issued anew
within the time that is paid, and buys the next one.

It is written from the documentation of GoGetSSL and was never tried with the real service.

## Settings

- **Username**: the one with which you sign in to the client area of GoGetSSL.
- **API password**: made there under Reseller Modules > API settings. It is another one than that of the account.

## What is sold

What GoGetSSL lists for websites can be chosen for a product. Certificates that sign programs, documents or mails are left
out.

- GoGetSSL does not tell in its list how the names in a certificate may be mixed. One that is called a wildcard for a single
  name takes only a name with `*.`, and one for several names wants a name without it first.
- Where wildcards cost more than the other names of a certificate, it is offered without them, as a service has one price
  for each name. Choose one that comes with wildcards to sell them.
- Names beyond those that come with a certificate cost you more at GoGetSSL. Give the product a price for each.

## What to know

- An order that is not paid at GoGetSSL, such as for want of balance, brings no certificate until you have paid it there.
  wsctl does not order it a second time.
- wsctl writes its own reference into an order, as the title of the technical contact: `wsctl` and an ID. If the answer to
  an order is lost, it looks for that reference and does not buy twice. It orders again only if nothing has come after ten
  minutes. Leave the title as it is.
- If wsctl says that GoGetSSL has an order with the same request that may be this one, look there whether it is, before you
  do anything else.
- Whoever gives up a certificate that is only issued anew keeps the order and the certificate that is in use. An order
  without a certificate is cancelled; GoGetSSL looks at that within 48 hours.
- A certificate can be renewed from 30 days before its order ends.
- A domain can forbid an authority to issue certificates with a CAA record. Once that is changed, **Check now** has
  GoGetSSL look again.
- For certificates that name a company, the authority looks into the company. wsctl shows nothing to do
  meanwhile.
- Your customers have to accept the terms of the authority whose certificate they buy. Link to them in your own terms.
