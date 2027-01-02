/** What each part of a product says, in words, for where what it is stands beside what it would be. */
import { Array, Match, Option, pipe, Predicate, Redacted } from "effect";

import { brought } from "#components/ModuleFields";
import type { Wording } from "#components/Words";
import type { CatalogChoices } from "#domain/Catalog";
import type { CurrencyView } from "#domain/Currencies";
import { Recurring } from "#domain/Cycle";
import type { ModuleSettings } from "#domain/Modules";
import type { OptionGroupEntry } from "#domain/Options";
import type { PictureView } from "#domain/Pictures";
import { PaidCycle } from "#domain/Prices";
import {
  type Extra,
  type Payment,
  pricesOf,
  type ProductChange,
  type ProductPart,
  type ProductView,
} from "#domain/Products";
import type { TaxClassName } from "#domain/TaxClasses";
import type { TranslatedNotes } from "#domain/Translated";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { classNamed } from "../../TaxField.ts";
import { compared, each, line, type Line, named, perhaps, translated } from "../../Values.ts";
import type { Shelves } from "./Parts.ts";

export interface Around extends Shelves {
  readonly optionGroups: ReadonlyArray<OptionGroupEntry>;
  readonly currencies: ReadonlyArray<CurrencyView>;
  readonly choices: CatalogChoices;
  readonly taxClasses: ReadonlyArray<TaxClassName>;
  readonly pictures: ReadonlyArray<PictureView>;
}

type Telling = {
  readonly [Part in ProductPart]: (value: ProductView[Part]) => ReadonlyArray<Line>;
};

const isTranslated = (setting: ModuleSettings[string]): setting is typeof TranslatedNotes.Encoded =>
  Predicate.isObject(setting) && !Redacted.isRedacted(setting);

const tellingIn = (words: Wording, texts: StaffTexts, around: Around): Telling => {
  const { choices, currencies, groups, optionGroups, pictures, products } = around;
  const { format, messages, naming, translate } = words;
  const { license, vocabulary } = messages;
  const { catalog: common, setup, titles } = texts;
  const own = common.products;

  const onOff = (isOn: boolean) => line(isOn ? setup.isOn : setup.isOff);
  /** The name of something by its ID. What is gone has none. */
  const nameIn = <Id extends string>(
    all: ReadonlyArray<{ readonly id: Id; readonly name: Parameters<typeof translate>[0] }>,
  ) => {
    const names = new Map(Array.map(all, ({ id, name }) => [id, translate(name)] as const));
    return (id: Id) => names.get(id) ?? "–";
  };
  const nameOf = nameIn(products);
  const extras = Array.map(({ atOrder, id }: Extra) => ({
    about: nameOf(id),
    text: atOrder ? own.atOrder : own.notAtOrder,
  }));
  const mail = perhaps((id: string) =>
    Option.match(
      Array.findFirst(choices.welcomeTemplates, (one) => one.id === id),
      { onNone: () => "–", onSome: ({ name }) => name },
    ),
  );

  /** In the order of the table that they are entered in, whatever order they came in. */
  const priced = (payment: Payment): ReadonlyArray<Line> =>
    Array.flatMap(currencies, (currency) =>
      Array.flatMap(PaidCycle.literals, (cycle) =>
        pipe(
          Array.findFirst(pricesOf(payment), (one) => one.currency === currency.code && one.cycle === cycle),
          Option.match({
            onNone: () => [],
            onSome: ({ isFixed = false, price, setupFee }) => [
              {
                about: vocabulary.cycle[cycle],
                text: format.list([
                  format.money({ amount: price, currency }),
                  ...(isFixed ? [common.prices.byHand] : []),
                ]),
              },
              ...(setupFee > 0
                ? [
                    {
                      about: `${vocabulary.cycle[cycle]} · ${common.prices.setupFee}`,
                      text: format.money({ amount: setupFee, currency }),
                    },
                  ]
                : []),
            ],
          }),
        ),
      ),
    );

  /** A setting of the panel in the words of its form. */
  const settings = ({ name, settings: values }: { readonly name: string; readonly settings: ModuleSettings }) =>
    pipe(
      choices.panels,
      Array.findFirst((panel) => panel.name === name),
      Option.match({
        onNone: () => [],
        onSome: (panel) =>
          Array.flatMap(brought(words, panel.fields), ({ choices: called, label: about, name: key }): Array<Line> => {
            const value = values[key];
            const text =
              value === undefined || value === null || value === ""
                ? null
                : Predicate.isBoolean(value)
                  ? value
                    ? setup.isOn
                    : setup.isOff
                  : Predicate.isNumber(value)
                    ? format.number(value)
                    : Predicate.isString(value)
                      ? (called[value] ?? value)
                      : isTranslated(value)
                        ? translate(value)
                        : null;
            return text === null ? [] : [{ about, text }];
          }),
      }),
    );

  return {
    name: translated,
    tagline: translated,
    label: translated,
    description: translated,
    pictureId: perhaps((id: string) =>
      Option.match(
        Array.findFirst(pictures, (one) => one.id === id),
        { onNone: () => own.picture, onSome: ({ name }) => name },
      ),
    ),
    searchTexts: ({ description, title }) => [...translated(title), ...translated(description)],
    place: (place) =>
      place === null
        ? []
        : [
            { about: own.group, text: nameIn(groups)(place.groupId) },
            { about: common.address, text: place.slug },
          ],
    kind: named(vocabulary.productKind),
    requireDomain: onOff,
    includedDomain: (included) =>
      included === null
        ? line(setup.isOff)
        : [
            { about: titles.Extensions, text: format.list(Array.map(included.extensions, format.host)) },
            {
              about: common.promotions.domainKinds,
              text: format.list(Array.map(included.kinds, (kind) => vocabulary.domainKind[kind])),
            },
            ...(Array.isReadonlyArrayEmpty(included.cycles)
              ? []
              : [
                  {
                    about: common.promotions.cycles,
                    text: format.list(Array.map(included.cycles, (cycle) => vocabulary.cycle[cycle])),
                  },
                ]),
            { about: own.includedTerm, text: vocabulary.inclusionTerm[included.lasts] },
          ],
    temporaryUnder: perhaps(format.host),
    nameservers: (hosts) =>
      Array.isReadonlyArrayEmpty(hosts)
        ? line(own.ofServer)
        : Array.map(hosts, (host) => ({ text: format.host(host) })),
    suspendsParent: onOff,
    taxable: onOff,
    taxClassId: (id) => line(classNamed(around, id) ?? setup.taxRules.classes.none),
    withdrawable: named(vocabulary.withdrawable),
    reducedUntil: perhaps(format.day),
    ways: each((name) => moduleName(name, naming)),
    quantities: named(vocabulary.quantities),
    setup: named(vocabulary.setup),
    termDays: perhaps(format.days),
    welcomeTemplateId: mail,
    farewellTemplateId: mail,
    delivery: Match.valueTags({
      Staff: () => line(own.noPanel),
      Nothing: () => line(own.nothing),
      Certificate: ({ offer, supplier }) => [
        { text: offer.name },
        { about: own.supplier, text: moduleName(supplier, naming) },
      ],
      Feature: ({ feature: { key, value } }) => [
        { text: own.feature },
        { about: own.featureKey, text: key },
        { about: own.featureValue, text: value },
      ],
      License: ({ terms: { binds, moves, prefix, trustedDays } }) => [
        { text: own.license },
        { about: own.licensePrefix, text: prefix },
        {
          about: own.licenseBinds,
          text: Array.isReadonlyArrayEmpty(binds)
            ? license.anywhere
            : format.list(Array.map(binds, (mark) => license.mark[mark])),
        },
        { about: own.licenseMoves, text: moves === null ? own.licenseUnlimited : format.number(moves) },
        { about: own.licenseTrusted, text: format.days(trustedDays) },
      ],
      Account: ({ plan, serverGroup }) => [
        { text: moduleName(plan.name, naming) },
        { about: own.serverGroup, text: serverGroup === "" ? own.anyServer : serverGroup },
        ...settings(plan),
      ],
    }),
    payment: (payment) => [
      ...Match.valueTags(payment, {
        Free: () => line(vocabulary.payType.free),
        Onetime: () => line(vocabulary.payType.onetime),
        Recurring: ({ billingDay, chargeNextDays, periods, renewAhead }) => [
          { text: vocabulary.payType.recurring },
          ...(periods === null ? [] : [{ about: own.periods, text: format.number(periods) }]),
          ...(billingDay === null
            ? []
            : [
                { about: own.billingDay, text: format.number(billingDay) },
                { about: own.chargeNextDays, text: format.days(chargeNextDays) },
              ]),
          ...(renewAhead === null
            ? []
            : Array.map(Recurring.literals, (cycle) => ({
                about: `${own.renewAheadDays} · ${vocabulary.cycle[cycle]}`,
                text: format.days(renewAhead[cycle]),
              }))),
        ],
      }),
      ...priced(payment),
    ],
    upgrades: Array.map(({ by, id }) => ({ about: nameOf(id), text: own.exchangeBy[by] })),
    addons: extras,
    parents: extras,
    optionGroups: each(nameIn(optionGroups)),
    recommended: Array.map(({ id, reason }) => ({ about: nameOf(id), text: translate(reason) })),
  };
};

/** Tells what a part is and what it would be. Where both have many lines, each has only those that the other lacks. */
export const comparisonIn = (words: Wording, texts: StaffTexts, around: Around) => {
  const telling = tellingIn(words, texts, around);
  const tell = <Part extends ProductPart>(part: Part, value: ProductView[Part]) => telling[part](value);
  return (part: ProductPart, product: ProductView, change: ProductChange) =>
    compared(tell(part, product[part]), tell(part, { ...product, ...change }[part]));
};
