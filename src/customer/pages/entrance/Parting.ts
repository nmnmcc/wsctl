/** Where somebody signs out because another program of the operator asks for it, and goes back to that. */
import { Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Failure } from "#components/Failure";
import { Leave } from "#components/Leave";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { End, SignOut } from "#components/SignOut";
import { failed, Outcome, pending, Submission } from "#components/Submission";
import { Words } from "#components/Words";

import { queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetParting extends UiHttpApi.QueryService<GetParting>()("customer/GetParting", {
  ...queries,
  group: "partings",
  endpoint: "view",
}) {}

const away = (to: string) => Leave.make({ to }).pipe(Command.asNoop);

const Message = UiSchema.TaggedEnum({ Ended: {}, Failed: { failure: Failure } });

/** Goes on without a question: nobody is signed in any more, or the program has shown that it means whoever is. */
const Going = Html.component({
  name: "GoingOut",
  props: Schema.Struct({ isIn: Schema.Boolean, onward: Schema.String }),
  model: Submission,
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: ($) =>
      $.set(pending).run(
        $.props.isIn
          ? End.make({ realm: "customer" }).pipe(
              Command.match({
                onSuccess: () => Message.Ended(),
                onFailure: (failure) => Message.Failed({ failure }),
              }),
            )
          : away($.props.onward),
      ),
    update: {
      Ended: ($) => $.run(away($.props.onward)),
      Failed: (_, { failure }) => failed(failure),
    },
    view: (h, progress) =>
      h.div
        .class("stack")
        .children(
          progress._tag === "Pending" && h.p(h.reads.texts.entrance.parting.going),
          Outcome(h, h.reads.words, progress),
        ),
  })
  .pipe(Component.provide([End.layer]));

const Asked = UiSchema.TaggedEnum({ Left: { onward: Schema.String } });

export const Parting = Html.component({
  name: "Parting",
  props: Schema.Struct({ route: CustomerRoute.subset(["Parting"]) }),
  model: Schema.Null,
  message: Asked,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { parting: { query: GetParting, args: ({ props: { route } }) => ({ query: route.search }) } },
})
  .make({
    init: () => null,
    update: { Left: ($, { onward }) => $.run(away(onward)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const own = texts.entrance.parting;
      const { person, session } = visit;
      const isIn = person !== null || session !== null;
      return Page(h, {
        props: { title: texts.titles.Parting, isPrivate: true },
        view: (page) =>
          h.section.class("stack").children(
            Loaded(h, words, h.queries.parting, ({ application, url, userId }) => {
              const onward = url ?? CustomerRoute.SignIn.href();
              if (!isIn || (person !== null && person.id === userId)) {
                return h.div.class("stack").children(page.title(h.h1), Going(h, { props: { isIn, onward } }));
              }
              return h.div.class("stack").children(
                h.hgroup.children(
                  page.title(h.h1),
                  application !== null && h.p(own.asks(application.name, application.address.host)),
                ),
                SignOut(h, {
                  props: { subject: "customer", label: words.messages.common.signOut, look: "main" },
                  onEmit: { Done: () => Asked.Left({ onward }) },
                }),
                h.a.attr("href", CustomerRoute.Home.href()).children(own.stay),
              );
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([GetParting.layer]));
