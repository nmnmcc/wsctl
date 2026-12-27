import { assert, layer } from "@effect/vitest";
import type { Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Schema, String } from "effect";

import { virtualmin } from "../src/Virtualmin.ts";

const { account, play, server } = Panels;

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const written = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const json = (body: object): Reply => ({ headers: { "Content-Type": "application/json" }, body: written(body) });

const entry = (name: string, destination: string, values: Readonly<Record<string, string>> = {}) => ({
  name,
  values: {
    destination: [destination],
    type: [values["type"] ?? "Redirect"],
    "sub-path_handling": [values["below"] ?? "Keep sub-paths"],
    ...(values["code"] !== undefined && { code: [values["code"]] }),
    ...(values["host"] !== undefined && { limit_to_hostname: [values["host"]] }),
  },
});

const everything = "^/(?!\\.well-known)";
const kept = [
  entry("/catalogue", "https://shop.example.org/2027", { code: "301" }),
  entry("/news", "https://example.org/news", { below: "Exact path only" }),
  entry(everything, "https://example.org/start/$1", { below: "Ignore sub-paths", code: "302" }),
  entry("/files", "/home/joshop/files", { type: "Alias" }),
  entry("/mail", "https://example.org", { host: "webmail.example.com" }),
  entry("/shop", "https://example.org", { below: "Ignore sub-paths" }),
];

const redirect = (path: string, url: string, isPermanent: boolean, withRest = true): Panel.SiteRedirect => ({
  path,
  url: new URL(url),
  isPermanent,
  withRest,
});

/** What was asked of a program that changes something. */
const changeOf = ({ body }: Received) => {
  const parameters = new URLSearchParams(body);
  return Array.filter([...parameters], ([name]) => !Array.contains(["domain", "json", "multiline"], name));
};

/** The redirects of an account at a Virtualmin that has some. */
const open = Effect.fnUntraced(function* (owner = "joshop") {
  const { driver, received } = yield* play(virtualmin, ({ body }) => {
    const program = new URLSearchParams(body).get("program");
    if (program === "list-domains") {
      return json({ status: "success", data: [{ name: "example.com", values: { username: [owner] } }] });
    }
    return json(program === "list-redirects" ? { status: "success", data: kept } : { status: "success", output: "" });
  });
  const { redirects } = yield* driver.open(server, { plan: "Default Plan" });
  return {
    redirects: yield* Effect.orDie(Effect.fromNullishOr<Panel.PanelRedirects | undefined>(redirects)),
    changes: Effect.map(received, (all) =>
      Array.filter(
        Array.map(all, changeOf),
        (parameters) =>
          !Array.some(parameters, ([name, value]) => name === "program" && String.startsWith("list-")(value)),
      ),
    ),
  };
});

layer(database())("The redirects at Virtualmin", (it) => {
  it.effect("are listed as far as they can be made here, that of the whole website under its pattern", () =>
    Effect.gen(function* () {
      const { redirects } = yield* open();
      assert.deepStrictEqual(yield* redirects.all(account), [
        redirect("/catalogue", "https://shop.example.org/2027", true),
        redirect("/news", "https://example.org/news", false, false),
        redirect("/", "https://example.org/start", false),
      ]);
      const { changes, redirects: foreign } = yield* open("somebody");
      const failure = yield* failureOf(foreign.remove(account, redirect("/catalogue", "https://example.org", true)));
      assert.strictEqual(failure.reason, "Refused");
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("come and go, and never two of one path", () =>
    Effect.gen(function* () {
      const { changes, redirects } = yield* open();
      yield* redirects.add(account, redirect("/old", "https://example.org/new", true));
      yield* redirects.add(account, redirect("/old.html", "https://example.org/", false, false));
      yield* redirects.remove(account, redirect("/", "https://example.org/start", false));
      assert.deepStrictEqual(yield* changes, [
        [
          ["program", "create-redirect"],
          ["path", "/old"],
          ["redirect", "https://example.org/new"],
          ["code", "301"],
        ],
        [
          ["program", "create-redirect"],
          ["path", "/old.html"],
          ["redirect", "https://example.org/"],
          ["exact", ""],
          ["code", "302"],
        ],
        [
          ["program", "delete-redirect"],
          ["path", everything],
        ],
      ]);
      const taken = yield* failureOf(redirects.add(account, redirect("/files", "https://example.org", true)));
      assert.strictEqual(taken.reason, "Refused");
      const unknown = yield* failureOf(redirects.remove(account, redirect("/shop", "https://example.org", true)));
      assert.strictEqual(unknown.reason, "Refused");
    }),
  );

  it.effect("lead a whole website on without what certificates need", () =>
    Effect.gen(function* () {
      const { driver, received } = yield* play(virtualmin, ({ body }) => {
        const program = new URLSearchParams(body).get("program");
        return json({
          status: "success",
          data: program === "list-domains" ? [{ name: "example.com", values: { username: ["joshop"] } }] : [],
        });
      });
      const { redirects } = yield* driver.open(server, { plan: "Default Plan" });
      yield* redirects?.add(account, redirect("/", "https://example.org/start/", true)) ?? Effect.void;
      const last = Array.last(Array.map(yield* received, changeOf));
      assert.deepInclude(last, {
        value: [
          ["program", "create-redirect"],
          ["path", everything],
          ["redirect", "https://example.org/start/$1"],
          ["regexp", ""],
          ["code", "301"],
        ],
      });
    }),
  );
});
