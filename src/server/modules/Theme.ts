/** Themes: what the pages for customers and the mails are drawn on, the type in which they are set, and a style sheet. */
import type { Color, Corners, GroundsByMode, Palette } from "#domain/Look";

import type { Module } from "../plugins/Module.ts";

/** What makes a theme. */
export interface Nature {
  /** What the operator begins with who chooses it. Each of them can be changed from there. */
  readonly color: Color;
  readonly palette: Palette;
  readonly corners: Corners;
  readonly grounds: GroundsByMode;
  /** Its style sheet, which stands after those of wsctl and before that of the operator. */
  readonly styles: string;
}

export interface ThemeModule extends Module<Nature> {
  /** The file of its typeface, and the version by which browsers know it. The demo, which has no files, has none. */
  readonly typeface: { readonly path: string; readonly version: string } | null;
}
