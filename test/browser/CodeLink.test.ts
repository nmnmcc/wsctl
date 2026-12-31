/** The page behind a link to the transfer code of a domain, which whoever has the link reads without signing in. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, obstacles, opened, settled, visitor, wide } from "./person.ts";
import { services } from "./walk.ts";

const domain = "schmidt-und-toechter.org";
const secret = "EPP-1234";

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("A link to a transfer code", (it) => {
  it.effect("says of which domain it is, and shows the code only once somebody asks for it", () =>
    Effect.gen(function* () {
      const { codeLinkFor, url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB", viewport: wide }));
      const problems = listenTo(page);
      // No registrar is connected here, so what one tells is put in.
      yield* asked(() => page.route("**/api/code-links/*/code", (route) => route.fulfill({ json: { code: secret } })));
      const link = yield* codeLinkFor(domain);
      yield* asked(() => page.goto(link, { waitUntil: "networkidle" }));
      const main = page.locator("main");
      yield* asked(() => main.getByText(domain).waitFor());
      assert.notInclude(yield* asked(() => main.innerText()), secret);
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => main.getByRole("button", { name: "Show transfer code" }).click());
      yield* asked(() => main.getByText(secret).waitFor());
      yield* settled(page);
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );
});
