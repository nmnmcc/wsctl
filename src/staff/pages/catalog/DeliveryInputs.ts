/** How a product is ordered, set up and ended. */
import { Array, Option, Record, Result } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { brought, ModuleFields } from "#components/ModuleFields";
import type { Wording } from "#components/Words";
import type { CatalogChoices } from "#domain/Catalog";
import { Recurring } from "#domain/Cycle";
import { InclusionTerm } from "#domain/IncludedDomains";
import { LicenseMark, type LicenseTerms, usualLicense } from "#domain/Licenses";
import {
  blankSettings,
  type ModuleName,
  type ModuleSettings,
  openOf,
  type PanelPlan,
  type PanelView,
} from "#domain/Modules";
import type { PackageServer } from "#domain/Packages";
import { isOnServer } from "#domain/Products";
import type { SupplierOffers } from "#domain/SiteCertificates";
import { DomainKind, ProductKind, Setup } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import type { Marks, Values } from "./Drafts.ts";
import { panelKeys } from "./PanelKeys.ts";
import { type Account, choosingPackage, groupsOf, serversOf } from "./ServerPackages.ts";

/** What a product says to a panel before anyone has filled in anything. */
export const blankPlan = ({ fields, name }: PanelView): PanelPlan => ({ name, settings: blankSettings(fields) });

/** What a plan says to its panel, for the fields of a module. A plan is no place for secrets. */
export const planSettings = <Whole>({
  path,
  set,
  value,
}: Form.Cell<PanelPlan, Whole>): Form.Cell<ModuleSettings, Whole> => ({
  path: `${path}.settings`,
  value: value.settings,
  set: (settings) => set({ ...value, settings: openOf(settings) }),
});

const named = <A extends string>(names: Readonly<Record<A, string>>, values: ReadonlyArray<A>) =>
  Array.map(values, (value) => ({ value, label: names[value] }));

/** Stands for a setting that no panel names, such as a feature of cPanel. */
const another = "~another";

/** What comes with a product once staff say that a domain does. */
const blankInclusion = {
  extensions: [],
  kinds: ["register"],
  cycles: [],
  lasts: "first",
} as const satisfies Values["includedDomain"];

/** Which domain costs nothing beside a product that is ordered for one. */
const InclusionInputs = <M>(
  fields: Fields.Fields<M, Values>,
  { catalog: { products: own, promotions }, titles }: StaffTexts,
  { vocabulary }: Wording["messages"],
  whole: Form.Cell<Values, Values>,
) => {
  const { includedDomain: included, payment } = whole.value;
  const set = (includedDomain: Values["includedDomain"]): Values => ({ ...whole.value, includedDomain });
  const chosen = { path: "includedDomain", value: included ?? blankInclusion, set };
  return [
    fields.checkbox(
      { path: "includedDomain", value: included !== null, set: (isOn) => set(isOn ? blankInclusion : null) },
      { label: own.includedDomain },
    ),
    included !== null &&
      fields.lines(Form.at(chosen, "extensions"), { label: titles.Extensions, hint: own.includedHint, rows: 3 }),
    included !== null &&
      fields.checks(Form.at(chosen, "kinds"), {
        label: promotions.domainKinds,
        options: named(vocabulary.domainKind, DomainKind.literals),
      }),
    included !== null &&
      payment._tag === "Recurring" &&
      fields.checks(Form.at(chosen, "cycles"), {
        label: promotions.cycles,
        hint: promotions.noneMeansAll,
        options: named(vocabulary.cycle, Recurring.literals),
      }),
    included !== null &&
      fields.radios(Form.at(chosen, "lasts"), {
        label: own.includedTerm,
        options: named(vocabulary.inclusionTerm, InclusionTerm.literals),
      }),
  ] as const;
};

/** What the ways call a certificate of a supplier. No module has a slash in its name. */
const certificateOf = (supplier: ModuleName): string => `certificate/${supplier}`;

/** The ways in which every product can be set up, by the name of what sets it up. */
export const usualWays = (panels: CatalogChoices["panels"], suppliers: ReadonlyArray<SupplierOffers>) => ({
  Staff: { _tag: "Staff" } as const,
  Nothing: { _tag: "Nothing" } as const,
  License: { _tag: "License", terms: usualLicense } as const,
  ...Record.fromEntries(
    Array.map(panels, (panel) => [panel.name, { _tag: "Account", plan: blankPlan(panel), serverGroup: "" } as const]),
  ),
  ...Record.fromEntries(
    Array.flatMap(suppliers, ({ offers: [offer], supplier }) =>
      offer === undefined ? [] : [[certificateOf(supplier), { _tag: "Certificate", supplier, offer } as const]],
    ),
  ),
});

/** What sets a product up, by the name that it has in the ways. */
export const wayOf = (delivery: Values["delivery"]): string => {
  if (delivery._tag === "Certificate") return certificateOf(delivery.supplier);
  return delivery._tag === "Account" ? delivery.plan.name : delivery._tag;
};

/** What a product is that is now set up in another way: no certificate is a website. */
export const kindFor = ({ _tag }: Values["delivery"], kind: Values["kind"]): Values["kind"] =>
  _tag === "Certificate" ? "other" : kind;

/** What the form calls these ways. */
export const waysToSetUp = (
  words: Wording,
  { catalog: { products: own } }: StaffTexts,
  panels: CatalogChoices["panels"],
  suppliers: ReadonlyArray<SupplierOffers>,
) => [
  { value: "Staff", label: own.noPanel },
  { value: "Nothing", label: own.nothing },
  { value: "License", label: own.license },
  ...Array.map(panels, ({ label, name }) => ({ value: name, label: words.translate(label) })),
  ...Array.flatMap(suppliers, ({ offers, supplier }) =>
    Array.isReadonlyArrayEmpty(offers)
      ? []
      : [{ value: certificateOf(supplier), label: own.certificateFrom(moduleName(supplier, words.naming)) }],
  ),
];

/** What can be said about the keys that a product makes for software. */
export const LicenseInputs = <M, Whole extends object>(
  words: Wording,
  { catalog: { products: own } }: StaffTexts,
  fields: Fields.Fields<M, Whole>,
  terms: Form.Cell<LicenseTerms, Whole>,
) =>
  [
    fields.text(Form.at(terms, "prefix"), { label: own.licensePrefix, hint: own.licensePrefixHint }),
    fields.checks(Form.at(terms, "binds"), {
      label: own.licenseBinds,
      hint: own.licenseBindsHint,
      options: named(words.messages.license.mark, LicenseMark.literals),
    }),
    terms.value.binds.length > 0 &&
      fields.optionalInteger(Form.at(terms, "moves"), {
        label: own.licenseMoves,
        hint: own.licenseMovesHint,
        none: own.licenseUnlimited,
      }),
    fields.integer(Form.at(terms, "trustedDays"), { label: own.licenseTrusted, unit: own.days }),
  ] as const;

type Certified = Extract<Values["delivery"], { readonly _tag: "Certificate" }>;

/** With the offer of a product, which stays what it is while its supplier does not answer or sells it no more. */
export const offersWith = (
  suppliers: ReadonlyArray<SupplierOffers>,
  delivery: Values["delivery"],
): ReadonlyArray<SupplierOffers> => {
  if (delivery._tag !== "Certificate") return suppliers;
  const { offer, supplier } = delivery;
  const [[own = { supplier, offers: [] }], others] = Array.partition(suppliers, (one) =>
    one.supplier === supplier ? Result.succeed(one) : Result.fail(one),
  );
  const isSold = Array.some(own.offers, ({ code }) => code === offer.code);
  return [{ supplier, offers: isSold ? own.offers : [offer, ...own.offers] }, ...others];
};

/** Which of the certificates of a supplier a service is. */
export const CertificateInputs = <M, Whole extends object>(
  { catalog: { products: own } }: StaffTexts,
  { format }: Wording,
  fields: Fields.Fields<M, Whole>,
  { path, set, value }: Form.Cell<Certified, Whole>,
  suppliers: ReadonlyArray<SupplierOffers>,
) => {
  const { offer, supplier } = value;
  const sold = Array.flatMap(offersWith(suppliers, value), (one) => (one.supplier === supplier ? one.offers : []));
  const { included, most } = offer.names;
  return [
    fields.select(
      {
        path: `${path}.offer`,
        value: offer.code,
        set: (code) =>
          set({
            ...value,
            offer: Array.findFirst(sold, (one) => one.code === code).pipe(Option.getOrElse(() => offer)),
          }),
      },
      {
        label: own.certificate,
        hint: own.certificateNames({
          included: format.number(included),
          most: most > included ? format.number(most) : null,
        }),
        options: Array.map(sold, ({ code, name }) => ({ value: code, label: name })),
      },
    ),
  ];
};

/** What can be said about the account of its own that a service gets, if it gets one. */
export const AccountInputs = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  { catalog: { products: own } }: StaffTexts,
  fields: Fields.Fields<M, Whole>,
  account: Form.Cell<Account, Whole>,
  {
    isBrief = false,
    panels,
    servers,
  }: Pick<CatalogChoices, "panels"> & {
    readonly servers: ReadonlyArray<PackageServer>;
    /** Whether only the plan is asked for. A panel without plans asks for all that it has to know. */
    readonly isBrief?: boolean;
  },
) => {
  const { path, set, value } = account;
  const { plan, serverGroup } = value;
  const known = groupsOf(servers, plan.name);
  // One that has no server any more stays what it is until someone chooses another.
  const groups = serverGroup === "" || Array.contains(known, serverGroup) ? known : [serverGroup, ...known];
  return [
    Array.isReadonlyArrayNonEmpty(groups) &&
      fields.optionalSelect(
        {
          path: `${path}.serverGroup`,
          value: serverGroup === "" ? null : serverGroup,
          set: (group) => set({ ...value, serverGroup: group ?? "" }),
        },
        {
          label: own.serverGroup,
          none: own.anyServer,
          options: Array.map(groups, (group) => ({ value: group, label: group })),
        },
      ),
    ModuleFields(
      h,
      fields,
      planSettings({ path: `${path}.plan`, value: plan, set: (chosen) => set({ ...value, plan: chosen }) }),
      {
        inputs: Array.flatMap(panels, (panel) => {
          const { fields: all, name, plan: chosen } = panel;
          const asked = isBrief && chosen !== null ? Array.filter(all, (field) => field.name === chosen) : all;
          return name === plan.name
            ? choosingPackage(brought(words, asked), panel, plan, serversOf(servers, value))
            : [];
        }),
      },
    ),
  ];
};

export const DeliveryInputs = <M, Stock extends View.Children<M>[number]>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<Values>,
  {
    choices: { panels, welcomeTemplates },
    servers,
    suppliers: sold,
  }: {
    readonly choices: CatalogChoices;
    readonly servers: ReadonlyArray<PackageServer>;
    readonly suppliers: ReadonlyArray<SupplierOffers>;
  },
  marks: Marks<M>,
  /** How many are left, which holds at once and is changed on its own. */
  stock: Stock,
) => {
  const own = texts.catalog.products;
  const fields = Fields.of(h, words, form);
  const { vocabulary } = words.messages;
  const { whole } = form;
  const { delivery, kind, place } = whole.value;

  /** What an add-on changes at the account of its service. */
  const feature = (chosen: Extract<Values["delivery"], { readonly _tag: "Feature" }>) => {
    const cell = (key: "key" | "value") => ({
      path: `delivery.feature.${key}`,
      value: chosen.feature[key],
      set: (text: string): Values => ({
        ...whole.value,
        delivery: { ...chosen, feature: { ...chosen.feature, [key]: text } },
      }),
    });
    const { key } = chosen.feature;
    // One plan can be given by one add-on.
    const known = panelKeys(words, texts, panels, [], 1);
    const isKnown = Array.some(known, ({ value }) => value === key);
    return [
      fields.select(
        {
          path: "delivery.feature.known",
          value: isKnown ? key : another,
          set: (picked) => cell("key").set(picked === another ? "" : picked),
        },
        { label: own.featureKey, options: [...known, { value: another, label: own.featureOther }] },
      ),
      !isKnown && fields.text(cell("key"), { label: own.featureName, hint: own.featureKeyHint }),
      fields.text(cell("value"), { label: own.featureValue, hint: own.featureValueHint }),
    ];
  };

  const offered = Array.filter(panels, ({ enabled, name }) => enabled || wayOf(delivery) === name);
  const suppliers = offersWith(sold, delivery);
  const ways: Readonly<Record<string, Values["delivery"]>> = {
    ...usualWays(offered, suppliers),
    Feature: { _tag: "Feature", feature: { key: "", value: "" } },
  };
  const mails = Array.map(welcomeTemplates, ({ id, name }) => ({ value: id, label: name }));
  const mail = (part: "farewellTemplateId" | "welcomeTemplateId", label: string) =>
    Array.isReadonlyArrayNonEmpty(mails) &&
    fields.optionalSelect(fields.cell(part), { label, none: own.usualWelcome, options: mails });

  return [
    fields.group(
      "ordering",
      { label: own.ordering },
      fields.select(fields.cell("kind"), {
        label: own.kind,
        options: named(vocabulary.productKind, ProductKind.literals),
      }),
      place !== null &&
        fields.checkbox(fields.cell("requireDomain"), {
          label: kind === "server" ? own.requireHostname : own.requireDomain,
        }),
      ...(place !== null && kind !== "server" && whole.value.requireDomain
        ? InclusionInputs(fields, texts, words.messages, whole)
        : []),
      place !== null &&
        kind !== "server" &&
        (isOnServer(delivery) || whole.value.temporaryUnder !== null) &&
        fields.optionalText(fields.cell("temporaryUnder"), {
          label: own.temporaryUnder,
          hint: own.temporaryUnderHint,
        }),
      stock,
      marks(["kind", "requireDomain", "includedDomain", "temporaryUnder"]),
    ),
    fields.group(
      "setUp",
      { label: own.setup },
      fields.select(fields.cell("setup"), { label: own.when, options: named(vocabulary.setup, Setup.literals) }),
      fields.select(
        {
          path: "delivery",
          value: wayOf(delivery),
          set: (way): Values => {
            const next = ways[way] ?? delivery;
            return { ...whole.value, delivery: next, kind: kindFor(next, kind) };
          },
        },
        {
          label: own.panel,
          options: [
            ...waysToSetUp(words, texts, offered, suppliers),
            ...(place === null ? [{ value: "Feature", label: own.feature }] : []),
          ],
        },
      ),
      mail("welcomeTemplateId", own.welcome),
      ...(delivery._tag === "Account"
        ? AccountInputs(
            h,
            words,
            texts,
            fields,
            { path: "delivery", value: delivery, set: (next) => ({ ...whole.value, delivery: next }) },
            { panels, servers },
          )
        : []),
      ...(delivery._tag === "Certificate"
        ? CertificateInputs(
            texts,
            words,
            fields,
            { path: "delivery", value: delivery, set: (next) => ({ ...whole.value, delivery: next }) },
            suppliers,
          )
        : []),
      ...(delivery._tag === "Feature" ? feature(delivery) : []),
      ...(delivery._tag === "License"
        ? LicenseInputs(words, texts, fields, {
            path: "delivery.terms",
            value: delivery.terms,
            set: (terms) => ({ ...whole.value, delivery: { ...delivery, terms } }),
          })
        : []),
      place !== null &&
        (isOnServer(delivery) || Array.isReadonlyArrayNonEmpty(whole.value.nameservers)) &&
        fields.lines(fields.cell("nameservers"), {
          label: texts.sales.domain.nameservers,
          hint: own.nameserversHint,
          rows: 2,
        }),
      marks(["setup", "delivery", "nameservers", "welcomeTemplateId"]),
    ),
    fields.group(
      "ending",
      { label: own.ending },
      fields.optionalInteger(fields.cell("termDays"), {
        label: own.termDays,
        hint: own.termDaysHint,
        none: own.noTerm,
      }),
      mail("farewellTemplateId", own.farewell),
      place === null && fields.checkbox(fields.cell("suspendsParent"), { label: own.suspendsParent }),
      marks(["termDays", "farewellTemplateId", "suspendsParent"]),
    ),
  ] as const;
};
