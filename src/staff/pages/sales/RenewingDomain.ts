/** The renewal of a domain that staff order for its customer: for how long, at which price, and how it is paid. */
import { Array, Option, pipe, Predicate, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Day, Facts } from "#components/Show";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import { DomainId } from "#domain/Ids";
import { DomainRenewal, type RenewalChoices, Sold } from "#domain/Selling";
import { refusalText } from "#localization/Refusals";

import { commands, queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { Texts } from "../../Texts.ts";
import { InvoicingField } from "./InvoicingField.ts";

class GetRenewal extends UiHttpApi.QueryService<GetRenewal>()("staff/GetDomainRenewal", {
  ...queries,
  group: "staffDomains",
  endpoint: "renewal",
}) {}
class ForeseeRenewal extends UiHttpApi.QueryService<ForeseeRenewal>()("staff/ForeseeRenewal", {
  ...queries,
  group: "staffDomains",
  endpoint: "foreseeRenewal",
}) {}
class RenewDomain extends UiHttpApi.CommandService<RenewDomain>()("staff/RenewDomain", {
  ...commands,
  group: "staffDomains",
  endpoint: "renew",
}) {}

const RenewalForm = Form.about("DomainRenewalForm", DomainId, {
  input: DomainRenewal,
  command: RenewDomain,
  needs: "services.change",
  args: (payload, id) => ({ params: { id }, payload }),
});

/** Which invoice goes for it, and who gets a mail. */
const RenewalEffects = Html.component({
  name: "RenewalEffects",
  props: Schema.Struct({ id: DomainId, renewal: DomainRenewal }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ForeseeRenewal,
      args: ({ props: { id, renewal } }) => ({ params: { id }, payload: renewal }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => h.div.attr("role", "status").children(Consequences(h, h.reads.words, h.reads.texts, h.queries.found)),
  })
  .pipe(Component.provide(ForeseeRenewal.layer));

const Message = UiSchema.TaggedEnum({ Ordered: { refusal: Sold.fields.refusal } });
const Events = UiSchema.TaggedEnum({ Finished: {} });

export const RenewingDomain = Html.component({
  name: "RenewingDomain",
  props: Schema.Struct({
    id: DomainId,
    /** The page without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
  queries: { choices: { query: GetRenewal, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: {
      Ordered: ($, { refusal }) => {
        const { texts, words } = $.reads;
        const next = $.emit(Events.Finished());
        return refusal === null
          ? next
          : next.send(ToastProvider, told(texts.sales.sell.unpaid(refusalText(refusal, words.messages))));
      },
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { back, id } = h.props;
      const { late } = messages.registry;

      const ordering = (
        offers: Array.NonEmptyReadonlyArray<RenewalChoices["offers"][number]>,
        { fee, payMethods }: RenewalChoices,
      ) =>
        RenewalForm(h, {
          props: {
            subject: id,
            initial: { years: offers[0].years, invoicing: { _tag: "Sent" } },
          },
          onEmit: { Sent: ({ result }) => Message.Ordered({ refusal: result.refusal }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { value: written } = form.whole;
            const offerFor = (term: string) =>
              pipe(
                Array.findFirst(offers, ({ years }) => `${years}` === term),
                Option.getOrElse(() => offers[0]),
              );
            const years = fields.cell("years");
            const chosen = offerFor(`${written.years}`);
            const term = {
              path: years.path,
              value: `${chosen.years}`,
              set: (picked: string) => years.set(offerFor(picked).years),
            };
            const wanted = Schema.decodeOption(DomainRenewal)(written);
            return fields.form(
              fields.radios<string>(term, {
                label: texts.sales.sell.years,
                ends: messages.document.total,
                options: Array.map(offers, (offer) => ({
                  value: `${offer.years}`,
                  label: texts.sales.order.years(format.count(offer.years)),
                  end: format.money(offer.price),
                })),
              }),
              Predicate.isNotNull(fee) && Facts(h, [[late.fee, format.money(fee)]]),
              InvoicingField(fields, words, texts, fields.cell("invoicing"), {
                methods: payMethods,
                ways: ["Sent", "Silent"],
              }),
              Option.isSome(wanted) && RenewalEffects(h, { props: { id, renewal: wanted.value } }),
              fields.finish(late.renewFor(format.money(chosen.price)), back),
            );
          },
        });

      return Loaded(h, words, h.queries.choices, (choices) =>
        Array.isReadonlyArrayNonEmpty(choices.offers)
          ? ordering(choices.offers, choices)
          : choices.from === null
            ? h.p.children(messages.rule.name_not_renewable)
            : Facts(h, [[messages.common.spans.from, Day(h, words, choices.from)]]),
      );
    },
  })
  .pipe(Component.provide([GetRenewal.layer, RenewDomain.layer]));
