---
title: A store of your own
description: How your own website sells by itself, with its own pages, through the API of wsctl.
order: 7.6
---

wsctl has a store, and [widgets](customizing.md#prices-on-your-own-website) that show prices on your website. If you want the
whole way there, from the first look to the payment, write the pages yourself. They ask wsctl from the browser, so there is no
server to run for it, and wsctl goes on to do the prices, the taxes, the order, the invoice and all that comes after.

## Let your website sell

Under **Settings → Website widgets**, choose **Change** beside **Company websites**, add the address of your website and tick
**Customers sign in, order and pay on this website**. That counts for all pages of the same host once it is published. The
address has to begin with `https://`. Only `http://localhost` goes without, so that you can try it on your computer.

Whoever writes on that website can do for a customer who is there what its pages can do. So let it sell only if nobody else
puts scripts on its pages, and take the tick away when it sells no more: everybody is signed out there at once.

## Call wsctl

All calls are below `/api` of your wsctl, without a key, and are the same that the pages of wsctl make.
[The reference](https://nmnmcc.github.io/wsctl/docs/api/reference/) says with each of them whether a website that sells may call it. Those
are the store, the cart, signing in, orders and payments. All else, such as tickets, passwords and changing how somebody signs in,
stays on the pages of wsctl and answers 403 with `{"_tag": "Forbidden", "why": "other_site"}`.

Browsers keep no cookies of wsctl on your pages. What belongs to a visitor comes in three headers of the answers instead. Keep them,
and send them with every call. An empty one is to be forgotten:

| Header          | What it is                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `wsctl-session` | Who is signed in. It is good on this website only, and the customer sees it in the list of [their sessions](security.md#how-long-and-where) |
| `wsctl-sign-in` | A sign-in that waits for a code. It is good for 15 minutes                                                                                  |
| `wsctl-known`   | Who has signed in with this browser before, so that nobody gets a mail about a new device                                                   |

Some calls ask strangers for [some work](api.md#a-puzzle) first. The first part of the store does both, `wsctl.js`:

```js
const address = "https://my.example.com";
const kept = ["wsctl-session", "wsctl-sign-in", "wsctl-known"];

const startsWithZeros = (digest, bits) => new DataView(digest).getUint32(0) >>> (32 - bits) === 0;

/** Finds the number that wsctl asks strangers for, a few hundred at a time. */
const solve = async ({ challenge, bits }) => {
  const text = new TextEncoder();
  for (let first = 0; ; first += 256) {
    const tried = Array.from({ length: 256 }, (_, index) => `${challenge}.${first + index}`);
    const digests = await Promise.all(tried.map((one) => crypto.subtle.digest("SHA-256", text.encode(one))));
    const found = digests.findIndex((digest) => startsWithZeros(digest, bits));
    if (found !== -1) return tried[found];
  }
};

/** Calls wsctl for whoever is there. Throws what is wrong, with a `message` in the language of the page. */
export const wsctl = async (method, path, body, proof = {}) => {
  const headers = { ...proof, "accept-language": document.documentElement.lang };
  if (body !== undefined) headers["content-type"] = "application/json";
  for (const name of kept) if (localStorage[name]) headers[name] = localStorage[name];
  const answer = await fetch(`${address}/api${path}`, { method, headers, body: JSON.stringify(body) });
  for (const name of kept) if (answer.headers.has(name)) localStorage[name] = answer.headers.get(name);
  const text = await answer.text();
  const said = text === "" ? null : JSON.parse(text);
  if (answer.ok) return said;
  if (answer.status === 428 && said.puzzle._tag === "Work") {
    return wsctl(method, path, body, { "wsctl-captcha": await solve(said.puzzle) });
  }
  throw said;
};
```

## Show what there is to buy

| Call                         | What it answers                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `GET /store/rules`           | Currencies and languages, your terms, and what an account takes: required fields, custom fields, consent |
| `GET /store/`                | The sections with their products, bundles and prices                                                     |
| `GET /store/products/{slug}` | A product with its options and add-ons                                                                   |
| `GET /store/domains`         | Whether a name is free, and what it costs                                                                |
| `POST /store/quotes`         | What a cart costs, with taxes, promotion and what comes later, and why something cannot be ordered       |

Amounts are whole numbers in the smallest unit of the currency, whose `decimals` say how many digits come after the point.

Before an order there is no cart in wsctl: your page keeps it, in the form in which `POST /store/quotes` takes it, and asks for a new
quote whenever it changes. For whoever is signed in, `PUT /cart` keeps it on all their devices.

## Take the order

`POST /registration/order` makes the account of somebody new, signs them in and places their order, all at once or nothing of it.
They need no password: wsctl mails them a code whenever they sign in. Whoever is signed in orders with `POST /orders`. Send the `total` of
the quote along, so that nobody orders at a price that they have not seen.

If you have [terms of service](content.md#terms-of-service), whoever orders agrees to them. `terms` in the answer of `GET /store/rules` has
their `url` for a link beside a box to tick, and their `version` and `language`. Send these two as `acceptedTerms` with the order.
Without them it is refused with the rule `terms_not_accepted`, and with `terms_changed` if you have published others since.

If somebody has an account already, the order is refused with the rule `users_email_taken`. Then mail them a code with
`POST /sessions/customer/code`, and order once they have entered it.

## Take the payment

The order answers with its invoice, and `GET /invoices/{id}` says in which ways it can be paid. `POST /payables/{id}/checkouts` begins
one of them, and its `_tag` says how it goes on:

| `_tag`      | What your page does                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------------------- |
| `Embedded`  | Shows the form of the provider with what `element` has, such as the Payment Element of Stripe. Nobody leaves the page |
| `Transfer`  | Shows what `GET /payables/{id}/transfers/{gateway}` answers: where the money goes, and what to write on it            |
| `Scan`      | Shows `code` as a QR code, and asks `GET /payables/{id}/scans/{gateway}` every few seconds whether it is paid         |
| `Redirect`  | Sends the browser to `url`, a page of the provider                                                                    |
| `Elsewhere` | Shows `text`, which says from where the customer can pay in this way                                                  |

`returnTo` names the page of your website to which they come back from the provider. It has to be on the website that asks. If they
have not paid, its address gets `payment=failed`, or `payment=pending` as long as the provider does not know yet.

## A whole store in one page

This page sells the products of the store for a domain that somebody has already, with the usual options. Put it beside `wsctl.js`, replace
`https://my.example.com` with the address of your wsctl, and go on from there. `index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <title>Hosting</title>
    <script type="module" src="store.js"></script>
  </head>
  <body>
    <main>
      <h1>Hosting</h1>
      <ul id="plans"></ul>
      <form id="order" hidden>
        <h2></h2>
        <p id="costs"></p>
        <p id="naming" hidden>
          <label>Your domain <input name="domain" /></label>
        </p>
        <p>
          <label>Name <input name="name" autocomplete="name" required /></label>
        </p>
        <p>
          <label>Email address <input name="email" type="email" autocomplete="email" required /></label>
        </p>
        <p>
          <label
            >Country
            <select name="country" autocomplete="country" required></select
          ></label>
        </p>
        <p id="terms" hidden>
          <label
            ><input name="agreed" type="checkbox" /> I have read and accept the
            <a target="_blank">terms of service</a></label
          >
        </p>
        <button>Order and pay</button>
      </form>
      <form id="code" hidden>
        <p>You have an account already. We have mailed you a code.</p>
        <p>
          <label>Code <input name="code" inputmode="numeric" autocomplete="one-time-code" required /></label>
        </p>
        <button>Sign in and order</button>
      </form>
      <dl id="transfer" hidden></dl>
      <p id="said" role="status"></p>
    </main>
  </body>
</html>
```

And `store.js`:

```js
import { wsctl } from "./wsctl.js";

const { lang: language } = document.documentElement;
const part = (id) => document.getElementById(id);
const order = part("order");
const code = part("code");

/** The product that is being ordered, and what it costs with taxes. */
let cart;
let quote;

const money = (amount, { code: currency, decimals }) =>
  new Intl.NumberFormat(language, { style: "currency", currency }).format(amount / 10 ** decimals);

/** Does something for whoever has pressed a button, and says what is wrong if anything is. */
const trying = (work) => async (event) => {
  event.preventDefault();
  part("said").textContent = "";
  try {
    await work();
  } catch (problem) {
    part("said").textContent = problem.message ?? "Please try again later.";
  }
};

const price = async () => {
  const stranger = { country: order.elements.country.value, area: "", taxId: "" };
  quote = await wsctl("POST", `/store/quotes?language=${language}`, { ...cart, stranger });
  part("costs").textContent = money(quote.total, quote.currency);
};

const choose =
  (product, { cycle }) =>
  async () => {
    cart = { products: [{ productId: product.id, cycle }] };
    const { naming } = await wsctl("GET", `/store/products/${product.slug}?language=${language}`);
    part("naming").hidden = naming === null;
    order.elements.domain.required = naming !== null;
    order.querySelector("h2").textContent = product.name.text;
    order.hidden = false;
    await price();
  };

const pay = async ({ invoice }) => {
  const { ways } = await wsctl("GET", `/invoices/${invoice.id}`);
  const [{ gateway }] = ways.gateways;
  const returnTo = new URL("thanks.html", location.href).href;
  const begun = await wsctl("POST", `/payables/${invoice.id}/checkouts`, { gateway, returnTo });
  if (begun._tag === "Redirect") location.assign(begun.url);
  if (begun._tag === "Transfer") {
    const { amount, payee, reference } = await wsctl("GET", `/payables/${invoice.id}/transfers/${gateway}`);
    const lines = { Recipient: payee.holder, Account: payee.number, Reference: reference };
    for (const [name, text] of Object.entries({ Amount: money(amount.amount, amount.currency), ...lines })) {
      const [term, value] = [document.createElement("dt"), document.createElement("dd")];
      [term.textContent, value.textContent] = [name, text];
      part("transfer").append(term, value);
    }
    part("transfer").hidden = false;
  }
  order.hidden = code.hidden = true;
};

/** What is ordered, for the domain that they have already. */
const placement = () => {
  const domain = order.elements.domain.value || null;
  const products = cart.products.map((product) => ({ ...product, domain }));
  // Which terms they have read.
  const accepted = terms && { acceptedTerms: { version: terms.version, language: terms.language } };
  return {
    cart: { products },
    registrant: null,
    gateway: null,
    notes: "",
    referrer: null,
    total: quote.total,
    ...accepted,
  };
};

order.elements.country.addEventListener("change", trying(price));

order.addEventListener(
  "submit",
  trying(async () => {
    const { country, email, name } = Object.fromEntries(new FormData(order));
    if (localStorage["wsctl-session"]) return pay(await wsctl("POST", "/orders", placement()));
    const account = {
      name,
      email,
      language,
      address: { country, area: "" },
      currency: quote.currency.code,
      ...{ reading: "", company: "", phone: null, taxId: "", timeZone: null, marketing: "none" },
    };
    try {
      await pay(await wsctl("POST", "/registration/order", { account, order: placement() }));
    } catch (problem) {
      if (problem.rule !== "users_email_taken") throw problem;
      await wsctl("POST", "/sessions/customer/code", { email, purpose: "sign_in" });
      code.hidden = false;
    }
  }),
);

code.addEventListener(
  "submit",
  trying(async () => {
    await wsctl("PUT", "/sessions/customer/code", { code: code.elements.code.value });
    await pay(await wsctl("POST", "/orders", placement()));
  }),
);

const { terms } = await wsctl("GET", `/store/rules?language=${language}`);
part("terms").hidden = terms === null;
order.elements.agreed.required = terms !== null;
if (terms !== null) part("terms").querySelector("a").href = terms.url;

const { countries } = await wsctl("GET", "/places");
const names = new Intl.DisplayNames(language, { type: "region" });
const { currency, groups } = await wsctl("GET", `/store/?language=${language}`);
for (const country of countries) order.elements.country.append(new Option(names.of(country), country));
for (const product of groups.flatMap(({ products }) => products)) {
  const [offer] = product.offers;
  const button = document.createElement("button");
  button.textContent = `${product.name.text}, ${money(offer.price, currency)}`;
  button.addEventListener("click", trying(choose(product, offer)));
  const entry = document.createElement("li");
  entry.append(button);
  part("plans").append(entry);
}
```

Whoever has set up a second step is asked for it after the code: `PUT /sessions/customer/code` answers `SecondStep` then instead of
`Entered`, and `POST /sessions/customer/second-step` takes it. `services` in that answer names the [services of
plugins](security.md#two-steps) at which they can show it. The code of one with the `shape` `code` goes the same way, as `atService`.

## What it does not do

- A website that sells never sees a password. Whoever has forgotten something, or wants a passkey, does that on the pages of wsctl, and
  so does everybody who looks after what they have bought. Lead them there with a link to `/login`.
- A second step on the pages of a service, which has the `shape` `visit`, leads back to wsctl only. Ask for a recovery code
  instead, or lead them to `/login`.
- A puzzle with the `_tag` `Widget` comes from the service that you have chosen under **Settings → Bot protection**. Show its
  widget on your page then, and add your website where you have the site key from, as such a service works on the websites that it
  knows. hCaptcha also wants its [sentence](security.md#people-and-programs) to be there, which wsctl writes only on its own pages.
