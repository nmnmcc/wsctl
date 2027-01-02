/**
 * The contract of the API for programs and those who write them, in OpenAPI:
 * with the words of the comments, the names that the source gives its schemas,
 * and an example of what each call takes and answers.
 */
import {
  Array,
  Context,
  Effect,
  type FileSystem,
  Function,
  Iterable,
  JsonSchema,
  Option,
  Path,
  pipe,
  Predicate,
  Record,
  Schema,
  SchemaAST,
  type SchemaRepresentation,
  String,
} from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { HttpApi, type HttpApiEndpoint, OpenApi } from "effect/http-api";

import {
  accountHeader,
  accountInAddress,
  Confirmed,
  CustomerAccess,
  CustomerIdentity,
  CustomerInPerson,
  needOfCustomer,
  needOfStaff,
  OnWebsites,
  StaffIdentity,
  StaffInPerson,
} from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { openapiPath, openapiPaths } from "#domain/api/StaffSide";
import { Rule } from "#domain/Errors";
import { Event } from "#domain/Hooks";
import { catalogs } from "#localization/Catalogs";

import packageJson from "../../../package.json" with { type: "json" };
import { Site } from "../Site.ts";
import * as CallRules from "./CallRules.ts";
import { aboutOf, exampleOf, type Names } from "./Examples.ts";
import { wordsOfPart, wordsOfQuery } from "./Filters.ts";
import { type Comments, modulesIn, remarks } from "./Remarks.ts";
import { readAt } from "./Unchanged.ts";

const named = (needs: string): string => `\`${needs}\``;

const neededOf = (oneOf: ReadonlyArray<string>, index: number): string => {
  const permissions = `permission${oneOf.length === 1 ? "" : "s"} ${Array.join(Array.map(oneOf, named), ", ")}`;
  return `Needs ${oneOf.length === 1 ? "the" : "one of the"} ${permissions}${index === 0 ? "" : " too"}.`;
};

/** Who may make a call at all, unless everybody may. */
const callersOf = (method: string, annotations: Context.Context<never>): Option.Option<string> =>
  Option.orElse(
    Option.map(needOfStaff(method, annotations), (needs) =>
      needs === "any"
        ? "Every administrator may call it."
        : needs === "self"
          ? "Every administrator may call it, even one who still has to set up two-step sign-in."
          : Array.join(Array.map(needs, neededOf), " "),
    ),
    () =>
      Option.map(needOfCustomer(method, annotations), (needs) =>
        needs === "any"
          ? "Everyone who is signed in to the account may call it."
          : needs === "self"
            ? "Everyone who is signed in may call it, whether or not they have chosen an account."
            : needs === "owner"
              ? "Only the owner of the account may call it."
              : `Needs the permission ${named(needs)}.`,
      ),
  );

const isBehind = ({ middlewares }: HttpApiEndpoint.Top, { key }: { readonly key: string }) =>
  Iterable.some(middlewares, (one) => one.key === key);

/** What no key of a customer has, as only people decide who gets into their account and whose it is. */
const ofPeople: ReadonlyArray<string> = ["contacts", "owner", "self"];

const isForPeople = (endpoint: HttpApiEndpoint.Top, annotations: Context.Context<never>): boolean =>
  isBehind(endpoint, CustomerIdentity) &&
  (isBehind(endpoint, CustomerInPerson) ||
    Option.exists(needOfCustomer(endpoint.method, annotations), (needs) => Array.contains(ofPeople, needs)));

/** Whether a program can make a call with its key. Some take whoever has the key in person. */
export const takesKey = (endpoint: HttpApiEndpoint.Top, annotations: Context.Context<never>): boolean =>
  isBehind(endpoint, StaffIdentity)
    ? !isBehind(endpoint, StaffInPerson)
    : isBehind(endpoint, CustomerIdentity) && !isForPeople(endpoint, annotations);

/** What a call asks for besides a permission. */
const conditions = [
  [StaffInPerson, "A program cannot, as it takes a person who is signed in."],
  [CustomerInPerson, "An administrator who acts for the customer cannot."],
  [Confirmed, "Somebody who is signed in first confirms that it is them."],
] as const;

/** Who may make a call, in Markdown. */
export const accessOf = (endpoint: HttpApiEndpoint.Top, annotations: Context.Context<never>) => {
  const callers = callersOf(endpoint.method, annotations);
  const besides = Array.filter(conditions, ([one]) => isBehind(endpoint, one));
  return {
    isOpen: Option.isNone(callers),
    words: Array.join(
      [
        Option.getOrElse(callers, () => "Visitors may call it."),
        ...(isForPeople(endpoint, annotations) ? ["A program cannot."] : []),
        ...Array.map(besides, ([, sentence]) => sentence),
        ...(Context.get(annotations, OnWebsites) ? ["A website that sells may call it too."] : []),
      ],
      " ",
    ),
  };
};

/** The first sentence without its full stop, which is enough in a list. */
export const summaryOf = (words: string): string => String.replace(/^(.*?)[.?!](?:\s.*)?$/su, "$1")(words);

/** A name of the program as words, such as "Mail templates" for `mailTemplates`. */
export const phraseOf = (identifier: string): string =>
  pipe(identifier, String.split(/(?=[A-Z])/), Array.map(String.toLowerCase), Array.join(" "), String.capitalize);

/** What the calls of a group are about, such as "customers", whoever makes them. */
export const nounOf = (group: string): string =>
  String.toLowerCase(phraseOf(String.uncapitalize(String.replace(/^(?:staff|own|guest)(?=[A-Z])/, "")(group))));

/** What is sent for a value, before the parts of it are looked at. */
const sentFor = (ast: SchemaAST.AST): SchemaAST.AST =>
  ast.encoding === undefined ? ast : sentFor(Array.lastNonEmpty(ast.encoding).to);

/** What an address has for a number, whatever it counts. The name of one of them would say something wrong of all others. */
const digits = sentFor(Schema.toCodecJson(Schema.FiniteFromString).ast);

/**
 * What the source calls its schemas, by what they look like in JSON. Several
 * texts look alike there, such as an email address and the name of a host if
 * nothing is said of their form. Those are texts to a program and no more.
 */
const names = Effect.gen(function* () {
  const path = yield* Path.Path;
  const found = yield* Effect.forEach(yield* modulesIn("./"), ({ file, module }) =>
    Effect.gen(function* () {
      const { href } = yield* path.toFileUrl(file);
      const exported = yield* Effect.promise((): Promise<Readonly<Record<string, unknown>>> => import(href));
      return Array.flatMap(Record.toEntries(exported), ([name, value]) =>
        Schema.isSchema(value) ? [{ ast: sentFor(Schema.toCodecJson(value).ast), module, name }] : [],
      );
    }),
  );
  const all = Array.filter(Array.flatten(found), ({ ast }) => ast !== digits);
  const first = Array.filter(all, (one) => {
    const same = Array.filter(all, ({ ast }) => ast === one.ast);
    return one === same[0] && (SchemaAST.isObjects(one.ast) || same.length === 1);
  });
  const alike = Array.groupBy(first, ({ name }) => name);
  return Array.map(first, ({ ast, module, name }) => ({
    ast,
    place: `${module}.${name}`,
    /** The module tells it from another of the same name. */
    label: alike[name]?.length === 1 ? name : `${module}${name}`,
  }));
});

const labelled =
  (labels: ReadonlyMap<SchemaAST.AST, string>): SchemaRepresentation.ReferencePolicy =>
  ({ ast, identifier }) =>
    labels.get(ast) ?? (identifier === undefined ? undefined : String.replace(/Encoded$/u, "")(identifier));

/** What the source calls its schemas, and what it says of their fields. */
export interface Dictionary {
  readonly labelled: SchemaRepresentation.ReferencePolicy;
  /** What is said of the fields of what has such a label. */
  readonly fieldsOf: (label: string) => Comments;
}

export const dictionary = Effect.map(Effect.all([remarks, names]), ([said, known]): Dictionary => {
  const places = Record.fromEntries(Array.map(known, ({ label, place }) => [label, place]));
  return {
    labelled: labelled(new Map(Array.map(known, ({ ast, label }) => [ast, label] as const))),
    fieldsOf: (label) => said.fieldsOf(places[label] ?? `Errors.${label}`),
  };
});

/** Something with what is said of it, if anything is. */
const saying = <A>(value: A, words: string | undefined): A | (A & { readonly description: string }) =>
  words === undefined || words === "" || !Predicate.isObject(value) ? value : { ...value, description: words };

const methods = ["get", "post", "put", "patch", "delete"] as const;

/** The header that makes a call safe to send again. */
const repeatable: OpenApi.OpenAPISpecParameter = {
  name: "Idempotency-Key",
  in: "header",
  required: false,
  schema: { type: "string", minLength: 1, maxLength: 255 },
  description:
    "Something of your own, new for each thing that you want done. The same call with the same key is done once, and answered alike each time.",
};

/**
 * What an address can ask for in numbers, by their names. An address has only text, but a program knows them as numbers, with
 * what they may be.
 */
const numbersIn = (asked: Schema.Constraint | undefined): Readonly<Record<string, JsonSchema.JsonSchema>> =>
  asked === undefined || !SchemaAST.isObjects(asked.ast)
    ? {}
    : Record.fromEntries(
        Array.flatMap(asked.ast.propertySignatures, ({ name, type }) => {
          const read = SchemaAST.toType(type);
          // What can be left out as well has two forms, one of which is the number.
          const number = Array.findFirst(SchemaAST.isUnion(read) ? read.types : [read], SchemaAST.isNumber);
          return Array.map(
            Option.toArray(number),
            (one) =>
              [
                globalThis.String(name),
                Schema.toJsonSchemaDocument(Schema.toCodecJson(Schema.make(one))).schema,
              ] as const,
          );
        }),
      );

/** What an address says of the account that a call is about, for whoever gets into several. */
const ofAccount: OpenApi.OpenAPISpecParameter = {
  name: accountInAddress,
  in: "query",
  required: false,
  schema: { type: "string" },
  description: `The ID of the account that the call is about, for whoever gets into several. The header ${accountHeader} says the same, and without either it is the one that was chosen last.`,
};

/** What the header `If-Match` takes, of a call that looks at it. */
export const versionFor = (endpoint: HttpApiEndpoint.Top): Option.Option<string> =>
  Option.map(
    readAt(endpoint),
    (path) =>
      `takes the \`ETag\` with which \`GET ${String.replace(/:(\w+)/gu, "{$1}")(path)}\` has answered. If somebody has changed that since, the answer is 412 and nothing is changed.`,
  );

/** The header with which a call changes only what its caller has read. */
const conditional = (words: string): OpenApi.OpenAPISpecParameter => ({
  name: "If-Match",
  in: "header",
  required: false,
  schema: { type: "string" },
  description: String.capitalize(words),
});

/** The header that has the version of what is answered. */
const version = {
  ETag: { description: "The version of this answer, for `If-Match`.", schema: { type: "string" } },
} as const;

/** The status of `Reused`, which a call has that looks at the key, and of `Outdated`, which one has that looks at the version. */
const reused = "422";
const outdated = "412";

/** Leaves out answers that a call never gives: about a body that it does not take, or a header that it does not look at. */
const possible = (endpoint: HttpApiEndpoint.Top, { requestBody, responses }: OpenApi.OpenAPISpecOperation) =>
  Record.filter(
    responses,
    (_, status) =>
      (requestBody !== undefined || !Array.contains(["413", "415"], status)) &&
      (endpoint.method === "POST" || status !== reused) &&
      (Option.isSome(readAt(endpoint)) || status !== outdated),
  );

const json = "application/json";

/** A body with an example of it beside its schema. */
const shown = <A extends { readonly content?: OpenApi.OpenApiSpecContent }>(
  body: A,
  schemas: Iterable<Schema.Constraint>,
  about: Names,
): A => {
  const media = body.content?.[json];
  const example = Option.flatMap(Array.head(Array.fromIterable(schemas)), (schema) => exampleOf(schema, about));
  return media === undefined || Option.isNone(example)
    ? body
    : { ...body, content: { ...body.content, [json]: { ...media, example: example.value } } };
};

const Binary = Schema.Struct({ format: Schema.Literal("binary") });
const isBinary = Schema.is(Binary);

/** What each rule says to whoever meets it. Its name alone says little. */
const sayings = Array.join(
  Array.map(Rule.literals, (rule) => `- ${named(rule)}: ${catalogs.en.rule[rule]}`),
  "\n",
);

/** What comes back, in words: with what a call can be refused, and that there is no body where there is none. */
const answered = (
  status: string,
  { content, description }: OpenApi.OpenApiSpecResponse,
  rules: ReadonlyArray<string>,
): string =>
  status === "409" && Array.isReadonlyArrayNonEmpty(rules)
    ? `A rule forbids it, which is one of these: ${Array.join(Array.map(rules, named), ", ")}. \`Rule\` has what each of them says.`
    : content === undefined
      ? "There is no body."
      : description;

/** Whether an answer is there as a whole before it is sent, so that it has a version. */
const isWhole = ({ content }: OpenApi.OpenApiSpecResponse): boolean =>
  content?.[json] !== undefined && !isBinary(content[json].schema);

/** The content of an answer. How it is made is nobody's concern, and a file of JSON is what is in it. */
const contentOf = (content: OpenApi.OpenApiSpecContent) =>
  Record.map(content, ({ schema }, type) => ({
    schema: type === json && isBinary(schema) ? { type: "object", additionalProperties: true } : schema,
  }));

/** What wsctl itself calls: the programs that hooks lead to. */
const event = () => {
  const { definitions, dialect, schema } = Schema.toJsonSchemaDocument(Schema.toCodecJson(Event), {
    referencePolicy: () => undefined,
  });
  const {
    schemas: [content],
  } = JsonSchema.toMultiDocumentOpenApi3_1({ dialect, definitions, schemas: [schema] });
  return {
    summary: "Something happened that a hook waits for",
    description:
      "Signed as Standard Webhooks says: webhook-signature has one or more signatures, each v1 and a comma before the HMAC-SHA256 of webhook-id, webhook-timestamp and the body with dots between them, in Base64. The key is the secret of the hook without whsec_, read as Base64. Any status from 200 to 299 says that it has arrived. With 410 wsctl does not try again, and with any other it does.",
    requestBody: { required: true, content: { [json]: { schema: content } } },
    responses: { "2XX": { description: "It has arrived." } },
  };
};

const titled = Api.annotateMerge(
  OpenApi.annotations({
    title: packageJson.productName,
    version: packageJson.version,
    description: "Billing, provisioning and support.",
    // The description alone, so that a program may be made from it under any license. What it is made from stays as it is.
    license: { name: "CC0 1.0 Universal", identifier: "CC0-1.0" },
  }),
);

const shelf = "#/components/schemas/";

/** The name of the schema to which a part of the document refers, if that is what it does. */
const referredBy = (part: unknown): Option.Option<string> =>
  Predicate.hasProperty(part, "$ref") && Predicate.isString(part.$ref)
    ? Option.some(String.replace(shelf, "")(part.$ref))
    : Option.none();

/** What a filter can be: something that is asked for, and often the same with a sign before it, which leaves that out. */
const alternativesOf = (filter: unknown): ReadonlyArray<unknown> =>
  Predicate.hasProperty(filter, "anyOf") && Array.isArray(filter.anyOf) ? filter.anyOf : [filter];

/** Whether it is the form with the sign. */
const leavesOut = (alternative: unknown): boolean =>
  Predicate.hasProperty(alternative, "pattern") &&
  Predicate.isString(alternative.pattern) &&
  String.startsWith("^-")(alternative.pattern);

/** The name of an alternative that says itself which one it is, such as `Paid` of what a payment provider tells. */
const tagOf = (schema: unknown): string | undefined => {
  const properties = Predicate.hasProperty(schema, "properties") ? schema.properties : undefined;
  const tag = Predicate.hasProperty(properties, "_tag") ? properties._tag : undefined;
  const values = Predicate.hasProperty(tag, "enum") && Array.isArray(tag.enum) ? tag.enum : [];
  return values.length === 1 && Predicate.isString(values[0]) ? values[0] : undefined;
};

/** A schema with what is said of its fields, of those within them, and of its alternatives. */
const explained = (schema: unknown, comments: Comments): unknown => {
  if (Array.isArray(schema)) return Array.map(schema, (one) => explained(one, comments));
  if (!Predicate.isObject(schema)) return schema;
  const tag = tagOf(schema);
  const { properties, ...others } = schema;
  const own = comments.tagged(tag);
  return saying(
    {
      ...Record.map(others, (part) => explained(part, comments)),
      ...(Predicate.isObject(properties)
        ? {
            properties: Record.map({ ...properties }, (field: unknown, name) =>
              saying(explained(field, own.within(name)), own.of(name)),
            ),
          }
        : {}),
    },
    tag === undefined ? undefined : comments.of(tag),
  );
};

/** A tag, and where the schema is that has it. */
type Told = readonly [tag: string, at: string];

/**
 * Makes a schema of its own of each alternative that says which one it is, such as `ReductionCode`, to which what takes one of
 * them refers. So the tools that make clients have a type for each and find the right one by its tag. They count otherwise, or
 * leave out what they cannot name. Each name begins with where the alternative is.
 */
const namingAlternatives = (schemas: Readonly<Record<string, unknown>>) => {
  const made = Array.empty<readonly [name: string, schema: unknown]>();
  /** What stands for an alternative, and by which tag it is found. */
  const alternative = (schema: unknown, name: string): readonly [schema: unknown, told: ReadonlyArray<Told>] => {
    const elsewhere = referredBy(schema);
    const tag = tagOf(Option.match(elsewhere, { onNone: () => schema, onSome: (known) => schemas[known] }));
    if (tag === undefined) return [within(schema, name), []];
    const own = Option.getOrElse(elsewhere, () => `${name}${tag}`);
    if (Option.isNone(elsewhere)) made.push([own, within(schema, own)]);
    return [{ $ref: `${shelf}${own}` }, [[tag, `${shelf}${own}`]]];
  };
  const within = (schema: unknown, name: string): unknown => {
    if (Array.isArray(schema)) return Array.map(schema, (one) => within(one, name));
    if (!Predicate.isObject(schema)) return schema;
    const parts: Readonly<Record<string, unknown>> = { ...schema };
    const { anyOf, properties, ...others } = parts;
    const alternatives = Array.isArray(anyOf) ? Array.map(anyOf, (one: unknown) => alternative(one, name)) : [];
    const mapping = Array.flatMap(alternatives, ([, told]) => told);
    return {
      ...Record.map(others, (part) => within(part, name)),
      ...(Predicate.isObject(properties)
        ? {
            properties: Record.map({ ...properties }, (field: unknown, property) =>
              within(field, `${name}${String.capitalize(property)}`),
            ),
          }
        : {}),
      ...(Array.isReadonlyArrayEmpty(alternatives) ? {} : { anyOf: Array.map(alternatives, ([one]) => one) }),
      // A tag tells them apart only if each has one.
      ...(alternatives.length > 1 && mapping.length === alternatives.length
        ? { discriminator: { propertyName: "_tag", mapping: Record.fromEntries(mapping) } }
        : {}),
    };
  };
  return { made, within };
};

/** What everything in a part of the document refers to, by the names of the schemas. */
const referredIn = (part: unknown): ReadonlyArray<string> =>
  Array.isArray(part)
    ? Array.flatMap(part, referredIn)
    : Predicate.isObject(part)
      ? [...Option.toArray(referredBy(part)), ...Array.flatMap(Record.values({ ...part }), referredIn)]
      : [];

/** Whether a call is on a side. That of the staff is for programs, so it has what they can call with a key. */
const isOn = (
  side: keyof typeof openapiPaths,
  path: string,
  { security }: { readonly security: ReadonlyArray<object> },
) =>
  String.startsWith("/api/staff/")(path)
    ? side === "staff" && Array.some(security, (way) => "key" in way)
    : side === "customers";

/** The part of the document about one side, with no schema that its calls do not need. */
export const sideOf = (side: keyof typeof openapiPaths, whole: Effect.Success<ReturnType<typeof contract>>) => {
  const paths = Record.filter(
    Record.map(whole.paths, (item, path) => Record.filter(item, (operation) => isOn(side, path, operation))),
    Predicate.not(Record.isEmptyReadonlyRecord),
  );
  const { schemas } = whole.components;
  const needed = new Set<string>();
  const { tags, webhooks, ...rest } = whole;
  const groups = Array.flatMap(Record.values(paths), (item) =>
    Array.flatMap(Record.values(item), ({ tags: own }) => own),
  );
  // Only staff have events sent elsewhere.
  const sent = side === "staff" ? { webhooks } : {};
  const open = [...referredIn([paths, sent])];
  for (let name = open.pop(); name !== undefined; name = open.pop()) {
    if (needed.has(name)) continue;
    needed.add(name);
    open.push(...referredIn(schemas[name]));
  }
  return {
    ...rest,
    tags: Array.filter(tags, ({ name }) => Array.contains(groups, name)),
    paths,
    components: { ...whole.components, schemas: Record.filter(schemas, (_, name) => needed.has(name)) },
    ...sent,
  };
};

/** The description as a program gets it, with where the installation is that it is about, and the rules of each call. */
export const contract = Effect.fnUntraced(function* (
  server: { readonly url: string; readonly description: string },
  rulesOf: CallRules.RulesOf,
) {
  const said = yield* remarks;
  const known = yield* names;
  const labels = new Map(Array.map(known, ({ ast, label }) => [ast, label] as const));
  const places = Record.fromEntries(Array.map(known, ({ label, place }) => [label, place]));
  const { components, paths, tags, ...rest } = OpenApi.fromApi(titled, { referencePolicy: labelled(labels) });

  const operations = new Map(
    Array.flatMap(Record.toEntries(paths), ([path, item]) =>
      Array.flatMap(methods, (method) => {
        const operation = item[method];
        return operation === undefined ? [] : [[operation.operationId, { path, method, operation }] as const];
      }),
    ),
  );
  const { made, within } = namingAlternatives(components.schemas);
  const described = Array.empty<{
    readonly path: string;
    readonly method: string;
    readonly operation: {
      readonly tags: ReadonlyArray<string>;
      readonly security: ReadonlyArray<object>;
      readonly [part: string]: unknown;
    };
  }>();
  HttpApi.reflect(Api, {
    onGroup: Function.constVoid,
    onEndpoint: ({ endpoint, group, mergedAnnotations, successes }) => {
      const found = operations.get(`${group.identifier}.${endpoint.identifier}`);
      if (found === undefined) return;
      const { method, operation, path } = found;
      const { parameters, requestBody } = operation;
      const responses = possible(endpoint, operation);
      const call = { name: endpoint.identifier, method, path: endpoint.path };
      const words = said.ofCall(group.identifier, call);
      const filters = wordsOfQuery(
        `${group.identifier}.${endpoint.identifier}`,
        Array.map(parameters, ({ name, schema }) => [
          name,
          Option.getOrUndefined(Array.findFirst(alternativesOf(schema), referredBy)),
        ]),
        said.ofQuery(group.identifier, call),
        (label) => said.schemas[places[label] ?? ""],
      );
      const numbers: Partial<Record<string, ReturnType<typeof numbersIn>>> = {
        path: numbersIn(endpoint.params),
        query: numbersIn(endpoint.query),
      };
      const bodies = endpoint.payload.get(json)?.schemas ?? [];
      const about = aboutOf(nounOf(group.identifier), endpoint.path);
      const rules = rulesOf(`${group.identifier}.${endpoint.identifier}`);
      const called = `${String.capitalize(group.identifier)}${String.capitalize(endpoint.identifier)}`;
      described.push({
        path,
        method,
        operation: {
          ...operation,
          security: Array.filter(operation.security, (way) => takesKey(endpoint, mergedAnnotations) || !("key" in way)),
          summary: summaryOf(words),
          description: `${words} ${accessOf(endpoint, mergedAnnotations).words}`,
          parameters: [
            ...Array.map(parameters, (parameter) => {
              const { in: place, name } = parameter;
              const number = numbers[place]?.[name];
              const others = Array.filter(alternativesOf(parameter.schema), leavesOut);
              const canLeaveOut = Array.isReadonlyArrayNonEmpty(others);
              const one =
                number === undefined
                  ? parameter
                  : { ...parameter, schema: canLeaveOut ? { anyOf: [number, ...others] } : number };
              const type = Option.getOrUndefined(referredBy(parameter.schema));
              return saying(
                one,
                place === "query"
                  ? `${filters[name]}${canLeaveOut ? " With a `-` before it, all others." : ""}`
                  : wordsOfPart(
                      { ...call, group: group.identifier },
                      name,
                      type,
                      (label) => said.schemas[places[label] ?? ""],
                    ),
              );
            }),
            ...(Iterable.some(endpoint.middlewares, ({ key }) => key === CustomerAccess.key) ? [ofAccount] : []),
            ...(Record.has(responses, reused) ? [repeatable] : []),
            ...Array.map(Option.toArray(versionFor(endpoint)), conditional),
          ],
          ...(requestBody === undefined
            ? {}
            : {
                requestBody: within(
                  explained(shown(requestBody, bodies, about), said.ofBody(group.identifier, call, "payload")),
                  `${called}Input`,
                ),
              }),
          responses: Record.map(responses, (response, status) =>
            within(
              explained(
                shown(
                  {
                    ...response,
                    description: answered(status, response, rules),
                    ...(response.content === undefined ? {} : { content: contentOf(response.content) }),
                    ...(method === "get" && status === "200" && isWhole(response) ? { headers: version } : {}),
                  },
                  successes.get(Number(status)) ?? [],
                  about,
                ),
                said.ofBody(group.identifier, call, "success"),
              ),
              `${called}${status}`,
            ),
          ),
        },
      });
    },
  });

  const schemas = Record.map(components.schemas, (schema, label) => {
    const at = places[label] ?? `Errors.${label}`;
    const words = at === "Errors.Rule" ? `${said.schemas[at]}\n\n${sayings}` : said.schemas[at];
    return within(saying(explained(schema, said.fieldsOf(at)), words), label);
  });
  const webhooks = { event: { post: within(event(), "Sent") } };
  const all = [...Record.toEntries(schemas), ...made];
  if (Array.dedupe(Array.map(all, ([name]) => name)).length < all.length) {
    return yield* Effect.die(new Error("Two schemas have the same name in the description of the API."));
  }
  return {
    ...rest,
    servers: [server],
    tags: Array.map(tags, (tag) => saying(tag, said.groups[tag.name])),
    paths: Record.map(
      Array.groupBy(described, ({ path }) => path),
      (several) => Record.fromEntries(Array.map(several, ({ method, operation }) => [method, operation])),
    ),
    components: { ...components, schemas: Record.fromEntries(all) },
    webhooks,
  };
});

/** Answers programs that ask what they can call. It is made when the first one asks, and stays as it is. */
export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
    const { url } = yield* Site;
    const here = { url: String.replace(/\/$/, "")(url.href), description: "This installation" };
    const whole = yield* Effect.flatMap(CallRules.noted, (rulesOf) => contract(here, rulesOf)).pipe(
      Effect.orDie,
      Effect.provideContext(services),
      Effect.uninterruptible,
      Effect.cached,
    );
    const answers = (path: `/${string}`, part: (all: Effect.Success<typeof whole>) => unknown) =>
      Effect.gen(function* () {
        const text = yield* whole.pipe(
          Effect.flatMap((all) => Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(part(all))),
          Effect.orDie,
          Effect.cached,
        );
        yield* router.add(
          "GET",
          path,
          Effect.map(text, (described) => HttpServerResponse.text(described, { contentType: json })),
        );
      });
    yield* answers(openapiPath, Function.identity);
    yield* answers(openapiPaths.staff, (all) => sideOf("staff", all));
    yield* answers(openapiPaths.customers, (all) => sideOf("customers", all));
  }),
);
