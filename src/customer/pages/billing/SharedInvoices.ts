/** The invoices of a month as a file, for whoever files them for the operator and has got a link. */
import { Redacted, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Day, Facts, Notice } from "#components/Show";
import { Words } from "#components/Words";
import { addressIn } from "#domain/Site";

import { addresses, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetSharedInvoices extends UiHttpApi.QueryService<GetSharedInvoices>()("customer/GetSharedInvoices", {
  ...queries,
  group: "sharedInvoices",
  endpoint: "view",
}) {}

export const SharedInvoices = Html.component({
  name: "SharedInvoices",
  props: Schema.Struct({ route: CustomerRoute.subset(["SharedInvoices"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    file: {
      query: GetSharedInvoices,
      args: ({ props }) => ({ params: { token: Redacted.make(props.route.params.token) } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { token } = h.props.route.params;
      return LoadedPage(h, words, h.queries.file, (file) =>
        Page(h, {
          props: { title: texts.titles.SharedInvoices, isPrivate: true },
          view: (page) =>
            h.section.class("stack").children(
              page.title(h.h1),
              file._tag === "Over"
                ? Notice(h, "info", texts.billing.share.over)
                : h.div.class("stack").children(
                    Facts(h, [
                      [messages.document.invoicedOn, format.span(file)],
                      [texts.titles.SharedInvoices, format.number(file.documents)],
                      [texts.billing.share.awaited, file.awaited > 0 ? format.number(file.awaited) : null],
                      [messages.document.fileFormat, messages.document.invoiceFiles[file.format]],
                      [messages.document.validUntil, Day(h, words, file.goodUntil)],
                    ]),
                    file.documents > 0 &&
                      h.div.children(
                        LinkButton(h, {
                          label: texts.content.help.download,
                          icon: "download",
                          look: "main",
                          href: addressIn(
                            visit.site,
                            addresses.sharedInvoices.file({ params: { token: Redacted.make(token) } }),
                          ),
                        }).attrs({ rel: "external", download: "" }),
                      ),
                  ),
            ),
        }),
      );
    },
  })
  .pipe(Component.provide(GetSharedInvoices.layer));
