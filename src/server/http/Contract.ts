/**
 * The contract of the API for programs and those who write them, in OpenAPI:
 * with the words of the comments, the names that the source gives its schemas,
 * and an example of what each call takes and answers.
 */
import {
  Array,
  type Context,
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
  Struct,
} from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { HttpApi, type HttpApiEndpoint, OpenApi } from "effect/http-api";

import {
  accountHeader,
  accountInAddress,
  Confirmed,
  CustomerAccess,
  CustomerInPerson,
  needOfCustomer,
  needOfStaff,
  StaffInPerson,
} from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { openapiPath, openapiPaths } from "#domain/api/StaffSide";
import { Event } from "#domain/Hooks";

import packageJson from "../../../package.json" with { type: "json" };
import { Site } from "../Site.ts";
import { exampleOf, singular } from "./Examples.ts";
import { modulesIn, remarks } from "./Remarks.ts";

const named = (needs: string): string => `\`${needs}\``;

/** Who may make a call at all, unless everybody may. */
const callersOf = (method: string, annotations: Context.Context<never>): Option.Option<string> =>
  Option.orElse(
    Option.map(needOfStaff(method, annotations), (needs) =>
      needs === "any"
        ? "Every administrator may call it."
        : needs === "self"
          ? "Every administrator may call it, even one who still has to set up two-step sign-in."
          : needs.length === 1
            ? `Needs the permission ${Array.join(Array.map(needs, named), "")}.`
            : `Needs one of the permissions ${Array.join(Array.map(needs, named), ", ")}.`,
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

/** What a call asks for besides a permission. */
const conditions = [
  [StaffInPerson, "A program cannot, as it takes a person who is signed in."],
  [CustomerInPerson, "An administrator who acts for the customer cannot."],
  [Confirmed, "Somebody who is signed in first confirms that it is them."],
] as const;

/** Who may make a call, in Markdown. */
export const accessOf = ({ method, middlewares }: HttpApiEndpoint.Top, annotations: Context.Context<never>) => {
  const keys = Array.map(Array.fromIterable(middlewares), Struct.get("key"));
  const callers = callersOf(method, annotations);
  const besides = Array.filter(conditions, ([{ key }]) => Array.contains(keys, key));
  return {
    isOpen: Option.isNone(callers),
    words: Array.join(
      [Option.getOrElse(callers, () => "Visitors may call it."), ...Array.map(besides, ([, sentence]) => sentence)],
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

/**
 * What the source calls its schemas, by what they look like in JSON. Several
 * texts look alike there, such as an e-mail address and the name of a host if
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
  const all = Array.flatten(found);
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
  /** The words beside the fields of what has such a label. */
  readonly fieldsOf: (label: string) => Readonly<Record<string, string>>;
}

export const dictionary = Effect.map(Effect.all([remarks, names]), ([said, known]): Dictionary => {
  const places = Record.fromEntries(Array.map(known, ({ label, place }) => [label, place]));
  return {
    labelled: labelled(new Map(Array.map(known, ({ ast, label }) => [ast, label] as const))),
    fieldsOf: (label) => said.fields[places[label] ?? `Errors.${label}`] ?? {},
  };
});

/** Something with what is said of it, if anything is. */
const saying = <A extends object>(value: A, words: string | undefined): A | (A & { readonly description: string }) =>
  words === undefined || words === "" ? value : { ...value, description: words };

/** A schema with what is said of its fields. */
const explained = (schema: Readonly<Record<string, unknown>>, words: Readonly<Record<string, string>>) => {
  const { properties } = schema;
  return Predicate.isObject(properties)
    ? {
        ...schema,
        properties: Record.map(properties, (field, name) =>
          Predicate.isObject(field) ? saying(field, words[name]) : field,
        ),
      }
    : schema;
};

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

/** What an address says of the account that a call is about, for whoever gets into several. */
const ofAccount: OpenApi.OpenAPISpecParameter = {
  name: accountInAddress,
  in: "query",
  required: false,
  schema: { type: "string" },
  description: `The ID of the account that the call is about, for whoever gets into several. The header ${accountHeader} says the same, and without either it is the one that was chosen last.`,
};

/** The status of `Reused`, which a call has that looks at the key. */
const reused = "422";

/** Leaves out answers that a call never gives: about a body that it does not take, or a key that it does not look at. */
const possible = (method: string, { requestBody, responses }: OpenApi.OpenAPISpecOperation) =>
  Record.filter(
    responses,
    (_, status) =>
      (requestBody !== undefined || !Array.contains(["413", "415"], status)) &&
      (method === "post" || status !== reused),
  );

const json = "application/json";

/** A body with an example of it beside its schema. */
const shown = <A extends { readonly content?: OpenApi.OpenApiSpecContent }>(
  body: A,
  schemas: Iterable<Schema.Constraint>,
  about: string,
): A => {
  const media = body.content?.[json];
  const example = Option.flatMap(Array.head(Array.fromIterable(schemas)), (schema) => exampleOf(schema, about));
  return media === undefined || Option.isNone(example)
    ? body
    : { ...body, content: { ...body.content, [json]: { ...media, example: example.value } } };
};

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

/** The name of an alternative that says itself which one it is, such as `Paid` of what a payment provider tells. */
const tagOf = (schema: unknown): string | undefined => {
  const properties = Predicate.hasProperty(schema, "properties") ? schema.properties : undefined;
  const tag = Predicate.hasProperty(properties, "_tag") ? properties._tag : undefined;
  const values = Predicate.hasProperty(tag, "enum") && Array.isArray(tag.enum) ? tag.enum : [];
  return values.length === 1 && Predicate.isString(values[0]) ? values[0] : undefined;
};

/**
 * Gives each alternative within a schema a name of its own, such as `ReductionCode`, by which the tools that make clients call its
 * type. They would count otherwise. No two may have the same, so each begins with where it is.
 */
const alternatives = (schema: unknown, name: string): unknown => {
  if (Array.isArray(schema)) return Array.map(schema, (one) => alternatives(one, name));
  if (!Predicate.isObject(schema)) return schema;
  return Record.map({ ...schema }, (part: unknown, key) => {
    if (key === "properties" && Predicate.isObject(part)) {
      return Record.map({ ...part }, (field: unknown, property) =>
        alternatives(field, `${name}${String.capitalize(property)}`),
      );
    }
    if (key !== "anyOf" || !Array.isArray(part)) return alternatives(part, name);
    return Array.map(part, (one: unknown) => {
      const tag = tagOf(one);
      const title = `${name}${tag ?? ""}`;
      const own = alternatives(one, title);
      return tag === undefined || !Predicate.isObject(own) ? own : { title, ...own };
    });
  });
};

/** What everything in a part of the document refers to, by the names of the schemas. */
const referredIn = (part: unknown): ReadonlyArray<string> =>
  Array.isArray(part)
    ? Array.flatMap(part, referredIn)
    : Predicate.isObject(part)
      ? Array.flatMap(Record.toEntries({ ...part }), ([key, value]: readonly [string, unknown]) =>
          key === "$ref" && Predicate.isString(value)
            ? [String.replace("#/components/schemas/", "")(value)]
            : referredIn(value),
        )
      : [];

/** The part of the document about one side, with no schema that its calls do not need. */
export const sideOf = (side: keyof typeof openapiPaths, whole: Effect.Success<ReturnType<typeof contract>>) => {
  const paths = Record.filter(whole.paths, (_, path) => String.startsWith("/api/staff/")(path) === (side === "staff"));
  const { schemas } = whole.components;
  const needed = new Set<string>();
  const { webhooks, ...rest } = whole;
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
    paths,
    components: { ...whole.components, schemas: Record.filter(schemas, (_, name) => needed.has(name)) },
    ...sent,
  };
};

/** The description as a program gets it, with where the installation is that it is about. */
export const contract = Effect.fnUntraced(function* (server: { readonly url: string; readonly description: string }) {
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
  const described = Array.empty<{ readonly path: string; readonly method: string; readonly operation: object }>();
  HttpApi.reflect(Api, {
    onGroup: Function.constVoid,
    onEndpoint: ({ endpoint, group, mergedAnnotations, successes }) => {
      const found = operations.get(`${group.identifier}.${endpoint.identifier}`);
      if (found === undefined) return;
      const { method, operation, path } = found;
      const { parameters, requestBody } = operation;
      const responses = possible(method, operation);
      const words = said.ofCall(group.identifier, { name: endpoint.identifier, method, path: endpoint.path });
      const bodies = endpoint.payload.get(json)?.schemas ?? [];
      const about = singular(nounOf(group.identifier));
      described.push({
        path,
        method,
        operation: {
          ...operation,
          summary: summaryOf(words),
          description: `${words} ${accessOf(endpoint, mergedAnnotations).words}`,
          parameters: [
            ...parameters,
            ...(Iterable.some(endpoint.middlewares, ({ key }) => key === CustomerAccess.key) ? [ofAccount] : []),
            ...(Record.has(responses, reused) ? [repeatable] : []),
          ],
          ...(requestBody === undefined ? {} : { requestBody: shown(requestBody, bodies, about) }),
          responses: Record.map(responses, (response, status) =>
            shown(response, successes.get(Number(status)) ?? [], about),
          ),
        },
      });
    },
  });

  return {
    ...rest,
    servers: [server],
    tags: Array.map(tags, (tag) => saying(tag, said.groups[tag.name])),
    paths: Record.map(
      Array.groupBy(described, ({ path }) => path),
      (several) => Record.fromEntries(Array.map(several, ({ method, operation }) => [method, operation])),
    ),
    components: {
      ...components,
      schemas: Record.map(components.schemas, (schema, label) => {
        const place = places[label] ?? `Errors.${label}`;
        return alternatives(saying(explained(schema, said.fields[place] ?? {}), said.schemas[place]), label);
      }),
    },
    webhooks: { event: { post: event() } },
  };
});

/** Answers programs that ask what they can call. It is made when the first one asks, and stays as it is. */
export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
    const { url } = yield* Site;
    const whole = yield* contract({ url: String.replace(/\/$/, "")(url.href), description: "This installation" }).pipe(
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
