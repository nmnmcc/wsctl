/**
 * Forms that are made from the schema of what they send. The schema says what
 * is wrong with a form, here just as at the server, and a form gives away only
 * what the schema lets pass.
 *
 * A form holds the encoded side of its schema, and for numbers also the text
 * that stands in the field until it reads as one. It has no markup: `Fields`
 * draws what is common, and a page may draw any other control with the parts.
 */
import {
  Array,
  Clock,
  DateTime,
  Duration,
  Effect,
  Equal,
  Function,
  Number,
  Optic,
  Option,
  pipe,
  Predicate,
  Record,
  Redacted,
  Result,
  Schema,
  SchemaGetter,
  SchemaParser,
  type Scope,
  Stream,
  String,
  Struct,
} from "effect";
import { Command, Component, Mount, Subscription, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";
import { FormFocusInvalid } from "effect/ui/kit";

import { blamedIn, partIn, placesIn } from "#domain/Blame";
import { hasParts } from "#domain/Parts";
import type { Need } from "#domain/Permission";
import * as Problem from "#domain/Problem";

import { SaysWrong } from "./Blamed.ts";
import { Failure, isDenial } from "./Failure.ts";
import { GoingOn, goneTo } from "./GoingOn.ts";
import { isTaking } from "./Insertion.ts";
import { changedMark } from "./Lost.ts";
import { Page } from "./Page.ts";
import { Picked } from "./Picked.ts";
import { pursued, Purpose } from "./Purpose.ts";
import { Rights } from "./Rights.ts";
import { SentByKey } from "./SentByKey.ts";
import { done, failed, idle, pending, restsUntil, Submission } from "./Submission.ts";
import { told } from "./Toasts.ts";
import { type Holding, Unsaved } from "./Unsaved.ts";
import { type Edits, Kept, sent as sentOf, Texts, Unsent, unsentMark, wrote } from "./Unsent.ts";
import { Untouch } from "./Untouched.ts";
import { Words } from "./Words.ts";

/** A part of what a form holds, and how the whole looks with another value in its place. */
export interface Cell<A, Whole> {
  /** The path to it, such as `address.lines.0`. */
  readonly path: string;
  readonly value: A;
  readonly set: (value: A) => Whole;
}

/** A field of a part that is a record. One that is given nothing is left out, as its schema has it. */
export const at = <A extends object, K extends keyof A & string, Whole>(
  { path, set, value }: Cell<A, Whole>,
  key: K,
): Cell<A[K], Whole> => {
  const field = Optic.id<A>().optionalKey(key);
  return {
    path: path === "" ? key : `${path}.${key}`,
    value: value[key],
    set: (next) => set(field.replace(next, value)),
  };
};

/** The entries of a part that is a list. */
export const entriesOf = <A, Whole>({
  path,
  set,
  value,
}: Cell<ReadonlyArray<A>, Whole>): ReadonlyArray<Cell<A, Whole>> =>
  Array.map(value, (entry, index) => ({
    path: `${path}.${index}`,
    value: entry,
    set: (next) => set(Array.map(value, (other, position) => (position === index ? next : other))),
  }));

/** The entry of a part that has one for each of several things, if it has one for this. */
export const entryOf = <A, Whole>(
  { path, set, value }: Cell<Readonly<Record<string, A>>, Whole>,
  key: string,
): Option.Option<Cell<A, Whole>> =>
  Option.map(Record.get(value, key), (entry) => ({
    path: `${path}.${key}`,
    value: entry,
    set: (next) => set(Record.set(value, key, next)),
  }));

export const added = <A, Whole>({ set, value }: Cell<ReadonlyArray<A>, Whole>, entry: A): Whole =>
  set([...value, entry]);

export const removed = <A, Whole>({ set, value }: Cell<ReadonlyArray<A>, Whole>, index: number): Whole =>
  set(Array.remove(value, index));

/** An entry at another place, with those between closing up. Where there is no such place, all stay where they are. */
export const arranged = <A, Whole>({ set, value }: Cell<ReadonlyArray<A>, Whole>, from: number, to: number): Whole =>
  set(
    pipe(
      Array.get(value, from),
      Option.flatMap((entry) => Array.insertAt(Array.remove(value, from), to, entry)),
      Option.getOrElse(() => value),
    ),
  );

/** An entry in the place of its neighbour, which is `by` places further. */
export const moved = <A, Whole>(cell: Cell<ReadonlyArray<A>, Whole>, index: number, by: -1 | 1): Whole =>
  arranged(cell, index, index + by);

/**
 * The same with something else at a path, whether or not it may stand there. The part that a path leads through is one that
 * is there, as its name can have dots itself, such as that of a domain.
 */
const placed = (whole: unknown, path: string, change: (value: unknown) => unknown): unknown => {
  if (path === "") return change(whole);
  const within = (key: string, part: unknown) =>
    path === key || String.startsWith(`${key}.`)(path)
      ? placed(part, String.slice(key.length + 1)(path), change)
      : part;
  if (Array.isArray(whole)) return Array.map(whole, (entry, index) => within(`${index}`, entry));
  return Predicate.isReadonlyObject(whole) ? Record.map(whole, (part, key) => within(key, part)) : whole;
};

/** What stands at a path. */
const partAt = (whole: unknown, path: string): Option.Option<unknown> =>
  Option.map(
    Array.findFirst(placesIn(whole), (place) => place.path === path),
    Struct.get("value"),
  );

/**
 * The same with each part in which something is wrong as it was before. It is the whole part, as the things within it, such
 * as the lines of a quote, belong together.
 */
const withoutParts = (whole: unknown, before: unknown, wrong: ReadonlyArray<string>): unknown =>
  Predicate.isReadonlyObject(whole) && Predicate.isReadonlyObject(before)
    ? Record.map(whole, (part, key) =>
        Record.has(before, key) && Array.some(wrong, (path) => path === key || String.startsWith(`${key}.`)(path))
          ? before[key]
          : part,
      )
    : whole;

/** How a value is written as text, and read again. */
export interface Notation<A> {
  readonly show: (value: A) => string;
  readonly read: (text: string) => A;
  /** Some value in it, for whoever has written what does not read as one. */
  readonly like?: string;
}

export const inNotation = <A, Whole>(
  { path, set, value }: Cell<A, Whole>,
  { read, show }: Notation<A>,
): Cell<string, Whole> => ({ path, value: show(value), set: (text) => set(read(text)) });

/** How what may be missing is written, such as a choice of none. */
export const orNone: Notation<string | null> = {
  show: (value) => value ?? "",
  read: (text) => (text === "" ? null : text),
};

/** How a list is written that has one entry in each line. */
export const inLines: Notation<ReadonlyArray<string>> = {
  show: Array.join("\n"),
  read: (text) => pipe(String.split("\n")(text), Array.map(String.trim), Array.filter(String.isNonEmpty)),
};

/** How a box that is ticked or not is written. */
export const ticked: Notation<boolean> = { show: (is) => (is ? "yes" : ""), read: (text) => text !== "" };

/** What a form holds with other texts in some of its fields, by their paths. One that it has no field for is left out. */
export const withTexts = <Whole>(
  keeps: (whole: Cell<Whole, Whole>) => ReadonlyArray<Cell<string, Whole>>,
  values: Whole,
  texts: Texts,
): Whole =>
  Array.reduce(Record.toEntries(texts), values, (value, [path, text]) =>
    pipe(
      Array.findFirst(keeps({ path: "", value, set: Function.identity }), (cell) => cell.path === path),
      Option.match({ onNone: () => value, onSome: ({ set }) => set(text) }),
    ),
  );

const anyhow = { disableChecks: true };

/**
 * What a form holds at first when it changes something that is there already, whether or not its rules let that pass. It
 * may be put together from several places, or be from before a rule, and nobody could put it right without the form.
 */
export const filled = <A, Whole>(input: Schema.Codec<A, Whole>): ((value: A) => Whole) => {
  const encode = Schema.encodeUnknownResult(input, anyhow);
  return (value) => Result.getOrThrow(encode(value));
};

/** All that a form holds, and what stands in fields whose values are no texts. */
interface Held<Whole> {
  readonly values: Whole;
  readonly drafts: Readonly<Record<string, string>>;
}

/**
 * What a control tells its form: what it was drawn from, and what somebody made of that. Several can be changed before
 * any is drawn again, as by a program that fills in passwords, so each tells only of the difference.
 */
export interface Change<Whole> {
  readonly _tag: "Changed";
  readonly from: Held<Whole>;
  readonly to: Held<Whole>;
}

/** Makes such a change. */
export type Tell<Whole> = (values: Whole, draft?: Readonly<Record<string, string>>) => Change<Whole>;

/** What controls need besides the form: the words for the reader, what they may do, where to tell of something, and to live as long as they are there. */
type Needs = Component.Shared.Of<typeof Rights | typeof ToastProvider | typeof Words> | Scope.Scope;

/** What fields draw within a form. */
export type Drawn<M> = View.Content<M, Needs | Component.Shared<string>>;

/** Puts a control into a form. It is a component of its own, whose messages go to the form, and can hold other fields. */
export type Within<Whole> = <M>(
  h: Html.H<M>,
  key: string,
  draw: (h: Html.H<Change<Whole>>, tell: Tell<Whole>) => Drawn<Change<Whole>>,
) => Drawn<M>;

/** What draws a control. It is a function, and every view of the form gives a new one, so it never travels with a page. */
export type Draw<Whole> = (h: Html.H<Change<Whole>>) => Drawn<Change<Whole>>;

const Root = Html.ref("Form", "form");
/** The button that moves an entry of a list, which goes along with it. */
const Mover = Html.ref("Mover", "button");
const moverOf = ({ by, index, list }: Placed) => Mover.at(`${list}.${index}.${by}`);

/**
 * The paths of the parts of a whole that are different. A list is there once for each entry that came, went or was changed,
 * and once if its entries only stand in another order.
 */
const differences = (one: unknown, other: unknown, path = ""): ReadonlyArray<string> => {
  if (Equal.equals(one, other)) return [];
  if (Array.isArray(one) && Array.isArray(other)) {
    const [gone, came] = [Array.difference(one, other).length, Array.difference(other, one).length];
    return Array.replicate(path, Math.max(1, gone, came, Math.abs(one.length - other.length)));
  }
  if (!Predicate.isReadonlyObject(one) || !Predicate.isReadonlyObject(other)) return [path];
  const keys: ReadonlyArray<string> = Array.union(Record.keys(one), Record.keys(other));
  const within = Array.flatMap(keys, (key) => differences(one[key], other[key], path === "" ? key : `${path}.${key}`));
  // What has no parts to compare, such as a file or a secret, is one itself.
  return Array.isReadonlyArrayEmpty(within) ? [path] : within;
};

/**
 * What is there now, with the change that made one thing of another. Where nothing was changed, it stays as it is, and what
 * is gone by now stays gone.
 */
const changed = (from: unknown, to: unknown, now: unknown): unknown => {
  if (Equal.equals(from, to)) return now;
  if (Equal.equals(from, now)) return to;
  if (hasParts(from) && hasParts(to) && hasParts(now)) {
    return Array.reduce(Array.union(Record.keys(from), Record.keys(to)), now, (whole, key) =>
      Equal.equals(from[key], to[key])
        ? whole
        : !Record.has(to, key)
          ? Record.remove(whole, key)
          : Record.has(from, key) && !Record.has(now, key)
            ? whole
            : { ...whole, [key]: changed(from[key], to[key], now[key]) },
    );
  }
  // An entry that was added or removed has moved the others, and then the whole list is what was changed.
  return Array.isArray(from) &&
    Array.isArray(to) &&
    Array.isArray(now) &&
    from.length === to.length &&
    to.length === now.length
    ? Array.map(to, (entry, index) => changed(from[index], entry, now[index]))
    : to;
};

/** What a form held before somebody did something in it. */
interface Step<Whole> extends Held<Whole> {
  /** The field that they wrote in. What they write in one field is one step until they do something else. */
  readonly field: string | null;
}

/** The only field in which one thing that a form held is different from another, or null if more than that has changed. */
const fieldBetween = <Whole>(before: Held<Whole>, now: Held<Whole>): string | null => {
  const [written, ...others] = differences(before.drafts, now.drafts);
  if (written !== undefined) return Array.isReadonlyArrayEmpty(others) ? written : null;
  const [path, ...more] = differences(before.values, now.values);
  const isList = (values: Whole) => Option.exists(partAt(values, path ?? ""), Array.isArray);
  return path === undefined || more.length > 0 || isList(before.values) || isList(now.values) ? null : path;
};

/** So many steps somebody can go back. Of more, the first one stays, so that they always get back to the beginning. */
const stepsKept = 50;

const withStep = <Whole>(steps: ReadonlyArray<Step<Whole>>, step: Step<Whole>): ReadonlyArray<Step<Whole>> =>
  steps.length < stepsKept
    ? [...steps, step]
    : [...Array.take(steps, 1), ...Array.takeRight(steps, stepsKept - 2), step];

/** The steps without those at the end that lead nowhere, as they held what there is now. */
const endingIn = <Whole>(steps: ReadonlyArray<Step<Whole>>, values: Whole): ReadonlyArray<Step<Whole>> => {
  const isSame = Option.exists(Array.last(steps), (last) => Equal.equals(last.values, values));
  return isSame ? endingIn(Array.dropRight(steps, 1), values) : steps;
};

/** The steps that lead to what a form holds now. */
const stepsTo = <Whole>(
  steps: ReadonlyArray<Step<Whole>>,
  before: Held<Whole>,
  now: Held<Whole>,
): ReadonlyArray<Step<Whole>> => {
  const field = fieldBetween(before, now);
  const isSame = field !== null && Option.exists(Array.last(steps), (last) => last.field === field);
  return endingIn(isSame ? steps : withStep(steps, { ...before, field }), now.values);
};

/** Where the entry of a list stands now that somebody has moved, and which of its buttons they pressed. */
export interface Placed {
  /** The path of the list. */
  readonly list: string;
  readonly index: number;
  readonly by: -1 | 1;
}

/** Ends the path of the choice that decides what the thing around it is. */
const tag = "._tag";

/** A browser would leave the page for a file that is dropped beside. */
const dropping: Html.DropTargetOptions = { accepts: ["Files"], dropEffect: "copy", preventDefault: "always" };

/** The call that a form or a button makes: a command service for an endpoint of the API, or one that does the same. */
export interface Sender<Args, Sent, R> {
  readonly success: Schema.Codec<Sent>;
  readonly make: (args: Args) => Command.Unmatched<Sent, Failure, R, "Effect">;
}

interface Options<A, Whole, Subject, Args, Sent, R, RO> {
  /** What is sent. */
  readonly input: Schema.Codec<A, Whole>;
  readonly command: Sender<Args, Sent, R>;
  /** Another way to do something with the same, for a button of its own, such as one by which it holds at once. */
  readonly otherwise?: Pick<Sender<Args, unknown, RO>, "make"> | undefined;
  /** What that is given, if it is more or less than is sent. */
  readonly argsOtherwise?: (input: A, subject: Subject) => Args;
  /** What it needs to send it, if that is not what is usual on the page. */
  readonly needs?: Need | undefined;
  /** The form is blank again once it was sent, as befits one that adds something or holds a secret. */
  readonly isOnceOnly?: boolean;
  /** Leaves out what the form shall not hold any longer once it was sent, such as a new secret among other things. */
  readonly forget?: (values: Whole) => Whole;
  /** Nobody would miss what it holds, such as a choice, a filter or what someone signs in with. Whoever leaves is not asked. */
  readonly isFleeting?: boolean;
  /**
   * Whether it sends itself once somebody stops typing, as a draft does that nobody sees before it is published. A part
   * that is not right yet says so and waits until it is, without the others waiting for it. What was refused waits until
   * something else stands there.
   */
  readonly savesItself?: boolean;
  /**
   * What of it is lost if somebody leaves now, where something else keeps it, such as a draft at the server, or where it
   * is on its way there.
   */
  readonly loses?: (values: Whole, subject: Subject, isUnderway: boolean) => Holding;
  /** What or whom it is about, where it is done only once somebody has shown again who they are. */
  readonly names?: (input: A) => string;
  /** The texts that the browser keeps until they are sent, if the page says under which name. */
  readonly keeps?: (whole: Cell<Whole, Whole>) => ReadonlyArray<Cell<string, Whole>>;
  /**
   * Where to go on once the subject is gone, if the page is about it: the list of such things, or what has taken its
   * place.
   */
  readonly backTo?: (subject: Subject, result: Sent) => string;
}

const noSecret = Redacted.make("");

/** JSON has no word for what stands for a number that was not written yet, so its name stands there under this one. */
const unwritten = "~number";

const isList = (value: Schema.Json): value is Schema.JsonArray => Array.isArray(value);
const isRecord = (value: Schema.Json): value is Schema.JsonObject => Predicate.isObject(value);
const throughout = (value: Schema.Json, change: (value: Schema.Json) => Schema.Json): Schema.Json =>
  isList(value)
    ? Array.map(value, (entry) => change(entry))
    : isRecord(value)
      ? Record.map(value, (entry) => change(entry))
      : value;
const withUnwritten = (value: Schema.Json): Schema.Json =>
  Predicate.isNumber(value) && !globalThis.Number.isFinite(value)
    ? { [unwritten]: `${value}` }
    : throughout(value, withUnwritten);
const fromUnwritten = (value: Schema.Json): Schema.Json =>
  Predicate.hasProperty(value, unwritten) && Predicate.isString(value[unwritten])
    ? Option.getOrElse(Number.parse(value[unwritten]), () => Problem.noNumber)
    : throughout(value, fromUnwritten);

/**
 * What a form holds, by its shape and not by its rules. Those are not kept
 * before it is filled in, and it still has to come from the server, and to be
 * there again for whoever comes back to the page. It is declared over the whole,
 * because the library looks there for secrets, and keeps no state that has one.
 */
export const unfinished = <Whole>(whole: Schema.Codec<Whole>): Schema.Codec<Whole> =>
  Schema.declareConstructor<Whole>()(
    [whole],
    ([held]) => {
      const read = SchemaParser.decodeUnknownEffect(held, anyhow);
      return (input) => read(input);
    },
    {
      toCodecJson: ([held]) => {
        const json = Schema.toCodecJson(held);
        return Schema.link<Whole>()(Schema.Json, {
          decode: SchemaGetter.transformEffect((kept) => SchemaParser.decodeEffect(json, anyhow)(fromUnwritten(kept))),
          encode: SchemaGetter.transformEffect((values) =>
            Effect.map(SchemaParser.encodeUnknownEffect(json, anyhow)(values), withUnwritten),
          ),
        });
      },
    },
  );

/** So long nobody types before a form that saves itself does so. Whoever turns away may not come back. */
const pauseOf = (isVisible: boolean) => Duration.seconds(isVisible ? 2 : 0);

const build = <A, Whole extends object, Subject, SubjectCode, Args, Sent, R, RO>(
  name: string,
  subject: Schema.Codec<Subject, SubjectCode>,
  {
    backTo,
    argsOtherwise,
    command,
    forget = Function.identity,
    input,
    isFleeting = false,
    isOnceOnly = false,
    keeps = Array.empty,
    loses = Function.constant<Holding>("page"),
    names,
    needs,
    otherwise,
    savesItself = false,
  }: Options<A, Whole, Subject, Args, Sent, R, RO>,
  args: (input: A, subject: Subject, known: Whole) => Args,
  isNew: boolean,
) => {
  const Values = unfinished(Schema.toEncoded(input));
  const Drafts = Schema.Record(Schema.String, Schema.String);
  const Held = Schema.Struct({ values: Values, drafts: Drafts });
  const isHeld = Schema.is(Held);
  const isWhole = Schema.is(Values);
  const Changing = Schema.Struct({ from: Held, to: Held });
  const Step = Schema.Struct({ ...Held.fields, field: Schema.NullOr(Schema.String) });
  const Place = Schema.Struct({ list: Schema.String, index: Schema.Int, by: Schema.Literals([-1, 1]) });
  const Message = UiSchema.TaggedEnum({
    Changed: Changing.fields,
    /** An entry of a list has another place. */
    Moved: { change: Changing, place: Place },
    /** Somebody takes back what they did last, or does again what they took back. */
    WentBack: {},
    WentOn: {},
    /** It has other values from elsewhere, or the browser says what it has kept, of which these texts are new. */
    Refreshed: { values: Values, came: Texts },
    Pressed: {
      /** What goes along with the button, such as another choice than the one that the form shows. */
      along: Schema.NullOr(Changing),
      isOtherwise: Schema.Boolean,
    },
    Sent: { result: command.success, values: Values, about: subject },
    /** The same was done in the other way. No page has to go on from that. */
    SentOtherwise: {},
    /** What was to take the thing of the page away has not made anything old, so the page still has to look again. */
    Failed: { failure: Failure },
    /** Whether a field says what was wrong, now that it is drawn. */
    Looked: { isSaid: Schema.Boolean },
    Rested: {},
    /** Nobody has typed for a while. */
    Paused: {},
    Turned: { isVisible: Schema.Boolean },
    /** The same as `Sent` and `Failed` of what it has sent by itself. Whoever goes on typing is not disturbed. */
    SavedItself: { result: command.success, values: Values, about: subject },
    FailedItself: { failure: Failure },
  });
  /** The form for the controls within it, which tell it what people change. */
  const Within = Component.sharedKey({ name, schema: Schema.Null, message: Message, receives: ["Changed"] });
  const Control = Html.component({
    name: "Control",
    props: Schema.Struct({ draw: Schema.declare((draw): draw is Draw<Whole> => Predicate.isFunction(draw)) }),
    model: Schema.Null,
    message: Message.cases.Changed,
  }).make({
    init: () => null,
    update: ($, change) => $.send(Within, change),
    view: (h) => h.props.draw(h),
  });
  const Events = UiSchema.TaggedEnum({
    Sent: {
      result: command.success,
      /** What was sent, for a page that goes on from it. */
      values: Values,
      /** What it was about at that time. */
      about: subject,
      /** What the form holds now, as somebody may have gone on typing in the meantime. */
      rest: Values,
    },
  });
  const onFailure = (failure: Failure) => Message.Failed({ failure });
  const decode = Schema.decodeUnknownResult(input, { errors: "all", reportInput: true });
  const problemsOf = (values: unknown): Problem.Problems =>
    Result.match(decode(values), { onFailure: ({ issue }) => Problem.ofIssue(issue), onSuccess: () => new Map() });

  const wholeOf = (value: Whole): Cell<Whole, Whole> => ({ path: "", value, set: Function.identity });
  /** What was sent, without a secret that was wrong. It is typed anew. */
  const withoutBlamed = (submission: Submission, values: Whole): Whole => {
    if (submission._tag !== "Failed" || submission.at === null) return values;
    const blank = placed(values, submission.at, (value) => (Redacted.isRedacted(value) ? noSecret : value));
    return isWhole(blank) ? blank : values;
  };
  const looking = SaysWrong.make({ form: Root }).pipe(Command.map((isSaid) => Message.Looked({ isSaid })));
  /** Something was refused, at the field that it is about if the form has one for it. */
  const failedWith = (failure: Failure, values: Whole): Submission =>
    failed(failure, isDenial(failure) ? Option.getOrNull(blamedIn(failure, values)) : null);
  /** What the server found wrong with what was sent, at each part that nobody has changed since. */
  const refusedIn = (submission: Submission, sent: Whole, values: Whole): Problem.Problems => {
    if (submission._tag !== "Failed" || submission.failure._tag !== "Refused") return new Map();
    return new Map(
      pipe(
        Record.toEntries(submission.failure.problems ?? {}),
        Array.map(([part, problem]) => [partIn(sent, part), problem] as const),
        // A secret that was wrong is blank again.
        Array.filter(([path]) => path === submission.at || Equal.equals(partAt(sent, path), partAt(values, path))),
      ),
    );
  };
  const textsOf = (values: Whole): Texts =>
    Record.fromIterableWith(keeps(wholeOf(values)), ({ path, value }) => [path, value]);
  /** What it holds once somebody comes back to it. */
  const withKept = (values: Whole, kept: Kept | null | undefined): Whole => withTexts(keeps, values, kept?.texts ?? {});
  /** What it holds to begin with, if that is something else than it knows. Somebody can go back from there. */
  const begunWith = (known: Whole, values: Whole) => {
    const [before, now] = [
      { values: known, drafts: {} },
      { values, drafts: {} },
    ];
    return { ...now, steps: stepsTo([], before, now) };
  };
  /** What was edited since it held something else. What is as at first is not to be kept any more. */
  const editsIn = (values: Whole, known: Whole, before: Texts): Edits => {
    const first = textsOf(known);
    return pipe(
      textsOf(values),
      Record.filter((text, path) => text !== before[path]),
      Record.map((text, path) => (text === first[path] ? null : text)),
    );
  };

  return Html.component({
    name,
    props: Schema.Struct({
      initial: Values,
      subject,
      /** What is told once it was done, or null if what comes then says it by itself. Otherwise it was saved. */
      success: Schema.optionalKey(Schema.NullOr(Schema.String)),
      /** The same for the other way. */
      successOtherwise: Schema.optionalKey(Schema.String),
      /** What the browser has kept of it, or null if it keeps nothing. */
      kept: Schema.optionalKey(Schema.NullOr(Kept)),
    }),
    model: Schema.Struct({
      values: Values,
      /** What it held at first, or when it was sent. Whatever is different from it is not saved yet. */
      known: Values,
      /** What it held before each thing that somebody did in it, the last one at the end. */
      steps: Schema.Array(Step),
      /** What they have taken back, the last one at the end. */
      undone: Schema.Array(Held),
      /** The entry that was moved last, as long as nothing else was done. */
      place: Schema.NullOr(Place),
      /** What it has sent last, with all that was changed elsewhere since. */
      sent: Values,
      /**
       * What it held then, in the same way. That is something else if something went along with the button. What is different
       * from it was typed since.
       */
      held: Values,
      /** What stands in the fields whose values are not texts. */
      drafts: Drafts,
      /**
       * The paths of what was wrong when somebody tried to send the form, or null as long as nobody did. Before that nobody
       * is told what is wrong, and later not of a field that has only appeared since.
       */
      tried: Schema.NullOr(Schema.Array(Schema.String)),
      submission: Submission,
      /** How often something was typed, by which a pause is known. */
      changes: Schema.Int,
      /** Whether somebody has the page before them. */
      isVisible: Schema.Boolean,
      /** What it held when it last tried to send itself. That is not tried again. */
      offered: Schema.NullOr(Values),
      /** Whether what comes next from the server is what it has sent by itself. */
      awaitsOwn: Schema.Boolean,
    }),
    message: Message,
    events: Events,
    reads: {
      words: Words,
      rights: Rights,
      unsaved: {
        provider: Unsaved,
        optional: true,
        report: ({ known, submission, values }, { kept, subject: about }) =>
          isFleeting || Equal.equals(values, known)
            ? "nothing"
            : Equal.equals(values, withKept(known, kept))
              ? "session"
              : loses(values, about, submission._tag === "Pending"),
      },
      unsent: { provider: Unsent, optional: true },
      page: { provider: Page, optional: true },
    },
    shares: { key: Within, value: () => null, schema: Schema.Null, receives: ["Changed"] },
  }).make({
    init: ({ props: { initial, kept } }) => ({
      ...begunWith(initial, withKept(initial, kept)),
      known: initial,
      undone: [],
      place: null,
      sent: initial,
      held: initial,
      tried: null,
      submission: idle,
      changes: 0,
      isVisible: true,
      offered: null,
      awaitsOwn: false,
    }),
    onPropsChange: ({ initial, kept }, previous) =>
      Equal.equals(initial, previous.initial) && Equal.equals(kept, previous.kept)
        ? undefined
        : Message.Refreshed({
            values: initial,
            came: Record.filter(kept?.texts ?? {}, (text, path) => previous.kept?.texts?.[path] !== text),
          }),
    subscriptions: ({ model: { changes, isVisible, known, offered, submission, values } }) => {
      const until = restsUntil(submission);
      const isWaiting =
        savesItself &&
        until === null &&
        submission._tag !== "Pending" &&
        !Equal.equals(values, known) &&
        !Equal.equals(values, offered);
      return [
        savesItself && HtmlSubscription.onVisibility((is) => Message.Turned({ isVisible: is })),
        isWaiting &&
          // Whatever is typed begins the pause anew.
          Subscription.make("pausing", [changes, isVisible], () =>
            Stream.fromEffect(Effect.sleep(pauseOf(isVisible))).pipe(Stream.map(() => Message.Paused())),
          ),
        until !== null &&
          Subscription.make("resting", DateTime.toEpochMillis(until), (moment) =>
            Stream.fromEffect(
              Effect.flatMap(Clock.currentTimeMillis, (now) => Effect.sleep(Math.max(moment - now, 0))),
            ).pipe(Stream.map(() => Message.Rested())),
          ),
      ];
    },
    update: ($, message) => {
      /** What was sent is what is known from now on. What somebody has typed since it held something stays. */
      const settled = () => {
        const { drafts, held, sent, values } = $.model;
        const known = isOnceOnly ? $.props.initial : forget(sent);
        const rest = changed(held, values, known);
        return {
          ...$.model,
          ...begunWith(known, isWhole(rest) ? rest : values),
          known,
          undone: [],
          place: null,
          drafts: Equal.equals(values, held) ? {} : drafts,
          tried: null,
          submission: done,
          awaitsOwn: false,
        };
      };
      /** It holds something else, by what somebody did in it. */
      const holding = (held: typeof Held.Type, course: Pick<typeof $.model, "place" | "steps" | "undone">) => {
        const { known, submission, values } = $.model;
        const { kept } = $.props;
        // What was tried too often does not keep anybody from trying something else, and what was refused at a field
        // is said there until somebody changes that.
        const isElse =
          restsUntil(submission) === null
            ? submission._tag === "Failed" &&
              submission.at !== null &&
              !Equal.equals(partAt(values, submission.at), partAt(held.values, submission.at))
            : !Equal.equals(withoutBlamed(submission, values), withoutBlamed(submission, held.values));
        const next = $.set({
          ...$.model,
          ...held,
          ...course,
          changes: $.model.changes + 1,
          submission: submission._tag === "Done" || isElse ? idle : submission,
        });
        const edits = editsIn(held.values, known, textsOf(values));
        return Predicate.isNullish(kept) || Record.isEmptyRecord(edits)
          ? next
          : next.send(Unsent, wrote(kept.name, edits));
      };
      const present = Struct.pick($.model, ["values", "drafts"]);
      const making = ({ from, to }: typeof Changing.Type, place: typeof Place.Type | null) => {
        const next = changed(from, to, present);
        const held = isHeld(next) ? next : to;
        const { steps, undone } = $.model;
        // What a field only looks for changes nothing that somebody could go back to.
        const isDone = !Equal.equals(held.values, present.values);
        return holding(held, { place, steps: stepsTo(steps, present, held), undone: isDone ? [] : undone });
      };
      return Message.match(message, {
        Changed: (change) => making(change, null),
        Moved: ({ change, place }) =>
          making(change, place).run(HtmlCommand.Focus.make({ ref: moverOf(place) }).pipe(Command.asNoop)),
        WentBack: () => {
          const { steps, undone } = $.model;
          return Option.match(Array.last(steps), {
            onNone: () => $.model,
            onSome: ({ drafts, values }) =>
              holding(
                { values, drafts },
                { place: null, steps: Array.dropRight(steps, 1), undone: [...undone, present] },
              ),
          });
        },
        WentOn: () => {
          const { steps, undone } = $.model;
          return Option.match(Array.last(undone), {
            onNone: () => $.model,
            onSome: (held) =>
              holding(held, {
                place: null,
                steps: withStep(steps, { ...present, field: null }),
                undone: Array.dropRight(undone, 1),
              }),
          });
        },
        // What the form is about has changed elsewhere. Only what someone has typed here stays.
        Refreshed: ({ came, values: next }) => {
          const { awaitsOwn, known, values } = $.model;
          const since = (former: Whole): Whole => {
            const carried = changed(known, former, next);
            return isWhole(carried) ? carried : next;
          };
          const [sent, held] = [since($.model.sent), since($.model.held)];
          // Whoever goes back takes back what they did, and not what somebody else has done meanwhile.
          const steps = Array.map($.model.steps, (step) => ({ ...step, values: since(step.values) }));
          const undone = Array.map($.model.undone, (step) => ({ ...step, values: since(step.values) }));
          const coming = (before: Whole, later: Whole) => ({
            values: later,
            steps: stepsTo(steps, { values: before, drafts: {} }, { values: later, drafts: {} }),
            undone,
            known: next,
            sent,
            held,
          });
          if (Equal.equals(values, known)) {
            // The server may have tidied up what it was sent, such as a space at the end. Whoever only pauses goes on there.
            return awaitsOwn
              ? { ...$.model, awaitsOwn: false }
              : { ...$.model, ...coming(next, withKept(next, $.props.kept)), drafts: {} };
          }
          const merged = changed(known, values, next);
          // The browser says what it has kept a moment after the page is there. That holds where nobody has written since.
          const [now, first] = [textsOf(values), textsOf(known)];
          // So does what it has a place for only now, such as the street once the invoice is for a company.
          const unplaced = Record.filter($.props.kept?.texts ?? {}, (_, path) => !Record.has(now, path));
          const late = { ...Record.filter(came, (_, path) => now[path] === first[path]), ...unplaced };
          return isWhole(merged)
            ? { ...$.model, ...coming(merged, withTexts(keeps, merged, late)), awaitsOwn: false }
            : $.model;
        },
        // Nothing is sent while the last thing is on its way, or by whoever only looks.
        Pressed: ({ along, isOtherwise }) => {
          const all = along === null ? present : changed(along.from, along.to, present);
          const { values } = isHeld(all) ? all : present;
          return $.reads.rights.looksOnly || $.model.submission._tag === "Pending"
            ? $.model
            : Result.match(decode(values), {
                onFailure: ({ issue }) =>
                  $.set({
                    ...$.model,
                    tried: Array.fromIterable(Problem.ofIssue(issue).keys()),
                    submission: idle,
                  }).run(FormFocusInvalid.make({ ref: Root })),
                onSuccess: (decoded) => {
                  const next = $.set({
                    ...$.model,
                    sent: values,
                    held: present.values,
                    tried: null,
                    submission: pending,
                  }).send(Purpose, pursued($.reads.unsaved?.title ?? $.reads.page ?? null, names?.(decoded)));
                  const { subject: about } = $.props;
                  const other = isOtherwise ? argsOtherwise?.(decoded, about) : undefined;
                  const given = other ?? args(decoded, about, $.model.known);
                  return isOtherwise && otherwise !== undefined
                    ? next.run(
                        otherwise
                          .make(given)
                          .pipe(Command.match({ onSuccess: () => Message.SentOtherwise(), onFailure })),
                      )
                    : next.run(
                        command.make(given).pipe(
                          Command.match({
                            onSuccess: (result) => Message.Sent({ result, values, about }),
                            onFailure,
                          }),
                        ),
                      );
                },
              });
        },
        Sent: ({ about, result, values: sent }) => {
          const { kept, success = $.reads.words.messages.common.saved } = $.props;
          const next = settled();
          const blank = $.set(next).emit(Events.Sent({ result, values: sent, about, rest: next.values }));
          const step = isOnceOnly ? blank.run(Untouch.make({ form: Root })) : blank;
          const noted = Predicate.isNullish(kept)
            ? step
            : step.send(Unsent, sentOf(kept.name, editsIn(next.values, next.known, {})));
          const said = success === null ? noted : noted.send(ToastProvider, told(success));
          return backTo === undefined ? said : said.send(GoingOn, goneTo(backTo($.props.subject, result)));
        },
        SentOtherwise: () => {
          const { kept, successOtherwise = $.reads.words.messages.common.saved } = $.props;
          const held = settled();
          const next = $.set(held).send(ToastProvider, told(successOtherwise));
          return Predicate.isNullish(kept)
            ? next
            : next.send(Unsent, sentOf(kept.name, editsIn(held.values, held.known, {})));
        },
        // A field may say only now what is wrong with it, far from the button.
        Failed: ({ failure }) => {
          const submission = failedWith(failure, $.model.values);
          const values = withoutBlamed(submission, $.model.values);
          return $.set({ ...$.model, values, submission })
            .run(FormFocusInvalid.make({ ref: Root }))
            .run(looking);
        },
        Looked: ({ isSaid }) => {
          const { submission } = $.model;
          return isSaid || submission._tag !== "Failed"
            ? $.model
            : { ...$.model, submission: failed(submission.failure) };
        },
        Rested: () => ({ ...$.model, submission: idle }),
        Turned: ({ isVisible }) => ({ ...$.model, isVisible }),
        Paused: () => {
          const { known, values } = $.model;
          const { rights } = $.reads;
          if (rights.looksOnly || !rights.may(needs)) return { ...$.model, offered: values };
          const wrong = Array.fromIterable(problemsOf(values).keys());
          // Nobody is told of what they have not come to yet.
          const isOwn = (path: string) => !Equal.equals(partAt(values, path), partAt(known, path));
          const offered = { ...$.model, offered: values, tried: Array.filter(wrong, isOwn) };
          const right = withoutParts(values, known, wrong);
          if (!isWhole(right) || Equal.equals(right, known)) return offered;
          return Result.match(decode(right), {
            onFailure: () => offered,
            onSuccess: (decoded) =>
              $.set({ ...offered, sent: right, held: right, submission: pending }).run(
                command.make(args(decoded, $.props.subject, known)).pipe(
                  Command.match({
                    onSuccess: (result) => Message.SavedItself({ result, values: right, about: $.props.subject }),
                    onFailure: (failure) => Message.FailedItself({ failure }),
                  }),
                ),
              ),
          });
        },
        SavedItself: ({ about, result, values: sent }) =>
          $.set({ ...$.model, known: $.model.sent, submission: done, awaitsOwn: true }).emit(
            Events.Sent({ result, values: sent, about, rest: $.model.values }),
          ),
        FailedItself: ({ failure }) =>
          $.set({ ...$.model, submission: failedWith(failure, $.model.values) }).run(looking),
      });
    },
    parts: (p, { drafts, known, place, sent, steps, submission, tried, undone, values }) => {
      const problems =
        tried === null
          ? refusedIn(submission, sent, values)
          : new Map(Array.filter(Array.fromIterable(problemsOf(values)), ([path]) => Array.contains(tried, path)));
      const whole = wholeOf(values);
      const unsaved = differences(known, values);
      const change = (next: Whole, written = drafts) =>
        Message.Changed({ from: { values, drafts }, to: { values: next, drafts: written } });
      /**
       * What stands in a field whose value is written in some notation. What was typed stays as it is, also if it does not
       * read as one, for as long as it says what the form holds. Another field or the server may have changed that.
       */
      const draft = ({ path, set, value }: Cell<string, Whole>): string =>
        pipe(
          Record.get(drafts, path),
          Option.filter((typed) => Equal.equals(set(typed), values)),
          Option.getOrElse(() => value),
        );
      return {
        whole,
        submission,
        /** What it held at first, or when it was sent, and how many parts of it are different now. */
        known,
        unsaved: unsaved.length,
        /** Whether there is something to take back, also if the form has saved that by itself, or to do again. */
        canGoBack: Array.isReadonlyArrayNonEmpty(steps),
        canGoOn: Array.isReadonlyArrayNonEmpty(undone),
        place,
        /** Whether nobody has to send it, as it does that itself and nothing keeps it from that. */
        savesItself: savesItself && submission._tag !== "Failed" && problemsOf(values).size === 0,
        /** Whether whoever looks at it may send it. */
        maySend: p.reads.rights.may(needs),
        /** Whether it shows a record, and is worth a look even for those who may not send it. */
        isRecord: !(isOnceOnly || isNew),
        id: (path: string): string => p.id(path),
        /** What is wrong with a part itself, for one whose parts say on their own what is wrong with them. */
        ownProblem: (path: string): Problem.Problem | undefined => problems.get(path),
        /** What is wrong with a part, or with the first one within it that has something. */
        problem: (path: string): Problem.Problem | undefined =>
          problems.get(path) ??
          pipe(
            Array.fromIterable(problems),
            Array.findFirst(([within]) => String.startsWith(`${path}.`)(within)),
            Option.map(([, problem]) => problem),
            Option.getOrUndefined,
          ),
        /** Whether someone has tried to send it as it is, so that it tells what is missing. */
        wasTried: tried !== null || submission._tag === "Failed",
        /** Whether somebody has changed a part since it was sent. */
        isChanged: (path: string): boolean => !Equal.equals(partAt(values, path), partAt(known, path)),
        /** Whether a part may not be left blank. The schema knows, so no page has to say it. */
        isRequired: <B>(cell: Cell<B, Whole>, blank: B): boolean => problemsOf(cell.set(blank)).has(cell.path),
        /**
         * The same for a part whose type has no blank, such as a choice that is not made yet. If the choice decides what
         * the thing around it is, the problem is that of the thing.
         */
        refuses: (path: string, blank: unknown): boolean => {
          const found = problemsOf(placed(values, path, () => blank));
          return found.has(path) || (String.endsWith(tag)(path) && found.has(String.slice(0, -tag.length)(path)));
        },
        /**
         * A form that is sent before the script runs does not put what was filled in into an address. What the browser
         * has kept of it is there before that already (`Early.ts`).
         */
        root: p.part("form", (b) =>
          b
            .ref(Root)
            .attrs({
              method: "post",
              novalidate: "",
              [unsentMark]: p.props.kept?.name,
              [changedMark]:
                isFleeting || Array.isReadonlyArrayEmpty(unsaved)
                  ? undefined
                  : Array.join(
                      Array.map(Array.dedupe(unsaved), (path) => p.id(path)),
                      " ",
                    ),
            })
            .on("submit", Message.Pressed({ along: null, isOtherwise: false }))
            .onMount(SentByKey()),
        ),
        control: ((h, key, draw) =>
          Control(h, {
            key,
            props: { draw: (within) => draw(within, (next, written) => change(next, { ...drafts, ...written })) },
          })) satisfies Within<Whole>,
        draft,
        lines: p.part("textarea", (b, cell: Cell<string, Whole>) =>
          b
            .attr("id", p.id(cell.path))
            .value(cell.value)
            .on("input", ({ value }) => change(cell.set(value))),
        ),
        /** A field in which a value is written in some notation. What does not read as one stays as it is. */
        written: p.part("input", (b, { path, set, value }: Cell<string, Whole>) =>
          b
            .attr("id", p.id(path))
            .value(draft({ path, set, value }))
            .on("input", ({ value: text }) => change(set(text), { ...drafts, [path]: text })),
        ),
        /** Adds files. It is emptied each time, so that a file that was removed can be chosen again. */
        files: p.part("input", (b, cell: Cell<ReadonlyArray<File>, Whole>) =>
          b
            .attrs({ id: p.id(cell.path), type: "file", multiple: "" })
            .value("")
            .on("change", ({ files }) => change(cell.set([...cell.value, ...files]))),
        ),
        /** Adds files as well when they are dropped on it or pasted within it. A text that also comes as a picture is pasted as text. */
        receives: p.part("div", (b, cell: Cell<ReadonlyArray<File>, Whole>) => {
          const adding = (files: ReadonlyArray<File>) =>
            Array.isReadonlyArrayEmpty(files) ? undefined : change(cell.set([...cell.value, ...files]));
          return b
            .on("drop", ({ files }) => adding(files), dropping)
            .on("paste", ({ files, text }) => (text === "" ? adding(files) : undefined), { preventDefault: true });
        }),
        /** Another button that sends the form, with something else in it than it shows. */
        sends: p.part("button", (b, next: Whole) =>
          b.attr("type", "button").on(
            "click",
            Message.Pressed({
              along: { from: { values, drafts }, to: { values: next, drafts } },
              isOtherwise: false,
            }),
          ),
        ),
        /** The button for the other way, where there is one. */
        otherwise:
          otherwise === undefined
            ? null
            : p.part("button", (b) =>
                b.attr("type", "button").on("click", Message.Pressed({ along: null, isOtherwise: true })),
              ),
        /**
         * A button that changes what the form holds, such as by a further entry
         * of a list. Entries may change their places, so what is typed and does
         * not read as a value is forgotten.
         */
        changes: p.part("button", (b, next: Whole) => b.attr("type", "button").on("click", change(next, {}))),
        /** The same for one that gives an entry of a list another place. Whoever presses it goes there with the entry. */
        moves: p.part("button", (b, next: Whole, { by, index, list }: Placed) =>
          b
            .attr("type", "button")
            .ref(moverOf({ by, index, list }))
            .on(
              "click",
              Message.Moved({
                change: { from: { values, drafts }, to: { values: next, drafts: {} } },
                place: { by, index: index + by, list },
              }),
            ),
        ),
        /** Takes back what was done last, and does it again. */
        back: p.part("button", (b) => b.attr("type", "button").on("click", Message.WentBack())),
        on: p.part("button", (b) => b.attr("type", "button").on("click", Message.WentOn())),
        /** A text of which somebody picks a part by mouse. */
        picks: p.part("textarea", (b, next: (picked: string) => Whole) =>
          b.onMount(Picked().pipe(Mount.map((picked) => change(next(picked), {})))),
        ),
        /** A text that a key completes with what is offered below it. */
        completes: p.part("textarea", (b, next: Whole) =>
          b.on("keydown", (event) => (isTaking(event) ? change(next, {}) : undefined), { preventDefault: true }),
        ),
      };
    },
  });
};

/** Makes the form for a schema. The name of the component is only told apart from others at run time. */
export const make = <A, Whole extends object, Args, Sent, R, RO = never>(
  name: string,
  options: Options<A, Whole, null, Args, Sent, R, RO> & { readonly args: (input: A) => Args },
) => build(name, Schema.Null, options, options.args, true);

/**
 * Makes a form about something that is there already, such as the service whose ID goes along with what is sent. One that
 * sends only what was changed compares that with what it held at first.
 */
export const about = <A, Whole extends object, Subject, SubjectCode, Args, Sent, R, RO = never>(
  name: string,
  subject: Schema.Codec<Subject, SubjectCode>,
  options: Options<A, Whole, Subject, Args, Sent, R, RO> & {
    readonly args: (input: A, subject: Subject, known: Whole) => Args;
  },
) => build(name, subject, options, options.args, false);
