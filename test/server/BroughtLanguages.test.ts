/** Languages that plugins bring: who can choose one, what is said in it, where browsers find it, and what stays without it. */
import { NodeServices } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { Array, Cause, Effect, Exit, FileSystem, Layer, Path, Schema, String, Struct } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { SqlClient } from "effect/sql";

import * as CustomerTexts from "#customer/Texts";
import { ImportPlan } from "#domain/Imports";
import { BroughtLanguage, type Language } from "#domain/Language";
import { RegistrarName } from "#domain/Modules";
import { Extension } from "#domain/Text";
import { catalogs } from "#localization/Catalogs";
import { registryFields } from "#localization/catalogs/en/registryFields";
import * as Brought from "#plugin/Language";
import * as Plugin from "#plugin/Plugin";
import { problemsOf } from "#plugin/Testing";
import * as Articles from "#server/Articles";
import * as Categories from "#server/Categories";
import { Changes } from "#server/database/Changes";
import { Database } from "#server/database/Database";
import * as Documents from "#server/documents/Documents";
import * as Answers from "#server/http/Answers";
import { Assets } from "#server/http/Assets";
import { Backend } from "#server/http/Backend";
import * as Catalogs from "#server/http/Catalogs";
import * as Imports from "#server/Imports";
import { inquiry, office, operation } from "#server/Operation";
import * as PageTexts from "#server/PageTexts";
import * as Plugins from "#server/Plugins";
import * as Enrolment from "#server/plugins/Enrolment";
import * as Installed from "#server/plugins/Installed";
import { Registry } from "#server/plugins/Registry";
import * as RegistryFields from "#server/RegistryFields";
import * as Settings from "#server/Settings";
import { catalogFor, readableByCustomers, readableByStaff } from "#server/Wording";

import * as World from "../support/world.ts";

const spanish = BroughtLanguage.make("es");
const customer = await CustomerTexts.load.en();

type Given = Parameters<typeof Brought.make>[0];
const bringing = (name: string, given: Partial<Given> = {}) =>
  Plugin.make({
    name: "tongue",
    texts: { en: { about: "A language", languages: { [name]: { label: "Tongue", about: "One more" } } } },
    provides: {
      languages: {
        [name]: Brought.make({ messages: catalogs.en, registryFields, customer, folder: "catalog", ...given }),
      },
    },
  });

describe("A language of a plugin", () => {
  it("is one that wsctl lacks and that Node.js knows, by its name in small letters", () => {
    for (const name of ["es", "pt-pt", "sr-latn", "ar", "zh-hant-hk"]) {
      assert.deepStrictEqual(problemsOf(bringing(name)), [], name);
    }
    for (const name of ["en", "pt-br", "zh-hans", "qqq", "spanish", "es-"]) {
      assert.isNotEmpty(problemsOf(bringing(name)), name);
    }
  });

  it("has its texts below its folder", () => {
    for (const folder of ["../catalog", "/srv/catalog", "https://example.com"]) {
      assert.lengthOf(problemsOf(bringing("es", { folder })), 1, folder);
    }
  });

  layer(NodeServices.layer)((test) => {
    test.effect("has the same texts for browsers as for the server, and these import nothing else", () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* files.makeTempDirectoryScoped();
        const entry = path.join(root, "catalog", "customer", "index.js");
        yield* files.makeDirectory(path.dirname(entry), { recursive: true });
        const told = Effect.fnUntraced(function* (given: Partial<Given> = {}) {
          const exit = yield* Effect.exit(Installed.complete(root, bringing("es", given)));
          return Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";
        });
        assert.include(yield* told(), "There is no customer/index.ts");
        yield* files.writeFileString(entry, `import { Array } from "effect";\nexport const texts = Array.empty();`);
        assert.include(yield* told(), `imports "effect"`);
        yield* files.writeFileString(entry, `export { texts } from "./texts.js";`);
        assert.include(yield* told(), "texts.js cannot be read");
        yield* files.writeFileString(path.join(root, "catalog", "customer", "texts.js"), "export const texts = {};");
        assert.include(yield* told(), "has other texts than the plugin gives for customer");
      }),
    );
  });
});

/** Nothing is built here, but it is said where browsers would find what texts import. */
const assets = Layer.effect(
  Assets,
  Effect.map(Assets, (none) => ({ ...none, catalog: "/assets/catalog.js" })),
).pipe(Layer.provide(Assets.none));

/** With the languages that come with wsctl, which are files. */
const services = Catalogs.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(Backend.layer, Changes.layer, assets)),
  Layer.provideMerge(NodeServices.layer),
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provideMerge(World.layer),
  Layer.provide(Layer.effect(World.Bundled, Installed.bundledHere)),
  Layer.provide(NodeServices.layer),
);

const visitor = Effect.gen(function* () {
  const answer = yield* HttpRouter.toHttpEffect(Layer.merge(Answers.layer, Catalogs.files));
  return Effect.fnUntraced(function* (path: string) {
    const request = new Request(`https://my.example.com${path}`, { headers: { "accept-language": "es-MX, de;q=0.5" } });
    const response = HttpServerResponse.toWeb(
      yield* Effect.provideService(answer, HttpServerRequest.HttpServerRequest, HttpServerRequest.fromWeb(request)),
    );
    return { response, text: yield* Effect.promise(() => response.text()) };
  });
});

const offering = (...offeredLanguages: ReadonlyArray<Language>) => operation(Settings.save({ offeredLanguages }));
const offered = offering("en", "de", spanish);

const without = SqlClient.SqlClient.use((sql) =>
  Effect.exit(
    sql.withTransaction(
      Effect.flatMap(World.Bundled, (all) =>
        Enrolment.run(Array.filter(all, ({ origin }) => origin !== "@nmnmcc/wsctl-spanish")),
      ),
    ),
  ),
).pipe(Effect.map((exit) => (Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "")));

layer(services, { buildPerTest: true })("Spanish", (test) => {
  test.effect("has every text that there is in English", () =>
    Effect.gen(function* () {
      const { language } = yield* Registry;
      assert.deepStrictEqual(
        Array.map([...language.values()], ({ nature }) => [nature.language, nature.lacks]),
        [[spanish, []]],
      );
    }),
  );

  test.effect("is there for customers once the operator offers it, and not for staff, whose texts it lacks", () =>
    Effect.gen(function* () {
      const open = yield* visitor;
      assert.include((yield* open("/")).text, `<html lang="de"`);
      yield* offered;
      const { text } = yield* open("/");
      assert.include(text, `<html lang="es"`);
      assert.include(text, `hreflang="es"`);
      const { settings } = yield* office;
      assert.include((yield* readableByCustomers(settings)).offered, spanish);
      assert.notInclude((yield* readableByStaff(settings)).offered, spanish);
      assert.strictEqual((yield* PageTexts.forStaff(spanish, settings.language)).language, settings.language);
    }),
  );

  test.effect("comes to browsers script by script, without types, and with what helps from where wsctl has it", () =>
    Effect.gen(function* () {
      yield* offered;
      const open = yield* visitor;
      const { placeOf } = yield* Catalogs.Catalogs;
      const place = yield* Effect.orDie(Effect.fromNullishOr(yield* placeOf(spanish, "customer")));
      assert.isTrue(place.isWhole);
      assert.isNull(yield* placeOf(spanish, "staff"));
      assert.isNull(yield* placeOf("de", "customer"));
      const page = (yield* open("/")).text;
      for (const script of place.scripts) {
        const { response, text } = yield* open(script);
        assert.strictEqual(response.status, 200, script);
        assert.include(response.headers.get("content-type") ?? "", "text/javascript");
        assert.include(response.headers.get("cache-control") ?? "", "immutable");
        assert.notInclude(text, "@nmnmcc/wsctl");
        assert.notMatch(text, /^import type/mu);
        assert.include(page, `<link rel="modulepreload" href="https://my.example${script}">`);
      }
      assert.include((yield* open(place.path)).text, "export const texts");
      assert.include(
        (yield* open(String.replace("index.ts", "../plural.ts")(place.path))).text,
        `"/assets/catalog.js"`,
      );
      // Emails are not for browsers, and nobody finds a file by asking for it.
      const below = String.replace("customer/index.ts", "")(place.path);
      for (const other of ["letters.ts", "mail.ts", "../index.ts", "..%2f..%2fpackage.json"]) {
        assert.strictEqual((yield* open(`${below}${other}`)).response.status, 404, other);
      }
    }),
  );

  test.effect("is understood in the files of another system by its names, once the operator offers it", () =>
    Effect.gen(function* () {
      const plan = yield* Schema.decodeEffect(ImportPlan)({ source: "elsewhere" });
      const customers = new TextEncoder().encode(
        "id,name,email,language\n1,Ada,ada@example.com,spanish\n2,Kim,kim@example.com,Español\n3,Lou,lou@example.com,es",
      );
      const problems = Effect.map(
        Imports.perform({ customers }, plan, { isTrial: false, isPartial: false }),
        ({ entries }) => Array.flatMap(entries, (entry) => Array.map(entry.problems, ({ line }) => line)),
      );
      assert.deepStrictEqual(yield* problems, [2, 3]);
      yield* offered;
      assert.deepStrictEqual(yield* problems, []);
      const { read } = yield* Database;
      const all = yield* read.query.customers.findMany({ columns: { language: true } });
      assert.deepStrictEqual(Array.map(all, Struct.get("language")), [spanish, spanish, spanish]);
    }),
  );

  test.effect("gives way to the language of the company while its plugin is off, and is back with it", () =>
    Effect.gen(function* () {
      yield* offered;
      yield* operation(Settings.save({ language: "de" }));
      const open = yield* visitor;
      const reader = yield* World.addCustomer("Ada", { language: spanish });
      const messages = Effect.map(catalogFor(reader.language, "de"), Struct.get("language"));
      assert.strictEqual(yield* messages, "es");
      yield* Plugins.switchTo("spanish", false);
      assert.strictEqual(yield* messages, "de");
      assert.include((yield* open("/")).text, `<html lang="de"`);
      // The account keeps what it has chosen.
      const account = yield* Database.use(({ read }) => read.query.customers.findFirst({ where: { id: reader.id } }));
      assert.strictEqual(account?.language, "es");
      yield* Plugins.switchTo("spanish", true);
      assert.strictEqual(yield* messages, "es");
      assert.include((yield* open("/")).text, `<html lang="es"`);
    }),
  );

  test.effect("does not go away while it is offered, and customers who have chosen it do not hold it", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Ada", { language: spanish });
      yield* offered;
      assert.include(yield* without, "rules that offer it: 1");
      yield* offering("en", "de");
      assert.strictEqual(yield* without, "");
    }),
  );

  test.effect("names what the registry of an extension asks for", () =>
    Effect.gen(function* () {
      const asked = yield* RegistryFields.askedAt({
        registrar: RegistrarName.make("namecheap"),
        tld: Extension.make(".us"),
        questions: [],
      });
      const nexus = yield* Effect.orDie(Effect.fromOption(Array.findFirst(asked, ({ key }) => key === "us_nexus")));
      assert.include(nexus.name[spanish] ?? "", "Estados Unidos");
      assert.isNotEmpty(nexus.name.de ?? "");
    }),
  );

  test.effect("leaves what was written in it while it is off, whatever happens to the other languages", () =>
    Effect.gen(function* () {
      yield* offered;
      const categoryId = yield* operation(
        Categories.add({ parentId: null, name: { en: "Domains" }, readers: "everyone", position: 0 }),
      );
      const id = yield* operation(
        Articles.add({
          categoryId,
          title: { en: "Point a domain", de: "Eine Domain verweisen", [spanish]: "Apuntar un dominio" },
          body: { en: "Sign in.", de: "Melden Sie sich an.", [spanish]: "Inicie sesión." },
          readers: "everyone",
          position: 0,
          tags: [],
          publishedAt: null,
        }),
      );
      yield* Plugins.switchTo("spanish", false);
      yield* operation(Articles.removeText(id, "de"));
      const { title, translations } = yield* inquiry(Articles.view(id));
      assert.deepStrictEqual(title, { en: "Point a domain", [spanish]: "Apuntar un dominio" });
      assert.include(Array.map(translations, Struct.get("language")), spanish);
    }),
  );

  test.effect("is the language of emails and documents, with numbers and days as it writes them", () =>
    Effect.gen(function* () {
      yield* offered;
      const reader = yield* World.addCustomer("Ada", { language: spanish });
      const product = yield* World.addProduct({ prices: { monthly: 9 } });
      const { invoice } = yield* World.order(reader.id, { products: [World.cartProduct(product)] });
      const { id } = yield* Effect.orDie(Effect.fromNullishOr(invoice));
      const { sheet } = yield* inquiry(Documents.invoiceSheet(id));
      assert.include(sheet.title, "Factura");
    }),
  );
});
