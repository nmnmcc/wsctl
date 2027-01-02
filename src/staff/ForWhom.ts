/**
 * What is made for a customer has its page at that customer. Whoever begins
 * elsewhere is asked in front of a list for whom it is, and gets there.
 */
import { Schema } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Front } from "#components/Front";
import { CustomerId, InvoiceId } from "#domain/Ids";

import { customerQueries, WhichCustomer } from "./CustomerField.ts";
import { ForNew, StaffRoute } from "./routes.ts";
import { Texts } from "./Texts.ts";

const isForNew = Schema.is(ForNew);

const Message = UiSchema.TaggedEnum({ Chosen: { id: CustomerId, invoice: Schema.NullOr(InvoiceId) } });

const { CustomerBilling, NewBillable, NewDomain, NewService, NewTransaction, NewWork } = Router.navigable(StaffRoute);

export const ForWhom = Html.component({
  name: "ForWhom",
  props: Schema.Struct({
    /** What is made. */
    of: Schema.Literals(["CustomerBilling", "NewBillable", "NewDomain", "NewService", "NewTransaction", "NewWork"]),
    isOpen: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Message,
  reads: { texts: Texts },
})
  .make({
    init: () => null,
    update: {
      Chosen: ($, { id, invoice }) => {
        const params = { params: { id } };
        const ways = {
          CustomerBilling: () => CustomerBilling.push({ ...params, search: { form: "credit" } }),
          NewBillable: () => NewBillable.push(params),
          NewDomain: () => NewDomain.push(params),
          NewService: () => NewService.push(params),
          NewWork: () => NewWork.push(params),
          NewTransaction: () => NewTransaction.push({ ...params, search: invoice === null ? {} : { invoice } }),
        };
        return $.run(ways[$.props.of]().pipe(Command.asNoop));
      },
    },
    view: (h) => {
      const { isOpen, of } = h.props;
      const { customers, titles } = h.reads.texts;
      const title = of === "CustomerBilling" ? customers.credit.change : titles[of];
      return Front(h, {
        props: { title: isOpen ? title : null, name: "edit" },
        slots: {
          form: isOpen
            ? WhichCustomer(h, {
                props: isForNew(of) ? { adds: { next: of } } : {},
                onEmit: { Picked: ({ id, invoice }) => Message.Chosen({ id, invoice }) },
              })
            : null,
        },
      });
    },
  })
  .pipe(Component.provide(customerQueries));
