/** The form for a promotion, whether it is new or there already, or for many codes at once. */
import { Array, Option, pipe, Record, Schema, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { Fields } from "#components/Fields";
import * as Form from "#components/Form";
import { Unfold } from "#components/Unfold";
import type { Wording } from "#components/Words";
import type { CatalogChoices } from "#domain/Catalog";
import { Cycle } from "#domain/Cycle";
import type { Currency } from "#domain/Money";
import { noNumber } from "#domain/Problem";
import { PromotionInput, PromotionTrial } from "#domain/Promotions";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { AmountsFields, blankOff, OffFields } from "./DiscountFields.ts";
import { ProductChecks, type Shelves } from "./Parts.ts";
import { TriedPromotion } from "./PromotionTrial.ts";

export class GetPromotion extends UiHttpApi.QueryService<GetPromotion>()("staff/GetPromotion", {
  ...queries,
  group: "catalog",
  endpoint: "promotion",
}) {}

export const filled = Form.filled(PromotionInput);

type Values = typeof PromotionInput.Encoded;
/** What a promotion gives, and to whom, whatever its codes are. */
type Terms = Omit<Values, "code" | "maxUses">;

/** The part of a form for one promotion that promotions with many codes have too. */
export const termsOf = ({ path, set, value }: Form.Cell<Values, Values>): Form.Cell<Terms, Values> => ({
  path,
  value,
  set: (next) => set({ ...value, ...next }),
});

/** What an API may leave out, and what that means. */
const usual = {
  subject: { _tag: "Products" },
  minimum: null,
  needs: [],
  needsPresent: false,
  presentCustomersOnly: false,
  groups: [],
} as const satisfies Partial<Terms>;

type Subject = NonNullable<Terms["subject"]>;

/** What a promotion is for as long as nothing more is said of that. */
const blankSubjects = {
  Products: { _tag: "Products" },
  Changes: { _tag: "Changes" },
  Domains: { _tag: "Domains", extensions: [], kinds: [], years: [] },
} as const satisfies { readonly [Tag in Subject["_tag"]]: Extract<Subject, { readonly _tag: Tag }> };

export const blank: Terms = {
  ...usual,
  discount: { _tag: "Percent", rate: noNumber },
  recurring: false,
  renewals: null,
  cycles: [],
  products: [],
  startsOn: null,
  endsOn: null,
  oncePerCustomer: false,
  newCustomersOnly: false,
  notes: "",
};

const { promotion: Tried } = PromotionTrial.fields;
const decode = Schema.decodeOption(Tried);

/** What the form offers to choose from. */
export interface Offered {
  readonly shelves: Shelves;
  readonly customerGroups: CatalogChoices["customerGroups"];
  /** The default one first. */
  readonly currencies: ReadonlyArray<Currency>;
}

export const PromotionInputs = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  fields: Fields<M, Whole>,
  { path, set, value: given }: Form.Cell<Terms, Whole>,
  { currencies, customerGroups, shelves }: Offered,
  {
    code,
    maxUses,
    uses,
  }: {
    /** The field for the code, or for how all of them begin. */
    readonly code: Form.Drawn<M>;
    /** The field for how often it can be used, or how many codes there are. */
    readonly uses: Form.Drawn<M>;
    readonly maxUses: number | null;
  },
) => {
  const { catalog, titles } = texts;
  const own = catalog.promotions;
  const value = { ...usual, ...given };
  const terms = { path, set, value };
  const { discount, recurring, subject } = value;
  // Only new services have a setup fee, and renewals that could cost less too.
  const isForProducts = subject._tag === "Products";
  const at = <K extends keyof Terms>(key: K) => Form.at(terms, key);
  const off = at("discount");

  const forProducts = [
    ProductChecks(h, words, texts, fields, at("products"), shelves, {
      label: catalog.forProducts,
      hint: own.noneMeansAll,
    }),
    fields.checks(at("cycles"), {
      label: own.cycles,
      hint: own.noneMeansAll,
      // What is free anyway needs no discount.
      options: pipe(
        Cycle.literals,
        Array.filter((cycle) => cycle !== "free" || Array.contains(value.cycles, cycle)),
        Array.map((cycle) => ({ value: cycle, label: words.messages.vocabulary.cycle[cycle] })),
      ),
    }),
  ] as const;

  const forDomains = (some: Extract<Subject, { readonly _tag: "Domains" }>) => {
    const cell = { path: at("subject").path, value: some, set: at("subject").set };
    return [
      fields.lines(Form.at(cell, "extensions"), { label: titles.Extensions, hint: own.emptyMeansAll }),
      fields.integers(Form.at(cell, "years"), { label: own.years, hint: own.emptyMeansAll }),
      fields.checks(Form.at(cell, "kinds"), {
        label: own.domainSteps,
        hint: own.noneMeansAll,
        options: [
          { value: "register", label: catalog.extensions.register },
          { value: "transfer", label: catalog.extensions.transfer },
          { value: "renew", label: catalog.extensions.renew },
        ],
      }),
    ] as const;
  };

  const kinds = Array.filter(Struct.keys(own.kinds), (kind) => isForProducts || kind !== "FreeSetup");

  return h.div.class("parts").children(
    h.div.class("stack stack-l").children(
      h.section.class("form-pairs").children(
        h.div.class("stack").children(
          h.h2(own.discount),
          code,
          fields.select(
            { path: `${off.path}._tag`, value: discount._tag, set: (tag) => off.set(blankOff(tag, discount)) },
            { label: own.discount, options: Array.map(kinds, (kind) => ({ value: kind, label: own.kinds[kind] })) },
          ),
          OffFields(fields, catalog, off, currencies),
          // There is no setup fee but the first.
          discount._tag !== "FreeSetup" && isForProducts && fields.checkbox(at("recurring"), { label: own.recurring }),
          discount._tag !== "FreeSetup" &&
            isForProducts &&
            recurring &&
            fields.optionalInteger(at("renewals"), { label: own.renewals, none: own.allRenewals }),
        ),
      ),
      h.section.class("form").children(
        h.h2(own.limits),
        fields.segments(
          {
            path: `${at("subject").path}._tag`,
            value: subject._tag,
            set: (next) =>
              terms.set({
                ...value,
                products: [],
                cycles: [],
                recurring: false,
                renewals: null,
                subject: blankSubjects[next],
                discount:
                  next !== "Products" && discount._tag === "FreeSetup" ? blankOff("Percent", discount) : discount,
              }),
          },
          {
            label: own.appliesTo,
            options: Array.map(Struct.keys(own.subjects), (one) => ({ value: one, label: own.subjects[one] })),
          },
        ),
        ...(subject._tag === "Domains" ? forDomains(subject) : forProducts),
        Unfold(
          h,
          own.contents,
          h.div.class("form").children(
            AmountsFields(
              fields,
              {
                path: at("minimum").path,
                value: value.minimum ?? {},
                set: (amounts) => at("minimum").set(Record.isEmptyRecord(amounts) ? null : amounts),
              },
              currencies,
              { label: own.minimum, hint: own.minimumHint },
            ),
            // A change is of one service, and no other is ordered with it.
            ...(subject._tag === "Changes"
              ? []
              : [
                  ProductChecks(h, words, texts, fields, at("needs"), shelves, {
                    label: own.needs,
                    hint: own.needsHint,
                  }),
                  Array.isReadonlyArrayNonEmpty(value.needs) &&
                    fields.checkbox(at("needsPresent"), { label: own.needsPresent }),
                ]),
          ),
        ).attr("open", value.minimum !== null || Array.isReadonlyArrayNonEmpty(value.needs) ? "" : undefined),
        fields.checkbox(at("newCustomersOnly"), { label: own.newCustomersOnly }),
        fields.checkbox(at("presentCustomersOnly"), { label: own.presentCustomersOnly }),
        fields.checkbox(at("oncePerCustomer"), { label: own.oncePerCustomer }),
        Array.isReadonlyArrayNonEmpty(customerGroups) &&
          fields.checks(at("groups"), {
            label: titles.CustomerGroups,
            hint: own.noneMeansAll,
            options: Array.map(customerGroups, ({ id, name }) => ({ value: id, label: name })),
          }),
      ),
      h.section
        .class("form-pairs")
        .children(
          h.div
            .class("stack")
            .children(
              h.h2(own.duration),
              fields.optionalDay(at("startsOn"), { label: own.startsOn }),
              fields.optionalDay(at("endsOn"), { label: own.endsOn }),
              uses,
              fields.area(at("notes"), { label: own.notes, rows: 2 }),
            ),
        ),
    ),
    // It tries orders. What a change costs depends on the service.
    subject._tag !== "Changes" &&
      TriedPromotion(h, {
        props: {
          terms: Option.getOrNull(decode(Struct.pick(value, Struct.keys(Tried.fields)))),
          isForDomains: subject._tag === "Domains",
          maxUses,
          currencies,
          products: Array.flatMap(shelves.products, ({ id, name, parents, prices, status }) => {
            const cycles = Array.map(prices, Struct.get("cycle"));
            return status === "retired" || Array.isReadonlyArrayEmpty(cycles)
              ? []
              : [{ id, name: words.translate(name), cycles, parents }];
          }),
        },
      }),
  );
};
