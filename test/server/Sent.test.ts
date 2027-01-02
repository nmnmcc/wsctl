/** What a call is told of a record that it names and that is not there. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Layer, Option, Predicate, Record, Redacted, Schema, String } from "effect";
import { HttpServer } from "effect/http";

import { CustomerId, ServiceId } from "#domain/Ids";
import { Backend } from "#server/http/Backend";
import { unknown } from "#server/http/CallRules";
import * as Contract from "#server/http/Contract";
import * as Keys from "#server/Keys";
import { operation } from "#server/Operation";

import { origin, send } from "../support/calls.ts";
import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const services = Layer.merge(
  Backend.layer.pipe(Layer.provide(HttpServer.layerServices), Layer.provideMerge(Post.layer)),
  NodeServices.layer,
);

/** What the description of the API shows of its calls, by their addresses and methods. */
const Shown = Schema.Struct({
  paths: Schema.Record(
    Schema.String,
    Schema.Record(
      Schema.String,
      Schema.Struct({
        requestBody: Schema.optionalKey(
          Schema.Struct({
            content: Schema.Record(Schema.String, Schema.Struct({ example: Schema.optionalKey(Schema.Json) })),
          }),
        ),
      }),
    ),
  ),
});

const Answer = Schema.Struct({
  _tag: Schema.optionalKey(Schema.String),
  rule: Schema.optionalKey(Schema.String),
  part: Schema.optionalKey(Schema.String),
});

/** Calls wsctl with a key that may do everything, and reads what it says of a record that is not there. */
const program = Effect.gen(function* () {
  const id = yield* Desk.addAdmin("Ada");
  const { key } = yield* operation(
    Keys.addForStaff(id, { description: "Shop", permissions: ["all"], networks: [], days: null }),
  );
  const headers = { authorization: `Bearer ${Redacted.value(key)}` };
  return (method: string, path: string, body: Schema.Json) =>
    send(path, { method, body, isProgram: true, headers }).pipe(
      Effect.flatMap((answer) => Effect.promise(() => answer.text())),
      Effect.map(Schema.decodeOption(Schema.fromJsonString(Answer))),
    );
});

const invoicesOf = (customer: CustomerId) => `/api/staff/customers/${customer}/invoices`;
const notFound = (part: { readonly part?: string }) => Option.some({ _tag: "NotFound", ...part });

const nobody = CustomerId.make("01990000-0000-7000-8000-000000000000");
const nothing = ServiceId.make("01990000-0000-7000-8000-000000000001");

layer(services, { buildPerTest: true, timeout: "60 seconds" })("A record that is not there", (test) => {
  test.effect("is told by its place in what was sent, and not where the address of the call names it", () =>
    Effect.gen(function* () {
      const call = yield* program;
      const { id } = yield* World.addCustomer();
      const invoice = {
        due: "2030-01-31",
        notes: "",
        isDraft: false,
        notify: false,
        domains: [],
        billables: [],
        lines: [],
      };
      const event = { name: "Disk full", text: "", address: null, customerId: nobody };
      assert.deepStrictEqual(yield* call("POST", "/api/staff/events", event), notFound({ part: "customerId" }));
      const wanted = { ...invoice, services: [nothing] };
      assert.deepStrictEqual(yield* call("POST", invoicesOf(id), wanted), notFound({ part: "services.0" }));
      assert.deepStrictEqual(yield* call("POST", invoicesOf(nobody), wanted), notFound({}));
    }),
  );

  // None of the IDs in the examples of the reference is there.
  test.effect("is told so by every call for staff whose address names nothing", () =>
    Effect.gen(function* () {
      const call = yield* program;
      const { paths } = yield* Effect.flatMap(
        Contract.contract({ url: origin, description: "Here" }, unknown),
        Schema.decodeUnknownEffect(Shown),
      );
      const shown = Array.flatMap(Record.toEntries(paths), ([path, calls]) =>
        String.startsWith("/api/staff/")(path) && !String.includes("{")(path)
          ? Array.flatMap(Record.toEntries(calls), ([method, { requestBody }]) => {
              const body = requestBody?.content["application/json"]?.example;
              return body === undefined ? [] : [{ method: String.toUpperCase(method), path, body }];
            })
          : [],
      );
      const silent = yield* Effect.filter(shown, ({ body, method, path }) =>
        Effect.map(
          call(method, path, body),
          Option.exists(
            ({ _tag, part, rule }) =>
              (_tag === "NotFound" || rule === "reference_missing") && Predicate.isUndefined(part),
          ),
        ),
      );
      assert.deepStrictEqual(
        Array.map(silent, ({ method, path }) => `${method} ${path}`),
        [],
      );
    }),
  );
});
