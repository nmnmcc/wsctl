/** Where somebody lets the operator take money from their bank account, before they go on to what they were doing. */
import { Redacted, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { AddressFields, blankAddress } from "#components/Address";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Leave } from "#components/Leave";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { PartyLines } from "#components/PartyLines";
import { Detail, Figures, Part } from "#components/Record";
import { Facts, Notice } from "#components/Show";
import { Words } from "#components/Words";
import { MandateInput, needsAddress } from "#domain/Debits";
import { Language } from "#domain/Language";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetMandateRequest extends UiHttpApi.QueryService<GetMandateRequest>()("customer/GetMandateRequest", {
  ...queries,
  group: "mandates",
  endpoint: "view",
}) {}
class GiveMandate extends UiHttpApi.CommandService<GiveMandate>()("customer/GiveMandate", {
  ...commands,
  group: "mandates",
  endpoint: "give",
  invalidates: () => [],
}) {}

const MandateForm = Form.about("MandateForm", Schema.Struct({ token: Schema.String, language: Language }), {
  input: MandateInput,
  command: GiveMandate,
  args: (mandate, { language, token }) => ({ params: { token: Redacted.make(token) }, payload: { mandate, language } }),
});

const Message = UiSchema.TaggedEnum({ Given: { url: Schema.URLFromString } });

export const Mandate = Html.component({
  name: "Mandate",
  props: Schema.Struct({ route: CustomerRoute.subset(["Mandate"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    asked: {
      query: GetMandateRequest,
      args: ({ props }) => ({ params: { token: Redacted.make(props.route.params.token) } }),
    },
  },
})
  .make({
    init: () => null,
    update: { Given: ($, { url }) => $.run(Leave.make({ to: url.href }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, language } = words;
      const { document } = words.messages;
      const { mandate: own, share } = texts.billing;
      const { token } = h.props.route.params;

      return LoadedPage(h, words, h.queries.asked, (asked) =>
        Page(h, {
          props: { title: texts.titles.Mandate, isPrivate: true },
          view: (page) => {
            const title = page.title(h.h1);
            if (asked._tag === "Over") {
              return h.section.class("stack stack-l").children(title, Notice(h, "info", own.over));
            }
            const { cancelUrl, creditor, creditorId, customer, first, noticeDays } = asked;
            return Detail(
              h,
              {
                title,
                aside: [
                  Part(
                    h,
                    { title: own.creditor },
                    PartyLines(h, words, creditor),
                    Facts(h, [[document.mandate.creditorId, creditorId]]),
                  ),
                ],
                figures: Figures(h, [
                  [share.customer, customer],
                  [
                    own.first,
                    first === null ? null : own.on(first.number, format.money(first.amount), format.day(first.day)),
                  ],
                ]),
              },
              h.div.class("card").children(
                MandateForm(h, {
                  props: {
                    subject: { token, language },
                    initial: { holder: customer, number: "", address: null },
                    success: null,
                  },
                  onEmit: { Sent: ({ result }) => Message.Given({ url: result.url }) },
                  view: (form) => {
                    const fields = Fields.of(h, words, form);
                    const number = fields.cell("number");
                    const address = fields.cell("address");
                    const isWanted = asked.needsAddress || needsAddress(number.value);
                    return fields.form(
                      fields.text(fields.cell("holder"), { label: own.holder, autocomplete: "name" }),
                      fields.text(number, { label: "IBAN" }),
                      isWanted &&
                        AddressFields(
                          h,
                          words,
                          fields,
                          { ...address, value: address.value ?? blankAddress(visit.reading.country) },
                          { isWanted: true },
                        ),
                      h.div
                        .class("stack small")
                        .children(
                          h.p(document.mandate.agreement(creditor.name)),
                          h.p(document.mandate.notice(format.count(noticeDays))),
                        ),
                      fields.finish(own.give, cancelUrl.href),
                    );
                  },
                }),
              ),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([GetMandateRequest.layer, GiveMandate.layer]));
