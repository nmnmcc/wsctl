/** Grey blues like water under clouds, with round corners. */
import { Theme } from "@nmnmcc/wsctl/plugin";

export const harbour = Theme.make({
  color: "#0b5c8a",
  corners: "round",
  grounds: {
    light: { base: "#e6edf2", surface: "#fafcfd", ink: "#0c1a24" },
    dark: { base: "#081017", surface: "#14212b", ink: "#eef5fa" },
  },
  styles: `
.bar { background: var(--base); }
`,
});
