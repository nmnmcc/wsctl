/** How a domain goes away for good: to another registrar of the United Kingdom, or altogether. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Amount from "#domain/Amount";
import { DomainId } from "#domain/Ids";
import { Money } from "#domain/Money";
import { HostName } from "#domain/Text";
import { RegistryTag } from "#domain/Zone";

import * as Action from "../Action.ts";
import * as Fields from "../Fields.ts";
import * as Form from "../Form.ts";
import { Part } from "../Record.ts";
import { told } from "../RegistrarClient.ts";
import { Facts } from "../Show.ts";
import { Words } from "../Words.ts";

class Release extends UiHttpApi.CommandService<Release>()("registrar/Release", { ...told, endpoint: "release" }) {}
class Remove extends UiHttpApi.CommandService<Remove>()("registrar/Remove", { ...told, endpoint: "remove" }) {}

const ReleaseForm = Form.about("ReleaseForm", DomainId, {
  input: Schema.Struct({ tag: RegistryTag }),
  command: Release,
  needs: "services.commands",
  args: (payload, id) => ({ params: { id }, payload }),
});
const RemoveButton = Action.make("RemoveDomainButton", DomainId, {
  command: Remove,
  needs: "services.commands",
  args: (id) => ({ params: { id } }),
});

/** Gives it to whoever has the tag at the registry. */
export const Releasing = Html.component({
  name: "ReleasingDomain",
  props: Schema.Struct({ id: DomainId, name: HostName }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { words } = h.reads;
      const { id, name } = h.props;
      const { release } = words.messages.registry;
      return Part(
        h,
        { title: release.title },
        ReleaseForm(h, {
          props: { subject: id, initial: { tag: "" } },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              h.p(release.hint),
              fields.text(fields.cell("tag"), { label: release.tag, hint: release.tagHint }),
              fields.submit(release.send(words.format.host(name))),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide(Release.layer));

/** Deletes it, and says before what is lost with it. */
export const Removing = Html.component({
  name: "RemovingDomain",
  props: Schema.Struct({ id: DomainId, name: HostName, currency: Money.fields.currency }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { format, messages } = h.reads.words;
      const { currency, id, name } = h.props;
      const { removal } = messages.registry;
      return Part(
        h,
        { title: removal.title },
        Facts(h, [
          [removal.affected, removal.stops],
          [removal.refund, format.money({ amount: Amount.zero, currency })],
        ]),
        h.p.class("faint small").children(removal.final),
        RemoveButton(h, {
          props: {
            subject: id,
            label: removal.remove,
            look: "bad",
            doubt: { question: removal.question(format.host(name)), consequence: removal.consequence },
          },
        }),
      );
    },
  })
  .pipe(Component.provide(Remove.layer));
