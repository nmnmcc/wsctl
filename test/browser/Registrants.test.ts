/** How somebody gives a domain another registrant, and what they read as long as somebody has to agree. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Predicate } from "effect";

import { open, signIn as enter } from "#demo/Browser";
import { lena, staffEmail } from "#demo/Sample";
import type { Information } from "#domain/Domains";
import { type DomainContacts, onlyRegistrant } from "#domain/Registrant";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, signIn, visitor, wide } from "./person.ts";
import { at, looks, services } from "./walk.ts";

const name = "schmidt-und-toechter.org";
const next = "mia@example.net";

/** Has a registrar that asks both sides look after a domain of the sample. */
const placed = Effect.gen(function* () {
  const { url } = yield* Installation;
  const browser = yield* open(url);
  yield* enter(browser, "staff", staffEmail);
  const { staffDomains } = browser.staff;
  const { entries } = yield* staffDomains.list({ query: { search: name } });
  const { id } = yield* Effect.fromOption(Array.head(entries));
  const domain = yield* staffDomains.get({ params: { id } });
  yield* staffDomains.edit({ params: { id }, payload: { ...domain, registrar: "resellerclub" } });
  return domain.registrant;
});

layer(services, { timeout: "2 minutes", excludeTestServices: true })("Another registrant", (it) => {
  it.effect("is told with whom it asks and for how long it keeps the domain, and waits where everybody sees it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const registrant = yield* placed;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "de", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      // No test asks a registrar, so what one says is put in here.
      const until = DateTime.formatIso(DateTime.add(yield* DateTime.now, { days: 5 }));
      const waitsFor = [
        { party: "former", email: lena },
        { party: "next", email: next },
      ];
      const contacts = {
        contacts: onlyRegistrant(registrant),
        hasOthers: true,
        onNewRegistrant: { asks: ["former", "next"], lock: { days: 60, canBeRefused: true } },
        usual: null,
      } satisfies typeof DomainContacts.Encoded;
      const information = {
        status: "active",
        expiresOn: null,
        nameservers: [],
        isLocked: true,
      } satisfies typeof Information.Encoded;
      const sent = Array.empty<unknown>();
      yield* asked(() =>
        page.route("**/api/domains/*/contacts", (route) => {
          if (route.request().method() === "GET") return route.fulfill({ json: contacts });
          sent.push(route.request().postDataJSON());
          return route.fulfill({ status: 204 });
        }),
      );
      yield* asked(() => page.route("**/api/domains/*/information", (route) => route.fulfill({ json: information })));
      yield* asked(() =>
        page.route("**/api/domains/*/verification", (route) =>
          route.request().method() === "GET"
            ? route.fulfill({ json: { isVerified: true, change: { until, waitsFor } } })
            : route.fulfill({ status: 204 }),
        ),
      );

      yield* asked(() => page.goto(at(`/domains/${name}/contacts`), { waitUntil: "networkidle" }));
      const lock = main.getByText("bis zu 60 Tage");
      const refusal = main.getByRole("checkbox", { name: "Transfersperre ablehnen" });
      // Another telephone number is no other person.
      yield* asked(() => main.getByRole("textbox", { name: "Telefon" }).fill("+49 30 901821"));
      yield* asked(() => main.getByRole("row", { name: /^Telefon/u }).waitFor());
      assert.strictEqual(yield* asked(() => lock.count()), 0);
      assert.strictEqual(yield* asked(() => refusal.count()), 0);
      yield* asked(() => main.getByRole("textbox", { name: "E-Mail-Adresse" }).fill(next));
      yield* asked(() => main.getByText("Zustimmung, falls verlangt").nth(1).waitFor());
      yield* asked(() => lock.waitFor());
      yield* looks(page, problems);
      yield* asked(() => refusal.check());
      yield* asked(() => lock.waitFor({ state: "detached" }));
      yield* asked(() => main.getByRole("button", { name: "Speichern" }).click());
      yield* asked(() => page.getByText("Kontakte gespeichert").waitFor());
      assert.lengthOf(sent, 1);
      assert.isTrue(Array.every(sent, (one) => Predicate.hasProperty(one, "refusesLock") && one.refusesLock === true));

      yield* asked(() => page.goto(at(`/domains/${name}`), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByText(`Änderung wartet auf Zustimmung · ${lena} · ${next} · bis `).waitFor());
      yield* looks(page, problems);
      yield* asked(() => main.getByRole("button", { name: "Erneut senden" }).click());
      yield* asked(() => page.getByText("E-Mail gesendet").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
