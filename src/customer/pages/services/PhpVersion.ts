/** With which version of PHP a website runs. */
import { Array, Schema } from "effect";
import { Component, Query, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { known } from "#components/Everything";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { PhpChoice } from "#domain/SiteTools";

import { commands, outside } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

const group = "siteTools";
const PhpTag = Query.Tag("sitePhp");

class GetPhp extends UiHttpApi.QueryService<GetPhp>()("customer/GetPhp", {
  ...outside,
  group,
  endpoint: "php",
  staleTime: "5 minutes",
  tags: [...known.tags, PhpTag],
}) {}
class ChoosePhp extends UiHttpApi.CommandService<ChoosePhp>()("customer/ChoosePhp", {
  ...commands,
  group,
  endpoint: "choosePhp",
  invalidates: () => [PhpTag],
}) {}

const PhpForm = Form.about("PhpForm", ServiceId, {
  input: PhpChoice,
  command: ChoosePhp,
  args: (payload, id) => ({ params: { id }, payload }),
});

export const PhpVersion = Html.component({
  name: "PhpVersion",
  props: Schema.Struct({ id: ServiceId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { php: { query: GetPhp, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { php: own } = texts.services.tools;
      const { id } = h.props;
      return Part(
        h,
        // A name, which is the same in every language.
        { title: "PHP" },
        Loaded(h, words, h.queries.php, ({ current, versions }) =>
          PhpForm(h, {
            key: current ?? "none",
            props: { subject: id, initial: { version: current ?? "" }, success: own.saved },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                fields.select(fields.cell("version"), {
                  label: own.version,
                  options: [
                    ...(current === null ? [{ value: "", label: own.unknown }] : []),
                    ...Array.map(versions, ({ id: value, name }) => ({ value, label: name })),
                  ],
                }),
                fields.submit(words.messages.common.save, "side"),
              );
            },
          }),
        ),
      );
    },
  })
  .pipe(Component.provide([GetPhp.layer, ChoosePhp.layer]));
