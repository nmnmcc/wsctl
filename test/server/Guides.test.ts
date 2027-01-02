/** What the guides have programs send, sent from a shell to wsctl as it stands there, by whoever copies it. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect serves with what this makes.
import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { ne } from "drizzle-orm";
import { Array, Effect, FileSystem, Layer, Path, pipe, Record, Redacted, String } from "effect";
import { HttpServer } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import * as Amount from "#domain/Amount";
import { Share } from "#domain/Rate";
import { GroupTerms } from "#domain/Terms";
import { CurrencyCode } from "#domain/Text";
import * as Accounts from "#server/Accounts";
import * as Categories from "#server/Categories";
import * as Currencies from "#server/Currencies";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Downloads from "#server/Downloads";
import { Backend } from "#server/http/Backend";
import * as Keys from "#server/Keys";
import { inquiry, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import * as ServiceList from "#server/ServiceList";

import { statement } from "../support/bank.ts";
import { patiently } from "../support/calls.ts";
import { addAdmin } from "../support/desk.ts";
import { ended } from "../support/program.ts";
import * as World from "../support/world.ts";

const services = Backend.layer.pipe(
  Layer.provideMerge(NodeHttpServer.layer(createServer, { port: 0, host: "localhost" })),
  Layer.provideMerge(World.layer),
);

const euro = CurrencyCode.make("EUR");

/** The shell says what it runs, stops at the first call that is refused, and with what was answered then. */
const beginning = `set -xeuo pipefail
curl() { command curl --fail-with-body --silent --show-error "$@"; }
`;

/** What whoever copies a sample fills in themselves. */
const isTheirs = (line: string) => /^(?:export )?\w+=(?:…|https:\/\/my\.example\.com)$/.test(line);

/** The samples of a guide that call wsctl, as one program. */
const samplesIn = (guide: string) =>
  pipe(
    Array.fromIterable(String.matchAll(/^```bash\n([^]*?)^```$/gm)(guide)),
    Array.map(([, sample = ""]) => sample),
    Array.filter(String.includes("$WSCTL")),
  );

/** Something of each kind that the samples name. */
const furnished = Effect.gen(function* () {
  // The guides name days of the year in which they were written.
  yield* World.setDay("2026-12-31");
  yield* World.setRules({ entryLinks: true, customerKeys: true });
  yield* Payments.saveGateway({
    name: "banktransfer",
    enabled: true,
    settings: { holder: "Example Hosting", account: "DE02120300000000202051", bank: "", bic: "", instructions: {} },
  });
  const productId = yield* World.addProduct({ prices: { monthly: 1000 }, values: { requireDomain: true } });
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* writer.insert(tables.currencies).values({ code: euro, decimals: 2, rate: 0.5 });
      const price = { price: Amount.Amount.make(900), setupFee: Amount.zero };
      yield* writer.insert(tables.prices).values({ productId, currency: euro, cycle: "monthly", ...price });
      yield* writer.delete(tables.prices).where(ne(tables.prices.currency, euro));
    }),
  );
  yield* operation(Currencies.makeStandard(euro));
  return productId;
});

layer(services, { buildPerTest: true })("The samples of the guides", (test) => {
  test.effect("do what stands beside them", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const productId = yield* furnished;
      const { id: customerId } = yield* World.addCustomer("Ada", { currency: euro });
      yield* World.order(customerId, { products: [World.cartProduct(productId)] });
      const [service] = (yield* inquiry(ServiceList.list({ customerId }))).entries;
      const categoryId = yield* operation(
        Categories.add({ parentId: null, name: { en: "Tools" }, readers: "customers", position: 0 }),
      );
      const downloadId = yield* operation(
        Downloads.add({
          categoryId,
          title: { en: "Tool" },
          body: {},
          access: { _tag: "Owners", products: [productId] },
          position: 0,
          version: World.version,
        }),
      );
      const groupId = yield* operation(
        Accounts.addGroup({
          name: "Resellers",
          discount: Share.make(0),
          hourlyRate: null,
          ...Record.map(GroupTerms.fields, () => false),
        }),
      );
      const { key } = yield* operation(
        Keys.addForStaff(yield* addAdmin("Ada"), {
          description: "Shop",
          permissions: ["all"],
          networks: [],
          days: null,
        }),
      );
      const theirs = yield* World.onAccount(
        customerId,
        Keys.addForCustomer((yield* World.ownerOf(customerId)).id, {
          description: "Shop",
          permissions: ["billing"],
          mayChange: false,
          networks: [],
          days: null,
        }),
      );

      const { answer } = yield* Backend;
      const server = yield* HttpServer.HttpServer;
      yield* HttpServer.serveEffect(answer);
      // Secure cookies go to this host without encryption, and to no other.
      const url = pipe(HttpServer.formatAddress(server.address), String.replace(/127\.0\.0\.1|\[::1?\]/, "localhost"));

      const place = yield* files.makeTempDirectoryScoped();
      yield* files.writeFile(path.join(place, "statement.xml"), statement([], "EUR"));
      yield* files.writeFileString(path.join(place, "tool.zip"), "a tool");
      yield* files.makeDirectory(path.join(place, "moving"));
      yield* files.writeFileString(path.join(place, "moving/customers.csv"), "id,name,email\n1,Kim,kim@example.org\n");
      yield* files.writeFileString(path.join(place, "moving/services.csv"), "id,customer,product\n");

      const guides = yield* Effect.forEach(["api", "moving-in", "billing"], (name) =>
        files.readFileString(`docs/${name}.md`),
      );
      const program = pipe(
        Array.flatMap(guides, samplesIn),
        Array.join("\n"),
        String.split("\n"),
        Array.filter((line) => !isTheirs(line)),
        Array.join("\n"),
      );
      const run = yield* spawner.spawn(
        ChildProcess.make("bash", ["-c", `${beginning}${program}`], {
          cwd: place,
          extendEnv: true,
          env: {
            WSCTL: url,
            KEY: Redacted.value(key),
            CUSTOMER_KEY: Redacted.value(theirs.key),
            PRODUCT: productId,
            DOWNLOAD: downloadId,
            GROUP: groupId,
            SERVICE: service?.id ?? "",
          },
        }),
      );
      const { code, err, out } = yield* patiently(ended(run));
      // The last calls, and what the very last one got for an answer.
      const [calls, answers] = Array.map([err, out], (text) =>
        Array.join(Array.takeRight(String.split(String.trim(text), "\n"), 4), "\n"),
      );
      assert.strictEqual(code, 0, `${calls}\n${answers}`);
    }).pipe(Effect.scoped),
  );
});
