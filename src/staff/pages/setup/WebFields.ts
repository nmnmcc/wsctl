/** Search engines, the service that counts visits, and the scripts of other makers. */
import { Array, Match } from "effect";
import type { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import { nameOfStatistics, StatisticsService } from "#domain/Others";
import type { SettingsForm } from "#domain/Settings";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

type Values = typeof SettingsForm.Encoded;
type Statistics = NonNullable<Values["statistics"]>;
type Script = Values["ownScripts"][number];
type Texts = StaffTexts["setup"]["settings"]["others"];

const blank: { readonly [K in StatisticsService]: Extract<Statistics, { readonly _tag: K }> } = {
  Google: { _tag: "Google", measurementId: "" },
  Matomo: { _tag: "Matomo", url: "", site: 1 },
  Plausible: { _tag: "Plausible", url: "https://plausible.io", domain: "" },
};

const blankScript: Script = { isOn: true, name: "", code: "", hosts: [], asks: true, styles: false, identifies: false };

const statisticsFields = <M>(
  fields: Fields.Fields<M, Values>,
  own: Texts,
  { path, set, value }: Form.Cell<Statistics, Values>,
) => {
  const narrowed = <A extends Statistics>(variant: A): Form.Cell<A, Values> => ({ path, set, value: variant });
  const address = { label: own.url, hint: own.urlHint, type: "url" } as const;
  return Match.valueTags(value, {
    Google: (google) => [fields.text(Form.at(narrowed(google), "measurementId"), { label: own.measurementId })],
    Matomo: (matomo) => [
      fields.text(Form.at(narrowed(matomo), "url"), address),
      fields.integer(Form.at(narrowed(matomo), "site"), { label: own.site }),
    ],
    Plausible: (plausible) => [
      fields.text(Form.at(narrowed(plausible), "url"), address),
      fields.text(Form.at(narrowed(plausible), "domain"), { label: own.domain }),
    ],
  });
};

const scriptFields = <M>(
  fields: Fields.Fields<M, Values>,
  own: Texts,
  isOn: string,
  cell: Form.Cell<Script, Values>,
) => [
  fields.checkbox(Form.at(cell, "isOn"), { label: isOn }),
  fields.text(Form.at(cell, "name"), { label: own.scriptName }),
  fields.area(Form.at(cell, "code"), { label: own.code, hint: own.codeHint, rows: 8 }),
  fields.lines(Form.at(cell, "hosts"), { label: own.hosts, hint: own.hostsHint, rows: 3 }),
  fields.checkbox(Form.at(cell, "asks"), { label: own.asks }),
  fields.checkbox(Form.at(cell, "styles"), { label: own.styles }),
  fields.checkbox(Form.at(cell, "identifies"), { label: own.identifies, hint: own.identifiesHint }),
];

export const webFields = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  fields: Fields.Fields<M, Values>,
  said: (name: keyof Values) => Fields.Labelled,
  /** How many pages the map for search engines has, as long as there is one, and where it is. */
  map: { readonly pages: number; readonly address: string } | null,
) => {
  const { isOn, settings } = texts.setup;
  const { groups, others: own } = settings;
  const { cell } = fields;
  const statistics = cell("statistics");
  return [
    fields.group(
      "found",
      { label: groups.found },
      fields.checkbox(cell("indexed"), said("indexed")),
      map !== null &&
        h.p(h.a.attrs({ href: map.address, rel: "external" }).children(own.mapped(words.format.count(map.pages)))),
    ),
    fields.group(
      "others",
      { label: groups.others },
      fields.select(
        {
          path: "statistics._tag",
          value: statistics.value?._tag ?? "none",
          set: (kind) => statistics.set(kind === "none" ? null : blank[kind]),
        },
        {
          ...said("statistics"),
          options: [
            { value: "none", label: own.none },
            ...Array.map(StatisticsService.literals, (value) => ({ value, label: nameOfStatistics[value] })),
          ],
        },
      ),
      ...(statistics.value === null
        ? []
        : [
            ...statisticsFields(fields, own, { ...statistics, value: statistics.value }),
            fields.checkbox(cell("statisticsOrders"), said("statisticsOrders")),
            fields.checkbox(cell("statisticsAsks"), said("statisticsAsks")),
          ]),
    ),
    fields.group(
      "scripts",
      { label: groups.scripts },
      fields.entries(cell("ownScripts"), {
        ...said("ownScripts"),
        add: own.addScript,
        blank: blankScript,
        isOrdered: true,
        entry: (script) => h.div.class("stack").children(...scriptFields(fields, own, isOn, script)),
      }),
    ),
  ];
};
