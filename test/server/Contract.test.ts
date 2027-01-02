/** What programs, and those who write them, are told of the API. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Equal, Function, Option, Predicate, Record, Schema, String, Struct } from "effect";
import { HttpEffect, HttpRouter } from "effect/http";
import { HttpApi } from "effect/http-api";

import { CustomerAccess, needOfCustomer, needOfStaff, StaffAccess } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { openapiPath } from "#domain/api/StaffSide";
import { catalogs } from "#localization/Catalogs";
import { unknown } from "#server/http/CallRules";
import * as Contract from "#server/http/Contract";
import { filler } from "#server/http/Examples";
import { Site } from "#server/Site";

import { jsonOf, origin } from "../support/calls.ts";

const Media = Schema.Struct({
  schema: Schema.Record(Schema.String, Schema.Json),
  example: Schema.optionalKey(Schema.Json),
});
const Body = Schema.Struct({
  description: Schema.optionalKey(Schema.String),
  content: Schema.optionalKey(Schema.Record(Schema.String, Media)),
});
const Operation = Schema.Struct({
  operationId: Schema.String,
  summary: Schema.String,
  description: Schema.String,
  tags: Schema.Array(Schema.String),
  security: Schema.Array(Schema.Record(Schema.String, Schema.Json)),
  parameters: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      in: Schema.String,
      description: Schema.optionalKey(Schema.String),
      schema: Schema.Record(Schema.String, Schema.Json),
    }),
  ),
  requestBody: Schema.optionalKey(Body),
  responses: Schema.Record(Schema.String, Body),
});
type Operation = typeof Operation.Type;
const Document = Schema.Struct({
  tags: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.String })),
  paths: Schema.Record(Schema.String, Schema.Record(Schema.String, Operation)),
  components: Schema.Struct({ schemas: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Json)) }),
});

const here = { url: origin, description: "Here" };
const described = Effect.flatMap(Contract.contract(here, unknown), Schema.decodeUnknownEffect(Document));

const operationsOf = ({ paths }: typeof Document.Type): ReadonlyArray<Operation> =>
  Array.flatMap(Record.values(paths), Record.values);

const namesOf = (operations: ReadonlyArray<Operation>, isMeant: Predicate.Predicate<Operation>) =>
  Array.map(Array.filter(operations, isMeant), ({ operationId }) => operationId);

const takesKey = ({ security }: Operation) => Array.some(security, (way) => "key" in way);
const isForPeople = ({ description }: Operation) => String.includes("A program cannot")(description);

/** What there is in a part of the document, if it has parts. */
const partsOf = (value: unknown): Readonly<Record<string, unknown>> => (Predicate.isObject(value) ? { ...value } : {});

/** What is at a place in something. */
const at = (value: unknown, ...path: ReadonlyArray<string>): unknown =>
  Array.reduce(path, value, (within, name) => partsOf(within)[name]);

/** What a call takes and answers as JSON, if it does well. A file of JSON is none of it. */
const mediaOf = ({ requestBody, responses }: Operation) =>
  Array.filter(
    Array.map(
      [requestBody, ...Array.map(Record.toEntries(responses), ([status, body]) => (status < "300" ? body : undefined))],
      (body) => body?.content?.["application/json"],
    ),
    (media) => media !== undefined && media.schema["additionalProperties"] !== true,
  );

layer(NodeServices.layer)("The description of the API", (it) => {
  it.effect("may be made into a program under any license", () =>
    Effect.gen(function* () {
      const { info } = yield* Effect.flatMap(
        Contract.contract(here, unknown),
        Schema.decodeUnknownEffect(
          Schema.Struct({ info: Schema.Struct({ license: Schema.Struct({ identifier: Schema.String }) }) }),
        ),
      );
      assert.strictEqual(info.license.identifier, "CC0-1.0");
    }),
  );

  it.effect("says of every call what it does, and shows what it takes and answers", () =>
    Effect.gen(function* () {
      const operations = operationsOf(yield* described);
      const known = Array.empty<string>();
      HttpApi.reflect(Api, {
        onGroup: Function.constVoid,
        onEndpoint: ({ endpoint, group }) => void known.push(`${group.identifier}.${endpoint.identifier}`),
      });
      assert.sameMembers(namesOf(operations, Function.constTrue), known);
      assert.deepStrictEqual(
        namesOf(operations, ({ summary }) => summary === ""),
        [],
        "a call has no comment",
      );
      assert.deepStrictEqual(
        namesOf(operations, (operation) => Array.some(mediaOf(operation), (media) => media?.example === undefined)),
        [],
        "Examples.ts has nothing that a call takes",
      );
    }),
  );

  it.effect("shows for each text what stands there, such as an address or the end of a key", () =>
    Effect.gen(function* () {
      const untold = Array.empty<string>();
      const look = (value: unknown, place: string): void => {
        if (Predicate.isString(value) && String.includes(filler)(value)) untold.push(place);
        Array.forEach(Record.toEntries(partsOf(value)), ([name, one]) => {
          look(one, `${place}.${name}`);
        });
      };
      Array.forEach(operationsOf(yield* described), (operation) => {
        Array.forEach(mediaOf(operation), (media) => {
          look(media?.example, operation.operationId);
        });
      });
      assert.deepStrictEqual(Array.dedupe(untold), [], "Examples.ts does not say what the field stands for");
    }),
  );

  it.effect("shows of a product and a server what an integration begins with, and nothing that it can leave out", () =>
    Effect.gen(function* () {
      const operations = operationsOf(yield* described);
      const shown = (id: string) => {
        const call = Array.findFirst(operations, ({ operationId }) => operationId === id);
        return Record.keys(
          partsOf(at(Option.getOrNull(call), "requestBody", "content", "application/json", "example")),
        );
      };
      const [product, server] = [shown("catalog.addProduct"), shown("setup.addServer")];
      assert.includeMembers(product, ["place", "delivery", "payment"]);
      assert.includeMembers(server, ["hostname", "username", "secret"]);
      assert.notIncludeMembers(product, ["withdrawable"]);
      assert.notIncludeMembers(server, ["verified"]);
    }),
  );

  it.effect("begins with what a call does, as a list of calls has no more than that", () =>
    Effect.gen(function* () {
      // Each of these says something of another call, or only on which terms it is done.
      const besides = /^(?:The same|Changes nothing|Does |Only |Refused|Never |Without |Whoever |If )/;
      assert.deepStrictEqual(
        namesOf(operationsOf(yield* described), ({ summary }) => besides.test(summary)),
        [],
      );
    }),
  );

  it("says who may make a call that takes somebody who is signed in, as it is closed to everyone otherwise", () => {
    const closed = Array.empty<string>();
    HttpApi.reflect(Api, {
      onGroup: Function.constVoid,
      onEndpoint: ({ endpoint: { identifier, method, middlewares }, group, mergedAnnotations }) => {
        const keys = Array.map(Array.fromIterable(middlewares), Struct.get("key"));
        const isOpen =
          (!Array.contains(keys, StaffAccess.key) || Option.isSome(needOfStaff(method, mergedAnnotations))) &&
          (!Array.contains(keys, CustomerAccess.key) || Option.isSome(needOfCustomer(method, mergedAnnotations)));
        if (!isOpen) closed.push(`${group.identifier}.${identifier}`);
      },
    });
    assert.deepStrictEqual(closed, []);
  });

  it.effect("offers programs with a key only what a key is enough for", () =>
    Effect.gen(function* () {
      const whole = yield* Contract.contract(here, unknown);
      const staff = operationsOf(yield* Schema.decodeUnknownEffect(Document)(Contract.sideOf("staff", whole)));
      assert.deepStrictEqual(namesOf(staff, Predicate.not(takesKey)), []);
      assert.deepStrictEqual(namesOf(staff, isForPeople), []);
      const all = operationsOf(yield* Schema.decodeUnknownEffect(Document)(whole));
      assert.includeMembers(namesOf(all, isForPeople), ["staffSignIn.keys", "ownKeys.add", "account.inviteMember"]);
      // A key of a customer opens what is not left to people.
      assert.includeMembers(namesOf(all, takesKey), ["billing.invoices", "orders.place", "account.session"]);
      assert.deepStrictEqual(
        namesOf(all, (operation) => isForPeople(operation) && takesKey(operation)),
        [],
      );
    }),
  );

  it.effect("names the rules of each call where it is refused", () =>
    Effect.gen(function* () {
      const whole = yield* Contract.contract(here, (call) => (call === "catalog.removeGroup" ? ["in_use"] : []));
      const { responses } = yield* Effect.fromOption(
        Array.findFirst(
          operationsOf(yield* Schema.decodeUnknownEffect(Document)(whole)),
          ({ operationId }) => operationId === "catalog.removeGroup",
        ),
      );
      assert.include(responses["409"]?.description, "`in_use`");
      const { components } = yield* Schema.decodeUnknownEffect(Document)(whole);
      assert.include(components.schemas["Rule"]?.["description"], `- \`in_use\`: ${catalogs.en.rule.in_use}`);
      assert.strictEqual(responses["204"]?.description, "There is no body.");
    }),
  );

  // To find them, the website reads all that a call makes use of.
  it.effect("asks once for the rules of each call", () =>
    Effect.gen(function* () {
      const asked = Array.empty<string>();
      yield* Contract.contract(here, (call) => {
        asked.push(call);
        return [];
      });
      assert.deepStrictEqual(asked, Array.dedupe(asked));
    }),
  );

  it.effect("says what each part of an address is, and nothing of how wsctl makes its answers", () =>
    Effect.gen(function* () {
      const whole = yield* Contract.contract(here, unknown);
      const untold = Array.flatMap(
        operationsOf(yield* Schema.decodeUnknownEffect(Document)(whole)),
        ({ operationId, parameters }) =>
          Array.map(
            Array.filter(parameters, (one) => (one.description ?? "") === ""),
            ({ name }) => `${operationId}: ${name}`,
          ),
      );
      assert.deepStrictEqual(untold, [], "Filters.ts has no words for it");
      const text = yield* Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(whole);
      assert.notInclude(text, '"x-');
    }),
  );

  it.effect("says of everything that a list can be asked for what it means, and in which unit", () =>
    Effect.gen(function* () {
      const operations = operationsOf(yield* described);
      const untold = Array.flatMap(operations, ({ operationId, parameters }) =>
        Array.map(
          Array.filter(parameters, (one) => one.in === "query" && (one.description ?? "") === ""),
          ({ name }) => `${operationId}: ${name}`,
        ),
      );
      assert.deepStrictEqual(untold, [], "Filters.ts has no words for it, and neither has its schema");
      const counts = Array.findFirst(operations, ({ operationId }) => operationId === "customers.counts");
      const within = Option.flatMap(counts, ({ parameters }) =>
        Array.findFirst(parameters, ({ name }) => name === "dueWithin"),
      );
      assert.match(Option.getOrThrow(within).description ?? "", /days/);
    }),
  );

  it.effect("leads through every list in the same way, in parts as long as a program likes", () =>
    Effect.gen(function* () {
      const { components, paths } = yield* described;
      const referred = (schema: unknown): Readonly<Record<string, unknown>> => {
        const { $ref } = partsOf(schema);
        const name = Predicate.isString($ref) ? String.replace("#/components/schemas/", "")($ref) : null;
        return name === null ? partsOf(schema) : partsOf(components.schemas[name]);
      };
      const answerOf = (operation: Operation) =>
        Option.match(Array.head(mediaOf(operation)), {
          onNone: () => partsOf(undefined),
          onSome: (one) => referred(partsOf(one)["schema"]),
        });
      const lists = Array.filter(
        operationsOf({ components, paths, tags: [] }),
        (operation) =>
          // What tells more of the entries of a part is no list of its own.
          Array.some(operation.parameters, ({ name }) => name === "before") && answerOf(operation)["type"] !== "array",
      );
      assert.isAbove(lists.length, 85);
      /** What something can be, but for nothing. */
      const formsOf = (schema: unknown): ReadonlyArray<unknown> => {
        const { anyOf } = partsOf(schema);
        return Array.isArray(anyOf)
          ? Array.filter(Array.flatMap(anyOf, formsOf), (form) => partsOf(form)["type"] !== "null")
          : [Struct.omit({ description: "", ...referred(schema) }, ["description"])];
      };
      /** Where the next part begins, of the answer itself or of the list in it. */
      const nextOf = (operation: Operation) => {
        const { entries, next } = partsOf(answerOf(operation)["properties"]);
        return next ?? partsOf(referred(entries)["properties"])["next"];
      };
      assert.deepStrictEqual(
        namesOf(lists, (operation) => {
          const before = Array.findFirst(operation.parameters, ({ name }) => name === "before");
          const taken = Option.match(before, { onNone: () => [], onSome: ({ schema }) => formsOf(schema) });
          const told = formsOf(nextOf(operation));
          return (
            taken.length !== told.length ||
            !Array.every(told, (form) => Array.some(taken, (one) => Equal.equals(form, one)))
          );
        }),
        [],
        "what `next` says is not what `before` takes",
      );
      assert.deepStrictEqual(
        namesOf(lists, ({ parameters }) => !Array.some(parameters, ({ name }) => name === "limit")),
        [],
      );
    }),
  );

  it.effect("has a number in an address as one, with what it may be", () =>
    Effect.gen(function* () {
      const operations = operationsOf(yield* described);
      const { limit, dueWithin, number } = Record.fromEntries(
        Array.flatMap(operations, ({ parameters }) => Array.map(parameters, ({ name, schema }) => [name, schema])),
      );
      assert.deepStrictEqual(limit, { type: "integer", minimum: 1, maximum: 200 });
      // All but one of them is asked for with a sign before it, which is no number.
      const { anyOf } = partsOf(dueWithin);
      assert.deepStrictEqual(Array.isArray(anyOf) ? Array.map(anyOf, (form) => partsOf(form)["type"]) : [], [
        "integer",
        "string",
      ]);
      assert.deepInclude(number, { type: "integer", minimum: 1 });
      const digits = Array.flatMap(operations, ({ operationId, parameters }) =>
        Array.flatMap(parameters, ({ name, schema: { pattern } }) =>
          Predicate.isString(pattern) && new RegExp(pattern, "u").test("12") && !new RegExp(pattern, "u").test("twelve")
            ? [`${operationId}: ${name}`]
            : [],
        ),
      );
      assert.deepStrictEqual(digits, []);
    }),
  );

  it.effect("has the words and the names of the source", () =>
    Effect.gen(function* () {
      const { components, paths, tags } = yield* described;
      const add = paths["/api/staff/customers"]?.["post"];
      assert.strictEqual(add?.summary, "Makes a customer");
      assert.strictEqual(
        add?.description,
        "Makes a customer. The account belongs to the person with the address, and somebody new gets a mail in which they choose a password. Needs the permission `customers.change`.",
      );
      assert.deepStrictEqual(add?.requestBody?.content?.["application/json"]?.schema, {
        $ref: "#/components/schemas/NewCustomer",
      });
      assert.isAbove(Record.size(components.schemas), 150);
      assert.include(components.schemas["NewCustomer"], {
        description:
          "An account that staff make. Whoever has the address owns it, and gets a link to choose a password if they have none.",
      });
      assert.deepStrictEqual(
        Array.filter(tags, ({ description }) => description === ""),
        [],
      );
    }),
  );

  it.effect(
    "says what a field is for wherever it is: in a schema, in another field, in an alternative, or in a call",
    () =>
      Effect.gen(function* () {
        const { components, paths } = yield* described;
        const { NewCustomer, PanelWorkSuspend, PromotionBatchPromotionSubjectProducts, SignInConnection } =
          components.schemas;
        const pay = paths["/api/payables/{id}/checkouts"]?.["post"]?.requestBody?.content?.["application/json"]?.schema;
        assert.deepStrictEqual(
          [
            at(NewCustomer, "properties", "isKnown", "description"),
            at(SignInConnection, "properties", "standing", "properties", "days", "description"),
            at(PromotionBatchPromotionSubjectProducts, "description"),
            at(PanelWorkSuspend, "properties", "resumesOn", "description"),
            at(pay, "properties", "inFields", "description"),
          ],
          [
            "Whether it may belong to somebody who signs in with this address already. Without this it is refused then.",
            "How the last days went, the oldest first.",
            "New services.",
            "The day on which it runs again by itself. Without one, staff let it run again.",
            "Whether what they pay with stands in the `fields` of the way already, which finish the payment that this begins.",
          ],
        );
      }),
  );

  it.effect("says which calls can be sent again with a key, and only what they can answer", () =>
    Effect.gen(function* () {
      const { paths } = yield* described;
      for (const item of Record.values(paths)) {
        for (const [method, { operationId, parameters, requestBody, responses }] of Record.toEntries(item)) {
          const isRepeatable = Array.some(parameters, ({ name }) => name === "Idempotency-Key");
          assert.strictEqual(isRepeatable, Record.has(responses, "422"), operationId);
          assert.isTrue(!isRepeatable || method === "post", operationId);
          assert.isTrue(requestBody !== undefined || !Record.has(responses, "415"), operationId);
        }
      }
    }),
  );

  it.effect("has no two calls that a program could not tell apart, and says where they are", () =>
    Effect.gen(function* () {
      const { paths } = yield* described;
      // What stands for something else in an address has no name there.
      const shapes = Array.map(Record.keys(paths), String.replaceAll(/\{\w+\}/g, "{}"));
      assert.deepStrictEqual(
        Array.filter(shapes, (shape, index) => shapes.indexOf(shape) !== index),
        [],
      );
      const { servers } = yield* Contract.contract(here, unknown);
      assert.deepStrictEqual(servers, [here]);
    }),
  );

  it.effect("is there for each side alone, with all that it needs and nothing else", () =>
    Effect.gen(function* () {
      const whole = yield* Contract.contract(here, unknown);
      const parts = { staff: Contract.sideOf("staff", whole), customers: Contract.sideOf("customers", whole) };
      const callsIn = (part: unknown) =>
        Effect.map(Schema.decodeUnknownEffect(Document)(part), (document) =>
          namesOf(operationsOf(document), Function.constTrue),
        );
      const [all, forPrograms, forCustomers] = yield* Effect.forEach([whole, parts.staff, parts.customers], callsIn);
      // Whatever staff do in person is in neither. What customers do is there, as the pages of a website of its own call it.
      const inPerson = namesOf(operationsOf(yield* Schema.decodeUnknownEffect(Document)(whole)), isForPeople);
      const ofStaff = Array.difference(inPerson, forCustomers ?? []);
      assert.sameMembers([...(forPrograms ?? []), ...(forCustomers ?? []), ...ofStaff], [...(all ?? [])]);
      assert.isTrue(Array.every(Record.keys(parts.staff.paths), String.startsWith("/api/staff/")));
      for (const part of Record.values(parts)) {
        const text = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(part);
        const referred = Array.map(
          Array.fromIterable(String.matchAll(/"#\/components\/schemas\/([^"]+)"/g)(text)),
          ([, name = ""]) => name,
        );
        assert.sameMembers(Array.dedupe(referred), Record.keys(part.components.schemas));
        const decoded = yield* Schema.decodeUnknownEffect(Document)(part);
        const groups = Array.flatMap(operationsOf(decoded), Struct.get("tags"));
        assert.sameMembers(Array.map(decoded.tags, Struct.get("name")), Array.dedupe(groups));
      }
    }),
  );

  it.effect("has a schema for each alternative that has a tag, by which programs find it", () =>
    Effect.gen(function* () {
      const { components, paths, webhooks } = yield* Contract.contract(here, unknown);
      const schemas: Readonly<Record<string, unknown>> = components.schemas;
      const meant = (schema: unknown) => {
        const { $ref } = partsOf(schema);
        return partsOf(Predicate.isString($ref) ? schemas[String.replace("#/components/schemas/", "")($ref)] : schema);
      };
      const lost = Array.empty<string>();
      const untold = Array.empty<string>();
      const look = (value: unknown, place: string): void => {
        const { anyOf, discriminator } = partsOf(value);
        const alternatives: ReadonlyArray<unknown> = Array.isArray(anyOf) ? anyOf : [];
        const tagged = Array.filter(alternatives, (one) => Record.has(partsOf(meant(one)["properties"]), "_tag"));
        if (!Array.every(tagged, (one) => Record.has(partsOf(one), "$ref"))) lost.push(place);
        const isTold = discriminator !== undefined;
        if (isTold !== (tagged.length > 1 && tagged.length === alternatives.length)) untold.push(place);
        Array.forEach(Record.toEntries(partsOf(value)), ([name, one]) => {
          look(one, `${place}.${name}`);
        });
      };
      look([components, paths, webhooks], "");
      assert.deepStrictEqual([lost, untold], [[], []]);
      assert.deepInclude(schemas["Requester"], {
        discriminator: {
          propertyName: "_tag",
          mapping: { Customer: "#/components/schemas/RequesterCustomer", Guest: "#/components/schemas/RequesterGuest" },
        },
      });
    }),
  );

  it.effect("is answered to whoever asks", () =>
    Effect.gen(function* () {
      const handle = HttpEffect.toWebHandler(
        yield* Effect.provideService(HttpRouter.toHttpEffect(Contract.layer), Site, {
          url: new URL(origin),
          source: new URL(origin),
        }),
      );
      const context = yield* Effect.context<NodeServices.NodeServices>();
      const answer = yield* Effect.promise(() => handle(new Request(new URL(openapiPath, origin)), context));
      assert.include(yield* jsonOf(answer), { openapi: "3.1.0" });
      assert.isTrue(String.startsWith("application/json")(answer.headers.get("content-type") ?? ""));
    }),
  );
});
