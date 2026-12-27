/** Codes that a telephone reads from a screen or from paper. */
import { Array, pipe } from "effect";
import { encode } from "uqr";

/**
 * The QR code of a text: how many squares it has on each side, and the dark ones as a path of SVG, wherever it begins and
 * however large a square is. A border is as many light squares around it, which is what a camera finds the code by.
 */
export const scanCode = (text: string, border = 0) => {
  const { data, size } = encode(text, { border, ecc: "M" });
  const outlines = (left: number, top: number, side: number): string =>
    pipe(
      data,
      Array.flatMap((row, y) =>
        Array.flatMap(row, (isDark, x) =>
          isDark ? [`M${left + x * side} ${top + y * side}h${side}v${side}h${-side}z`] : [],
        ),
      ),
      Array.join(""),
    );
  return { size, outlines };
};
