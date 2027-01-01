/** The colours of the pages, on the grounds of wsctl and on those of any theme. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Number, Option, Schema, Struct } from "effect";

import { Color, type GroundsByMode, Palette } from "#domain/Look";
import { type Brand, leastContrast, type Scheme, schemeOf, sheetOf, usual } from "#style/Colors";
import { colorOf, contrastOf } from "#style/Shade";

const modes = ["light", "dark"] as const;

/** The grounds that wsctl draws its own pages on. */
const own: GroundsByMode = (() => {
  const [light, dark] = [schemeOf(usual, false), schemeOf(usual, true)];
  const groundsIn = Struct.pick<Scheme, ["base", "surface", "ink"]>(["base", "surface", "ink"]);
  return { light: groundsIn(light), dark: groundsIn(dark) };
})();

const Share = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));
/** How light and how strong a colour is, and of which hue, each as a share of what there is. */
const Tint = Schema.Tuple([Share, Share, Share]);

const tinted = ([light, strong, hue]: typeof Tint.Type, from: number, to: number): Color =>
  colorOf({ lightness: from + light * (to - from), chroma: strong * 0.12, hue: hue * 2 * Math.PI });

/** The grounds of a theme, if they are such as the loader lets in. */
const groundsFrom = (tints: ReadonlyArray<typeof Tint.Type>): Option.Option<GroundsByMode> => {
  const at = (index: number, from: number, to: number) => tinted(tints[index] ?? [0, 0, 0], from, to);
  const grounds = {
    light: { base: at(0, 0.6, 1), surface: at(1, 0.6, 1), ink: at(2, 0, 0.4) },
    dark: { base: at(3, 0, 0.45), surface: at(4, 0, 0.45), ink: at(5, 0.7, 1) },
  };
  return Option.liftPredicate(grounds, (all) =>
    Array.every([all.light, all.dark], ({ base, ink, surface }) =>
      Array.every([base, surface], (ground) => contrastOf(ink, ground) >= leastContrast),
    ),
  );
};

const readColor = Schema.decodeUnknownOption(Color);

/** What a sheet gives a custom property on light pages and on dark ones. */
const valuesOf = (sheet: string, name: string): readonly [Color, Color] => {
  const found = new RegExp(`--${name}:light-dark\\((#\\w{6}),(#\\w{6})\\)`, "u").exec(sheet);
  const [day, night] = [readColor(found?.[1]), readColor(found?.[2])];
  return [Option.getOrThrow(day), Option.getOrThrow(night)];
};

const isReadable = (text: Color, grounds: ReadonlyArray<Color>, contrast: number) => {
  for (const ground of grounds) {
    assert.isAtLeast(Number.round(contrastOf(text, ground), 2), contrast, `${text} on ${ground}`);
  }
};

describe("The colours of a page", () => {
  it("are those of wsctl on its own grounds, whether or not a theme says them", () => {
    for (const isDark of [false, true]) {
      assert.deepStrictEqual(schemeOf({ ...usual, grounds: own }, isDark), schemeOf(usual, isDark));
    }
  });

  it.prop(
    "can be read on the grounds of every theme that is let in, whatever the colour of the operator",
    [Schema.Tuple([Tint, Tint, Tint, Tint, Tint, Tint]), Tint, Palette],
    ([tints, color, palette]) => {
      const grounds = groundsFrom(tints);
      if (Option.isNone(grounds)) return;
      const brand: Brand = { color: tinted(color, 0, 1), palette, grounds: grounds.value };
      for (const mode of modes) {
        const scheme = schemeOf(brand, mode === "dark");
        assert.deepStrictEqual(Struct.pick(scheme, ["base", "surface", "ink"]), grounds.value[mode]);
        const { base, chosen, field, head, surface } = scheme;
        isReadable(scheme.ink, [base, surface, field, head, chosen, scheme.key], 4.5);
        isReadable(scheme.dim, [base, surface, field, head, chosen], 4.5);
        isReadable(scheme.main, [surface], 4.5);
        isReadable(scheme.onMain, [scheme.main, scheme.mainHover, scheme.mainPress], 4.5);
        isReadable(scheme.controlLine, [base, surface], 3);
        isReadable(scheme.focus, [base, surface], 3);
        isReadable(scheme.onInverse, [scheme.inverse], 4.5);
      }
      const sheet = sheetOf(brand);
      for (const mood of ["good", "warn", "bad"]) {
        const [day, night] = valuesOf(sheet, mood);
        isReadable(day, [grounds.value.light.base, grounds.value.light.surface], 4.5);
        isReadable(night, [grounds.value.dark.base, grounds.value.dark.surface], 4.5);
      }
    },
    { arbitrary: { runs: 300 } },
  );
});
