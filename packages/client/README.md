# @nmnmcc/wsctl-client

Calls [wsctl](https://nmnmcc.github.io/wsctl/), which is open-source billing and automation for web hosting providers, from
programs in TypeScript and JavaScript. Every call of the API is there with its types, made with
[Effect](https://effect.website) from the same contract as wsctl itself.

Each [release of wsctl](https://github.com/nmnmcc/wsctl/releases) has the package as a file, which npm takes together with
Effect. It is not in the registry of npm:

```bash
npm install https://github.com/nmnmcc/wsctl/releases/download/v0.1.0/nmnmcc-wsctl-client-0.1.0.tgz effect
```

```ts
import { Client } from "@nmnmcc/wsctl-client";
import { Config, Console, Effect } from "effect";

const program = Effect.gen(function* () {
  const wsctl = yield* Client.make({ url: yield* Config.URL("WSCTL_URL"), key: yield* Config.Redacted("WSCTL_KEY") });
  const { name } = yield* wsctl.staffSelf.get();
  yield* Console.log(`This key belongs to ${name}.`);
});

await Effect.runPromise(program);
```

An administrator makes the key under **Personal API keys**. [The guide](https://nmnmcc.github.io/wsctl/docs/api/#typescript) says
how to go on, and [the reference](https://nmnmcc.github.io/wsctl/docs/api/reference/) lists the calls. `wsctl.staffBilling.invoices` is
the one that stands there as **Invoices** under **Billing**, with its name in the client beside it.

## What it does by itself

- It gives each call that makes something a key of its own, so that wsctl does it once however often it is sent.
- It sends again what got no answer, and waits where a limit says so, up to a minute.
- It solves the puzzle with which wsctl keeps off floods of requests that come without a key.

`Client.once` gives a call a key of your own, with which your program can begin from the start. `Client.unlessChangedSince` changes
something only if it is still as your program has read it. [The guide](https://nmnmcc.github.io/wsctl/docs/api/#typescript) shows both.

## Values

What is sent and answered are the types of wsctl, so that a day is no text and an address no name. If TypeScript says that a
`string` is no `string & Brand<"Email">`, make it one with the schema of that name:

```ts
import { Amount, CalendarDate, Email } from "@nmnmcc/wsctl-client/values";

export const known = {
  email: Email.make("kim@example.com"),
  due: CalendarDate.make("2030-01-31"),
  amount: Amount.make(18000),
};
```

`make` stops at a value that is not right. `Schema.decodeEffect(Email)` tidies up what somebody has typed in, and fails with what is
wrong. The modules below `@nmnmcc/wsctl-client/domain/` have the schemas of whole records, and calculate with amounts and days.

## Lists

`Client.part` reads a list part by part for `Stream.paginate`:

```ts
import { Client } from "@nmnmcc/wsctl-client";
import type { StaffQuoteFilter } from "@nmnmcc/wsctl-client/domain/Quotes";
import { Effect, Stream } from "effect";

export const quotes = (wsctl: Client.Client) =>
  Stream.paginate({}, (from: Pick<StaffQuoteFilter, "before">) =>
    Effect.map(wsctl.staffQuotes.list({ query: { ...from } }), Client.part),
  );
```

## Files

A call that takes files, such as `staffTickets.openFor`, takes `payload: { input }` without any. With some, `Client.form` makes the
payload, and knows what the call wants:

```ts
import { Client } from "@nmnmcc/wsctl-client";
import type { TicketForCustomerInput } from "@nmnmcc/wsctl-client/domain/Support";
import type { CustomerId } from "@nmnmcc/wsctl-client/values";
import { Effect } from "effect";

export const open = Effect.fn(function* (
  wsctl: Client.Client,
  id: CustomerId,
  input: TicketForCustomerInput,
  files: ReadonlyArray<File>,
) {
  const payload = yield* Client.form("staffTickets", "openFor", { input, files });
  return yield* wsctl.staffTickets.openFor({ params: { id }, payload });
});
```

## Versions

Each version of wsctl has one of this package with the same number. Take the one of your installation, which
`/api/openapi.json` names there.

## License

[AGPL-3.0-only](https://github.com/nmnmcc/wsctl/blob/main/LICENSE), as wsctl. `dist/NOTICES.md` names
what others have made of what its answers tell. If that does not suit your program, call the
API over HTTP. `/api/openapi.json` has all that is needed for that, and is free of any conditions
([CC0](https://creativecommons.org/publicdomain/zero/1.0/)): a client made from it may have any license.
