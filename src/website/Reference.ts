/** The pages of the manual about the API, made from its contract, and about the events that wsctl sends. */
import {
  Array,
  type Context,
  Effect,
  Function,
  Option,
  Order,
  pipe,
  Predicate,
  Record,
  Result,
  Schema,
  SchemaAST,
  String,
} from "effect";
import { HttpApi, type HttpApiEndpoint, HttpApiSchema } from "effect/http-api";
import { type Html, Markdown, type MarkdownParser } from "effect/ui/html";

import { Icon } from "#components/Icon";
import { Activity } from "#domain/Activity";
import { Api } from "#domain/api/Api";
import type { Rule } from "#domain/Errors";
import { Event, EventArea, EventName, isOf, needsOfEvent, subjectsOf } from "#domain/Hooks";
import { chaptersOf } from "#domain/Markdown";
import { catalogs } from "#localization/Catalogs";
import { hooks } from "#localization/catalogs/en/staff/hooks";
import { permissions } from "#localization/catalogs/en/staff/permissions";
import type { RulesOf } from "#server/http/CallRules";
import { accessOf, dictionary, nounOf, phraseOf, summaryOf, takesKey, versionFor } from "#server/http/Contract";
import { aboutOf, exampleOf, type Names, singular } from "#server/http/Examples";
import { wordsOfQuery } from "#server/http/Filters";
import { type Comments, remarks, silent } from "#server/http/Remarks";

import { code, heading, island, link, name, paragraph, strong, table, text } from "./Blocks.ts";
import * as Notation from "./Notation.ts";
import type { Page } from "./Page.ts";
import { site } from "./Project.ts";
import { saidIn } from "./Reading.ts";

/** Where the pages are. The guide to the API is one level above. */
const root = "docs/api/reference/";

interface Endpoint {
  readonly group: string;
  readonly method: string;
  readonly path: string;
  readonly title: string;
  readonly blocks: ReadonlyArray<Markdown.Block>;
  /** By what the search finds it. */
  readonly names: ReadonlyArray<string>;
  readonly said: string;
}

/** Calls whose names say what is done and leave it to their group to what. */
const incomplete = [
  "accept",
  "add",
  "cancel",
  "close",
  "copy",
  "create",
  "decline",
  "edit",
  "get",
  "make",
  "merge",
  "open",
  "place",
  "remove",
  "renew",
  "reopen",
  "split",
];

/** What a call is called where its group does not stand beside it, such as "Add customer" for `customers.add`. */
const titleOf = (group: string, call: string): string =>
  call === "list"
    ? `List ${nounOf(group)}`
    : Array.contains(incomplete, call)
      ? `${phraseOf(call)} ${singular(nounOf(group))}`
      : phraseOf(call);

/** What others say for the first word of such a title, by which somebody may look for the call. */
const synonyms: Readonly<Record<string, ReadonlyArray<string>>> = {
  Add: ["Create", "New"],
  Edit: ["Update", "Change"],
  Get: ["Read", "Show"],
  Make: ["Create", "New"],
  Open: ["Create", "New"],
  Place: ["Create", "New", "Add"],
  Remove: ["Delete"],
  Save: ["Update", "Change"],
};

/** What else such a title could be. That of a call which only reads often names nothing but what it reads. */
const otherwise = (method: string, title: string): ReadonlyArray<string> => {
  const [first, ...rest] = String.split(" ")(title);
  const others = synonyms[first];
  return others === undefined
    ? method === "GET" && first !== "List"
      ? [`List ${String.toLowerCase(title)}`, `Get ${String.toLowerCase(title)}`]
      : []
    : Array.map(others, (other) => Array.join([other, ...rest], " "));
};

/** So many lines are read at a glance. More are folded, so that the next call is not far. */
const glance = 14;

/** Something about a call below its name, folded if it is long. */
const folded = (label: string, kind: string, lines: number, unit: string, block: Markdown.Block): Markdown.Block =>
  island("Shape", { label, kind, size: lines > glance ? `${lines} ${unit}` : "" }, block);

const coded = (label: string, kind: string, language: string, written: string): Markdown.Block =>
  folded(label, kind, Array.length(String.split("\n")(written)), "lines", code(language, written));

/** Something that is sent or answered. */
const shown = (label: string, type: Option.Option<string>, kind = "JSON"): ReadonlyArray<Markdown.Block> =>
  Array.map(Option.toArray(type), (one) => coded(label, kind, "ts", one));

const indented = Schema.encodeOption(Schema.fromJsonString(Schema.Json, { space: 2 }));

/** An example of something that is sent or answered, by what it is about. */
const exemplified =
  (about: Names) =>
  (label: string, schema: Schema.Constraint): ReadonlyArray<Markdown.Block> =>
    Array.map(Option.toArray(Option.flatMap(exampleOf(schema, about), indented)), (example) =>
      coded(label, "an example", "json", example),
    );

/** With what a call can be refused, and what people read then. */
const refusals = (known: ReadonlyArray<Rule>): ReadonlyArray<Markdown.Block> =>
  Array.isReadonlyArrayEmpty(known)
    ? []
    : [
        folded(
          "Rules",
          "that can forbid it",
          known.length,
          "rules",
          table(
            ["Rule", "What it says"],
            Array.map(Array.sort(known, Order.String), (rule) => [name(rule), text(catalogs.en.rule[rule])]),
          ),
        ),
      ];

/** What a call looks like in a shell, and in the client for TypeScript. */
const calledBy = (call: string, endpoint: HttpApiEndpoint.Top, annotations: Context.Context<never>) => {
  const { method, params, path, payload, query } = endpoint;
  const address = Array.join(
    Array.map(String.split("/")(path), (step) =>
      String.startsWith(":")(step) ? `$${String.toUpperCase(String.slice(1)(step))}` : step,
    ),
    "/",
  );
  const types = Array.fromIterable(payload.keys());
  const shell = [
    `curl ${method === "GET" || (method === "POST" && Array.contains(types, "application/json")) ? "" : `--request ${method} `}"$WSCTL${address}"`,
    ...(takesKey(endpoint, annotations) ? [`--header "Authorization: Bearer $KEY"`] : []),
    ...(Array.contains(types, "application/json") ? ["--json @body.json"] : []),
    ...(Array.contains(types, "multipart/form-data") && !Array.contains(types, "application/json")
      ? ["--form input=@input.json"]
      : []),
  ];
  const given = [
    ...(params === undefined ? [] : ["params"]),
    ...(query === undefined ? [] : ["query"]),
    ...(payload.size === 0 ? [] : ["payload"]),
  ];
  return [
    code("sh", Array.join(shell, " ")),
    code("ts", `yield* wsctl.${call}(${given.length === 0 ? "" : `{ ${Array.join(given, ", ")} }`})`),
  ];
};

/** All that can be called, in the order of the contract. */
const endpoints = Effect.fnUntraced(function* (rulesOf: RulesOf) {
  const said = yield* remarks;
  const typeOf = Notation.of(yield* dictionary);
  const found = Array.empty<Result.Result<Endpoint, MarkdownParser.ParseError>>();
  HttpApi.reflect(Api, {
    onGroup: Function.constVoid,
    onEndpoint: ({ endpoint, group, mergedAnnotations, successes }) => {
      const { identifier, method, path, payload, query } = endpoint;
      const { isOpen, words: access } = accessOf(endpoint, mergedAnnotations);
      const version = Option.match(versionFor(endpoint), {
        onNone: () => "",
        onSome: (words) => `The header \`If-Match\` ${words}`,
      });
      const title = titleOf(group.identifier, identifier);
      const example = exemplified(aboutOf(nounOf(group.identifier), path));
      const call = { name: identifier, method: String.toLowerCase(method), path };
      const about = said.ofCall(group.identifier, call);
      const taken = said.ofBody(group.identifier, call, "payload");
      const ofQuery = ({ ast }: Schema.Constraint): Comments => {
        const names = SchemaAST.isObjects(ast)
          ? Array.map(ast.propertySignatures, ({ name: one }) => globalThis.String(one))
          : [];
        const words = wordsOfQuery(
          `${group.identifier}.${identifier}`,
          Array.map(names, (one) => [one, undefined]),
          said.ofQuery(group.identifier, call),
          () => undefined,
        );
        return { ...silent, of: (one) => words[one] };
      };
      found.push(
        Result.map(Result.all([saidIn(about), saidIn(access), saidIn(version)]), ([description, holder, condition]) => {
          const blocks = [
            heading(2, text(title)),
            island("Call", { method, path }),
            ...description,
            island("Access", { to: isOpen ? "all" : "some" }, ...holder),
            ...condition,
            ...calledBy(`${group.identifier}.${identifier}`, endpoint, mergedAnnotations),
            ...shown(
              "Query",
              Option.flatMap(Option.fromUndefinedOr(query), (asked) => typeOf(asked, ofQuery(asked))),
              "in the address",
            ),
            ...Array.flatMap(Array.fromIterable(payload), ([type, { schemas }]) =>
              Array.flatMap(Array.fromIterable(schemas), (schema) =>
                type === "application/json"
                  ? [...shown("Body", typeOf(schema, taken)), ...example("Body", schema)]
                  : shown("Body", typeOf(schema, taken), type),
              ),
            ),
            ...Array.flatMap(Array.fromIterable(successes), ([status, answers]) =>
              Array.flatMap(answers, (answer) =>
                HttpApiSchema.isNoContent(answer.ast)
                  ? [paragraph(strong("Answer"), text(", the status "), name(`${status}`), text(" without a body"))]
                  : Predicate.hasProperty(answer, "contentType") && Predicate.isString(answer.contentType)
                    ? [paragraph(strong("Answer"), text(", a file of the type "), name(answer.contentType))]
                    : Option.match(typeOf(answer, said.ofBody(group.identifier, call, "success")), {
                        onNone: () => [],
                        onSome: (written) => [...shown("Answer", Option.some(written)), ...example("Answer", answer)],
                      }),
              ),
            ),
            ...refusals(rulesOf(`${group.identifier}.${identifier}`)),
          ];
          const words = [summaryOf(about), `${group.identifier}.${identifier}`, `${method} ${path}`];
          return {
            group: group.identifier,
            method,
            path,
            title,
            blocks,
            names: otherwise(method, title),
            said: Array.join(words, " · "),
          };
        }),
      );
    },
  });
  return { found: yield* Effect.fromResult(Result.all(found)), groups: said.groups };
});

const sides = { staff: "Staff", customers: "Customers and visitors" };

const pageOf = (group: string, about: string, members: Array.NonEmptyReadonlyArray<Endpoint>): Page => {
  const side = String.startsWith("/api/staff/")(Array.headNonEmpty(members).path) ? "staff" : "customers";
  const title = phraseOf(String.uncapitalize(String.replace(/^staff(?=[A-Z])/, "")(group)));
  const blocks = Array.flatMap(members, (member) => member.blocks);
  const calls = Array.zip(
    members,
    Array.filter(Array.fromIterable(chaptersOf({ blocks }).values()), ({ level }) => level === 2),
  );
  /** The calls of the page at a glance, each with the way to it. */
  const glances = Array.map(calls, ([{ method, path }, { id, text: label }]) =>
    island("Call", { method, path, label, id }),
  );
  return {
    part: "api",
    group: sides[side],
    file: `${root}${side}/${group}`,
    path: `${root}${side}/${group}/`,
    title,
    description: about,
    document: { blocks: [island("Calls", {}, ...glances), ...blocks] },
    entries: Array.map(calls, ([{ names, said, title: called }, { id }]) => ({
      title: called,
      id,
      // Both sides have calls of the same name.
      within: `${title} (${sides[side]})`,
      names,
      said,
    })),
  };
};

const eventRoot = `${root}staff/events`;

/** An event as it is sent, with the record beside it that it is about. */
const sentFor = (event: EventName) => {
  const subjects = subjectsOf(event);
  const about = {
    ...(subjects.order ? { order: Event.fields.order.schema } : {}),
    ...(subjects.invoice ? { invoice: Event.fields.invoice.schema } : {}),
    ...(subjects.service ? { service: Event.fields.service.schema } : {}),
    ...(subjects.domain ? { domain: Event.fields.domain.schema } : {}),
    ...(subjects.ticket ? { ticket: Event.fields.ticket.schema } : {}),
  };
  return Schema.Struct({ ...Event.fields, ...about, activity: Activity.cases[event] });
};

/**
 * What wsctl sends, which is a part of the contract as well: a page about the whole with a list of all events, and one for each part
 * of wsctl with what its events tell.
 */
const events = Effect.map(dictionary, (known): ReadonlyArray<Page> => {
  const typeOf = Notation.of(known);
  const areas = Array.map(EventArea.literals, (area) => ({
    area,
    title: `Events: ${permissions.areas[area]}`,
    path: `${eventRoot}-${area}/`,
    names: Array.filter(EventName.literals, (event) => isOf(area, event)),
  }));
  const example = exemplified(["event"]);
  const whole: Page = {
    part: "api",
    group: sides.staff,
    file: eventRoot,
    path: `${eventRoot}/`,
    title: "Events",
    description: "What a webhook gets when something happens, and a plugin that listens for it.",
    document: {
      blocks: [
        paragraph(
          text("A webhook gets each event as the body of a "),
          name("POST"),
          text(". "),
          link(new URL("docs/notifications/", site).href, text("Notifications")),
          text(" says how to set one up and how to check its signature. The "),
          name("_tag"),
          text(" of the activity names the event. Beside it stands what the event is about, as it was afterwards."),
        ),
        ...shown("Body", typeOf(Schema.Struct({ ...Event.fields, activity: Schema.Struct({ _tag: EventName }) }))),
        ...Array.flatMap(areas, ({ area, names, path }) => [
          heading(2, text(permissions.areas[area])),
          table(
            ["Event", "When it comes"],
            Array.map(names, (event) => [
              link(new URL(`${path}#${String.toLowerCase(event)}`, site).href, name(event)),
              text(hooks.name[event]),
            ]),
          ),
        ]),
      ],
    },
  };
  return [
    whole,
    ...Array.map(areas, ({ names, path, title }): Page => ({
      part: "api",
      group: sides.staff,
      file: String.slice(0, -1)(path),
      path,
      title,
      description: "What each event tells, and an example of its body.",
      document: {
        blocks: Array.flatMap(names, (event) => [
          heading(2, text(event)),
          paragraph(text(`${hooks.name[event]}. Needs the permission `), name(needsOfEvent[event]), text(".")),
          ...shown("Activity", typeOf(Activity.cases[event])),
          ...example("Body", sentFor(event)),
        ]),
      },
      entries: Array.map(names, (event) => ({
        title: event,
        id: String.toLowerCase(event),
        within: "Events",
        names: [],
        said: hooks.name[event],
      })),
    })),
  ];
});

export const reference = Effect.fnUntraced(function* (rulesOf: RulesOf) {
  const { found, groups } = yield* endpoints(rulesOf);
  const pages = Array.map(Record.toEntries(Array.groupBy(found, ({ group }) => group)), ([group, members]) =>
    pageOf(group, groups[group] ?? "", members),
  );
  return pipe(
    [...pages, ...(yield* events)],
    Array.sortBy(
      Order.mapInput(Order.flip(Order.String), ({ group }: Page) => group ?? ""),
      Order.mapInput(Order.String, ({ title }: Page) => title),
    ),
  );
});

/** What these pages have in them besides text. */
const islands = {
  Calls: Schema.Struct({}),
  Call: Schema.Struct({
    method: Schema.String,
    path: Schema.String,
    label: Schema.optionalKey(Schema.String),
    id: Schema.optionalKey(Schema.String),
  }),
  Access: Schema.Struct({ to: Schema.Literals(["some", "all"]) }),
  /** What is long has a size, and is folded. */
  Shape: Schema.Struct({ label: Schema.String, kind: Schema.String, size: Schema.String }),
};

/** The path of a call, with what is to be put in told from the rest. */
const Path = <M>(h: Html.H<M>, path: string) =>
  h.code
    .class("path-of-call")
    .children(
      ...Array.map(String.split(/(?<=\/)(?=:)|(?=\/)/)(path), (step) =>
        String.startsWith(":")(step) ? h.var(step) : step,
      ),
    );

export const views = <M>(): Markdown.Islands<M> =>
  Markdown.islandsFor(islands, {
    Calls: (h: Html.H<M>, _, content) => h.div.class("calls").children(...content),
    Call: (h: Html.H<M>, { id, label, method, path }) => {
      const shape = [h.span.class(`method method-${String.toLowerCase(method)}`).children(method), Path(h, path)];
      return id === undefined
        ? h.p.class("call").children(...shape)
        : h.a
            .class("call")
            .attr("href", `#${id}`)
            .children(...shape, h.span.class("call-label").children(label));
    },
    Access: (h: Html.H<M>, { to }, content) =>
      h.div.class("access").children(Icon(h, to === "all" ? "globe" : "key"), ...content),
    Shape: (h: Html.H<M>, { kind, label, size }, content) =>
      h.details
        .class("shape")
        .attr("open", size === "" ? "" : undefined)
        .children(
          h.summary(Icon(h, "right"), h.strong(label), kind, size !== "" && h.span.class("shape-size").children(size)),
          ...content,
        ),
  });
