/** Links with which somebody reads the transfer code of a domain. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Redacted, String } from "effect";

import type { CodeLinkInput } from "#domain/CodeLinks";
import type { DomainId } from "#domain/Ids";
import { Email } from "#domain/Text";
import { Actor } from "#server/Actor";
import * as CodeLinks from "#server/CodeLinks";
import { Database } from "#server/database/Database";
import * as Domains from "#server/Domains";
import * as Holdings from "#server/Holdings";
import { inquiry, known, operation } from "#server/Operation";

import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const send = (id: DomainId, values: Partial<CodeLinkInput> = {}) =>
  operation(Domains.withOwnerOf(id)(CodeLinks.send(id, { to: { _tag: "Owner" }, days: 7, ...values })));

/** What the last mail has: whom it went to, all that it says, and the secret at the end of its link. */
const lastMail = Effect.gen(function* () {
  yield* Post.send;
  const { text } = yield* known(Effect.map(Post.letters, (all) => all.at(-1)));
  const found = String.match(/https:\/\/my\.example\/transfer-code\/([\w-]+)/u)(text);
  return { text, token: Redacted.make(Option.getOrThrow(Option.flatMap(found, Array.get(1)))) };
});

const look = (token: Redacted.Redacted) => inquiry(CodeLinks.look(token));
const read = (token: Redacted.Redacted) =>
  CodeLinks.read(token).pipe(Effect.provideService(Actor, { _tag: "Guest", ip: "192.0.2.7" }));

/** What the registrar of the tests answers. */
const secret = "EPP-EXAMPLE.COM";

/** What was done with the code, by whom. */
const readings = Database.use(({ read: { query } }) =>
  Effect.map(query.activities.findMany({ orderBy: { id: "asc" } }), (all) =>
    Array.flatMap(all, ({ activity, ip }) =>
      activity._tag === "DomainActed" && activity.action === "authCode" ? [ip] : [],
    ),
  ),
);

layer(Post.layer, { buildPerTest: true })("A link to a transfer code", (test) => {
  test.effect("goes to whom staff choose, never has the code, and shows it as often as it is asked for", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      const { id: contact } = yield* Desk.addContact(customer.id, { email: Email.make("it@example.net") });
      yield* send(domain.id);
      const former = yield* lastMail;
      yield* send(domain.id, { to: { _tag: "Contact", id: contact }, days: 14 });
      const { text, token } = yield* lastMail;
      const { subject } = yield* Post.letterTo("it@example.net");
      assert.include(subject, domain.name);
      assert.notInclude(text, secret);
      // The one before is good no more.
      assert.deepStrictEqual(yield* look(former.token), { _tag: "Over" });
      World.isWith(yield* Effect.flip(read(former.token)), { _tag: "Refused", rule: "link_expired" });
      World.isWith(yield* look(token), { _tag: "Open", domain: domain.name });
      // Nobody has read it by looking at the page.
      assert.deepStrictEqual(yield* readings, []);
      const code = yield* read(token);
      assert.strictEqual(code === null ? null : Redacted.value(code), secret);
      yield* read(token);
      assert.deepStrictEqual(yield* readings, ["192.0.2.7", "192.0.2.7"]);
    }),
  );

  test.effect("is over with its last day, once it is taken back, and once somebody else has the domain", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      const other = yield* World.addCustomer("Lena Schmidt");
      yield* send(domain.id, { days: 1 });
      const { token: short } = yield* lastMail;
      yield* World.setDay("2025-01-16");
      World.isWith(yield* look(short), { _tag: "Open" });
      yield* World.setDay("2025-01-17");
      assert.deepStrictEqual(yield* look(short), { _tag: "Over" });

      yield* send(domain.id);
      const { token: taken } = yield* lastMail;
      yield* operation(Domains.withOwnerOf(domain.id)(CodeLinks.withdraw(domain.id)));
      assert.deepStrictEqual(yield* look(taken), { _tag: "Over" });

      yield* send(domain.id);
      const { token } = yield* lastMail;
      yield* operation(
        Holdings.give({
          customerId: other.id,
          services: [],
          domains: [domain.id],
          tickets: [],
          isRekeyed: false,
          isMailed: false,
        }),
      );
      assert.deepStrictEqual(yield* look(token), { _tag: "Over" });
      World.isWith(yield* Effect.flip(read(token)), { _tag: "Refused", rule: "link_expired" });
    }),
  );
});
