---
title: Your look and your words
description: How pages, mails, invoices and quotes get your colour, your logo, your order and your words.
order: 7.5
---

Customers should see your company, not the program that it uses. What makes the difference is in **Settings → Branding**.

## Colour, shades and corners

You choose one **Colour**, and wsctl makes all others from it: for buttons, links and surfaces, for light pages and for
dark ones, and with more contrast for people whose system asks for that. So every text can be read, whichever colour you
take. A very light colour becomes darker on a light page for that reason.

**Shades** says how far the others may go from your colour, and **Corners** how round buttons, fields and panels are.
Beside the form stand pages of your own installation, and a mail, in the light and in the dark, on a wide screen or on a
phone. They follow the colour while you choose it. All else is in them as soon as you have saved it into the draft, and nobody
but staff sees any of it before you publish. The cart has the first product of your store that costs something. The invoice, and
all else that only a customer sees, belongs to Kim Lee, who does not exist, so no preview shows anything of your customers. What
the pages have on them, and the page for the time of a maintenance, are shown beside their forms in the same way.

## Themes

A **Theme** changes what the colour leaves alone: the grounds of the pages, their greys, the typeface, and details such as lines and the weight of headings. Two of them
come with wsctl. **Paper** has warm grounds and a typeface with serifs, and **Harbour** has blue greys and round corners. [Plugins](plugin-looks.md#a-theme) bring others.

When you choose one, its colour, shades and corners are filled in below, and you change what does not suit you. Like everything here it waits in the
draft, and the preview shows it. The mails follow the theme, and invoices stay black on white, as they are made to be printed. A typeface and a style sheet of
your own come before those of the theme.

If you switch off the plugin of the theme in use, your pages have the look of wsctl at once, and yours is back as soon as you switch it on again.

## Logos, icon and typeface

| File                             | Where it is seen                                                   | Types          |
| -------------------------------- | ------------------------------------------------------------------ | -------------- |
| **Logo**                         | At the top of the pages, in the place of your name                 | SVG, PNG, JPEG |
| **Logo on dark pages**           | The same place, for whoever reads light text on a dark page        | SVG, PNG, JPEG |
| **Logo in emails and documents** | At the top of mails, invoices and quotes                           | PNG, JPEG      |
| **Icon**                         | In the tab of the browser, and on the phone of who keeps the pages | SVG, PNG       |
| **Typeface**                     | All pages                                                          | WOFF2          |

None of them is necessary. Without a logo your name stands there, and the icon is its first letter in your colour. A file has at
most one megabyte. The logo is shown up to 40 pixels high, so a PNG should have at least 80.

wsctl looks into each file and does not trust its name. An SVG may only have shapes and text: with a script, or with
something that it fetches from elsewhere, it is turned down.

A file that you choose waits in the draft like any other change, and the preview shows it at once. **Undo** brings back the one
that visitors see. The files of earlier versions are kept, so whoever goes back to a version has its logo again. A file
that no version and no draft has is removed after a day.

The files are in the [directory for attachments](configuration.md), and belong into your backup like the others there.

## A style sheet of your own

If that is not enough, your **Custom style sheet** takes CSS. It is served by your installation as a file of its own, and comes after
everything else, so it has the last word without `!important`. The colours and fonts are custom properties such as
`--main`, which you can read and set. The names of the classes are no promise: an update may
change them, so look at your pages after one.

It is only for the pages for customers. The pages for staff never get it, not even the one for signing in. If something goes
wrong, the way back is always open. Pictures and fonts from other addresses do not load.

## The look as a file

**Export** under **As a file** saves the whole look as one file: the rules under **Branding**, **Pages and menus** and **Page texts**, with the logos, the icon and the
typeface. It has them as your draft has them, so what you save is what the preview shows. Nothing else is in it, neither the name of your company nor anything
of your customers.

**Import** puts such a file into the draft of an installation, where you see it before you publish it. That is how a look that you have tried on a second
installation gets to the first one, how you keep one to go back to, and how a designer sends you theirs. Whatever a file does not name stays as it is. A file is
taken in whole or not at all: each logo in it is looked into like one that you choose by hand, and what is wrong is named with its place. A theme does not come along, as
it is a plugin: install it first.

## What the pages have on them

**Settings → Pages and menus** lists what your pages are made of, beside a picture of them. Choose a part in the list or
press on it in the picture: there it gets a frame, and what you can write for it stands below. The switch takes a part off the pages,
and it keeps what you wrote. All of this waits in the draft until you publish it. **Home, signed in** shows what customers find in
place of the start page.

These stand around every page:

- **Announcement**: a text above every page, such as an offer. With a **Last day** it is gone by itself on the day after.
- **Menu**: the pages that everyone may see, and links to addresses of your own, such as a blog, in your order. **Find
  domain** is only there once you sell a [domain extension](first-steps.md#8-domains). [Pages of your own](content.md#pages-of-your-own) come after these.
- **Footer links**: your **Terms of service** and your **Privacy policy**, and more links, such as a legal notice. The first two
  are there as soon as you enter them, also with the switch off, as whoever orders agrees to them. Each is an address, one for
  each language if you like. That can be a page of another website, such as `https://example.com/terms`, or one here by its path.
  If you have no other website, write them as [pages of your own](content.md#terms-of-service) instead: then wsctl keeps every version,
  and which one a customer has agreed to. Such a page takes the place of the address here.
- **Social accounts**: each is a link with the name of its network. wsctl has no logos of them, as LinkedIn, Meta and others
  let nobody change how theirs look.
- **Footer text** of every page. Like the announcement it is prose: an address in it becomes a link, and markup stays
  what it is, letters.

The start page is what visitors see first who are not signed in. Drag its parts into the order that you want: your headline and text,
panels of your own, the search for a domain with what your extensions cost in a year, a list of all products with their
prices, the state of your network, the latest news, and where to get help. A panel has a title, a text, and a link if it
should lead somewhere. The list says how much there is in each part, and one without anything is not on the page.

Each text can be written in several languages. A visitor reads theirs, or else the language of your company.

The list of products has a column for what a month costs and one for a year. What is not sold for either stands in the first one with
the time that it is for. Beside each product are the first three lines of its [comparison table](#plans-side-by-side), or its
description where there is none.

Customers who are signed in see [an overview of what they have](billing.md#the-first-page-of-customers) there instead.

## The store

**Store** in the menu leads to the list of everything that is on sale, with a tab for each product group. Above it, visitors
choose where they are, in which currency they read prices, and whether these are **With taxes** or **Without taxes**. As long as
they have not chosen, the country is that of your company, the currency is the one of the country if you have it, and the prices
are as you have entered them. A country that they give at the checkout holds in the store as well. Their browser remembers the
choice for a year. Below the list stands [which taxes](billing.md#taxes) come to the prices or are in them, or that there are none.
Customers who are signed in see the currency and the taxes of their account.

Below the products are the add-ons and options that cost something, with the products that they go with.

## Plans side by side

The tab of a group shows its products beside each other, with a switch between the billing cycles that they are sold for. What they
are compared by is up to you:

1. Choose **Edit product group** beside the group in **Products → Products**. Its **Comparison table** has a column for each
   product, also for those that are drafts or hidden, and a row for each feature.
2. **Add feature** makes a row, such as **Storage** or **Daily backups**. Switch it on for the products that have it, and
   enter an **Amount** where there is more to say than that, such as **10 GB**. Without an amount, a tick stands there. What is not
   switched on is shown as not included.
3. The tabs above the table choose the language that you write in. Where a language has no text, customers read that of the
   language of your company, which stands in the empty field.

What the panel decides, you need not enter. Where the products are set up with packages, the table offers a row for each
limit that packages have: disk space, traffic, websites, mailboxes and databases. wsctl reads such a row from the panel, marks it with
**Package**, and says it in the language of each customer. It asks again every night, so that the store promises what the panel gives.
If a group of servers has different packages of one name, the store says the least of them. Until the panel has told, and for a
product without a package, you enter the amount yourself. A group that [**Import packages**](integrations.md#panels) makes has these
rows from the start.

Every product has the same lines in the same place. Those in which the products differ come first, then those that all of them
have alike, and a feature that none of them has is not shown. A product that moves to another group starts anew there, as that
one compares by something else. If you remove a feature from the group, it goes from all its products. The page **Content** of a
product shows what the table says of it.

The order is that of **Products → Products**; from small to large is the easiest to read.

### What stands out

The page **Content** of a product has what sets it apart at first sight:

- **Line below the name** says in a few words for whom it is. It stands in the comparison, in the lists of products, at the
  top of its own page, and where it is [recommended](billing.md#recommended-products) without a reason.
- **Label** is a word or two beside the name, such as **Most popular**. Give it to one product of a group; where each has one, none
  stands out.
- **Picture** stands above the name. Choose one that is under **Support → Files → Pictures**, or upload it right there. Nobody
  who cannot see it is told of it, as it stands beside the name.

If it has become cheaper, its page **Prices** lets the store [show what it cost before](billing.md#a-price-that-is-lower-than-before).

Each can be left empty. The preview shows all of them as you type, and customers see them once the change is published.

The page of a product begins with what it has. Below that customers choose, part by part: the domain, what the product offers,
how often they pay, and the add-ons. A new domain is looked for right there, and one is taken from the results. Domains that
somebody has already can be transferred in the same step, or stay where they are.

Beside the form stands the order as it is configured: what is due now, and what comes when after that. **12-month total** opens what
all of it costs in the first year, item by item, beside the same in another cycle, and on which days it is paid. Renewals are told
with the taxes of today. **Checkout** goes on at once, and **Add to cart** is for whoever wants more than that. The cart opens in
front of every page, with one line for each thing that is paid for. The pencil beside a product leads back to its configuration,
filled in as it was, and **Update cart** puts it in the same place again. What is taken out can be put back for some seconds.

### The cart and the checkout

The browser keeps the cart, also for whoever only looks around. Whoever is signed in and may order has it in their account as well, so what they chose
on a phone is there on their laptop, and what they have ordered is gone from both. If they have filled a cart before they signed
in, that one counts. You can [remind them](mail.md#follow-ups) of a cart that they left.

The checkout is one page: who the order is from, for whom domains are registered, the promotion code and how it is paid, with
the order and its sum beside. Where the form of a [payment provider](integrations.md#stripe) can stand there, a card is typed
in at once. Whoever has an account signs in on the same page. What cannot be ordered any more says so there.
For a domain that somebody else has taken in the meantime, other names are offered in its place, and nothing is charged before
all of it can be ordered. A promotion code that is not valid keeps nobody from ordering without it.

## Say it in your words

Every text on the pages for customers and on invoices can be yours, from the label of a button to the note below a
field. The short way is **Edit text** in **Settings → Pages and menus**: click the text in the preview, which shows the start
page before and after signing in, the products, the cart, an invoice and the forms of the entrance, in each language, and write
yours beside it. All others are under **Settings → Page texts**: search for the text under **All**, and write your own. The
language keeps the text of wsctl wherever you have none. Clear
the field to go back. What you write waits in the [draft](operating.md#changing-the-settings) with everything else on these pages, and customers
read it once you publish it. An earlier version brings the texts of its time back.

Some texts have places like `{{1}}`, where wsctl puts a name, a number or an amount. Yours needs the same ones, in any
order, and wsctl turns it down otherwise. In Chinese and Japanese, write a space on both sides of a place: it stays beside Latin letters
and digits, and wsctl leaves it out beside a name in Chinese or Japanese letters. A text that depends on a number is there once for each form that the language
has, such as "1 year" and "2 years".

The page has two languages beside each other: the default one of your company and another. Whoever changes a text writes it in
all languages at once, and an empty field keeps the default text. Besides **Custom** there are views for texts that lack your words in one
of the two languages, for those whose default text has changed since you wrote yours, as an update of wsctl can do, and
for those whose places no longer match.

What forms say about a field that is filled in wrongly cannot be changed. The texts of mails have pages of their own, which
[Mail](mail.md#change-a-text) describes.

## Close the pages for a while

**Settings → Maintenance** closes the pages for customers from a **Start** to an **End**. Without a start they close as soon
as you save, and without an end they stay closed until you press **Open the pages**. What you save there holds at once and
does not wait in the draft. **Close now** closes them until you open them, with the text that stands in the form.

As many hours before the start as **Announcement** says, all pages for customers say when they will be closed, with your
text. With 0 they do not. In the meantime visitors read the start, the end, your text in their language and your
email address, or are sent to the address in **Forward to**. Programs and search engines are told that it is for a while
(status 503) and when to come back, so nothing gets lost there.

A new installation begins like that, and says that it is not open yet instead, until you press **Open the store** on the page of
the [first steps](first-steps.md) or **Open the pages** here.

Staff who are signed in see all pages as before, with a note that others do not. So you can try out what you have changed. The
API, jobs, mails, payments and the health check go on. **Past closings** has the last 20, with how long each took.

## Search engines

Products, their groups and articles have **In search results**: a title and a description for search engines, in each language.
Without them, the name and the beginning of the text stand there.

The rest comes by itself. wsctl makes a map of all pages that everyone can read at `/sitemap.xml`, and `/robots.txt`
names it. Each page says which address is its own, where it is in the other languages, and what is on it: products with
their prices, articles, news, and your company with its accounts elsewhere. If wsctl runs below a path, such as
`https://example.com/billing`, name the map in the `robots.txt` of your website, since search engines look for that only
at the top.

Who wants none of this switches it off under **Settings → Search, statistics, scripts**. The pages tell search engines
then not to list them.

## Statistics and a chat

Also under **Settings → Search, statistics, scripts**:

**Statistics** counts visits with Google Analytics, Matomo or Plausible. Give the measurement ID, the address of Matomo
and the ID of the site there, or the address of Plausible and the domain by which it knows the site; wsctl writes the
script. With **Report paid orders**, the next page that a customer opens after paying tells the service once: the
number of the order, the amount and what was bought, and nothing about who bought it. Google Analytics gets a purchase,
Matomo an e-commerce order, and Plausible the goal "Purchase" with revenue, which you set up there with that name.

**Third-party scripts**, such as that of a chat, are up to ten, each with a switch of its own. They run in the order of the list,
as one may need another. A script takes the code that the maker gives you, without `<script>` around it,
and the hosts that it loads from and talks to, one per line. The pages let it use exactly these hosts and nothing else.
If it writes styles into the page, as many chats do, say so: the pages otherwise do not allow that. With **Pass on name and email address**, a chat can greet customers by name: its code finds the name in
`document.currentScript.dataset.wsctlName` and the email address of the account in
`document.currentScript.dataset.wsctlEmail`. It learns nothing while staff act for a customer.

What runs **Only with consent** is asked about in a window that names each service, where it sends to, and what it learns:
the pages visited, paid orders, or the name and email address. The settings show that window beside the form. An answer
counts for exactly that. If a service learns more later, or talks to another host, visitors are asked again.

All of it runs on the pages for customers, and never on those of staff. A script can do on a page what the browser may do there, so
they do not run either in a browser in which somebody is signed in as staff, nor on pages whose address lets somebody in, such
as the one to choose a new password. To see them at work, open the pages in a private window. With **Ask visitors first**, they run only once a visitor has
agreed, in a sheet at the bottom of the page that names them and links to your privacy policy. **Privacy choices** in the foot of
every page asks again; whoever takes back their consent gets the page again without them. The browser keeps the answer, and asks
again when what runs is something else.

## Prices on your own website

Your own website can show the prices of the store, search for domains and lead to the sign-in. Under **Settings → Website
widgets**, choose a widget: the price, the name or the description of a product, a table of the prices of domains, a form to
search for domains, or the links to sign in and to create an account. Beside it stand a **Preview** with the prices of
today and the code to copy into your pages: the script, which belongs once into each page, and the widget itself.

The script asks the store from the browser, so only the addresses that you name there under **Company websites** get its
answers, once that is published. The list says whether their pages have asked yet, how often in the last 30 days, and when
the last time was. The script writes text only, never markup, in the language of the page as far as wsctl
has it, and the currency is the one of your country, or your default one if you do not have that, unless `data-wsctl-currency`
names another. The price is that of the shortest
period, unless `data-wsctl-cycle` names another, such as `annually`. The block of a product can show its name or its
description as well, with `data-wsctl-name` or `data-wsctl-description` in place of `data-wsctl-price`. The form and the
links are plain HTML and need no script.

If customers are to order and pay on your website as well, tick that beside its address, and write [a store of your
own](own-store.md).

## Links into the store

A link on your website, in a mail or in an advertisement can lead to a product with everything chosen. Open the product in
the store, choose what the link is to offer, and press **Copy link** below the order. The link has the billing cycle, the
options, the add-ons, the quantity and the domain that you see there, and the promotion code that is in your cart. The names of
servers and the key to them are not in it.

Such a link can also be written by hand. After the address of the product, `?` begins what it chooses, and `&` stands between
two of these:

| In the link              | What it does                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `cycle=annually`         | Chooses the billing cycle: `monthly`, `quarterly`, `semiannually`, `annually`, `biennially` or `triennially` |
| `quantity=3`             | Asks for so many                                                                                             |
| `choice=` with an ID     | Chooses a value of an option, once for each option. `:4` behind the ID asks for so many of it                |
| `addon=` with an ID      | Adds an add-on, once for each. `:2` behind the ID asks for so many of it                                     |
| `domain=transfer`        | Chooses how the customer comes by the domain: `register`, `transfer`, `own` or `temporary`                   |
| `name=example.com`       | Fills in the domain, or the name of the server                                                               |
| `extra=idProtection`     | Adds what a domain can have besides: `idProtection`, `records` or `forwards`                                 |
| `promotion=SPRING`       | Puts the [promotion code](billing.md#promotions) into the cart                                               |
| `to=checkout`            | Leads straight to the checkout, with the product in the cart                                                 |
| `language=`, `currency=` | Show the store in [a language and with prices in a currency](languages.md#formats-time-zones-and-currencies) |

So `https://my.example.com/store/hosting/starter?cycle=annually&promotion=SPRING` offers a plan by the year with a code. The IDs
stand in the links that you copy. A promotion code also works in links to the store, to a section of it, to `/domain-search`
and to `/checkout`.

A [bundle](billing.md#bundles) has an address of its own, such as `https://my.example.com/bundles/first-website`. What its
customers choose is not in the link.

With `to=checkout`, customers see the form of the product only if something is left to be filled in, such as a domain, or if
it cannot be ordered so. Whoever follows the link twice has the product in the cart once.

A [tracking link](billing.md#tracking-links) in front of such a link counts who follows it, and what they order.

A link keeps working when your offer changes. What it asks for and you no longer have is left out, and the page says in which part
of the form.

## Mails

Mails have your logo and your colour too, in light and in dark mail programs. Most programs show a picture only after the
reader has agreed, and the name of your company until then. The logo comes from the address of your installation, which has to be
reached from outside for that. How to change what mails say is in [Mail](mail.md#change-a-text).

## Invoices and quotes as PDF

Documents are black on white, whatever colour your pages have. The address of the customer stands where the window of an
envelope is, and two short lines at the edge say where to fold the sheet. Beside it are the facts, such as the days, the
period of supply, the tax number of the customer and the [custom fields](fields.md) that invoices print. The foot of
every page has your name, address, tax number, number in the trade register, email address and phone number.

**Settings → Documents** has what is printed on every invoice and quote besides its figures:

- **Paper**: A4, Letter, or the one that is usual where the reader is. It is Letter for customers in North America and in some
  countries of Central and South America, and A4 for all others.
- **Width of the logo** in millimetres. The logo is the one for mails and documents, or that of the pages if it is no SVG.
  It is made narrower if it would be higher than 25 mm. Without a logo your name stands there.
- **Header text**, on the first page beside the logo. Without one your website and your email address stand there. As long
  as **Company website** in **Settings → Company details** is empty, it is the address of your installation.
- **Footer text** of every page, below your tax number. Many countries want the court of registration or the
  directors on the letters of a company. That belongs there.
- **Bank account on documents**: as long as something is to be paid, an invoice says beside its total where to send the money
  and what to write on the transfer, with a QR code for the apps of banks if it is in euros. Corrections and statements say it at
  their foot. The account is the one of [bank transfers](integrations.md#bank-transfer). Whoever has chosen another way to pay,
  or is charged automatically, does not read it, unless you have entered a **Bank account** in **Settings → Company details**: that one is
  always named.
- **File name**, for example `{{company}}-{{number}}`. What cannot be in the name of a file becomes a hyphen.
- **PDF attached to emails**, or only a link to the page.

Each text can be written in several languages, and the document takes the one it is written in. Whatever you change here
shows on all documents, also on those of the past, since wsctl keeps what an invoice says and draws it when somebody asks
for the file.

The **Preview** beside the form draws the first page of an invoice, a quote or a credit note as it would be printed with
what the form says, before anything is saved. It takes the newest one, and the list above it has the last 20. As long as
there is none, or for staff who may not see billing, the document is made up.

Who files invoices or passes them on takes [many as one file](billing.md#invoices-as-a-file).
