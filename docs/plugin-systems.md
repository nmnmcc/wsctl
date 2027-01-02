---
title: Plugins for other systems
description: What a plugin has to do that speaks to another system: a CRM, a panel, a registrar, a payment provider, a tax service, an access point, a mail service, a place for files, a program for accounting, and others.
order: 13.4
---

Each kind of system has a function that makes its module, such as `Gateway.make`. This guide says what wsctl asks of each, and what it does by itself. [Writing a plugin](writing-plugins.md)
has what all have in common, such as [settings](writing-plugins.md#settings), [failures](writing-plugins.md#what-a-plugin-may-use) and [tests](writing-plugins.md#testing). `wsctl plugins new` [begins](writing-plugins.md#beginning-a-plugin) a connector, a
payment provider, a panel, a registrar and a tax authority with something that runs.

Read the terms of the other system for programs that use its API before you write anything, and say in the guide of your plugin whether it was tried with the real one.

## A connector

A connector tells a system of your own, such as a CRM or the books of an accountant, of what happens in wsctl.
`Connector.make` takes its settings, `open`, which gives what its listeners need to speak to that system, and
[what it listens for](writing-plugins.md#hearing-of-what-happens). The whole plugin fits into `src/index.ts`:

```ts
import { Connector, Failure, Http, Plugin, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

export const crm = Connector.make({
  settings: Schema.Struct({ address: Setting.Address, key: Setting.Secret }),
  open: ({ address, key }) =>
    Effect.map(Http.Http, ({ verifying }) => {
      const ask = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
        const answer = yield* Http.exchange(verifying, HttpClientRequest.bearerToken(request, key));
        if (!Http.isSuccess(answer)) yield* Failure.unreachable(`The CRM answers with the status ${answer.status}.`);
      });
      return {
        trial: ask(HttpClientRequest.get(`${address}/self`)),
        paid: (invoice: string) => ask(HttpClientRequest.post(`${address}/paid/${invoice}`)),
      };
    }),
  listens: {
    InvoicePaid: ({ activity }, { paid }) => paid(activity.invoiceId),
  },
});

export default Plugin.make({
  name: "crm-sync",
  texts: Plugin.texts({
    en: {
      about: "Paid invoices for the CRM",
      connectors: {
        crm: {
          label: "CRM",
          about: "Learns of each paid invoice",
          settings: { address: { label: "Address" }, key: { label: "API key" } },
        },
      },
    },
  }),
  provides: { connectors: { crm } },
});
```

Staff set it up with **Settings → All connections → New connection**. `trial` runs before the settings are saved
and when they press **Test**, and is `null` if there is nothing to ask. The list says when it has worked the last time, and how often it failed on each day. It hears of nothing
before it is switched on. What `open` gives is kept until the settings change, so a token that serves for hours can be kept there.

## A panel

`Panel.make` says what can be known of a panel before it is asked anything: the `settings` that a product has for it, with
which `access` it lets wsctl in (the name and secret of a `user`, a `key`, or either), on which `port` it answers unless
staff name another, how long the name of an account may be, which of the settings names the `plan`, which `languages` an
account can have there, and what `options` of a product may set besides. Staff who accept an order choose among these
languages, and `create` finds the choice in `account.owner.language`. Nobody has to choose, and then it is the language of
the customer, which can also be one that the panel does not have. If a customer is one user at the panel, who gets into all that is theirs, it says
`oneUser: true`. Then `create` says with `isUserKnown` whether that user may have been there before and keeps their password, and
wsctl gives a service there to another customer only if the driver has `handOver`. `Panel.personFor` finds that user for both: the one that
wsctl has noted as the customer's, whom the driver finds by the names in `account.users`, or else whoever has the address of the customer, if that is
known to be theirs and the user is not noted as somebody else's. Only then it makes one. The driver says by what `name` the panel knows a user for good, which is what wsctl notes. If it makes machines that take an SSH key, `takesKey` says
with which settings: only then customers are asked for one, and `create` finds it in `account.sshKey`. `systems` names the
settings that say which operating system a machine gets: customers who [make one anew](integrations.md#a-machine-made-anew)
choose among the values that an option has for it, and `act.reinstall` finds the choice in `account.options`. `deeds` names what
only this panel can do with an account, such as `rescue`, and `kept` which of the values that `create` gives back staff see and can
correct at the service. What the buttons and these values are called stands in the [texts](writing-plugins.md#texts) of the panel, under the same names.
Machines have an address of
their own. If other accounts get one too, `hasOwnAddress` says with which settings, and nobody is told the address of the server
before they order. The `driver` does the rest:

| Function                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test`                          | says whether the server is there and lets wsctl in                                                                                                                                                                                                                                                                                                                                                             |
| `accounts`                      | lists the accounts of a server, if the panel can: staff then compare them with the services, and take over those that nobody has. A panel that touches nothing without the mark of its service says in `mark` whose each is                                                                                                                                                                                    |
| `nameservers`                   | tells the name servers that domains of its accounts are led to, if the panel can: they stand in the form for a new server                                                                                                                                                                                                                                                                                      |
| `packages`                      | lists the packages or plans that the operator has set up there, with their limits, if the panel can: staff then make products of them. What it does not tell of a limit is left out, and `null` says that there is none                                                                                                                                                                                        |
| `signIn`                        | signs staff in to the panel itself, if it can                                                                                                                                                                                                                                                                                                                                                                  |
| `open`                          | gives, for a server and the settings of a product, what the rest of this table does with an account                                                                                                                                                                                                                                                                                                            |
| `create`, `earlier`             | makes an account, or finds the one that an attempt made whose answer got lost                                                                                                                                                                                                                                                                                                                                  |
| `suspend`, `unsuspend`          | stops it, and lets it run again                                                                                                                                                                                                                                                                                                                                                                                |
| `terminate`                     | deletes it. One that is gone already is deleted                                                                                                                                                                                                                                                                                                                                                                |
| `change`                        | gives it what the product and the options say now                                                                                                                                                                                                                                                                                                                                                              |
| `setPassword` or `newPassword`  | gives it a password, or has the panel choose one                                                                                                                                                                                                                                                                                                                                                               |
| `handOver`                      | has an account go to the user of another customer, where a customer is one user, if the panel can. The account names the new owner, and its data still say where it is. Nobody whom the old customer has let in there stays, and nothing else of theirs goes along. It answers as `create` does, also if the account is there already                                                                          |
| `adopt`                         | gives an account that wsctl did not make the mark of its service, where `accounts` tells `mark`. wsctl asks for it before anything else, once staff have taken the account over or linked it. One that is gone needs none                                                                                                                                                                                      |
| `usage`                         | tells how much it uses of its disk space, traffic, websites, mailboxes and databases, and how much it may, as far as the panel can. What it does not tell is left out. Products [can have a price for each](billing.md#paying-by-use), so traffic is what a counter shows, and never what came since the last call                                                                                             |
| `machine`                       | tells what a machine does at the moment, if the panel can: whether it is on, its addresses, and what it uses of its processors, its memory and its disk. What it does not tell is `null`                                                                                                                                                                                                                       |
| `course`                        | tells what a machine did in the last hour, day, week or month, in as small parts as the panel has. wsctl makes averages of them and keeps none                                                                                                                                                                                                                                                                 |
| `backups`                       | lists the backups of an account, and has one made, if the panel can. That only begins there. `schedule` says when the panel makes some by itself, and how many of them it keeps                                                                                                                                                                                                                                |
| `backups.restoring`             | brings back parts of a backup, if the panel can. It says what always comes along and with what old passwords come back, as the customer is told both before. `restored` says later what has become of it                                                                                                                                                                                                       |
| `backups.download`              | hands out a backup as an archive, piece by piece, if the panel can. A panel that only packs what the account has now does so with `pack`. `Http.opened` reads an answer that is too large for the memory                                                                                                                                                                                                       |
| `space`                         | tells what takes the space of an account: files, databases and mail, each database, and the largest folders. What the panel does not tell is `null`                                                                                                                                                                                                                                                            |
| `keys`                          | lists the public SSH keys that get into an account, adds one and removes one, if the panel can. It answers `null` where nobody gets in by SSH, and gives no `id` to a key that it cannot remove without others                                                                                                                                                                                                 |
| `addressCount`                  | says how many addresses of each version the account is to have of [those that the operator gives out](integrations.md#addresses-from-your-ranges), by its product and its options, and `null` where it leaves them alone. They are in `account.addresses` when `create` and `change` are called, each with its network and gateway. What is not in there any more goes back to the range once `change` is done |
| `nameAddress`                   | has an address of a machine lead back to a name, or without one to that which it had at first, if the panel can. It refuses an address that is not one of the machine                                                                                                                                                                                                                                          |
| `letThrough`                    | lets some connections of a machine through and stops the others outside of it, if the panel can: those that it makes, those to its port 22, and those to its other ports. What answers to a connection that was let through has to get through. `machine` then tells which ones get through                                                                                                                    |
| `relocation`                    | takes an account to another server of the panel, if the panel can. The new server gets it by itself, and `fetched` says later what has become of it. An account is only `Done` if the panel says so of this very one                                                                                                                                                                                           |
| `deeds`                         | does what `deeds` of the panel names, each with `run`. With `choices`, one of several things is chosen before, and `run` hears which. What `run` gives back is a secret that is shown once. What makes no sense for the product is `undefined`. Staff do it on the page of the service, and customers if the operator [allows it](integrations.md#what-only-one-panel-can-do)                                  |
| `backups.snapshots`             | makes a copy of a machine that the operator pays for as long as it is kept, and deletes it, if the provider can. wsctl has one made before a machine is made anew, if its customer wants it. With `most`, which says how many the product gives them, customers make and delete some themselves. `terminate` deletes all of them with the machine                                                              |
| `console`                       | gives an address that begins with `wss://` and a password, with which a browser gets to the screen and the keyboard of a machine once, if the provider itself has such a thing. The host has to be among `consoleHosts`, as the pages connect to no other, unless the panel has `relay`                                                                                                                        |
| `relay`                         | connects to the address that `console` gave, where a server lets in only whoever shows the secret that wsctl has for it. The browser then connects to wsctl, which passes on what comes from both sides. `Http.Sockets` opens such a connection                                                                                                                                                                |
| `redirects`                     | has addresses of the website of an account lead on to others, if the panel can. It lists those that can be told by a path, an address and a status alone, and leaves out all others                                                                                                                                                                                                                            |
| `tools`                         | has what a website is made of: `wordpress`, `databases`, `ftp`, `php` and `schedule`, each of them only if the panel can. What is changed was listed for the same account before, so it need not ask again whose it is. The command of a task comes as a secret, as it can have a password in it: no failure repeats it                                                                                        |
| `zone`                          | puts records of the domain name system beside the domain of an account, if the panel can. `takes` says which ones it keeps just as they are. wsctl hands out those that are missing there before a domain is led to it                                                                                                                                                                                         |
| `certificates`                  | has the website of the domain of an account show a certificate that was bought in place of the one that it has, if the panel can, leaves none of those that were bought before it, and keeps the panel from putting one of its own there. `release` has the panel see to that again, if it does not do so by itself                                                                                            |
| `paidUntil`                     | hears until when the account is paid for, for a licence or anything else that you buy elsewhere for as long: once the account is made, with each payment for its next term, and when that is moved or taken back. The day can be earlier than the last one, and is `null` for what is not paid for by the term                                                                                                 |
| `login`, `mail`, `links`, `act` | what only some panels can: wsctl offers it where the panel has it                                                                                                                                                                                                                                                                                                                                              |

The [reference](writing-plugins.md#reference) says more of each. wsctl calls them again when an answer did not come, so what is done
already is no failure. Creating needs the most care: an account of the same name may be that of an earlier attempt, or somebody else's.
`create` returns what the panel calls the account, and wsctl keeps it and gives it back with every later call. If the account has
an address of its own and the panel knows it by then, `create` returns that as well, so that the customer reads it in the first mail. `Panel.once`,
`Panel.limitsOf` and `Panel.personFor` do what most panels need for that.

An address that the panel gives for a person to follow, such as the one of `login` or of a WordPress, is read with `Http.Link`. It
takes only an address on the web: what a WordPress says of itself is what somebody wrote into its database.

## A registrar

`Registrar.make` takes the settings, the `abilities` that the registrar has beyond what all have, what its registries ask
(`fields`), and `open`. Every registrar can `check`, `register`, `transfer`, `renew` and `find` a domain, and change its
name servers and its lock. If it makes name servers at the registry by itself, give it the ability `hosts` with a list of them: wsctl then
leads no domain to one below the domain of another customer that is not there yet. An ability is a function of the same name besides these: the types ask for just those that
`abilities` names, and wsctl offers customers and staff nothing else.

An operator asks [questions of their own](integrations.md#questions-of-your-own) for an extension, and says what your registrar
calls the answers. A registrar with the ability `parameters` gets them by these names, as `parameters` beside the `fields` of a
registration, a transfer or new contacts, and passes them on as they are. `Registrar.Attributes.answersOf` puts both into one. If they go to the registrar
among parameters of your own, put these after them with `Registrar.Attributes.together`: yours count then, also where a question has
the name of one in other capitals, which many registrars do not tell apart.

What the registry of an extension wants to know besides the contacts is data, not code:

```ts
import { Registrar } from "@nmnmcc/wsctl/plugin";

export const membership = {
  key: Registrar.FieldKey.make("membership"),
  name: { en: "Membership number" },
  description: { en: "Only members of the cooperative can have a domain that ends in .coop." },
  shape: { _tag: "Line", most: 20, pattern: String.raw`\d+` },
  required: "always",
  isChangeable: false,
} as const satisfies Registrar.RegistryField;
```

With `fields: { ".coop": [membership] }`, wsctl asks for it in every form in which such a domain is ordered, checks what
is answered, keeps it with the domain, and gives it to `register` and `transfer`. A field can be a line of text, a choice,
a box to tick or a country, can be required only if another has a certain value, and says whether the registry takes a
change of it later. `Registrar.Fields` has the fields of the registries that wsctl knows, in all of its languages.

With `onNewRegistrant`, a registrar says what follows if a generic domain gets another registrant: whom it asks (`asks`), and
for how many days the domain stays (`lock`), and whether whoever has it can refuse that. Without it, wsctl expects
what the rules of ICANN ask for: both sides agree, and then the domain stays for 60 days. `contacts.set` gets as its last
argument whether the lock is refused. While somebody still has to agree, `verification.get` answers with a `change`, which says
who that is and until when, and `contacts.get` with the former registrant. wsctl asks for both until nobody has to agree any
more, and learns from the contacts how it ended.

A second order costs its price again, so `Registrar.orderOnce` looks first whether the account has the domain already,
and `Registrar.isRenewed` whether it has its years.

## A supplier of certificates

`CertificateSupplier.make` takes the settings and `open`, which gives a company of which the operator buys the
[certificates that customers want](integrations.md#certificates):

| Function  | What it does                                                                                                                                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `offers`  | what it sells: the `code` by which it is ordered, what the authority looks into (`validation`), for how many `months`, how many `names` come with it and can be in it, whether those can or must begin with `*.` (`wildcards`), and how they can be proven (`proofs`) |
| `order`   | buys a certificate for a request, and answers with the reference of the order                                                                                                                                                                                         |
| `reissue` | has another one issued within an order that is paid, for the same names. It answers with a reference too, which can be the same                                                                                                                                       |
| `renew`   | buys the next one before the order ends, if the supplier has a call of its own for that. Without it, wsctl uses `order`                                                                                                                                               |
| `find`    | tells what has become of an order: `Proving` with what has to be where, `Issued` with the certificate, those above it and the day on which the order ends, or `Refused` with the reason                                                                               |
| `check`   | has the authority look at once whether the names are proven                                                                                                                                                                                                           |
| `cancel`  | gives up an order of which no certificate has come                                                                                                                                                                                                                    |

wsctl makes the key and the request, enters the records that prove a name where it can, installs the certificate at the
[panel](#a-panel) and sees to the next one. So nothing of that is up to you. An order costs money, and its answer can be lost. wsctl
then orders again with the same `key`, and says in `askedAt` when it did so before. Look first whether the order is there, by something
that the supplier gives back with it, and order again only if it is not.

## A payment provider

`Gateway.make` takes the settings, how customers pay through it (`means`: `transfer`, `online`, `card` or `debit`,
which an invoice names, and an e-invoice as a transfer to the operator or as a payment through a service), with `charges`
whether an account there can charge what customers keep, what staff switch on at the provider for its notifications, and
`open`, which gives the provider for settings. It has either `checkout` or,
if customers pay by themselves and staff enter what arrives, `instructions`. If the operator collects the money by SEPA debits
through their own bank, it is nothing but `debits`: who takes the money, and how many days before customers hear of it. wsctl does
[all the rest](billing.md#debits-through-your-own-bank) itself. What it can do besides, it says by having it:

| Function or value                            | What it does                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkout`                                   | begins a payment: sends the customer to a page (`Redirect`), posts a form there (`Posted`), shows a form on the page (`Embedded`), shows a code that a phone scans (`Scan`), or says that it cannot be paid in this browser (`Elsewhere`)                                                                                       |
| `element`, `fields`                          | says that the form of `Embedded` is there, whose addresses the pages for customers then let in, and what it needs to know to stand beside an order before that is placed. `fields` is asked with every price of an order, so it asks the provider nothing. A payment that is finished there comes to `checkout` with `inFields` |
| `instructions`                               | how to pay without the provider taking part: the account that a transfer goes to (`payee`), if it is one, and a text in several languages                                                                                                                                                                                       |
| `subscribe`                                  | has the provider send its notifications to an address, and answers what belongs into the setting that `notifications` names, such as the secret with which they are signed. wsctl asks for it where the operator leaves that setting empty, which has to allow it, such as `Setting.OptionalSecret`                             |
| `notified`                                   | reads a notification, checks that it came from the provider, and answers what it tells                                                                                                                                                                                                                                          |
| `returned`                                   | finds out, when the customer comes back, what became of the payment, with what the provider has put into the address                                                                                                                                                                                                            |
| `refund`                                     | pays back a part or the whole of a payment                                                                                                                                                                                                                                                                                      |
| `lookUp`                                     | finds a payment by what staff know it by at the provider, for when a notification was lost: its name as the events have it, its amount, whether wsctl began it, and the same events that a notification would tell of it now, with its refunds and disputes as far as the provider knows them from the payment                  |
| `currencies`                                 | the currencies that the account takes, if not every one                                                                                                                                                                                                                                                                         |
| `merchant`                                   | tells whose account it is, so that a new key of another one is not taken in the place of the old one                                                                                                                                                                                                                            |
| `trial`                                      | tries the settings before they are saved                                                                                                                                                                                                                                                                                        |
| `keep`, `kept`, `charge`, `change`, `forget` | keeps payment methods, and charges them later                                                                                                                                                                                                                                                                                   |
| `adopt`                                      | takes over a payment method that another system has kept at the same account, for a customer of [an import](moving-in.md#kept-payment-methods): finds out how its holder knows it, and has the provider know whose it is now. It gets what the other system has written down, such as a customer and a card                     |
| `paysFromKept`                               | says that it takes money only from what is kept for the customer. Somebody who pays with a link is then not offered it                                                                                                                                                                                                          |
| `answer`, `accept`, `balance`                | answers disputes, and tells what the provider holds                                                                                                                                                                                                                                                                             |
| `settlements`                                | tells what the provider has sent to the bank of the operator since a day: its name, the day, the amount, what the bank writes beside it, and which payments are in it. wsctl asks once a day, and shows it to staff alone                                                                                                       |

Whoever pays is the `payer` of the payment. That can be somebody to whom the customer has sent a link, and then `holder`
is `null`: nothing of theirs is kept, neither here nor at the provider.

wsctl repeats a `charge` if it did not hear what came of it, and the money must be taken once all the same. The key by which
the provider knows a repeated request is made of three things: `payableId`, `amount` and `turn`, which says how often money
has come for the payment or gone back. Without the turn, the second half of an invoice would be taken for the first one, and
an invoice whose money a bank has taken back could never be charged again.

What the provider tells is a list of events. `notified`, `returned`, `charge` and `refund` all answer with one:

| Event          | Fields                                                                                                       | When                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `Paid`         | `payableId`, `reference`, `amount`, `fee` and `kept` or `null`; `method` and `cardCountry` if they are known | The money is there                                                   |
| `Pending`      | `payableId`, `reference`                                                                                     | The customer has paid, and the money takes some days                 |
| `Failed`       | `payableId`, `reference`, `reason`, and `cause` if it is known                                               | The payment came to nothing                                          |
| `Refunded`     | `payment`, `reference`, `amount`                                                                             | Money went back. `payment` is the `reference` of the payment         |
| `RefundFailed` | `payment`, `reference`, `reason`                                                                             | A refund that the provider took did not arrive                       |
| `Disputed`     | `payment`, `reference`, `amount`, `reason`, `state`, `dueBy`, `fee`, `takesBack`, and `cause` if it is known | The customer questions a payment at the bank, or how that stands now |
| `Kept`         | `customerId`, `kept`                                                                                         | A payment method is kept without a payment                           |
| `Renewed`      | `kept`                                                                                                       | A kept one has changed, such as a card that the bank sent anew       |
| `Lapsed`       | `token`                                                                                                      | A kept one can be charged no more                                    |

`reference` is what the provider calls the payment, the refund or the dispute. wsctl books each once by it, however often the
provider tells of it. If money has come and nobody can say what it is worth, such as a coin that came after its rate was over, the
`amount` of `Paid` is what came, in words such as `0.0015 BTC`. wsctl books nothing then, and the staff find out and enter it. Of a payment by card, `Gateway.cardFrom` tells which country the card is from, as staff see at an order if it is
not that of the customer.

If a provider has no `returned`, or it answers with nothing, the customer reads that the payment is under way until a notification
tells more. They can pay again at once, as not every provider tells of somebody who gave up. If several attempts were
asked about, `Gateway.amongAttempts` has the one count that was paid.

If a payment fails, customers read why, but not in the words of the provider: these are for staff. `Failed` and
`Failure.refused` therefore take a `cause` beside the reason, one of `funds`, `expired`, `details`, `unconfirmed`,
`disallowed`, `closed`, `abandoned` and `declined`. Leave it out if the provider does not say. If it reports a card as lost or
stolen, say `declined`: whoever has the card in hand need not know.

The provider sends its notifications to `/api/gateways/<name>/notifications` and customers back to
`/api/payables/<id>/return/<name>`, or to `/api/orders/<id>/return/<name>` if they pay for what they have just ordered. All
are below `WSCTL_URL`, and wsctl gives the provider the right one with each payment. A return may be a form that the
provider posts. A provider that wants an answer to its notification other than an empty one says which, with `taken`.

Whoever pays cash finds the address of the shop where others find an account: `means` is `transfer` for everything that is paid
without wsctl taking part, and only with a `payee` it speaks of a transfer.

## A tax authority

`Authority.make` takes the settings, the prefixes of the VAT numbers that it knows, such as `GB`, and `open`, which gives
`check`. Numbers of Europe begin with their prefix. Of others wsctl knows those of Australia, Brazil, India, New Zealand, Norway and
Switzerland, by the code of the country. `check` answers what the authority says of a number, and of the number of whoever asks, if it keeps a record of who asked.

## A tax service

`TaxService.make` takes the settings, the `countries` whose taxes it knows, and `open`, which gives three functions beside
`trial`. `assess` says what the taxes on a document are [at an address](billing.md#sales-tax-of-the-united-states): wsctl
gives the address of the operator and that of whoever pays, the day, the currency, and what is sold of each kind, with the code that the
operator has entered and the sum. Answer with an amount for each kind in the same order, which is charged as it is. If `isIncluded` says so,
the sums contain the tax, and the answer is how much of them it is. An empty code is that of the usual product, and `null`
that of what nobody taxes. Answer with zero where the operator does not have to charge the tax.

wsctl asks while somebody waits. Fail with `Failure.refused` if the service does not know the address, or does not take the
currency: the rate of the tax rule counts then. After any other failure nobody is asked for a minute. The same question can come twice, so `assess` must
write nothing down. If the service can write down later what it has computed, answer with its `reference`. `sold` gets that as `assessed`,
or an empty text if there was none, or `null` if the taxes of the document come from elsewhere.

`sold` writes down a document that was paid, and `returned` a credit note, with what `sold` had answered for the document that it is for. Both get the
sums by kind, with the tax that was charged, and the `countsOn` to whose return they belong. Their answer is the
`reference` by which the service knows the document, and the tax by its own account. An answer can be lost on its way, and
then the same number comes again, so it must not count twice.

Of several that are on, the first one that knows the country is asked, in the order in which the plugins are loaded.

## A national invoice system

`InvoiceSystem.make` takes the settings, what the system is, and `open`. What it is decides [what wsctl
does](billing.md#national-invoice-systems):

- `country` and `currency`: whose sellers tell it, and in which currency it wants to know the taxes.
- `isAwaited`: whether a document is good only once the system has taken it. The customer does not get it before then.
- `isChained`: whether it is told of everything in one row, whatever became of what was before. Otherwise a note waits for its invoice.
- `isAddressed`: whether buyers have an address in it, for which wsctl then asks them.
- `most`: how many documents go at once.

`open` gives four functions. `write` makes the file of a document and asks nobody. It gets what the system has taken of the same
invoice, what was refused of the same document, and what it had noted itself as `memory` for whichever document was written
last, so that it can make a chain. It is called once, in a transaction that nobody else writes a file in, and wsctl keeps the file and
sends the same each time. Answer with `null` for a document that the system does not want to know of, and fail with `Failure.refused`
in words for the staff if something is missing. `mark` is what the document has to show: a code for a phone to scan, words above and below
it, and facts such as a number.

`submit` sends files and says of each what became of it: `accepted`, `refused` with the reason, `sent` if the system works on
it, or `waiting` if it has not come there. The answer can be lost on its way, and then the same file comes again, so find out
whether the system has it already. `rest` is how long the system wants to be left alone. `progress` asks for what is `sent`. `trial`
finds out whether the system lets wsctl in, and tells it of nothing.

A file is a record of the books. Put no more about a person into it than the system asks for.

If suppliers send their documents through the system as well, `inbox` hands them out, as [that of an access point](#an-access-point) does. Otherwise it is `null`.

## An access point

`AccessPoint.make` takes the settings, the `variants` of Peppol that it sends besides Peppol BIS Billing 3.0 (`aunz` of Australia
and New Zealand, `jp` of Japan, `sg` of Singapore, often none), and `open`, which gives what takes e-invoices to their recipients over Peppol:
`trial` tries the settings, `upload` hands in a document, `send` has it sent from one participant to another, and
`progress` tells later what became of it.

`inbox` hands out what [suppliers have sent to the operator](billing.md#invoices-of-suppliers), or is `null` if there is no such thing. `arrived` names all documents that have come since a time, and
`fetched` gives one of them by its name: who has sent it, its number, days and total, and its files as streams, the original first. wsctl knows which it has, asks for
some days more than it would have to, and marks nothing as read. So answer the same each time, by names that never change. A file is taken as it is, so convert none.

## A source of exchange rates

`RateSource.make` takes the settings and `open`, which gives `latest`: the day of the rates that it has published last, and what one
and the same amount is in each currency, such as one dollar. wsctl asks for them [when staff look them up, and once a
day](billing.md#several-currencies) if they want that. A currency gets the rate of the first source that is on and knows it, in the
order in which the plugins are loaded, and the European Central Bank comes last. Sources go together by a currency that both know, so tell
the euro or the dollar with yours.

## A service that delivers emails

`Relay.make` takes the settings and `open`, which gives `from`, the address from which emails come, and `send`, which hands
over a letter for one reader: its parts and headers for a service that asks for them, and `whole` for one that takes it as
mail servers do. While it is on, [every email of wsctl](mail.md#without-a-mail-server) goes through it. `trial` finds out
whether the service lets wsctl in, and sends nothing.

Fail with `Failure.refused` only if the service will never take this letter, for example as nobody has the address. wsctl gives
it up then. A key that has ended is `Failure.unreachable`, so that the letter goes once there is another.

## A service that assesses orders

`Assessor.make` takes the settings and `open`, which gives `assess`: how likely an order is a fraud, from 0 to 100, why, and
whether staff have to look at it before anything of it is set up. wsctl asks it [about orders of
customers](billing.md#fraud-checks) as soon as they are placed, and once more when staff want that. Of several that are on, the
first is asked, in the order in which the plugins are loaded.

An order that is `isSuspicious` waits for staff, and any other goes on. A failure lets nothing pass: the order waits, and
wsctl asks again later. So never answer with a score of your own where the service gave none. `trial` finds out whether the
service lets wsctl in, and tells it of nobody.

`assess` gets more than most services need, such as the name of the customer. Tell yours only what it cannot do without, and
write in the README what that is.

## A service that tells people from programs

`Captcha.make` takes the settings, the `widget` that a browser draws, and `open`, which gives the `siteKey` for the pages and
`verify`. That gets a token of the widget and the address of whoever sends it, and says whether the token is good. While it is
on, it takes the place of [wsctl's own puzzle](security.md#people-and-programs) wherever the operator has people asked. Of
several that are on, the first is used, in the order in which the plugins are loaded.

The widget is only described, as no code of a plugin runs in a browser: the address of its script, what that puts on the
window, what `render` is told beside the site key, and how it comes to be seen. It is drawn as those of reCAPTCHA, hCaptcha
and Turnstile are: its script calls what the parameter `onload` of its address names once it is ready, and it gives its token to
the `callback`. Pages let in what comes from its `hosts`, and nothing else. So a
plugin does not load if its script comes from anywhere else, or if one of the hosts is none.

Most services check a token in the same way. `Captcha.siteverify` does that with the address where yours does. Fail with
`Failure.unreachable` if the service cannot be asked: wsctl then asks for its own puzzle, and the page of the connection says
what is wrong. Never answer that a token is good if you do not know.

## A service for the second step

`SecondStep.byCode` and `SecondStep.byVisit` bring a service at which people show the [second step](security.md#two-steps) of signing
in. Authenticators and passkeys need no service, so wsctl knows them by itself. Any number of services can be on at once, and
people choose among them. Their settings begin with `audience`, which is `SecondStep.audience`: with it the operator
says whether the service is for staff, for customers or for everyone, and `open` gives it back. wsctl has the words for it.

**`byCode`** is for codes that somebody types, or that a key types for them. `whose` gets the code and the address with which
they sign in, and answers as whom the service knows them, such as the number of the key, or `null` if the code is not good. When
somebody sets it up, wsctl keeps that answer, and afterwards takes only codes with the same one. So it must not change,
and must not be secret. wsctl counts wrong codes and closes after too many. Whether a code was used before is for the service to
know, so do not take one for which nobody does.

**`byVisit`** is for a service that asks on pages of its own. `depart` gets the address of whoever goes there, a `state` and the address
`back`, and answers with where the browser goes, and with what `arrive` needs again, such as a nonce. The browser keeps that sealed.
The service has to send them back to `back` with the same `state` in its query. `arrive` gets that query, in which anybody can
write what they like: ask the service itself, or look at its signature, and make sure that it speaks of `holder` and of this
visit. wsctl takes each visit once, for 15 minutes, and only from the browser that left.

Answer `null` or `false` only if the service has said no. Fail with `Failure.unreachable` if it says nothing: nobody comes in then either,
but it does not count as a wrong try, and the page of the connection says what is wrong.

## A service that keeps files

`FileStore.make` takes the settings, `where`, and `open`. The operator adds [file stores](operating.md#where-files-are-kept) at the
service, as many as they like, each with settings of its own. In `where` you name the settings that say where at the service the
files lie, such as a bucket and a prefix: they stay as they are once there is a store, as its files would not be found any more.

`open` gives the place itself, and `folder`, which gives another one inside it that shares nothing with it: the backups lie there. A place has five things
to do. `write` takes the name and the content and answers with how many bytes it wrote, `read` gives the content,
`remove` deletes a file and succeeds as well if it is gone already, `list` gives what lies there, and `look` finds out whether the service answers. wsctl gives
each file a name of its own and never writes one twice, so that nothing has to be locked.

Files pass as streams, as a backup is as large as the whole database. `FileStore.inParts` cuts one for a service that takes it in parts,
so that no more than one part is in the memory. A file that breaks off must not be there in the end: finish it only
once the stream has ended. `list` gives what lies in the place itself, and nothing of its folders. For each file it says when it was
written, as wsctl removes what nobody refers to after a day.

## A program for accounting

`Bookkeeper.make` takes the settings, the `currencies` in which the program keeps books if it does not take any, and `open`,
which gives two functions, and a third if the program takes payments. `customer` has the program know whoever pays, and answers with by what it knows them: wsctl gives that back
with the next document. `enter` enters an invoice, a credit note or a debit note, with what it charges and its PDF, and answers with
by what the program knows it and the address at which people find it there. wsctl calls both [for each document](operating.md#straight-into-a-program-for-accounting) that is
issued, one document after the other.

An answer can be lost on its way, and then the same document comes again. So look whether the program has one of this kind and number
before you enter it. Fail with `Failure.refused` and a reason that says what to do if the program has no place for a
document: staff read it, and enter the document by hand. Never enter it in a way that is only nearly right.

`pay` tells what a document got of a payment, by what `enter` has answered for it: its day, the amount, the way on which the money came and
its reference. A document can get several. The amount is negative if money went back: for a credit note that is its refund, and for an
invoice a payment that is taken back, whose `strikes` is the `id` of that payment if it was noted by mistake. The `id` is the same when
the payment comes again, so leave it where you find it: a payment must not be there twice. Give no `pay` if the program takes no
payments, or if the settings say that it should not: then wsctl tells it of none.

The amounts of a credit note have no sign, as on the document. `advance` is what becomes credit of the customer, which is no
revenue yet. `where`, `email` and `phone` are `null` for a customer who was erased.

## A format of files for accounting

Some programs publish how they import documents from a file, and let no other program in. `Exporter.make` takes the settings and `open`,
which gives three things. wsctl writes [the files](operating.md#files-for-other-programs-for-accounting) from them, and shows what they lack:

- **`columns`**: the titles, as the program wants them.
- **`rows`**: the rows of one document, each with a field for every column, or the reason why the program cannot have it. Never write a
  document that is only nearly right: staff read the reason beside the document, and enter that by hand.
- **`most`**: how many documents and rows the program takes in one file. wsctl makes further files of what is more, and keeps the rows of a
  document together.

wsctl does not ask about documents with a payment in advance, with two taxes on the same, or with a tax that has no rate: these are for a
person in any program. `Setting.TaxNames` is a setting for what the program calls each rate of tax, and `Setting.taxNameIn` finds the one of a
document. `Bookkeeper.isComputable` tells whether a program that computes the tax itself comes to the same.

## A program for newsletters

`MailingList.make` takes the settings and `open`, which gives what wsctl needs to [keep a list up to
date](mail.md#newsletters-from-another-program). wsctl decides who belongs on the list, compares it with the customers and keeps what the program knows, so
the plugin keeps nothing:

- **`list`** answers with what no other list has, also none of another account, and shows whether wsctl is let in. Where a list has only a
  number that each account counts from one on, put the account before it. If the answer changes, wsctl begins anew.
- **`prepare`** makes the fields that the program lacks. wsctl calls it before it tells of somebody.
- **`put`** has somebody be on the list as they are now, and answers with the `reference` by which the program knows them, which never
  changes with their address. If they have unsubscribed there, leave that as it is, and answer since when: wsctl decides whether they
  have agreed again since, and then calls **`rejoin`**.
- **`leave`** takes somebody off the list, and **`forget`** deletes them. Both succeed as well if they are gone there already.
- **`left`** names everybody who has unsubscribed since a moment. It may name more than these, as wsctl knows whom it has taken off itself.

Write only to fields with names of your own, as the operator has others there. Fail with `Failure.refused` if the program says something
against a person, which staff read beside the address, and with `Failure.unreachable` if it asks for patience: then wsctl goes on a quarter of an hour
later. `subscriber` of the [tests](writing-plugins.md#testing) is somebody to try it with.

## A reader of another system

`Importer.make` brings a reader for whoever [moves to wsctl](moving-in.md) from another billing system. `wsctl import systems` names it, with what it asks for, and
`wsctl import from` reads with it, on any machine and before wsctl is set up. So a reader gets no database, and nothing of its settings
is stored.

`read` gets the settings and answers with `lines`, `plan` and `told`:

- **`lines`** are the [files of the import](moving-in.md#the-files), each with its lines by the names of its columns. Leave empty what the other system
  does not say, and write the rest as it stands there. wsctl writes the files and says in the trial what is wrong with them, so there is
  no need to check anything. Texts that were written as HTML, such as `R&amp;D`, become plain ones by themselves.
- **`plan`** is the [plan of the import](moving-in.md#the-plan). Its `source` names the system, and must never change, as wsctl knows by it what has come before.
  `values` says what the words of the other system mean here, where they are always the same.
- **`told`** counts what does not come, or comes in another way, such as cards that are kept there. Whoever reads is told each of them.

`Answers` has what most readers need for answers that promise little: `text`, `isYes`, `dayIn`, `idIn`, `sumOf` and others. If a list
says how many there are, count what came, and fail with `Failure.unreachable` if something is missing: nobody would notice a customer who
is not in the files. Ask with `Answers.politely`, as people work there meanwhile, and with
`Http.patiently`, which waits when the other system says that it was asked too often.
