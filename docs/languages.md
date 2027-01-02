---
title: Languages and places
description: How wsctl chooses languages, formats and time zones, how to write your own texts in several languages, and how addresses work.
order: 10
---

Pages, mails and documents are in English, German, French, Brazilian Portuguese, Japanese, and Chinese in simplified and in
traditional characters. All of them are complete. [Plugins bring more](#more-languages): Spanish for customers comes with wsctl.

## Who gets which language

Whoever is signed in reads the pages in a language of their own. They choose it at the foot of every page, or on the page
**Sign-in and security** of their account, and have it wherever they sign in. Mails and documents of an account, such as invoices
and quotes, are in the language of the account, which its **Profile** has: several people can work in one account, each in
another language. If the account has another one than the pages, the foot of the page says which, with a link to the profile. A visitor gets the first of these that wsctl has:

1. the one that they chose on the page, which the browser keeps for a year,
2. the one that the browser asks for,
3. the **Default language** in **Settings → Company details**.

The page stays as it is when somebody chooses another language, currency or country on it. What they have configured or
typed is still there.

**Languages for customers** beside it says which of them they can choose. Take off those that nobody in your company reads:
then your pages offer them no more, a visitor whose browser asks for one gets the default language, and no customer can choose it.
Whoever has one in their account already keeps it until they choose another. Pages for staff can be read in every language that has
texts for them.

A link can name a language: `https://my.example.com/store?language=de`. Use that on your website if it is in German. Search
engines find each page by such addresses in all languages that you offer.

Every administrator has a language of their own, in their profile. Tickets and notes are shown as they were written.
wsctl translates nothing.

An invoice keeps the language that it was written in, also if the customer chooses another one later.

## More languages

A [plugin](plugins.md#a-language) can bring a language that wsctl does not have. Spanish comes with wsctl in that way. Customers can choose it once you
offer it: tick it under **Settings → Company details → Languages for customers**, or make it the **Default language**. From then on it is beside
the others wherever you write your own texts, and in the preview of the products.

What a language says to customers is the pages, the emails and the documents. Spanish has no texts for the pages for staff, so administrators cannot
choose it for themselves. It is for customers in every country, but a company in Spain itself [cannot use
wsctl](index.md#where-you-must-not-use-it-as-it-is). When you install wsctl at the command line, choose one of the seven and make the other one the default language
afterwards.

If you turn off the plugin, customers who have chosen the language read your default language until you turn it on again. Their choice and your texts stay.

## Formats, time zones and currencies

Numbers, dates and money are written as it is usual for the language and the region together, so that English is written in
one way for a customer in India and in another for one in Ireland. The region is that of the address, or the one that the
browser names.

A moment, such as the time of a message, is shown in the time zone of the reader: that of their account, or else of their
browser, or else yours. Mails go by the browser with which somebody has signed in last, and name the zone. One in which they have
never signed in before does not count, so that a mail about it tells the time by the clocks that they know. Days, such as the one when an invoice is due, are days in your **Time zone** for everyone.

A visitor sees prices in the currency of the country that stands beside them, if you have it, and otherwise in your default
currency. They can choose another one that you have, and `?currency=USD` in a link does that too. With an account, the currency is
that of the account.

## Your own texts

Names of products, descriptions, announcements, help articles, further instructions for a bank transfer, names of departments and the
like have a field for each language. Fill in those that your customers read. Who reads a language that is missing gets the
text in your default language, or else in one that is there.

So write every text at least in your default language.

Of a product and of a [help article](content.md#translations), wsctl also tells which translation is
[outdated or incomplete](billing.md#texts-of-a-product-in-each-language).

Mail templates are different: each language that you leave alone keeps the text that comes with wsctl.

## Names and addresses

Documents and mails name your own address in one line or several, as it is usual where you are, and tell your country to
readers in another one. If your address is not in Latin letters, **Settings → Company details** has a second field for it, **Address
in Latin letters**: readers of any other language than that of your country get that one, on new invoices too.

The name of a customer stands above their address on a document. Where people begin an address with its largest part, as in
Japan and China, the name stands below it, and the country, if it is another one, above it.

A name is one field. People write it as they do, in any script, and with one part or with five. Only for domains do
registrars want two parts, so wsctl proposes them there and lets the customer correct that. Whoever has an address in Japan
is asked for the name in kana too, and may leave it empty. The list of customers is in the order of that where there is
one, and the search finds it, typed in hiragana or in katakana.

An address has the parts that are usual in its country, under the names that people use there, and in their order: a
prefecture in Japan, a state in India, no postcode in Hong Kong. Nothing but the country and one line is demanded, since
wsctl cannot know every place. Where a country has a list of states, provinces or prefectures, the address names one of
them from that list or none, so that tax rules for one of them find it.

A tax number is stored as it was entered, and the field has the name that everyone in the country knows, such as ABN or GSTIN. One that is mistyped is
refused where wsctl knows what the numbers of a country look like:

- In the European Union and the United Kingdom, one that begins with the code of a country has to be as long as the numbers there.
- In Australia (ABN), Brazil (CPF and CNPJ, also with letters), India (GSTIN), New Zealand (GST number), Norway (organisation number) and
  Switzerland (UID with CHE), the check digits have to match as well. A VAT number of Europe is taken there too, and so are a PAN in India and an
  NZBN in New Zealand.

Elsewhere anything is taken. If you have switched on the [authority](billing.md#reverse-charge) that knows the number, wsctl asks that one whether it is
valid.

## Documents

Invoices and quotes are PDF files in the language of the customer, on A4, or on Letter where that is usual. They can hold
names in every script for which the server has a font of the Noto family. Each character is drawn with the first font that
has it: Noto Sans, then Noto Sans CJK, then the others.

## Writing from right to left

None of the languages that come with wsctl is written from right to left. The pages and the emails of one that a plugin brings run that way.
Documents do not: their lines are set from left to right.
