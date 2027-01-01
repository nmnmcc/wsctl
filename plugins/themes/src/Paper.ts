/** Like a printed page: warm grounds, brown as the main colour, and a typeface with serifs. */
import { Theme } from "@nmnmcc/wsctl/plugin";

export const paper = Theme.make({
  color: "#7a3e1d",
  corners: "sharp",
  grounds: {
    light: { base: "#f1ebdf", surface: "#fdfaf3", ink: "#211c15" },
    dark: { base: "#120f0b", surface: "#211c16", ink: "#f4ede0" },
  },
  // Noto Serif with Latin letters, regular and bold. Whatever it lacks comes from the system.
  typeface: "fonts/noto-serif.woff2",
  // It is wider than the typeface of wsctl, and needs no letters that stand closer.
  styles: `
h1, .display { font-weight: 600; letter-spacing: -0.005em; }
.bar { border-block-end: 1px solid var(--edge); }
`,
});
