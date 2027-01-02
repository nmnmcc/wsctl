/** A mail that staff write to one customer, or the same one to some. What becomes of it takes the place of the form. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Button, LinkButton } from "#components/Button";
import { Countdown } from "#components/Countdown";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { BareNotice } from "#components/Show";
import { Words } from "#components/Words";
import { CustomerId, InvoiceId, MailId } from "#domain/Ids";
import { Mailed } from "#domain/Mailings";
import type { Chosen } from "#domain/Message";

import { commands } from "../../Client.ts";
import { customerQueries, WhichCustomer } from "../../CustomerField.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { draftLayers } from "../setup/Drafts.ts";
import { ListBeginnings, ListOwnTemplates } from "../setup/TemplateParts.ts";
import { GetBelongings } from "./Belongings.ts";
import { latestLayer } from "./LatestMails.ts";
import { KeepTemplate, SendMailing, Went } from "./MailingParts.ts";
import { countLayer } from "./Reached.ts";
import { ListSenders } from "./Senders.ts";
import { type Several, WriteToMany } from "./WriteToMany.ts";
import { WriteToOne } from "./WriteToOne.ts";

class TakeBack extends UiHttpApi.CommandService<TakeBack>()("staff/TakeBack", {
  ...commands,
  group: "mailings",
  endpoint: "takeBack",
}) {}

const UndoButton = Action.make("UndoButton", MailId, { command: TakeBack, args: (id) => ({ params: { id } }) });

type Search = Extract<StaffRoute, { readonly _tag: "NewMail" }>["search"];

/** Those whom the address names together. One who was chosen from a list alone gets a mail of their own. */
const severalIn = ({ customers, orders }: Search): typeof Several.Type | undefined => {
  if (customers !== undefined && Array.isReadonlyArrayNonEmpty(customers) && customers.length > 1) {
    return { _tag: "Customers", ids: customers };
  }
  if (orders !== undefined && Array.isReadonlyArrayNonEmpty(orders)) return { _tag: "Orders", ids: orders };
  return undefined;
};

/** The one customer whom the address names, or what of theirs the mail is about. */
const oneIn = ({ customer, customers = [], domain, invoice, project, service }: Search): Chosen | undefined => {
  if (service !== undefined) return { _tag: "Service", id: service };
  if (project !== undefined) return { _tag: "Project", id: project };
  if (domain !== undefined) return { _tag: "Domain", id: domain };
  if (invoice !== undefined) return { _tag: "Invoice", id: invoice };
  const id = customer ?? customers[0];
  return id === undefined ? undefined : { _tag: "Customer", id };
};

const { NewMail: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({
  /** With the invoice by whose number the customer was found, which the mail is about then. */
  Chosen: { id: CustomerId, invoice: Schema.NullOr(InvoiceId) },
  Sent: Went,
  TookBack: {},
  Restarted: {},
});

export const NewMail = Html.component({
  name: "NewMail",
  props: Schema.Struct({ route: StaffRoute.subset(["NewMail"]) }),
  model: Schema.Struct({
    /** What became of the last mail, as long as no other is written. */
    mailed: Schema.NullOr(Mailed),
    /** How many have been written here before, so that the next one begins blank. */
    former: Schema.Int,
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ mailed: null, former: 0 }),
    update: {
      Chosen: ($, { id, invoice }) =>
        $.run(address.replace({ search: invoice === null ? { customer: id } : { invoice } }).pipe(Command.asNoop)),
      Sent: ($, { mailed }) => ({ ...$.model, mailed }),
      TookBack: ($) => ({ ...$.model, mailed: null }),
      Restarted: ($) => ({ mailed: null, former: $.model.former + 1 }),
    },
    view: (h, { former, mailed }) => {
      const { texts, visit, words } = h.reads;
      const { mailing: own } = texts.customers;
      const { search } = h.props.route;
      const [several, one] = [severalIn(search), oneIn(search)];
      const onEmit = { Sent: ({ mailed: now }: { readonly mailed: Mailed }) => Message.Sent({ mailed: now }) };
      const key = `${former}`;
      const after = ({ customers }: Mailed) =>
        h.div.class("stack").children(
          h.p(customers === 0 ? own.nobody : own.sent(words.format.count(customers))),
          h.div.class("row").children(
            Button(h, { label: own.another, onPress: Message.Restarted() }),
            visit.sees("Log") &&
              LinkButton(h, {
                label: texts.logs.views.Mail,
                look: "text",
                href: StaffRoute.Log.href({ search: { kind: "Mail" } }),
              }),
          ),
        );
      const outcome = (now: Mailed) => {
        const { waiting } = now;
        if (waiting === null) return after(now);
        return Countdown(h, {
          key: waiting.id,
          props: { until: waiting.sendsAt },
          view: ({ seconds }) =>
            seconds === 0
              ? after(now)
              : h.div.class("row").children(
                  h.p(own.underWay),
                  UndoButton(h, {
                    props: { subject: waiting.id, label: words.messages.common.undo },
                    onEmit: { Done: () => Message.TookBack() },
                  }),
                ),
        });
      };

      return Page(h, {
        props: { title: texts.titles.NewMail },
        view: (page) =>
          h.section.class("stack stack-l").children(
            (one === undefined || mailed !== null) && Head(h, { title: page.title(h.h1) }),
            h.div
              .attr("role", "status")
              .children(mailed !== null && BareNotice(h, "good").class("stack").children(outcome(mailed))),
            // Whoever takes the mail back goes on with what they have written.
            h.div.attr("hidden", mailed === null ? undefined : "").children(
              several !== undefined
                ? WriteToMany(h, { key, props: { audience: several }, onEmit })
                : one !== undefined
                  ? WriteToOne(h, { key, props: { about: one }, slots: { title: page.title(h.h1) }, onEmit })
                  : h.section.class("card").children(
                      WhichCustomer(h, {
                        onEmit: { Picked: ({ id, invoice }) => Message.Chosen({ id, invoice }) },
                      }),
                    ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      countLayer,
      customerQueries,
      SendMailing.layer,
      TakeBack.layer,
      ListOwnTemplates.layer,
      ListBeginnings.layer,
      GetBelongings.layer,
      ListSenders.layer,
      latestLayer,
      KeepTemplate.layer,
      ...draftLayers,
    ]),
  );
