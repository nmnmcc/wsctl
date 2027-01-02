/** How whoever runs wsctl sets up its backups, has them sealed, and sees whether they are made. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, HashMap, Layer, Redacted, Ref, String } from "effect";

import * as Envelope from "#server/security/Envelope";

import { opened as openedWith } from "../support/seals.ts";
import { SftpServer, user } from "../support/sftp.ts";
import { asked, listenTo, narrow, obstacles, opened, wide } from "./person.ts";
import { at, looks, Office, services } from "./walk.ts";

layer(Layer.provideMerge(SftpServer.layer, services), { timeout: "2 minutes", excludeTestServices: true })(
  "The backups",
  (it) => {
    // No backup is under way yet, which would change the page while somebody looks at it.
    it.effect("are sealed once somebody has shown the private key, which never leaves their browser", () =>
      Effect.gen(function* () {
        const page = yield* opened(yield* Office);
        const problems = listenTo(page);
        const sent = Array.empty<string>();
        page.on("request", (request) => sent.push(`${request.url()} ${request.postData() ?? ""}`));
        const inFront = page.locator("dialog[open]");
        const open = asked(() => page.getByRole("link", { name: "Encryption", exact: true }).click());
        const press = (name: string) => asked(() => inFront.getByRole("button", { name, exact: true }).first().click());
        const fill = (label: string, value: string) =>
          asked(() => inFront.getByRole("textbox", { name: label }).fill(value));
        const closed = asked(() => inFront.waitFor({ state: "detached" }));
        yield* asked(() => page.setViewportSize(narrow));

        yield* asked(() => page.goto(at("/admin/backups"), { waitUntil: "networkidle" }));
        yield* open;
        yield* press("Create key pair");
        const identity = yield* asked(() => inFront.getByText(/^AGE-SECRET-KEY-1/u).innerText());
        yield* looks(page, problems);
        yield* press("Private key stored");
        yield* asked(() => inFront.getByRole("textbox", { name: "Private key" }).waitFor());
        assert.notInclude(yield* asked(() => page.content()), identity, "it has to come from where it is kept");

        const other = yield* Envelope.keyLike("");
        const unlike = "Private key misspelled, or of another key pair";
        yield* Effect.forEach([Redacted.value(other.identity), String.slice(0, -1)(identity), "a note"], (wrong) =>
          Effect.gen(function* () {
            yield* fill("Private key", wrong);
            yield* press("Confirm");
            yield* asked(() => inFront.getByText(unlike).waitFor());
            const typed = yield* asked(() => inFront.getByRole("textbox", { name: "Private key" }).inputValue());
            assert.strictEqual(typed, wrong, "one wrong letter can be corrected");
          }),
        );
        yield* looks(page, problems);
        // All of the file can be pasted.
        yield* fill("Private key", `# created: 2026-12-21T03:00:00Z\n# public key: age1…\n${identity}\n`);
        yield* press("Confirm");
        yield* closed;

        // The same key once more, and then another one, both with `age` somewhere else.
        const answer = Effect.fnUntraced(function* (key: Pick<Envelope.Key, "identity">) {
          yield* press("Show command");
          const command = yield* asked(() => inFront.locator("pre").innerText());
          const sealed = /-----BEGIN[^]*-----END AGE ENCRYPTED FILE-----/u.exec(command)?.[0] ?? "";
          yield* fill("Response", yield* openedWith(sealed, key));
          yield* looks(page, problems);
          yield* asked(() => inFront.getByRole("button", { name: "Confirm", exact: true }).last().click());
          yield* closed;
        });
        const withAge = asked(() => inFront.getByText("With age on another computer").click());
        yield* open;
        yield* withAge;
        yield* answer({ identity: Redacted.make(identity) });
        yield* open;
        yield* press("Use another key");
        yield* withAge;
        yield* fill("Public key for encryption", other.recipient);
        yield* answer(other);
        yield* open;
        yield* asked(() => inFront.getByText(String.takeLeft(16)(other.recipient)).waitFor());
        yield* looks(page, problems);

        yield* press("Turn off encryption");
        yield* asked(() => page.getByRole("alertdialog").getByRole("button", { name: "Turn off encryption" }).click());
        yield* asked(() => page.locator("dialog[open]").waitFor({ state: "detached" }));
        const secrets = [identity, Redacted.value(other.identity), "AGE-SECRET-KEY"];
        assert.isEmpty(Array.filter(sent, (one) => Array.some(secrets, (secret) => String.includes(secret)(one))));
        assert.isAbove(Array.filter(sent, String.includes("/backups/seal")).length, 5);
        assert.deepStrictEqual(problems, []);
      }).pipe(Effect.scoped),
    );

    it.effect("go to a server once it is tried, and the page says how each was made or why it was not", () =>
      Effect.gen(function* () {
        const server = yield* SftpServer;
        const page = yield* opened(yield* Office);
        const problems = listenTo(page);
        const inFront = page.locator("dialog[open]");
        const press = (name: string) => asked(() => page.getByRole("button", { name, exact: true }).click());
        const pressInFront = (name: string) => asked(() => inFront.getByRole("button", { name, exact: true }).click());
        const fill = (label: string, value: string) =>
          asked(() => inFront.getByRole("textbox", { name: label }).first().fill(value));
        const row = (name: RegExp) => asked(() => page.getByRole("row", { name }).waitFor());
        yield* asked(() => page.setViewportSize(wide));

        yield* asked(() => page.goto(at("/admin/backups"), { waitUntil: "networkidle" }));
        yield* asked(() => page.getByText("No backups", { exact: true }).waitFor());
        yield* asked(() => page.getByRole("link", { name: "Backup settings" }).click());
        yield* asked(() => inFront.getByRole("radio", { name: "SFTP server" }).check());
        yield* pressInFront("Create key");
        const line = yield* asked(() => inFront.getByText(/^ssh-ed25519 /u).innerText());
        yield* server.authorize(line);
        yield* fill("Server", "127.0.0.1");
        yield* fill("Port", `${server.port}`);
        yield* fill("Username", user);
        yield* fill("Folder", "backups");
        yield* fill("Fingerprint of the server", server.hostKey);
        yield* fill("Days to keep", "7");

        // What is tried is what is filled in, though nothing of it is saved yet.
        yield* pressInFront("Test");
        yield* asked(() => page.getByText("Destination works").waitFor());
        assert.deepStrictEqual(yield* obstacles(page), []);
        yield* asked(() => page.setViewportSize(wide));
        yield* pressInFront("Save");
        yield* asked(() => inFront.waitFor({ state: "detached" }));

        yield* press("Back up now");
        yield* row(/ Verified .* Download: /u);
        const label = yield* asked(() =>
          page
            .getByRole("button", { name: /^Download: /u })
            .first()
            .getAttribute("aria-label"),
        );
        // The daily work can be at another one by then, so there may be more than this.
        const name = String.replace("Download: ", "")(label ?? "");
        assert.isTrue(HashMap.has(yield* Ref.get(server.files), `backups/${name}`));

        yield* Ref.set(server.trouble, "full");
        yield* press("Back up now");
        yield* asked(() => page.getByRole("heading", { name: "Last attempt" }).waitFor());
        yield* row(/^Writing Failed/u);
        yield* row(/^Verification Not run/u);
        assert.deepStrictEqual(yield* obstacles(page), []);
        assert.deepStrictEqual(problems, []);
      }).pipe(Effect.scoped),
    );
  },
);
