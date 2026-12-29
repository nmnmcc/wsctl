/** Who can have a file, and whether its versions can be downloaded, in the words of the pages for staff. */
import { Array, String } from "effect";
import type { Html } from "effect/ui/html";

import { Status } from "#components/Show";
import { ScanBadge } from "#components/Status";
import type { Wording } from "#components/Words";
import { DownloadAccess, DownloadProblem, type VersionRecord } from "#domain/Downloads";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import type { Shelves } from "../catalog/Parts.ts";

/** An address as people read it, without what is the same for all. */
export const plainAddress = ({ host, pathname }: URL): string => `${host}${String.replace(/\/$/u, "")(pathname)}`;

/** For whom a file is. Whoever may see the products learns which ones that takes. */
export const accessNamed = (
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  products: Shelves["products"],
  access: DownloadAccess,
): string => {
  const { readers } = words.messages.vocabulary;
  return DownloadAccess.match(access, {
    Everyone: () => readers.everyone,
    Customers: () => readers.customers,
    Owners: ({ products: those }) => {
      const names = Array.flatMap(products, ({ id, name }) =>
        Array.contains(those, id) ? [words.translate(name)] : [],
      );
      return Array.isReadonlyArrayNonEmpty(names) ? words.format.list(names) : texts.content.downloads.owners;
    },
    Nobody: () => readers.nobody,
  });
};

/** Whether a version can be downloaded, as far as somebody has looked. */
export const standingOf = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  { checked, file }: Pick<VersionRecord, "checked" | "file">,
) => {
  const { downloads: own } = texts.content;
  if (file !== null && file.scan._tag !== "Passed") return ScanBadge(h, words, file.scan._tag);
  if (checked === null) return null;
  if (checked.problem === null) return Status(h, "good", own.fine);
  return Status(
    h,
    "bad",
    DownloadProblem.match(checked.problem, {
      Refused: ({ status }) => `${status}`,
      Silent: () => own.silent,
      Missing: () => own.missing,
    }),
  );
};
