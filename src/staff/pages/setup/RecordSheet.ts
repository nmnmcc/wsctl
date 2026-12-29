/**
 * A mail of wsctl to change: its subject and title, the values that it says, each with its name, the button that leads
 * on, and texts around them. What comes of it is one text, as any other template has.
 */
import { Array, Option, pipe, Predicate, Schema, String, Struct } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, IconButton } from "#components/Button";
import { BareSelect, Note, TextField } from "#components/Control";
import { Sorting } from "#components/Sorting";
import { Words } from "#components/Words";
import { Language } from "#domain/Language";
import { buttonIn, NamedValue, putTogether, Section, takenApart } from "#domain/MailText";
import { Draft } from "#domain/Message";
import { Variable } from "#domain/Templates";

import { Insertable, MarkedField } from "./MarkedField.ts";

const Written = Schema.toEncoded(Draft);

/** A value in its place, which it keeps while others come and go. */
const Row = Schema.Struct({ id: Schema.Int, ...NamedValue.fields });
type Row = typeof Row.Type;

const Part = Schema.TaggedUnion({
  Values: { id: Schema.Int, rows: Schema.Array(Row) },
  Text: { id: Schema.Int, text: Schema.String },
  Link: { id: Schema.Int },
  Button: { id: Schema.Int, label: Schema.String, address: Schema.String },
});
type Part = typeof Part.Type;

/** What somebody has begun to fill in is not in the text yet, so that this has its own memory of the mail. */
const Model = Schema.Struct({
  title: Schema.String,
  parts: Schema.Array(Part),
  /** The number that the next part or value gets. */
  next: Schema.Int,
});
type Model = typeof Model.Type;

const Filled = Schema.Literals(["name", "value"]);

const Message = UiSchema.TaggedEnum({
  /** From elsewhere, such as when somebody goes back to the text of before. */
  Rewritten: {},
  SubjectWritten: { text: Schema.String },
  TitleWritten: { text: Schema.String },
  TextWritten: { part: Schema.Int, text: Schema.String },
  ButtonWritten: { part: Schema.Int, field: Schema.Literals(["address", "label"]), text: Schema.String },
  ValueWritten: { part: Schema.Int, row: Schema.Int, field: Filled, text: Schema.String },
  /** Whether a value is there at all times, or only if there is something to say. */
  Shown: { part: Schema.Int, row: Schema.Int, isAlways: Schema.Boolean },
  Moved: { part: Schema.Int, from: Schema.Int, to: Schema.Int },
  PartMoved: { from: Schema.Int, to: Schema.Int },
  RowAdded: { part: Schema.Int },
  RowRemoved: { part: Schema.Int, row: Schema.Int },
  /** Above all others, such as a greeting, or below them. */
  Added: { kind: Schema.Literals(["Values", "Text", "Link", "Button"]), isAbove: Schema.Boolean },
  Removed: { part: Schema.Int },
});

const Events = UiSchema.TaggedEnum({ Changed: { draft: Written } });

const isBlank = (text: string) => String.trim(text) === "";

const blank: NamedValue = { name: "", value: "", needs: null };

const begin = (text: string): Model => {
  const { sections, title } = takenApart(text);
  const [next, parts] = Array.mapAccum(sections, 0, (id, section): readonly [number, Part] =>
    Section.match(section, {
      Values: ({ values }): readonly [number, Part] => [
        id + 1 + values.length,
        Part.cases.Values.make({ id, rows: Array.map(values, (value, index) => ({ ...value, id: id + 1 + index })) }),
      ],
      Text: ({ text: said }): readonly [number, Part] => [id + 1, Part.cases.Text.make({ id, text: said })],
      Link: (): readonly [number, Part] => [id + 1, Part.cases.Link.make({ id })],
      Button: (own): readonly [number, Part] => [id + 1, Part.cases.Button.make({ ...own, id })],
    }),
  );
  return { title, parts, next };
};

const sectionOf = (part: Part): Section =>
  part._tag === "Values" ? { _tag: "Values", values: Array.map(part.rows, Struct.omit(["id"])) } : part;

const textOf = ({ parts, title }: Model, language: Language): string =>
  putTogether({ title, sections: Array.map(parts, sectionOf) }, language);

/** The same in another order. */
const reordered = <A>(all: ReadonlyArray<A>, from: number, to: number): ReadonlyArray<A> =>
  Option.match(Array.get(all, from), {
    onNone: () => all,
    onSome: (moved) => Option.getOrElse(Array.insertAt(Array.remove(all, from), to, moved), () => all),
  });

/** The first variable that a value says, for want of which it can be left out. */
const saidIn = (value: string): string | null =>
  pipe(
    Option.fromNullishOr(/\{\{([\w.]+)\}\}/u.exec(value)),
    Option.flatMapNullishOr(([, name]) => name),
    Option.getOrNull,
  );

/** What it is called on the page, in the language of the reader. */
const Label = Schema.Literals([
  "addValue",
  "address",
  "always",
  "button",
  "buttonText",
  "ifGiven",
  "insert",
  "ownButton",
  "shown",
  "subject",
  "text",
  "textAbove",
  "title",
  "value",
  "valueName",
  "values",
]);

export const RecordSheet = Html.component({
  name: "RecordSheet",
  props: Schema.Struct({
    draft: Written,
    insertable: Schema.Array(Insertable),
    language: Language,
    /** All that this mail knows. */
    variables: Schema.Array(Variable),
    labels: Schema.Record(Label, Schema.String),
    /** The names of both texts within their form. */
    paths: Schema.Struct({ subject: Schema.String, body: Schema.String }),
    /** What the button says that leads on, if there is a page to lead to. */
    button: Schema.NullOr(Schema.String),
    /** What is wrong with each part. */
    problems: Schema.Struct({ subject: Schema.NullOr(Schema.String), body: Schema.NullOr(Schema.String) }),
    /** Who may not change it only reads it. */
    maySend: Schema.Boolean,
  }),
  model: Model,
  message: Message,
  events: Events,
  reads: { words: Words },
}).make({
  init: ({ props: { draft } }) => begin(draft.body),
  onPropsChange: ({ draft }, previous) => (draft.body === previous.draft.body ? undefined : Message.Rewritten()),
  update: ($, message) => {
    const { draft, language } = $.props;
    const { next, parts, title } = $.model;
    const tell = (model: Model, subject = draft.subject) =>
      $.set(model).emit(Events.Changed({ draft: { subject, body: textOf(model, language) } }));
    const change = (id: number, how: (part: Part) => Part) =>
      tell({ ...$.model, parts: Array.map(parts, (part) => (part.id === id ? how(part) : part)) });
    const inRows = (id: number, how: (rows: ReadonlyArray<Row>) => ReadonlyArray<Row>) =>
      change(id, (part) => (part._tag === "Values" ? { ...part, rows: how(part.rows) } : part));
    const inRow = (id: number, row: number, how: (row: Row) => Row) =>
      inRows(
        id,
        Array.map((each) => (each.id === row ? how(each) : each)),
      );
    return Message.match(message, {
      Rewritten: () => $.set(textOf($.model, language) === draft.body ? $.model : begin(draft.body)),
      SubjectWritten: ({ text }) => tell($.model, text),
      TitleWritten: ({ text }) => tell({ ...$.model, title: text }),
      TextWritten: ({ part: id, text }) => change(id, (part) => (part._tag === "Text" ? { ...part, text } : part)),
      ButtonWritten: ({ field, part: id, text }) =>
        change(id, (part) => (part._tag === "Button" ? { ...part, [field]: text } : part)),
      ValueWritten: ({ field, part, row, text }) => inRow(part, row, (each) => ({ ...each, [field]: text })),
      Shown: ({ isAlways, part, row }) =>
        inRow(part, row, (each) => ({ ...each, needs: isAlways ? null : (each.needs ?? saidIn(each.value)) })),
      Moved: ({ from, part, to }) => inRows(part, (rows) => reordered(rows, from, to)),
      PartMoved: ({ from, to }) => tell({ ...$.model, parts: reordered(parts, from, to) }),
      RowAdded: ({ part: id }) =>
        tell({
          ...$.model,
          next: next + 1,
          parts: Array.map(parts, (part) =>
            part.id === id && part._tag === "Values" ? { ...part, rows: [...part.rows, { ...blank, id: next }] } : part,
          ),
        }),
      RowRemoved: ({ part, row }) =>
        inRows(
          part,
          Array.filter(({ id }) => id !== row),
        ),
      Added: ({ isAbove, kind }) => {
        const added = {
          Values: () => Part.cases.Values.make({ id: next, rows: [{ ...blank, id: next + 1 }] }),
          Text: () => Part.cases.Text.make({ id: next, text: "" }),
          Link: () => Part.cases.Link.make({ id: next }),
          Button: () => Part.cases.Button.make({ id: next, label: "", address: "" }),
        }[kind]();
        // The way on stays the last.
        const isBefore = kind !== "Link" && parts.at(-1)?._tag === "Link";
        return tell({
          title,
          next: next + 2,
          parts: isAbove
            ? [added, ...parts]
            : isBefore
              ? [...Array.dropRight(parts, 1), added, ...Array.takeRight(parts, 1)]
              : [...parts, added],
        });
      },
      Removed: ({ part: id }) => tell({ ...$.model, parts: Array.filter(parts, (part) => part.id !== id) }),
    });
  },
  view: (h, { parts, title }) => {
    const { button, draft, insertable, labels: own, language, maySend, paths, problems, variables } = h.props;
    const { words } = h.reads;
    const { common } = words.messages;
    const marked = { language, insertable, variables, insert: own.insert };
    const has = (kind: Part["_tag"]) => Array.some(parts, ({ _tag }) => _tag === kind);

    const kindOf = Part.match({
      Values: () => own.values,
      Text: () => own.text,
      Link: () => own.button,
      Button: () => own.ownButton,
    });
    /** What a part is called where it is moved, and for whoever only hears what is in it. Several of a kind have numbers. */
    const nameOf = (part: Part) => {
      const alike = Array.filter(parts, ({ _tag }) => _tag === part._tag);
      return pipe(
        Array.findFirstIndex(alike, ({ id }) => id === part.id),
        Option.filter(() => alike.length > 1),
        Option.match({
          onNone: () => kindOf(part),
          onSome: (index) => common.about(kindOf(part), words.format.number(index + 1)),
        }),
      );
    };
    const surface = (part: Part) => h.section.class("stack").attrs({ role: "group", "aria-label": nameOf(part) });
    /** The same for a value, which may not have a name yet. */
    const valueName = (name: string, index: number) =>
      name === "" ? common.about(own.value, words.format.number(index + 1)) : name;

    const valuesOf = (part: Extract<Part, { readonly _tag: "Values" }>) =>
      surface(part).children(
        h.div
          .class("row-apart")
          .children(
            h.h2(own.values),
            maySend && Button(h, { label: own.addValue, look: "text", onPress: Message.RowAdded({ part: part.id }) }),
          ),
        Array.isReadonlyArrayNonEmpty(part.rows) &&
          h.div
            .class("mail-value mail-value-head faint small")
            .attr("aria-hidden", "true")
            .children(h.span(own.valueName), h.span(own.value), h.span(own.shown)),
        Sorting(h, words, {
          key: `values ${part.id}`,
          rows: Array.map(part.rows, ({ id, name }, index) => ({ id: `${id}`, name: valueName(name, index) })),
          moved: (from, to) => Message.Moved({ part: part.id, from, to }),
          row: (index) => {
            const row = part.rows[index];
            if (row === undefined) return null;
            const at = { part: part.id, row: row.id };
            const id = `${paths.body}-${row.id}`;
            const isAlways = row.needs === null;
            const called = valueName(row.name, index);
            // A row that is wholly blank is left out. Whoever has filled in one half of it is told of the other.
            const isRequired = !isBlank(row.name) || !isBlank(row.value);
            const missing = (text: string, other: string) =>
              isBlank(text) && !isBlank(other)
                ? { problem: common.problem(words.format).Missing({ _tag: "Missing" }) }
                : {};
            return h.div
              .class("mail-value")
              .attrs({ role: "group", "aria-label": called })
              .children(
                MarkedField(h, {
                  key: `name ${row.id}`,
                  props: {
                    ...marked,
                    id: `${id}-name`,
                    label: own.valueName,
                    isNamedElsewhere: true,
                    isRequired,
                    ...missing(row.name, row.value),
                    value: row.name,
                    insertable: [],
                  },
                  onEmit: { Changed: ({ text }) => Message.ValueWritten({ ...at, field: "name", text }) },
                }),
                MarkedField(h, {
                  key: `value ${row.id}`,
                  props: {
                    ...marked,
                    id: `${id}-value`,
                    label: own.value,
                    isNamedElsewhere: true,
                    isRequired,
                    ...missing(row.value, row.name),
                    value: row.value,
                  },
                  onEmit: { Changed: ({ text }) => Message.ValueWritten({ ...at, field: "value", text }) },
                }),
                BareSelect(h, {
                  id: `${id}-shown`,
                  name: `${id}-shown`,
                  label: own.shown,
                  isRequired: true,
                  value: isAlways ? "always" : "given",
                  options: [
                    { value: "always", label: own.always },
                    // There has to be something that can be missing.
                    ...(isAlways && Predicate.isNull(saidIn(row.value))
                      ? []
                      : [{ value: "given" as const, label: own.ifGiven }]),
                  ],
                  onPick: (chosen) => Message.Shown({ ...at, isAlways: chosen === "always" }),
                }),
                maySend &&
                  IconButton(h, {
                    icon: "close",
                    label: common.about(common.remove, called),
                    isBare: true,
                    onPress: Message.RowRemoved(at),
                  }),
              );
          },
        }),
      );

    const removal = (part: Part) =>
      maySend && Button(h, { label: common.remove, look: "text", onPress: Message.Removed({ part: part.id }) });

    const drawn = Part.match({
      Values: valuesOf,
      Text: (part) =>
        surface(part).children(
          h.div.class("row-apart").children(h.h2(own.text), removal(part)),
          MarkedField(h, {
            key: `text ${part.id}`,
            props: {
              ...marked,
              id: `${paths.body}-${part.id}`,
              label: own.text,
              isNamedElsewhere: true,
              isRequired: false,
              rows: 4,
              value: part.text,
            },
            onEmit: { Changed: ({ text }) => Message.TextWritten({ part: part.id, text }) },
          }),
        ),
      Link: (part) =>
        surface(part).children(
          h.div.class("row-apart").children(h.h2(own.button), removal(part)),
          h.p.attr("lang", language).children(button),
        ),
      Button: (part) => {
        const id = `${paths.body}-${part.id}`;
        const written = (field: "address" | "label") => (text: string) =>
          Message.ButtonWritten({ part: part.id, field, text });
        const isBegun = !isBlank(part.label) || !isBlank(part.address);
        const { Misshapen, Missing } = common.problem(words.format);
        const missing = Missing({ _tag: "Missing" });
        return surface(part).children(
          h.div.class("row-apart").children(h.h2(own.ownButton), removal(part)),
          h.div.class("columns").children(
            TextField(h, words, {
              id: `${id}-label`,
              name: `${id}-label`,
              label: own.buttonText,
              value: part.label,
              isRequired: true,
              problem: isBegun && isBlank(part.label) ? missing : undefined,
              onUpdate: written("label"),
            }),
            TextField(h, words, {
              id: `${id}-address`,
              name: `${id}-address`,
              type: "url",
              label: own.address,
              value: part.address,
              isRequired: true,
              problem: !isBegun
                ? undefined
                : isBlank(part.address)
                  ? missing
                  : Option.isNone(buttonIn(`[-](${String.trim(part.address)})`))
                    ? Misshapen({ _tag: "Misshapen", shape: "web_address" })
                    : undefined,
              onUpdate: written("address"),
            }),
          ),
        );
      },
    });
    return h.div.class("form").children(
      h.section.class("stack").children(
        MarkedField(h, {
          key: "subject",
          props: {
            ...marked,
            id: paths.subject,
            label: own.subject,
            isRequired: true,
            value: draft.subject,
            problem: problems.subject ?? undefined,
          },
          onEmit: { Changed: ({ text }) => Message.SubjectWritten({ text }) },
        }),
        MarkedField(h, {
          key: "title",
          props: {
            ...marked,
            id: `${paths.body}-title`,
            label: own.title,
            isRequired: false,
            placeholder: draft.subject,
            value: title,
          },
          onEmit: { Changed: ({ text }) => Message.TitleWritten({ text }) },
        }),
      ),
      maySend &&
        h.div(
          Button(h, {
            label: own.textAbove,
            icon: "add",
            look: "text",
            onPress: Message.Added({ kind: "Text", isAbove: true }),
          }),
        ),
      Sorting(h, words, {
        key: "parts",
        rows: Array.map(parts, (part) => ({ id: `${part.id}`, name: nameOf(part) })),
        moved: (from, to) => Message.PartMoved({ from, to }),
        row: (index) => {
          const part = parts[index];
          return part === undefined ? null : drawn(part);
        },
      }),
      maySend &&
        h.div.class("stack").children(
          h.div.class("row").children(
            !has("Values") &&
              Button(h, {
                label: own.values,
                icon: "add",
                look: "text",
                onPress: Message.Added({ kind: "Values", isAbove: false }),
              }),
            Button(h, {
              label: own.text,
              icon: "add",
              look: "text",
              onPress: Message.Added({ kind: "Text", isAbove: false }),
            }),
            !has("Link") &&
              button !== null &&
              Button(h, {
                label: own.button,
                icon: "add",
                look: "text",
                onPress: Message.Added({ kind: "Link", isAbove: false }),
              }),
            Button(h, {
              label: own.ownButton,
              icon: "add",
              look: "text",
              onPress: Message.Added({ kind: "Button", isAbove: false }),
            }),
          ),
        ),
      problems.body !== null && Note(h, { id: paths.body, problem: problems.body }),
    );
  },
});
