/** Where somebody reads the transfer code of a domain, which staff have sent them as a link. */
import { Redacted, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures } from "#components/Record";
import * as Revealed from "#components/Revealed";
import { Day, Notice } from "#components/Show";
import { Words } from "#components/Words";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetCodeOffer extends UiHttpApi.QueryService<GetCodeOffer>()("customer/GetCodeOffer", {
  ...queries,
  group: "codeLinks",
  endpoint: "view",
}) {}
class ReadLinkedCode extends UiHttpApi.CommandService<ReadLinkedCode>()("customer/ReadLinkedCode", {
  ...commands,
  group: "codeLinks",
  endpoint: "read",
  invalidates: () => [],
}) {}

const LinkedCode = Revealed.make("LinkedCode", Schema.String, {
  command: ReadLinkedCode,
  args: (token) => ({ params: { token: Redacted.make(token) } }),
  secretOf: Struct.get("code"),
});

export const CodeLink = Html.component({
  name: "CodeLink",
  props: Schema.Struct({ route: CustomerRoute.subset(["CodeLink"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    offer: {
      query: GetCodeOffer,
      args: ({ props }) => ({ params: { token: Redacted.make(props.route.params.token) } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { codeLink: own } = texts.domains;
      const { token } = h.props.route.params;
      const provider = [own.provider, visit.site.companyName] as const;

      return LoadedPage(h, words, h.queries.offer, (offer) =>
        Page(h, {
          props: { title: texts.titles.CodeLink, isPrivate: true },
          view: (page) =>
            h.section.class("stack stack-l").children(
              page.title(h.h1),
              ...(offer._tag === "Over"
                ? [Notice(h, "info", texts.billing.share.over), Figures(h, [provider])]
                : [
                    Figures(h, [
                      [texts.titles.Domain, words.format.host(offer.domain)],
                      provider,
                      [words.messages.document.validUntil, Day(h, words, offer.until)],
                    ]),
                    h.div.class("card").children(
                      LinkedCode(h, {
                        props: {
                          id: token,
                          object: texts.titles.CodeLink,
                          label: own.show,
                          look: "main",
                          nothing: own.mailed,
                        },
                      }),
                    ),
                  ]),
            ),
        }),
      );
    },
  })
  .pipe(Component.provide([GetCodeOffer.layer, ReadLinkedCode.layer]));
