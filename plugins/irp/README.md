# Invoice Registration Portals of India for wsctl

A company in India above a certain turnover registers its invoices to businesses and its exports at an Invoice Registration
Portal (IRP). Without the Invoice Reference Number (IRN) that the portal gives, such an invoice is none in law. wsctl
registers each invoice, credit note and debit note as it is issued, in the form GST INV-01, and gives it to the customer after
that. The PDF then has the IRN, the acknowledgement of the portal with its date, and the QR code that the portal has signed.

The IRN is made from the GSTIN of the seller, the financial year, the kind of the document and its number, so wsctl knows it
before it asks, and no portal gives it twice. If an answer is lost, wsctl sends the document again, hears that it is there, and
fetches it by its IRN. If that is the same document, it is accepted. If it is another one, the document is rejected.

## Settings

- **Portal address**: where the API of the portal is, or of a GSP that stands between. NIC shows the address of its
  production environment after signing in. Its test environment is `https://einv1api.gstsandbox.nic.in`.
- **Path for authentication** and **Path for invoices**: only where they are others than those of NIC, `eivital/v1.04/auth` and
  `eicore/v1.03/Invoice`.
- **GSTIN**: the number of the company, the same as in its company details.
- **API username** and **API password**: made on the portal for this GSTIN, under API registration.
- **Client ID** and **Client secret**: from the portal, or from the GSP.
- **Public key of the portal**: in PEM, as the portal gives it for download. What is secret is sealed with it.
- **Additional headers**: some GSPs want headers of their own, such as a key for a subscription.
- **Annual turnover of ₹10 crore or more**: such a company has thirty days to register a document. wsctl then shows the last one.

The test button signs in and registers nothing.

## What it writes

- What is sold to somebody with a GSTIN is `B2B`, to somebody abroad `EXPWP` with IGST and `EXPWOP` without. What is taxed
  with zero and sold to somebody with a GSTIN goes to a special economic zone, as `SEZWOP`.
- Nothing is told of buyers in India without a GSTIN, or of what is exempt from the tax. These invoices are issued as anywhere else.
- Each line needs an HSN or SAC of 4, 6 or 8 digits, which is the classification code of its tax class. One that begins with 99
  is a service.
- All amounts are in rupees, converted with the rate that wsctl had on the day of issue. A note is converted with the rate of
  its invoice.
- No amount in the form is below zero. A discount lowers the lines that are taxed alike.
- CGST and SGST are the same on every line. Where the document divides a tax that cannot be halved, the odd paisa is written as rounding.

## What it cannot do

- It cancels nothing. A portal does that within 24 hours, and the number is lost for the financial year then. wsctl corrects
  with a note.
- It cannot know whether a customer is in a special economic zone, so it writes no `SEZWP`, for what is sold there with IGST.
- It makes no invoices to the company itself, which buyers register for some of what they buy under the reverse charge.
- It writes no e-way bills. Those are for goods on the road.
- It keeps the signed QR code, and not the signed invoice in JSON, which the portals show for some time.
- One connection is for one GSTIN.

It was never tried with a portal. It was written from what NIC and IRIS publish about their interfaces. The file of the schema
could not be had, so the files in `test/files` were compared with one that was written from the published descriptions of its fields.
