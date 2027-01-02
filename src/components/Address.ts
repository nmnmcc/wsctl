/** The fields of an address, as they are filled in where it is. */
import { Array, Layer, Option, Order, Record, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Address, type Region, type Whereabouts } from "#domain/Address";
import { Language } from "#domain/Language";
import { addressLines, formOf, isPostcodeOf, usualForm } from "#domain/Places";
import { CountryCode } from "#domain/Text";
import { countries } from "#localization/Names";

import { explain } from "./Failure.ts";
import type { Fields, Labelled } from "./Fields.ts";
import * as Form from "./Form.ts";
import { Loaded } from "./Loaded.ts";
import { shared } from "./SharedClient.ts";
import { Notice } from "./Show.ts";
import { type Wording, Words } from "./Words.ts";

const from = { ...shared, group: "places", staleTime: "Infinity" } as const;

export class ListPlaces extends UiHttpApi.QueryService<ListPlaces>()("shared/ListPlaces", {
  ...from,
  endpoint: "list",
}) {}
export class GetPlace extends UiHttpApi.QueryService<GetPlace>()("shared/GetPlace", { ...from, endpoint: "get" }) {}

/** Any page may have a form with an address, so the root of the pages provides this. */
export const layer = Layer.mergeAll(ListPlaces.layer, GetPlace.layer);

/** What is asked of an address in a country, in the order of whoever fills it in, with the countries to choose from. */
export const PlaceForm = Html.component({
  name: "PlaceForm",
  props: Schema.Struct({ country: Schema.Option(CountryCode), language: Language }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    list: { query: ListPlaces, args: () => ({}) },
    place: {
      query: GetPlace,
      args: ({ props: { country } }) =>
        Option.getOrUndefined(Option.map(country, (code) => ({ params: { country: code } }))),
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ props, queries }) => ({
    failure: Option.orElse(AsyncResult.error(queries.list), () => AsyncResult.error(queries.place)),
    codes: Option.match(AsyncResult.value(queries.list), { onNone: () => [], onSome: (list) => list.countries }),
    currencies: Option.map(AsyncResult.value(queries.list), (list) => list.currencies),
    place: Option.map(AsyncResult.value(queries.place), (place) => formOf(place, props.language)),
  }),
});

/**
 * An address as it is written in its country, line by line, without the country. With the names of who is there it is one
 * line that tells everything, for where somebody only has to recognize it.
 */
export const WrittenAddress = Html.component({
  name: "WrittenAddress",
  props: Schema.Struct({ address: Address, names: Schema.optionalKey(Schema.Array(Schema.String)) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
  queries: {
    place: { query: GetPlace, args: ({ props: { address } }) => ({ params: { country: address.country } }) },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { address, names } = h.props;
    const { words } = h.reads;
    return Loaded(h, words, h.queries.place, (place) => {
      const lines = addressLines(address, place);
      return h.p
        .class("written")
        .children(
          names === undefined
            ? Array.join(lines, "\n")
            : Array.join([...names, ...lines, words.format.country(address.country)], " · "),
        );
    });
  },
});

const autocomplete = {
  area: "address-level1",
  locality: "address-level2",
  district: "address-level3",
  postcode: "postal-code",
  sortingCode: "off",
} as const;

type Written = typeof Address.Encoded;

/** An address that nobody has written yet. */
export const blankAddress = (country: CountryCode | null): Written => ({
  country: country ?? "",
  area: "",
  locality: "",
  district: "",
  postcode: "",
  sortingCode: "",
  lines: [],
});

interface CountryCell<Whole> extends Omit<Form.Cell<string, Whole>, "set"> {
  /** What is different with another country, and with what one pays there, as far as that is known. */
  readonly set: (country: string, currency: string | undefined) => Whole;
  /** Why the country that it has will be refused, if that is known. */
  readonly refused?: string | undefined;
}

export const CountryField = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  { path, refused, set, value }: CountryCell<Whole>,
) => {
  const { companyCountry, format, language } = words;
  /** Many customers are where the operator is, so that country is found first. */
  const isElsewhere = Order.mapInput(
    Order.Boolean,
    (option: { readonly value: string }) => option.value !== companyCountry,
  );
  return PlaceForm(h, {
    key: path,
    props: { country: Option.none(), language },
    view: ({ codes, currencies }) =>
      fields.select(
        {
          path,
          value,
          set: (country) => set(country, Option.getOrUndefined(Option.flatMap(currencies, Record.get(country)))),
        },
        {
          label: words.messages.common.country,
          autocomplete: "country",
          refused,
          options: Array.sort(countries(format, codes), isElsewhere),
        },
      ),
  });
};

/** A choice of a country, or of none. A form can have any number of them. */
export const OptionalCountryField = <M, Whole extends object>(
  h: Html.H<M>,
  { format, language }: Wording,
  fields: Fields<M, Whole>,
  cell: Form.Cell<string | null, Whole>,
  labelled: Labelled & { readonly none: string },
) =>
  PlaceForm(h, {
    key: cell.path,
    props: { country: Option.none(), language },
    view: ({ codes }) => fields.optionalSelect(cell, { ...labelled, options: countries(format, codes) }),
  });

/** One of the areas that a country has a list of. */
const areaSelect = <M, Whole extends object>(
  fields: Fields<M, Whole>,
  cell: Form.Cell<string, Whole>,
  areas: ReturnType<typeof formOf>["areas"],
  labelled: Labelled,
) =>
  fields.select(cell, {
    ...labelled,
    options: Array.map(areas, ({ code, name }) => ({ value: code, label: name })),
  });

/**
 * The state, the province or the like of somebody of whom no more than the country is known, where the country has a list of
 * them. Taxes may differ among these.
 */
const AreaField = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  where: Form.Cell<typeof Region.Encoded, Whole>,
) => {
  const country = Schema.decodeOption(CountryCode)(where.value.country);
  return PlaceForm(h, {
    key: `${where.path}.area`,
    props: { country, language: words.language },
    view: ({ place }) =>
      h.div.children(
        Option.match(place, {
          onNone: () => null,
          onSome: ({ areas, parts }) =>
            Array.isReadonlyArrayNonEmpty(areas) &&
            Array.flatMap(parts, (each) =>
              each.part === "area"
                ? [
                    areaSelect(fields, Form.at(where, each.part), areas, {
                      label: words.messages.common.place[each.name],
                    }),
                  ]
                : [],
            ),
        }),
      ),
  });
};

/** What an address has besides its country, which says what that is. */
export const PartFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  address: Form.Cell<Written, Whole>,
  /** Whether it is refused if it lacks something that addresses there have. */
  isWanted = false,
) => {
  const { common, rule } = words.messages;
  const country = Schema.decodeOption(CountryCode)(address.value.country);
  return PlaceForm(h, {
    key: address.path,
    props: { country, language: words.language },
    view: ({ failure, place }) =>
      h.div.class("stack").children(
        Option.match(failure, {
          onNone: () => null,
          onSome: (error) => Notice(h, "bad", explain(error, words)).attr("role", "alert"),
        }),
        // While the server is asked, nothing below the address moves, and what was typed stays in sight.
        ...Option.match(Option.isSome(failure) ? place : Option.orElse(place, () => Option.as(country, usualForm)), {
          onNone: () => [],
          onSome: ({ areas, parts, postcodes }) =>
            Array.map(parts, (each) => {
              if (each.part === "lines") {
                return fields.lines(Form.at(address, "lines"), {
                  // Where there is no field for the city, it is written before the street.
                  label: Array.some(parts, ({ part }) => part === "locality") ? common.street : common.address,
                  autocomplete: "street-address",
                });
              }
              const cell = Form.at(address, each.part);
              const options = {
                label: common.place[each.name],
                autocomplete: autocomplete[each.part],
                hint: !isWanted && each.isUsual && cell.value === "" ? common.usualPart : undefined,
                isDemanded: isWanted && each.isUsual,
                // One that was there already may stay, whatever it looks like.
                refused:
                  each.part === "postcode" && fields.wasTriedWith(address.path) && !isPostcodeOf(cell.value, postcodes)
                    ? rule.address_postcode_unknown
                    : undefined,
              };
              return each.part === "area" && Array.isReadonlyArrayNonEmpty(areas)
                ? areaSelect(fields, cell, areas, options)
                : fields.text(cell, options);
            }),
        }),
      ),
  });
};

export const AddressFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  address: Form.Cell<Written, Whole>,
  {
    isWanted = false,
    refused,
  }: {
    /** Whether it is refused if it lacks something that addresses there have. */
    readonly isWanted?: boolean;
    readonly refused?: CountryCell<Whole>["refused"];
  } = {},
) =>
  h.div.class("stack").children(
    CountryField(h, words, fields, {
      ...Form.at(address, "country"),
      refused,
      // The areas of another country have other codes.
      set: (country) => address.set({ ...address.value, country, area: "" }),
    }),
    PartFields(h, words, fields, address, isWanted),
  );

/** The whole address of which a form may hold only the country so far. */
export const wholly = <Whole>({
  path,
  set,
  value,
}: Form.Cell<typeof Whereabouts.Encoded, Whole>): Form.Cell<Written, Whole> => ({
  path,
  set,
  value: { ...blankAddress(null), ...value },
});

/** Where a customer is: their country, and the whole address if it has to be known or somebody wants to say it. */
export const WhereFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  { path, set, value }: Form.Cell<typeof Whereabouts.Encoded | null, Whole>,
  {
    hasArea = false,
    isDemanded,
    label,
  }: {
    /** Whether the area is asked for beside the country, as taxes can depend on it. */
    readonly hasArea?: boolean;
    readonly isDemanded: boolean;
    readonly label: string;
  },
) => {
  const known = value ?? { country: "", area: "" };
  const where = wholly({ path, set, value: known });
  const isWhole = known.lines !== undefined;
  return h.div.class("stack").children(
    CountryField(h, words, fields, {
      ...Form.at(where, "country"),
      set: (country) => set({ ...known, country, area: "" }),
    }),
    !isDemanded &&
      fields.checkbox(
        {
          path: `${path}.isWhole`,
          value: isWhole,
          set: (isWanted) =>
            set(isWanted ? where.value : known.country === "" ? null : { country: known.country, area: known.area }),
        },
        { label },
      ),
    hasArea && !isDemanded && !isWhole && AreaField(h, words, fields, { path, value: known, set }),
    (isDemanded || isWhole) && PartFields(h, words, fields, where, isDemanded),
  );
};

/** The fields of an address that may also be unknown. */
export const OptionalAddressFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  address: Form.Cell<typeof Address.Encoded | null, Whole>,
  { blank, label }: { readonly blank: typeof Address.Encoded; readonly label: string },
) =>
  h.div.class("stack").children(
    fields.checkbox(
      {
        path: `${address.path}.isKnown`,
        value: address.value !== null,
        set: (isKnown) => address.set(isKnown ? blank : null),
      },
      { label },
    ),
    address.value !== null && AddressFields(h, words, fields, { ...address, value: address.value }),
  );
