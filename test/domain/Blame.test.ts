/** Which part of what was sent a refusal is about, by which a form says it at the right field. */
import { assert, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import { Array, DateTime, Function, Record, Redacted, SchemaAST, Struct } from "effect";
import { HttpApi } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { blamedIn, fields } from "#domain/Blame";
import { NotFound, passwordPolicy, Refused, type Rule, TooMany } from "#domain/Errors";

const refused = (rule: Rule, part?: string) => new Refused({ rule, ...(part === undefined ? {} : { part }) });

const company = {
  companyName: "Example Hosting",
  companyAddress: { country: "DE", postcode: "2410", area: "" },
  hosts: ["one.example", "two.example"],
};

it("It is the field with the name that the rule is about, however deep that is", () => {
  assertSome(blamedIn(refused("address_postcode_unknown"), company), "companyAddress.postcode");
  assertSome(blamedIn(refused("iban_wrong"), { settings: { payee: { number: "DE00" } } }), "settings.payee.number");
  assertSome(blamedIn(refused("password_leaked"), { key: { password: Redacted.make("secret") } }), "key.password");
});

it("Of several with the name it is the outermost, and none if nobody knows which one was meant", () => {
  const product = { name: "Starter", fees: [{ name: "Setup" }, { name: "Move" }] };
  assertSome(blamedIn(refused("roles_name_taken"), product), "name");
  assertNone(blamedIn(refused("roles_name_taken"), Struct.omit(product, ["name"])));
});

it("The part that the server names comes first, also where the form holds only what is within it, or more", () => {
  const cart = {
    domains: [
      { name: "one.example", authCode: "" },
      { name: "two.example", authCode: "" },
    ],
  };
  assertSome(blamedIn(refused("auth_code_required", "domains.1"), cart), "domains.1.authCode");
  assertSome(blamedIn(refused("domain_not_available", "domains.1"), cart), "domains.1");
  assertSome(blamedIn(refused("module_settings_unfit", "settings.apiKey"), { apiKey: "wrong" }), "apiKey");
  assertSome(
    blamedIn(refused("field_answer", "answers.size"), { order: { answers: { size: "" } } }),
    "order.answers.size",
  );
  assertSome(blamedIn(new NotFound({ part: "to" }), { to: "nobody" }), "to");
  // What the form does not hold is not looked for elsewhere in it.
  assertNone(blamedIn(refused("auth_code_required", "domains.7"), cart));
});

it("Nothing is blamed for a rule that is about no field, or about one that is not there", () => {
  assertNone(blamedIn(refused("in_use"), company));
  assertNone(blamedIn(refused("totp_wrong"), company));
});

it("A password that was tried too often is told where it is typed", () => {
  const limited = { limit: 10, seconds: 600, until: DateTime.makeUnsafe("2026-12-20T10:00:00Z") };
  const typed = { email: "kim@example.com", password: Redacted.make("secret") };
  assertSome(blamedIn(new TooMany({ policy: passwordPolicy, ...limited }), typed), "password");
  assertNone(blamedIn(new TooMany({ policy: "mails", ...limited }), typed));
});

/** The names of all fields within something that is sent. What contains itself is looked at once. */
const namesIn = (ast: SchemaAST.AST, seen: Set<SchemaAST.AST>, names: Set<string>): void => {
  if (seen.has(ast)) return;
  seen.add(ast);
  const sent = ast.encoding === undefined ? ast : SchemaAST.toEncoded(ast);
  switch (sent._tag) {
    case "Suspend":
      return namesIn(sent.thunk(), seen, names);
    case "Union":
      return Array.forEach(sent.types, (type) => namesIn(type, seen, names));
    case "Arrays":
      return Array.forEach([...sent.elements, ...sent.rest], (type) => namesIn(type, seen, names));
    case "Objects":
      return Array.forEach(sent.propertySignatures, ({ name, type }) => {
        names.add(String(name));
        namesIn(type, seen, names);
      });
    default:
      return undefined;
  }
};

it("Every name in the table is one of a field that some call takes", () => {
  const names = new Set<string>();
  const seen = new Set<SchemaAST.AST>();
  HttpApi.reflect(Api, {
    onGroup: Function.constVoid,
    onEndpoint: ({ endpoint }) => {
      for (const { schemas } of endpoint.payload.values()) {
        Array.forEach(schemas, ({ ast }) => namesIn(ast, seen, names));
      }
    },
  });
  const unknown = Array.filter(
    Array.flatten(Record.values<string, ReadonlyArray<string>>(fields)),
    (name) => !names.has(name),
  );
  assert.deepStrictEqual(unknown, []);
});
