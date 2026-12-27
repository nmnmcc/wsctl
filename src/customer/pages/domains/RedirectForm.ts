/** An address of a website that leads on to another one, new or as it is, in front of the page with all of them. */
import { Array, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { SiteRedirect, SiteRedirects } from "#domain/SiteRedirects";
import { HostName } from "#domain/Text";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { hrefOf, visit } from "./Address.ts";
import { SiteRedirectsTag } from "./Queries.ts";

class ChangeRedirects extends UiHttpApi.CommandService<ChangeRedirects>()("customer/ChangeRedirects", {
  ...commands,
  group: "services",
  endpoint: "changeRedirects",
  invalidates: () => [SiteRedirectsTag],
}) {}

/** The service of the website, and the redirect in whose place the new one comes. */
const Subject = Schema.Struct({ service: ServiceId, replaced: Schema.NullOr(SiteRedirect) });

const Status = Schema.Literals(["permanent", "temporary"]);

const OwnForm = Form.about("RedirectForm", Subject, {
  input: Schema.Struct({
    ...SiteRedirect.mapFields(({ withRest, path, url }) => ({ withRest, path, url })).fields,
    status: Status,
  }),
  command: ChangeRedirects,
  args: ({ status, ...redirect }, { replaced, service }) => ({
    params: { id: service },
    payload: { removed: replaced, added: { ...redirect, isPermanent: status === "permanent" } },
  }),
});
const RemoveButton = Action.make("RemoveRedirect", Schema.Struct({ service: ServiceId, redirect: SiteRedirect }), {
  command: ChangeRedirects,
  args: ({ redirect, service }) => ({ params: { id: service }, payload: { removed: redirect, added: null } }),
});

const Message = UiSchema.TaggedEnum({ Changed: {} });

export const RedirectForm = Html.component({
  name: "RedirectFront",
  props: Schema.Struct({
    ...Subject.fields,
    name: HostName,
    canBeAlone: SiteRedirects.fields.canBeAlone,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: { Changed: ($) => $.run(visit($.props.name, "forwarding").pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { common } = words.messages;
      const { forwarding: own } = texts.domains;
      const { canBeAlone, name, replaced, service } = h.props;
      const host = words.format.host(name);
      return h.div.class("stack").children(
        OwnForm(h, {
          key: replaced?.path ?? "new",
          props: {
            subject: { service, replaced },
            initial: {
              path: replaced?.path ?? "/",
              url: replaced?.url.href ?? "https://",
              status: replaced?.isPermanent === true ? "permanent" : "temporary",
              withRest: replaced?.withRest ?? true,
            },
            success: own.saved,
          },
          onEmit: { Sent: () => Message.Changed() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const withRest = fields.cell("withRest");
            return fields.form(
              fields.text(fields.cell("path"), { label: `${own.path} (${host})`, hint: own.pathHint }),
              fields.text(fields.cell("url"), { label: own.target, type: "url" }),
              h.div.class("columns columns-s").children(
                fields.select(fields.cell("status"), {
                  label: own.code,
                  options: Array.map(Status.literals, (value) => ({ value, label: own.ways[value] })),
                }),
                canBeAlone &&
                  fields.select(
                    {
                      path: withRest.path,
                      value: withRest.value ? "withRest" : "alone",
                      set: (chosen) => withRest.set(chosen === "withRest"),
                    },
                    {
                      label: own.reach,
                      options: [
                        { value: "withRest", label: own.withRest },
                        { value: "alone", label: own.alone },
                      ],
                    },
                  ),
              ),
              fields.finish(replaced === null ? common.add : common.save, hrefOf(name, "forwarding")),
            );
          },
        }),
        replaced !== null &&
          RemoveButton(h, {
            props: {
              subject: { service, redirect: replaced },
              label: common.remove,
              look: "bad",
              doubt: { question: own.removal(`${host}${replaced.path}`), consequence: own.lostWeb },
              success: own.saved,
            },
            onEmit: { Done: () => Message.Changed() },
          }),
      );
    },
  })
  .pipe(Component.provide(ChangeRedirects.layer));
