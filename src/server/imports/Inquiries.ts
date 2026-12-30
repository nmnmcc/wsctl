/**
 * The custom fields of customers, products and departments, and what somebody filled in there. A value is checked as if
 * staff had written it, and a password is sealed before it is kept.
 */
import { Array, Effect, Function, Option, Record, Redacted, Ref, Result, Schema, String, Struct } from "effect";

import { FieldKey, keyOf, longest, type NewField, otherKey, questionOf, type Shape } from "#domain/CustomFields";
import type { FieldId } from "#domain/Ids";
import { Answer, type FieldKind, type ImportFault, type ImportRemark, type RowOf } from "#domain/Imports";
import * as Problem from "#domain/Problem";
import { Questions } from "#domain/Questions";
import { resolve } from "#domain/Translated";

import * as CustomFields from "../CustomFields.ts";
import { Database } from "../database/Database.ts";
import type * as tables from "../database/schema/index.ts";
import { Office } from "../Operation.ts";
import { byId, isCalled } from "./Ground.ts";
import {
  all,
  type Candidate,
  candidates,
  type Coming,
  finder,
  type Fit,
  type Judged,
  judgeParts,
  judging,
  partsIn,
  pass,
  put,
  unless,
} from "./Passing.ts";
import type { Tables } from "./Reading.ts";
import type { Goods, Shop } from "./Wares.ts";

type Field = typeof tables.fields.$inferSelect;

/** Whose field it is, as the database has it. */
type Owner = Pick<Field, "departmentId" | "of" | "productId">;

/** Whether two fields are asked for the same. */
const besides = (one: Owner) => (other: Owner) =>
  one.of === other.of && one.productId === other.productId && one.departmentId === other.departmentId;

/** A field as it comes: one that is here already under the same name, or a new one. */
type Inquiry =
  | { readonly _tag: "Met"; readonly id: FieldId }
  | { readonly _tag: "New"; readonly owner: Owner; readonly input: Omit<NewField, "key" | "owner"> };

const shapes: Readonly<Record<Exclude<FieldKind, "choice">, Shape>> = {
  line: { _tag: "Line", most: longest, pattern: null },
  lines: { _tag: "Lines", pattern: null },
  link: { _tag: "Link" },
  password: { _tag: "Password", pattern: null },
  tick: { _tag: "Tick" },
  country: { _tag: "Country" },
};

/** What was filled in for a field. */
export interface Filled {
  readonly field: Pick<Field, "id" | "of">;
  readonly value: Redacted.Redacted | string | true;
}

/** The records that something can be filled in for. */
const holders = { customers: "customers", services: "services", tickets: "tickets" } as const;
type Holder = keyof typeof holders;

const unknown: Problem.Problem = { _tag: "Unknown" };

const wrong = (problem: Problem.Problem): ImportFault => ({ _tag: "Field", problem });

/** What a value means in a field, if it can stand there. What is empty is nothing. */
const valueIn = (
  { key, shape }: Pick<Field, "key" | "shape">,
  text: string,
): Result.Result<Option.Option<Filled["value"]>, ImportFault> => {
  if (String.trim(text) === "") return Result.succeed(Option.none());
  if (shape._tag === "Tick") {
    return Option.match(Schema.decodeOption(Answer)(text), {
      onNone: () => Result.fail(wrong(unknown)),
      onSome: (isTicked) => Result.succeed(isTicked ? Option.some(true) : Option.none()),
    });
  }
  // A choice that is gone stays the answer of whoever has made it.
  const asked = { key, required: "never", shape: shape._tag === "Choice" ? shapes.line : shape } as const;
  const question = questionOf(asked, text);
  const filled = question._tag === "Secret" ? { ...question, value: Redacted.make(text) } : question;
  return Result.match(Schema.decodeResult(Questions)([filled]), {
    onFailure: ({ issue }) =>
      Result.fail(
        wrong(Option.getOrElse(Array.head(Array.fromIterable(Problem.ofIssue(issue).values())), () => unknown)),
      ),
    onSuccess: ([read]) =>
      Result.succeed(read === undefined || read._tag === "Tick" ? Option.none() : Option.some(read.value)),
  });
};

/** The custom fields, and what finds the values that somebody has filled in there. */
export const inquiries = Effect.fn("Inquiries.inquiries")(function* (shop: Shop, files: Tables, goods: Goods) {
  const { settings } = yield* Office;
  const { read } = yield* Database;
  const { catalog } = shop;
  const here = yield* read.query.fields.findMany();
  const say = (text: string) => ({ [settings.language]: text });

  const judge = (record: RowOf<"fields">, { row }: Candidate<"fields">): Judged<Fit<Inquiry>> => {
    const line = judging("fields", row.line);
    const {
      atOrder = false,
      kind = "line",
      name,
      onInvoice = false,
      required = false,
      internal: staffOnly = true,
    } = record;
    return Result.map(
      all({
        product: line.may("product", record.product, goods.find),
        department: line.may("department", record.department, catalog.department),
        isOfOne: unless(record.product !== undefined && record.department !== undefined, () =>
          line.problem("department", { _tag: "Field", problem: { _tag: "Unknown" } }),
        ),
        shape:
          kind === "choice"
            ? Result.map(line.given("choices", record.choices), (choices): Shape => ({
                _tag: "Choice",
                choices: Array.map(Array.dedupe(choices), (value) => ({ value, text: {} })),
              }))
            : Result.succeed(shapes[kind]),
      }),
      ({ department, product, shape }): Fit<Inquiry> => {
        const owner: Owner = {
          of: product === null ? (department === null ? "customers" : "department") : "product",
          productId: product,
          departmentId: department?.id ?? null,
        };
        const met = Array.filter(here, (field) => besides(owner)(field) && isCalled(field.name, name));
        const [same] = met;
        if (same !== undefined && met.length === 1) {
          return { value: { _tag: "Met", id: same.id }, remarks: [{ _tag: "Met" }] };
        }
        const isPrinted = onInvoice && shape._tag !== "Password" && owner.of !== "department";
        const remarks: ReadonlyArray<ImportRemark> = [
          ...(required && staffOnly ? [{ _tag: "LeftOut", column: "required" } as const] : []),
          ...(onInvoice && !isPrinted ? [{ _tag: "LeftOut", column: "onInvoice" } as const] : []),
        ];
        return {
          value: {
            _tag: "New",
            owner,
            input: {
              name: say(name),
              description: record.description === undefined ? {} : say(record.description),
              shape,
              staffOnly,
              required: required && !staffOnly,
              asked: atOrder,
              onInvoice: isPrinted,
              origin: false,
              enabled: true,
            },
          },
          remarks,
        };
      },
    );
  };

  /** Each field gets a key that its owner has no other field for. */
  const write = Effect.fnUntraced(function* (coming: ReadonlyArray<Coming<Inquiry>>) {
    const taken = yield* Ref.make<ReadonlyArray<Owner & Pick<Field, "key">>>(here);
    const written = yield* Effect.forEach(coming, ({ id, value }) =>
      Effect.gen(function* () {
        if (value._tag === "Met") return [id, value.id] as const;
        const { input, owner } = value;
        const others = Array.map(Array.filter(yield* Ref.get(taken), besides(owner)), Struct.get("key"));
        const wanted = FieldKey.make(keyOf(resolve(input.name, [settings.language])) || "field");
        const key = Array.contains(others, wanted) ? otherKey(wanted, others) : wanted;
        yield* Ref.update(taken, Array.append({ ...owner, key }));
        return [id, yield* CustomFields.add({ ...input, key, owner: CustomFields.ownerOf(owner) })] as const;
      }),
    );
    return new Map(written);
  });

  const passed = yield* put(pass("fields", yield* candidates(shop, "fields", files.fields, () => ""), judge), write);
  const now = byId(yield* read.query.fields.findMany());
  const known = finder(shop, "fields", passed, Function.identity<string>, ({ recordId }) => recordId);
  const find = (id: string): Result.Result<Field, ImportFault> =>
    Result.flatMap(known(id), (own) => Result.fromNullishOr(now.get(own), () => ({ _tag: "Gone", id })));

  const partsOf = Record.map(holders, (kind) => partsIn("answers", kind, files.answers));
  return {
    entries: passed.entries,
    origins: passed.origins,
    /** The values of each kind of record, which are parts of it. */
    parts: partsOf,
    /** What was filled in for one of them, in the fields that it can have. */
    filled: (kind: Holder, id: string, isAsked: (field: Owner) => boolean): Judged<ReadonlyArray<Filled>> =>
      Result.map(
        judgeParts(
          partsOf[kind],
          id,
          "field",
          (record, line) =>
            Result.flatMap(
              line.must(
                "field",
                Result.filterOrFail(find(record.field), isAsked, () => ({ _tag: "Rule", rule: "field_unknown" })),
              ),
              (field) =>
                Result.map(line.must("value", valueIn(field, record.value)), (value) => ({
                  called: record.field,
                  filled: Array.map(Option.toArray(value), (own): Filled => ({ field, value: own })),
                })),
            ),
          Struct.get("called"),
        ),
        Array.flatMap(({ filled }) => filled),
      ),
  };
});
export type Inquired = Effect.Success<ReturnType<typeof inquiries>>;
