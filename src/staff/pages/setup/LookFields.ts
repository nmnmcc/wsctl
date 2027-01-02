/** The colour of the company and what follows from it. */
import { Array, Number, Option, Schema, String, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import { Facts } from "#components/Show";
import type { Wording } from "#components/Words";
import { Color, Corners, noTheme, Palette, type ThemeView } from "#domain/Look";
import type { SettingsForm } from "#domain/Settings";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";
import { schemeOf } from "#style/Colors";
import { contrastOf } from "#style/Shade";

type Values = typeof SettingsForm.Encoded;

const colorIn = Schema.decodeUnknownOption(Color);

/** The brand that the form says, as far as it is one, on the grounds of its theme. */
const brandIn = ({ brandColor, brandPalette }: Values, worn: Option.Option<ThemeView>) =>
  Option.map(colorIn(brandColor), (color) => ({
    color,
    palette: brandPalette,
    grounds: Option.match(worn, { onNone: () => null, onSome: ({ grounds }) => grounds }),
  }));

/**
 * The choice of a theme. With one come its colour, its shades and its corners, which can be changed below. Whoever goes
 * back to the one that holds has those that hold.
 */
const themeField = <M>(
  fields: Fields.Fields<M, Values>,
  { naming, translate }: Pick<Wording, "naming" | "translate">,
  { withoutTheme, themeOff }: StaffTexts["setup"]["look"],
  labelled: Fields.Labelled,
  values: Values,
  published: Values,
  themes: ReadonlyArray<ThemeView>,
) => {
  const { theme } = values;
  const beginning = (name: string | null): Partial<Values> =>
    name === published.theme
      ? Struct.pick(published, ["brandColor", "brandPalette", "brandCorners"])
      : Option.match(
          Array.findFirst(themes, (one) => one.name === name),
          {
            onNone: () => ({}),
            onSome: ({ color, corners, palette }) => ({
              brandColor: color,
              brandPalette: palette,
              brandCorners: corners,
            }),
          },
        );
  const isOff = theme !== null && !Array.some(themes, ({ name }) => name === theme);
  return fields.radios(
    {
      path: "theme",
      value: theme ?? noTheme,
      set: (picked: string) => {
        const name = picked === noTheme ? null : picked;
        return { ...values, ...beginning(name), theme: name };
      },
    },
    {
      ...labelled,
      options: [
        { value: noTheme, label: withoutTheme },
        ...Array.map(themes, ({ about, label, name }) => ({
          value: name,
          label: translate(label),
          about: translate(about),
        })),
        ...(isOff ? [{ value: theme, label: moduleName(theme, { ...naming, translate }), about: themeOff }] : []),
      ],
    },
  );
};

/** What of the look is chosen in the form, for a preview. What is still being typed is no colour. */
export const chosenIn = (values: Values) => ({
  ...Option.match(colorIn(values.brandColor), { onNone: () => ({}), onSome: (brandColor) => ({ brandColor }) }),
  ...Struct.pick(values, ["brandCorners", "brandPalette"]),
  theme: values.theme ?? noTheme,
});

/** A colour as it is written, with what the browser has to choose one. */
export const ColorField = <M, Whole extends object>(
  h: Html.H<M>,
  form: Fields.Parts<Whole>,
  fields: Fields.Fields<M, Whole>,
  { path, set, value }: Form.Cell<Color, Whole>,
  labelled: Fields.Labelled,
) => {
  const color: Form.Cell<string, Whole> = {
    path,
    value,
    // What is being typed is no colour yet, and the form says so.
    set: (typed) => set(`#${String.replace(/^#/, "")(typed)}`),
  };
  return h.div.class("look-color").children(
    form.written(h.input.class("look-color-chooser").attrs({ type: "color", "aria-label": labelled.label }), {
      ...color,
      path: `${path}Chooser`,
      value: Option.getOrElse(colorIn(value), () => "#000000"),
    }),
    fields.text(color, labelled),
  );
};

export const lookFields = <M>(
  h: Html.H<M>,
  { format, messages, naming, translate }: Wording,
  texts: StaffTexts,
  fields: Fields.Fields<M, Values>,
  form: Fields.Parts<Values>,
  said: (name: keyof Values) => Fields.Labelled,
  /** The rules that hold. */
  published: Values,
  themes: ReadonlyArray<ThemeView>,
) => {
  const { look, settings } = texts.setup;
  const cell = fields.cell("brandColor");
  const { set, value } = cell;
  const values = form.whole.value;
  const worn = Array.findFirst(themes, ({ name }) => name === values.theme);
  const brand = brandIn(values, worn);
  /** How well the main colour can be read on a page, which is drawn with another one at night. */
  const contrastWhen = (isDark: boolean) =>
    Option.match(brand, {
      onNone: () => "–",
      onSome: (some) => {
        const { main, surface } = schemeOf(some, isDark);
        return `${format.decimal(Number.round(contrastOf(main, surface), 1))} : 1`;
      },
    });
  return [
    (Array.isReadonlyArrayNonEmpty(themes) || values.theme !== null) &&
      themeField(fields, { naming, translate }, look, said("theme"), values, published, themes),
    fields.group(
      "colors",
      { label: settings.groups.colors },
      ColorField(h, form, fields, cell, said("brandColor")),
      value !== published.brandColor &&
        h.div.class("row").children(
          h.span(look.published(published.brandColor)),
          form.control(h, "takeColorBack", (within, tell) =>
            Button(within, { label: messages.common.undo, look: "text", onPress: tell(set(published.brandColor)) }),
          ),
        ),
      fields.select(fields.cell("brandPalette"), {
        ...said("brandPalette"),
        options: Array.map(Palette.literals, (palette) => ({ value: palette, label: look.palette[palette] })),
      }),
      Facts(h, [
        [look.onLight, contrastWhen(false)],
        [look.onDark, contrastWhen(true)],
      ]),
    ),
    fields.radios(fields.cell("brandCorners"), {
      ...said("brandCorners"),
      options: Array.map(Array.reverse(Corners.literals), (corners) => ({
        value: corners,
        label: look.corners[corners],
      })),
    }),
    fields.group(
      "sheet",
      { label: settings.groups.sheet },
      h.div.class("code").children(fields.area(fields.cell("ownStyles"), { ...said("ownStyles"), rows: 6 })),
    ),
  ];
};
