/** What the operator asks customers, from the keys that they press to what the server keeps of it. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, String } from "effect";

import { given, open, signIn as enter } from "#demo/Browser";
import { lena, staffEmail } from "#demo/Sample";
import { FieldKey, type FieldOwner, NewField } from "#domain/CustomFields";
import { CustomerId, ServiceId, TicketId } from "#domain/Ids";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, signIn, visitor } from "./person.ts";
import { agree, at, firstOf, Office, services } from "./walk.ts";

/** A password with what is easily lost on the way: spaces beside each other, signs of markup and letters beyond ASCII. */
const typed = (place: string) => `${place}  & <ö> "x"`;

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("The answers of customers", (it) => {
  it.effect("are kept as they were typed, also where they are passwords that no page shows again", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const office = yield* Office;
      const client = yield* open(url);
      yield* enter(client, "staff", staffEmail);
      const { catalog, customers, desk, fields, staffServices, staffTickets } = client.staff;
      const key = FieldKey.make("old_login");
      const ask = Effect.fnUntraced(function* (owner: FieldOwner) {
        return yield* fields.addField({
          payload: yield* given(NewField, {
            owner,
            key,
            name: { en: "Old login" },
            description: {},
            shape: { _tag: "Password", pattern: null },
            staffOnly: false,
            required: false,
            asked: true,
            onInvoice: false,
            origin: false,
            enabled: true,
          }),
        });
      });
      const department = yield* Effect.fromOption(Array.last(yield* desk.departments()));
      const product = yield* Effect.fromOption(
        Array.findFirst(yield* catalog.products(), ({ place }) => place?.slug === "site-migration"),
      );
      yield* ask({ _tag: "Customers" });
      const ofTickets = yield* ask({ _tag: "Department", departmentId: department.id });
      yield* ask({ _tag: "Product", productId: product.id });

      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const go = (address: string) => asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
      const secret = page.locator("main form input[type=password]");
      const { id } = yield* firstOf(office, `customers?search=${lena}`);
      const customerId = CustomerId.make(id);

      yield* go("/account");
      yield* asked(() => secret.fill(typed("profile")));
      yield* asked(() => page.locator("main form button[type=submit]").first().click());
      yield* asked(() => page.locator(".toasts .toast").waitFor());
      const ofProfile = yield* customers.showPassword({ params: { id: customerId, key } });
      assert.strictEqual(Redacted.value(ofProfile.password), typed("profile"));
      yield* go("/account");
      assert.strictEqual(yield* asked(() => secret.inputValue()), "");

      yield* go("/tickets/new");
      yield* asked(() => page.locator("main form select").first().selectOption(department.id));
      yield* asked(() => secret.fill(typed("ticket")));
      yield* asked(() => page.locator("main [name=subject]").fill("My old site"));
      yield* asked(() => page.locator("main [name=message]").fill("Please have a look at it."));
      yield* asked(() => page.locator("main form button[type=submit]").first().click());
      yield* asked(() => page.waitForURL(/\/tickets\/[A-Z0-9]{8}$/u));
      const { pathname } = new URL(page.url());
      const ticket = yield* firstOf(office, `tickets?search=${Array.lastNonEmpty(String.split(pathname, "/"))}`);
      const shown = staffTickets.showPassword({ params: { id: TicketId.make(ticket.id), field: ofTickets } });
      assert.strictEqual(Redacted.value((yield* shown).password), typed("ticket"));
      // Whoever corrects it later does so in a form of its own.
      yield* asked(() => page.locator("main a[href$='?edit=fields']").click());
      const front = page.locator("dialog[open]");
      yield* asked(() => front.locator("input[type=password]").fill(typed("changed")));
      yield* asked(() => front.locator("button[type=submit]").click());
      yield* asked(() => front.waitFor({ state: "detached" }));
      assert.strictEqual(Redacted.value((yield* shown).password), typed("changed"));

      const order = page.locator("main .order-sum .button-main");
      yield* go("/store/help/site-migration");
      yield* asked(() => order.click());
      yield* asked(() => page.waitForURL("**/checkout"));
      yield* asked(() => page.locator("main input[type=password]").fill(typed("order")));
      yield* agree(page);
      yield* asked(() => order.click());
      yield* asked(() => page.waitForURL("**/orders/**"));
      const service = yield* firstOf(office, `services?customerId=${customerId}`);
      const ofService = yield* staffServices.showAnswer({ params: { id: ServiceId.make(service.id), key } });
      assert.strictEqual(Redacted.value(ofService.password), typed("order"));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
