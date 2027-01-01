/** Where somebody outside carries out the order of a domain for the operator, and records what has come of it. */
import { Array, Redacted, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import * as Revealed from "#components/Revealed";
import { Facts, Notice } from "#components/Show";
import { Words } from "#components/Words";
import { DomainOrderOutcome } from "#domain/DomainOrders";
import { orderFacts, orderTitle } from "#localization/DomainOrders";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "domainOrders";

class GetDomainOrder extends UiHttpApi.QueryService<GetDomainOrder>()("customer/GetDomainOrder", {
  ...queries,
  group,
  endpoint: "view",
}) {}
class ReadOrderCode extends UiHttpApi.CommandService<ReadOrderCode>()("customer/ReadOrderCode", {
  ...commands,
  group,
  endpoint: "code",
  invalidates: () => [],
}) {}
class SettleDomainOrder extends UiHttpApi.CommandService<SettleDomainOrder>()("customer/SettleDomainOrder", {
  ...commands,
  group,
  endpoint: "settle",
  // The link does not work again, and what was recorded is still to be read.
  invalidates: () => [],
}) {}

const paramsOf = (token: string) => ({ token: Redacted.make(token) });

const OrderCode = Revealed.make("OrderCode", Schema.String, {
  command: ReadOrderCode,
  args: (token) => ({ params: paramsOf(token) }),
  secretOf: Struct.get("code"),
});

const OutcomeForm = Form.about("OutcomeForm", Schema.String, {
  input: DomainOrderOutcome,
  command: SettleDomainOrder,
  args: (payload, token) => ({ params: paramsOf(token), payload }),
});

const Message = UiSchema.TaggedEnum({ Settled: {} });

export const DomainOrder = Html.component({
  name: "DomainOrder",
  props: Schema.Struct({ route: CustomerRoute.subset(["DomainOrder"]) }),
  model: Schema.Struct({ isSettled: Schema.Boolean }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    order: { query: GetDomainOrder, args: ({ props }) => ({ params: paramsOf(props.route.params.token) }) },
  },
})
  .make({
    init: () => ({ isSettled: false }),
    update: { Settled: () => ({ isSettled: true }) },
    view: (h, { isSettled }) => {
      const { texts, visit, words } = h.reads;
      const own = texts.domains.order;
      const { token } = h.props.route.params;

      return LoadedPage(h, words, h.queries.order, (order) =>
        Page(h, {
          props: { title: order === null ? texts.titles.DomainOrder : orderTitle(words, order), isPrivate: true },
          view: (page) => {
            if (isSettled) {
              return h.section
                .class("stack")
                .children(page.title(h.h1), Notice(h, "good", own.saved).attr("role", "status"));
            }
            if (order === null) {
              return h.section.class("stack").children(page.title(h.h1), Notice(h, "info", own.over));
            }
            return h.section.class("stack stack-l").children(
              page.title(h.h1),
              Facts(h, [
                [own.from, visit.site.companyName],
                ...Array.map(
                  orderFacts(words, order),
                  ([name, value]) => [name, h.span.class("written").children(value)] as const,
                ),
              ]),
              order.hasCode &&
                OrderCode(h, {
                  props: {
                    id: token,
                    object: texts.titles.CodeLink,
                    label: texts.domains.codeLink.show,
                    look: "side",
                    nothing: words.messages.common.notGiven,
                  },
                }),
              h.div.class("card").children(
                OutcomeForm(h, {
                  props: {
                    subject: token,
                    initial: { _tag: "Done", expiresOn: order.expiresThen },
                    success: null,
                  },
                  onEmit: { Sent: () => Message.Settled() },
                  view: (form) => {
                    const fields = Fields.of(h, words, form);
                    const outcome = form.whole.value;
                    return fields.form(
                      fields.radios(
                        {
                          path: "_tag",
                          value: outcome._tag,
                          set: (next) =>
                            next === "Done"
                              ? { _tag: "Done", expiresOn: order.expiresThen }
                              : { _tag: "Declined", reason: "" },
                        },
                        {
                          label: own.outcome,
                          options: [
                            { value: "Done", label: own.done },
                            { value: "Declined", label: own.declined },
                          ],
                        },
                      ),
                      outcome._tag === "Done"
                        ? fields.day(
                            {
                              path: "expiresOn",
                              value: outcome.expiresOn,
                              set: (expiresOn) => ({ _tag: "Done", expiresOn }),
                            },
                            { label: words.messages.vocabulary.domainOrder.expiresThen },
                          )
                        : fields.text(
                            { path: "reason", value: outcome.reason, set: (reason) => ({ _tag: "Declined", reason }) },
                            { label: own.reason },
                          ),
                      fields.save(),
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
  .pipe(Component.provide([GetDomainOrder.layer, ReadOrderCode.layer, SettleDomainOrder.layer]));
