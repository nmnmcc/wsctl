/** A file of an account in a list: what it is called, and below that the file itself, which can be loaded once it was looked through. */
import type { Html } from "effect/ui/html";

import type { Wording } from "#components/Words";
import type { AccountFileView } from "#domain/CustomerFiles";
import type { CustomerId } from "#domain/Ids";
import { addressIn, type SiteView } from "#domain/Site";

import { addresses } from "../../Client.ts";

export const FileName = <M>(
  h: Html.H<M>,
  words: Wording,
  site: Pick<SiteView, "url">,
  customerId: CustomerId,
  { id, name, scan, size, title }: Pick<AccountFileView, "id" | "name" | "scan" | "size" | "title">,
) =>
  h.div(
    scan._tag === "Passed"
      ? h.a
          .attrs({
            href: addressIn(site, addresses.customerFiles.download({ params: { id: customerId, fileId: id } })),
            rel: "external",
            download: "",
          })
          .children(title)
      : h.span(title),
    h.div.class("faint small").children(`${name} · ${words.format.fileSize(size)}`),
  );
