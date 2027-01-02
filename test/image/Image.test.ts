/**
 * The image with compose.yaml, as whoever follows the guide has them: from two files to a site that is set up, to the next
 * version, and back, and from a backup to the same site. That needs Docker, and only happens if `WSCTL_TEST_IMAGE` names an image.
 */
import { NodeHttpClient, NodeServices } from "@effect/platform-node";
import { assert, layer, type TestContext } from "@effect/vitest";
import {
  Array,
  Config,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Schedule,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { Examination, Status } from "#domain/Health";

import packageJson from "../../package.json" with { type: "json" };
import { ended, freePort } from "../support/program.ts";

const [, pnpm = ""] = String.split(packageJson.packageManager, "@");

const examined = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(Examination)));
const told = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(Status)));

const docker = Effect.fnUntraced(function* (
  args: ReadonlyArray<string>,
  options: Pick<ChildProcess.CommandOptions, "cwd" | "stdin"> = {},
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  // For Compose, a variable in the environment counts more than the same in `.env`.
  const env = yield* Config.all({ PATH: Config.String("PATH"), HOME: Config.String("HOME") });
  return yield* Effect.flatMap(
    spawner.spawn(ChildProcess.make("docker", args, { stdin: "ignore", env, extendEnv: false, ...options })),
    ended,
  );
}, Effect.scoped);

/** Docker does what it is told, and answers what it says. */
const does = (...given: Parameters<typeof docker>) =>
  Effect.map(docker(...given), ({ code, err, out }) => {
    assert.strictEqual(code, 0, `docker ${Array.join(given[0], " ")}\n${out}\n${err}`);
    return out;
  });

/** The version after this one, as an image. Its migration is all that it has more. */
const nextFrom = (image: string, statement: string) => `
FROM ${image}
USER root
WORKDIR /opt/wsctl
RUN npm pkg set version=99.0.0 && mkdir drizzle/29990101000000_nicknames \\
  && echo '${statement}' > drizzle/29990101000000_nicknames/migration.sql
USER node
WORKDIR /var/lib/wsctl
`;

/** An installation of an image in a directory of its own, whose containers and volumes are gone after it. */
const installation = Effect.fnUntraced(function* (given: string) {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const port = yield* freePort;
  const image = `wsctl-trial-${port}`;
  const directory = yield* files.makeTempDirectoryScoped();
  const compose = (...args: ReadonlyArray<string>) => docker(["compose", ...args], { cwd: directory });
  /** The same with a file of this directory as the standard input. */
  const composeWith = (file: string, ...args: ReadonlyArray<string>) =>
    does(["compose", ...args], { cwd: directory, stdin: Stream.orDie(files.stream(path.join(directory, file))) });
  const composes = (...args: ReadonlyArray<string>) => does(["compose", ...args], { cwd: directory });
  const url = `https://localhost:${port}`;
  /** What whoever runs it writes into `.env`. */
  const want = (version: string) =>
    files.writeFileString(
      path.join(directory, ".env"),
      `COMPOSE_PROJECT_NAME=${image}\nWSCTL_URL=${url}\nWSCTL_VERSION=${version}\nWSCTL_BACKUP_DIR=/tmp\n`,
    );

  yield* files.copyFile("compose.yaml", path.join(directory, "compose.yaml"));
  // No image of wsctl comes from elsewhere, and only this machine gets to the port.
  yield* files.writeFileString(
    path.join(directory, "compose.override.yaml"),
    `services:
  wsctl: &own
    image: ${image}:\${WSCTL_VERSION}
    pull_policy: never
  migrate: *own
  caddy:
    ports: !override
      - 127.0.0.1:${port}:${port}
`,
  );
  yield* want("now");
  yield* Effect.acquireRelease(
    Effect.gen(function* () {
      yield* does(["tag", given, `${image}:now`]);
      yield* Effect.forEach(
        [
          ["next", "alter table admins add column nickname text;"],
          ["broken", "alter table admins add column number int not null;"],
        ] as const,
        ([version, statement]) =>
          does(["build", "--quiet", `--tag=${image}:${version}`, "-"], {
            stdin: Stream.encodeText(Stream.make(nextFrom(`${image}:now`, statement))),
          }),
      );
    }),
    () => Effect.orDie(does(["image", "rm", `${image}:now`, `${image}:next`, `${image}:broken`])),
  );
  yield* Effect.addFinalizer(() =>
    Effect.orDie(composes("--profile=updates", "down", "--volumes", "--remove-orphans")),
  );
  return { compose, composes, composeWith, url, want };
});

const password = "correct horse battery";

/** What takes a machine some time is looked at until it is there. */
const eventually = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.retry(effect, { schedule: Schedule.spaced("500 millis"), times: 240 });

const tried = Effect.fnUntraced(function* (image: string) {
  const { compose, composes, composeWith, url, want } = yield* installation(image);
  yield* composes("up", "--detach");

  const link = yield* eventually(
    Effect.flatMap(composes("logs", "--no-log-prefix", "wsctl"), (log) =>
      Effect.fromOption(Array.findFirst(String.split(log, /\s+/), String.startsWith(`${url}/admin/installation/`))),
    ),
  );
  // The web server signs for this name itself, as nobody else would.
  const authority = yield* eventually(composes("exec", "caddy", "cat", "/data/caddy/pki/authorities/local/root.crt"));
  const client = yield* Layer.build(NodeHttpClient.layerUndiciOptions({ connect: { ca: authority } }));
  const send = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.provideContext(HttpClient.execute(request), client);
  const page = (address: string) => Effect.map(send(HttpClientRequest.get(address)), ({ status }) => status);
  const isServing = Effect.flatMap(send(HttpClientRequest.get(`${url}/healthz`)), HttpClientResponse.filterStatusOk);
  yield* eventually(isServing);
  assert.strictEqual(yield* page(url), 503);
  assert.strictEqual(yield* page(link), 200);
  const setUp = send(
    HttpClientRequest.post(`${url}/api/installation`).pipe(
      HttpClientRequest.setHeader("sec-fetch-site", "same-origin"),
      HttpClientRequest.bodyJsonUnsafe({
        token: Array.lastNonEmpty(String.split(link, "/")),
        company: {
          companyName: "Example Hosting",
          companyAddress: {
            country: "DE",
            area: "",
            locality: "Berlin",
            district: "",
            postcode: "10117",
            sortingCode: "",
            lines: ["Unter den Linden 1"],
          },
          companyTaxId: "",
          language: "en",
          timeZone: "Asia/Tokyo",
          currency: "EUR",
          vatRate: null,
          taxInclusive: true,
          companyEmail: "info@example.com",
        },
        administrator: { name: "Ada", email: "ada@example.com", language: "en", key: { password } },
      }),
    ),
  );
  assert.deepStrictEqual([(yield* setUp).status, (yield* setUp).status], [200, 409]);
  // Staff can come in. Customers see that the store is closed, until staff open it.
  assert.deepStrictEqual([yield* page(`${url}/admin/login`), yield* page(url)], [200, 503]);

  const { checks } = yield* Effect.flatMap(compose("exec", "wsctl", "wsctl", "doctor", "--json"), ({ out }) =>
    examined(out),
  );
  // Nobody has set up yet what the image cannot know.
  assert.deepStrictEqual(
    Array.map(
      Array.filter(checks, ({ ok }) => !ok),
      Struct.get("name"),
    ),
    ["BackupLate", "MailsOnlyLogged", "OneStepOnly"],
  );
  assert.notInclude(yield* composes("exec", "wsctl", "wsctl", "plugins"), "cannot be loaded");
  assert.strictEqual(yield* composes("exec", "wsctl", "pnpm", "--version"), `${pnpm}\n`);

  const sql = (statement: string) =>
    composes("exec", "database", "psql", "--username=wsctl", "--quiet", "--tuples-only", `--command=${statement}`);
  const name = Effect.map(sql("select name from admins"), String.trim);
  const running = composes("ps", "--quiet", "wsctl");
  // It ends with a code of its own, as nobody has said how mails go out.
  const status = Effect.flatMap(compose("exec", "wsctl", "wsctl", "status", "--json"), ({ out }) => told(out));

  const before = yield* running;
  yield* want("broken");
  const failed = yield* compose("run", "--rm", "update", "now");
  assert.notStrictEqual(failed.code, 0);
  assert.include(failed.out + failed.err, "wsctl could not be brought to 99.0.0");
  assert.strictEqual(yield* running, before);
  yield* isServing;

  yield* want("next");
  yield* composes("run", "--rm", "update", "now");
  yield* eventually(isServing);
  const after = yield* status;
  assert.strictEqual(after.program.version, "99.0.0");
  assert("vitals" in after);
  assert.strictEqual(after.vitals.lastUpdate?.from, packageJson.version);

  yield* sql("update admins set name = 'Grace'");
  yield* composes("run", "--rm", "wsctl", "rollback", "--yes");
  yield* want("now");
  yield* composes("up", "--detach");
  yield* eventually(isServing);
  const back = yield* status;
  assert.strictEqual(back.program.version, packageJson.version);
  assert("vitals" in back);
  assert.isNull(back.vitals.lastUpdate);
  assert.strictEqual(yield* name, "Ada");

  // A backup was due at the last full hour, so that one is made at once.
  yield* sql(
    "insert into backup_plan (in_directory, hour, every, keep_days, saved_at) values (true, 0, 1, 7, now() - interval '1 day')",
  );
  const test = sql("select test ->> 'trouble', test -> 'found' ->> 'lost' from backup_runs where test is not null");
  const came = yield* eventually(
    Effect.map(test, String.trim).pipe(
      Effect.filterOrFail(
        (said) => said !== "",
        () => "No backup was tested yet.",
      ),
    ),
  );
  assert.strictEqual(came, "| 0");
  const copies = yield* composes("exec", "wsctl", "ls", "/tmp");
  const copy = yield* Effect.fromOption(
    Array.findFirst(String.split(copies, "\n"), (file) => /^wsctl-.+Z\.tar$/u.test(file)),
  );
  yield* composes("cp", `wsctl:/tmp/${copy}`, "backup.tar");
  yield* composes("stop", "wsctl");
  const anew = "dropdb --force wsctl && createdb --owner=wsctl wsctl";
  yield* composes("exec", "--user=postgres", "database", "sh", "-c", anew);
  yield* composeWith("backup.tar", "run", "--rm", "--no-deps", "--no-TTY", "wsctl", "restore", "-");
  yield* composes("up", "--detach");
  yield* eventually(isServing);
  assert.strictEqual(yield* name, "Ada");
  const restored = yield* status;
  assert("findings" in restored);
  assert.include(Array.map(restored.findings, Struct.get("_tag")), "WorkPaused");
});

/** Names what Node.js compiles for commands that end soon, as they know of no database. */
const compiling = `
for command in serve status work; do
  NODE_DEBUG_NATIVE=COMPILE_CACHE wsctl $command 2>&1 | sed -n 's/^.* code cache for \\(.*\\) was not initialized.*$/\\1/p'
done`;

const ready = Effect.fnUntraced(function* (image: string) {
  const compiled = (...options: ReadonlyArray<string>) =>
    does(["run", "--rm", ...options, "--entrypoint=sh", image, "-c", compiling]);
  assert.include(yield* compiled("--env=NODE_COMPILE_CACHE=/tmp/nothing"), "/src/cli/Serving.ts");
  assert.strictEqual(yield* compiled(), "");
});

const named = Effect.fnUntraced(function* (image: string) {
  const shown = (file: string) => does(["run", "--rm", "--entrypoint=cat", image, `/opt/wsctl/${file}`]);
  assert.include(yield* shown("NOTICES.md"), "https://github.com/google/libaddressinput");
  assert.include(yield* shown("dist/client/licenses.txt"), "Mozilla Public License Version 2.0");
});

/** Does something with the image, if there is one. */
const withImage =
  <E, R>(act: (image: string) => Effect.Effect<void, E, R>) =>
  ({ skip }: TestContext) =>
    Effect.flatMap(
      Config.option(Config.String("WSCTL_TEST_IMAGE")),
      Option.match({
        onNone: () => Effect.sync(() => skip("WSCTL_TEST_IMAGE names no image")),
        onSome: act,
      }),
    );

layer(NodeServices.layer, { excludeTestServices: true })("The image", (it) => {
  it.effect("has compiled what every command loads, so that none of them has to", withImage(ready));

  it.effect("names what others have made, with their licenses", withImage(named));

  it.effect(
    "is set up by a link in its log, goes to the next version and back, and comes back from a backup",
    withImage(tried),
    900_000,
  );
});
