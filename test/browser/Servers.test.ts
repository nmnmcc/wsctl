/** How staff add a server, which wsctl tries before anything is saved. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";
import type { Page } from "playwright-core";

import { open, signIn } from "#demo/Browser";
import { staffEmail } from "#demo/Sample";

import { freePort } from "../support/program.ts";
import { Installation } from "./installation.ts";
import { asked, cutOff, listenTo, narrow, obstacles, opened, wide } from "./person.ts";
import { at, Office, services } from "./walk.ts";

const press = (page: Page, name: string) => asked(() => page.getByRole("button", { name, exact: true }).click());
const seen = (page: Page, text: RegExp | string) =>
  asked(() => page.getByRole("main").getByText(text, { exact: true }).first().waitFor());

/** Nothing stands in anybody's way and nothing is cut off, on a phone and on a large screen. */
const looks = Effect.fnUntraced(function* (page: Page, problems: ReadonlyArray<string>) {
  for (const viewport of [narrow, wide]) {
    yield* asked(() => page.setViewportSize(viewport));
    assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], [], page.url());
  }
});

/** The server of the sample, whose panel has an account that somebody made there by hand. */
const used = Effect.gen(function* () {
  const { url } = yield* Installation;
  const client = yield* open(url);
  yield* signIn(client, "staff", staffEmail);
  const [server] = yield* client.staff.setup.servers();
  return yield* Effect.fromNullishOr(server);
});

layer(services, { timeout: "2 minutes", excludeTestServices: true })("A server", (it) => {
  it.effect("is added once wsctl got in, whose certificate somebody has compared", () =>
    Effect.gen(function* () {
      const { port } = yield* used;
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const main = page.getByRole("main");
      const field = (name: RegExp) => main.getByRole("textbox", { name });
      const row = (name: string) => main.getByRole("row").filter({ hasText: name });
      const looksRight = looks(page, problems);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/servers/new")));

      yield* asked(() => main.getByLabel("Panel", { exact: true }).selectOption({ label: "cPanel & WHM" }));
      yield* asked(() => field(/^Host name/u).fill("127.0.0.1"));
      yield* asked(() => field(/^Port/u).fill(`${port}`));
      yield* asked(() => field(/^Username/u).fill("root"));
      yield* asked(() => main.getByLabel("API token", { exact: true }).fill("token"));
      yield* press(page, "Test connection");
      yield* seen(page, /^127\.0\.0\.1 shows a self-signed certificate/u);
      assert.include(yield* asked(() => row("Sign-in").innerText()), "Not run");
      yield* looksRight;

      // Nobody trusts what they have not compared.
      yield* press(page, "Trust certificate");
      yield* asked(() => main.locator("[aria-invalid=true]").waitFor());
      yield* asked(() => page.getByLabel("Fingerprint matches the server").check());
      yield* press(page, "Trust certificate");
      yield* seen(page, /^Connected, /u);
      assert.strictEqual(yield* asked(() => field(/^IP address/u).inputValue()), "127.0.0.1");
      assert.strictEqual(yield* asked(() => field(/^Name servers/u).inputValue()), "ns1.example.net\nns2.example.net");
      yield* looksRight;

      yield* asked(() => field(/^Name$/u).fill("Tokyo 2"));
      yield* asked(() => field(/^Group/u).fill("shared"));
      yield* press(page, "Save");
      yield* asked(() => page.getByRole("heading", { level: 1, name: "Tokyo 2" }).waitFor());
      yield* seen(page, "Connected");
      yield* looksRight;
      yield* asked(() => page.getByRole("switch", { name: "Accept new services" }).click());
      yield* seen(page, "Closed");

      yield* asked(() => page.goto(at("/admin/servers")));
      yield* asked(() => row("Tokyo 2").filter({ hasText: "Closed" }).waitFor());
      yield* seen(page, "Tokyo 2: Accounts");
      yield* looksRight;

      // Somebody made an account there before. Its customer is known by the address.
      yield* asked(() => row("Tokyo 2").first().getByRole("link").first().click());
      yield* asked(() => main.getByRole("link", { name: "Account check" }).click());
      yield* asked(() => row("toechter.example").getByRole("link", { name: "Import" }).click());
      const front = page.getByRole("dialog", { name: "Import toechter.example" });
      yield* asked(() => front.getByText(/^Invoice for .*toechter\.example/u).waitFor());
      yield* looksRight;
      yield* asked(() => front.getByRole("button", { name: "Import" }).click());
      yield* asked(() => page.getByText("1 account imported").waitFor());
      yield* asked(() => front.waitFor({ state: "hidden" }));
      yield* asked(() => row("toechter.example").waitFor({ state: "detached" }));
    }).pipe(Effect.scoped),
  );

  it.effect("has its accounts compared with the services, and says the same as they do once staff want that", () =>
    Effect.gen(function* () {
      const { id } = yield* used;
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const main = page.getByRole("main");
      yield* asked(() => page.goto(at(`/admin/servers/${id}/accounts`)));
      yield* asked(() => main.getByRole("checkbox", { name: /: Since$/u }).check());
      yield* looks(page, problems);
      yield* press(page, "Apply 1 change");
      yield* seen(page, "No differences");
      yield* looks(page, problems);
    }).pipe(Effect.scoped),
  );

  it.effect("can be entered before it answers, and takes nothing new until staff say so", () =>
    Effect.gen(function* () {
      const port = yield* freePort;
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const main = page.getByRole("main");
      const field = (name: RegExp) => main.getByRole("textbox", { name });
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/servers/new")));
      yield* asked(() => main.getByLabel("Panel", { exact: true }).selectOption({ label: "cPanel & WHM" }));
      yield* asked(() => field(/^Host name/u).fill("127.0.0.1"));
      yield* asked(() => field(/^Port/u).fill(`${port}`));
      yield* asked(() => field(/^Username/u).fill("root"));
      yield* asked(() => main.getByLabel("API token", { exact: true }).fill("token"));
      yield* press(page, "Test connection");
      yield* seen(page, "Not run");
      yield* looks(page, problems);

      // What was found out about one server says nothing of another one, which can be added only once it was tried itself.
      const anyway = page.getByRole("button", { name: "Add without connection" });
      yield* asked(() => field(/^Host name/u).fill("127.0.0.2"));
      yield* asked(() => anyway.waitFor({ state: "detached" }));
      assert.strictEqual(yield* asked(() => main.getByText("Not run", { exact: true }).count()), 0);
      yield* press(page, "Test connection");
      yield* seen(page, "Not run");
      yield* press(page, "Add without connection");
      yield* seen(page, "127.0.0.2");
      yield* asked(() => field(/^Name$/u).fill("Yokohama 1"));
      assert.isFalse(yield* asked(() => page.getByLabel("Accept new services").isChecked()));
      yield* looks(page, problems);
      yield* press(page, "Save");
      yield* asked(() => page.getByRole("heading", { level: 1, name: "Yokohama 1" }).waitFor());
      assert.isFalse(yield* asked(() => page.getByRole("switch", { name: "Accept new services" }).isChecked()));
    }).pipe(Effect.scoped),
  );
});
