/** The files that came with a message, below it. Pictures are shown. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import type { Scan } from "#domain/StoredFile";

import { ScanBadge } from "./Status.ts";
import type { Wording } from "./Words.ts";

/** Whether a file is a picture that every browser shows. */
const isPicture = (name: string): boolean => /\.(?:png|jpe?g|gif|webp)$/i.test(name);

export const Attached = <M, Id extends string>(
  h: Html.H<M>,
  words: Wording,
  files: ReadonlyArray<{ readonly id: Id; readonly name: string; readonly size: number; readonly scan: Scan }>,
  /** Where a file can be had. */
  href: (file: Id) => string,
) =>
  Array.isReadonlyArrayNonEmpty(files) &&
  h.ul.class("files").children(
    ...Array.map(files, ({ id, name, scan, size }) =>
      h.li.key(id).children(
        scan._tag === "Passed"
          ? h.a
              // It is kept and not opened, so that whoever is writing does not seem to leave the page.
              .attrs({ href: href(id), rel: "external", download: name })
              .children(
                isPicture(name) && h.img.attrs({ src: href(id), alt: "", height: "120", loading: "lazy" }),
                name,
              )
          : h.span(name),
        h.span.class("faint small").children(words.format.fileSize(size)),
        scan._tag !== "Passed" && ScanBadge(h, words, scan._tag),
      ),
    ),
  );
