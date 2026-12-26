/** A picture that a telephone reads a text from. */
import type { Html } from "effect/ui/html";

import { scanCode } from "#domain/ScanCode";

export const QrCode = <M>(h: Html.H<M>, { label, text }: { readonly label: string; readonly text: string }) => {
  const { outlines, size } = scanCode(text, 2);
  return h.svg
    .class("qr")
    .attrs({ viewBox: `0 0 ${size} ${size}`, role: "img", "aria-label": label })
    .children(h.path.attr("d", outlines(0, 0, 1)));
};
