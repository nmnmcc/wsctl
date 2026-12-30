/** Where a service sends back a customer who has shown a second step on its pages, or has set one up. */
import { Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Leave, within } from "#components/Leave";
import { Page } from "#components/Page";
import { BackFromService } from "#entrance/Visits";

import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const Message = UiSchema.TaggedEnum({ Left: { to: Schema.String } });

export const SecondStepAt = Html.component({
  name: "SecondStepAt",
  props: Schema.Struct({ route: CustomerRoute.subset(["SecondStepAt"]) }),
  model: Schema.Null,
  message: Message,
  reads: { texts: Texts, visit: Visit },
}).make({
  init: () => null,
  update: {
    Left: ($, { to }) => $.run(Leave.make({ to: within(to, CustomerRoute.Home.href()) }).pipe(Command.asNoop)),
  },
  view: (h) => {
    const { texts, visit } = h.reads;
    const { params, search } = h.props.route;
    const { person, site } = visit;
    return Page(h, {
      props: { title: texts.titles.SecondStepAt },
      view: (page) =>
        h.section.class("stack").children(
          page.title(h.h1),
          h.p.class("whose").children(site.companyName),
          BackFromService(h, {
            props: {
              realm: "customer",
              service: params.service,
              isConfirming: search.do === "confirm",
              state: search.state,
              again: person === null ? CustomerRoute.SignIn.href() : CustomerRoute.Security.href(),
              email: person?.email ?? "",
              company: site.companyName,
            },
            onEmit: { Left: ({ to }) => Message.Left({ to }) },
          }),
        ),
    });
  },
});
