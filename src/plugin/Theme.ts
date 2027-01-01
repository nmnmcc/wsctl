/**
 * Themes: how the pages for customers look, and with them the mails. A theme is
 * made with `make`: what pages are drawn on, a typeface and a style sheet.
 *
 * @since 0.1.0
 */
import { Schema } from "effect";

import type { Color, Corners, GroundsByMode, Palette } from "#domain/Look";

import type { ThemeKind } from "./Kinds.ts";

export type { Color, Corners, Grounds, GroundsByMode, Palette } from "#domain/Look";

/**
 * Makes a theme.
 *
 * `grounds` are the ground of a page, what stands on it, and the text, for
 * light pages and for dark ones. wsctl makes all greys between them, so that
 * every text can be read, also by whoever asks their system for more contrast.
 * For that the text has a contrast of at least 10 to 1 to both grounds.
 *
 * `color`, `palette` and `corners` are what the operator begins with who
 * chooses the theme: they are those of the company, who can change them.
 *
 * `typeface` is a variable font in the format WOFF2 of at most a megabyte, by
 * its path below the folder of the plugin. A typeface that the operator has
 * sent comes before it, and what a font lacks comes from those of the system.
 *
 * `styles` is a style sheet for all else. It comes after those of wsctl, and
 * the one that the operator has written comes after it. It has the custom
 * properties of wsctl, such as `--main`, `--surface` and `--gap-m`. The names of the classes
 * are no promise, so a theme says in its `peerDependencies` which versions
 * of wsctl it was made for.
 *
 * **Example** (A theme on warm paper)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Theme } from "@nmnmcc/wsctl/plugin"
 *
 * const paper = Theme.make({
 *   color: "#7a3e1d",
 *   corners: "soft",
 *   grounds: {
 *     light: { base: "#f3eee3", surface: "#fffdf8", ink: "#221d16" },
 *     dark: { base: "#14110c", surface: "#211d17", ink: "#f5efe3" }
 *   },
 *   styles: "h1 { font-weight: 600; }"
 * })
 *
 * deepStrictEqual(paper.palette, "close")
 * ```
 *
 * @since 0.1.0
 */
export const make = ({
  corners = "sharp",
  palette = "close",
  styles = "",
  typeface,
  ...theme
}: {
  readonly color: Color;
  readonly palette?: Palette;
  readonly corners?: Corners;
  readonly grounds: GroundsByMode;
  readonly typeface?: string;
  readonly styles?: string;
}): ThemeKind => ({ ...theme, corners, palette, styles, typeface: typeface ?? null, settings: Schema.Struct({}) });
