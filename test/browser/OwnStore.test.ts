/** The store that the guide has on one page, on another website than wsctl, as whoever copies it has it. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Layer, String } from "effect";

import { Host } from "./Host.ts";
import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, obstacles, opened, visitor } from "./person.ts";
import { at, Office, services } from "./walk.ts";

const guide = "docs/own-store.md";

/** The samples of the guide in one language, as they follow each other. */
const samplesIn = (language: string, text: string) =>
  Array.map(
    Array.fromIterable(String.matchAll(new RegExp(`^\`\`\`${language}\\n([^]*?)^\`\`\`$`, "gmu"))(text)),
    ([, sample = ""]) => sample,
  );

/** The website of the operator, with what the guide says to put there. */
const website = Layer.unwrap(
  Effect.gen(function* () {
    const { url } = yield* Installation;
    const files = yield* FileSystem.FileSystem;
    const text = yield* files.readFileString(guide);
    const [client = "", store = ""] = samplesIn("js", text);
    const [page = ""] = samplesIn("html", text);
    const root = yield* files.makeTempDirectoryScoped();
    yield* files.writeFileString(`${root}/wsctl.js`, String.replaceAll("https://my.example.com", url)(client));
    yield* files.writeFileString(`${root}/store.js`, store);
    yield* files.writeFileString(`${root}/index.html`, page);
    return Host.layer(root, "/hosting");
  }),
);

layer(website.pipe(Layer.provideMerge(services), Layer.provideMerge(NodeServices.layer)), {
  timeout: "2 minutes",
  excludeTestServices: true,
})("A store on another website", (it) => {
  it.effect("sells once the operator lets it, to somebody new and to whoever is signed in there", () =>
    Effect.gen(function* () {
      // Browsers take this name for a safe place, as they do with an address that begins with https.
      const shop = String.replace("127.0.0.1", "localhost")((yield* Host).url);
      const staff = yield* opened(yield* Office);
      yield* asked(() => staff.goto(at("/admin/website?edit=websites"), { waitUntil: "networkidle" }));
      const form = staff.locator("dialog[open] form");
      yield* asked(() => form.getByRole("button", { name: "Add website" }).click());
      yield* asked(() => form.getByLabel("Address").fill(shop));
      yield* asked(() => form.getByLabel("Customers sign in, order and pay on this website").check());
      yield* asked(() => form.getByRole("button", { name: "Save" }).click());
      const row = staff.getByRole("row", { name: shop });
      yield* asked(() => row.getByText("In the draft").waitFor());

      const context = yield* visitor(yield* browsers, { locale: "en-GB" });
      // A browser says no more to another website than its page has it say.
      yield* asked(() => context.setExtraHTTPHeaders({}));
      const page = yield* opened(context);
      const plan = page.getByRole("button", { name: /^Starter/ });
      // Until it is published, its pages get no answers.
      yield* asked(() => page.goto(`${shop}/`, { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => plan.count()), 0);
      yield* asked(() => staff.goto(at("/admin/setup/draft"), { waitUntil: "networkidle" }));
      const all = staff.getByRole("checkbox", { name: /^Select (?:all|none)$/ });
      // What else waits there is not to go with it.
      yield* asked(() => all.check());
      yield* asked(() => all.uncheck());
      yield* asked(() => staff.getByRole("checkbox", { name: "Select Company websites" }).check());
      yield* asked(() => staff.getByRole("button", { name: "Publish 1 change", exact: true }).click());
      yield* asked(() => staff.getByRole("row", { name: /Company websites/ }).waitFor({ state: "detached" }));

      const problems = listenTo(page);
      const order = Effect.gen(function* () {
        yield* asked(() => page.goto(`${shop}/`, { waitUntil: "networkidle" }));
        yield* asked(() => plan.click());
        yield* asked(() => page.getByLabel("Your domain").fill("mia-journey.example"));
        yield* asked(() => page.getByLabel("Name", { exact: true }).fill("Mia Journey"));
        yield* asked(() => page.getByLabel("Email address").fill("mia@journey.example"));
        yield* asked(() => page.getByLabel("Country").selectOption("DE"));
        assert.deepStrictEqual(yield* obstacles(page), []);
        yield* asked(() => page.getByLabel(/terms of service/).check());
        yield* asked(() => page.getByRole("button", { name: "Order and pay" }).click());
        yield* asked(() => page.getByText("Reference").waitFor());
        return yield* asked(() => page.locator("#transfer").innerText());
      });
      const first = yield* order;
      assert.include(first, "Aoi Hosting");
      assert.match(first, /INV-\d+/u);
      // They are signed in there now, so that the second one goes to the same account.
      assert.notStrictEqual(yield* order, first);

      // Somebody else at another browser has the address of an account, and has to show that it is theirs.
      yield* asked(() => page.evaluate(() => localStorage.clear()));
      yield* asked(() => page.goto(`${shop}/`, { waitUntil: "networkidle" }));
      yield* asked(() => plan.click());
      yield* asked(() => page.getByLabel("Your domain").fill("mia-journey.example"));
      yield* asked(() => page.getByLabel("Name", { exact: true }).fill("Mia Journey"));
      yield* asked(() => page.getByLabel("Email address").fill("mia@journey.example"));
      yield* asked(() => page.getByLabel(/terms of service/).check());
      yield* asked(() => page.getByRole("button", { name: "Order and pay" }).click());
      yield* asked(() => page.getByLabel("Code").fill("000000"));
      yield* asked(() => page.getByRole("button", { name: "Sign in and order" }).click());
      yield* asked(() => page.getByRole("status").filter({ hasText: /\w/ }).waitFor());
      assert.isFalse(yield* asked(() => page.locator("#transfer").isVisible()));
      // Nothing else goes wrong than what is refused here on purpose.
      const { url } = yield* Installation;
      // The browser writes down each of them once more, without its address.
      const isCopy = String.startsWith("Failed to load resource");
      const said = Array.filter(problems, (problem) => !isCopy(problem));
      assert.deepStrictEqual(Array.map(said, String.replace(url, "")), [
        "409 POST /api/registration/order",
        "409 PUT /api/sessions/customer/code",
      ]);
    }).pipe(Effect.scoped),
  );
});
