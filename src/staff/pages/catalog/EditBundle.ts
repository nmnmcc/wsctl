/** Changes a bundle. What was ordered with it before is renewed as was agreed. */
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Words } from "#components/Words";
import { BundleInput } from "#domain/Bundles";
import { BundleId } from "#domain/Ids";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { BundleInputs, filled, GetBundle, GetBundleChoosable } from "./BundleForm.ts";
import { ListProductGroups, ListProducts } from "./Parts.ts";

class ChangeBundle extends UiHttpApi.CommandService<ChangeBundle>()("staff/ChangeBundle", {
  ...commands,
  group: "staffBundles",
  endpoint: "edit",
}) {}

const EditForm = Form.about("EditBundleForm", BundleId, {
  input: BundleInput,
  command: ChangeBundle,
  args: (payload, id) => ({ params: { id }, payload }),
});

const { Bundle: page } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Saved: {} });

export const EditBundle = Html.component({
  name: "EditBundle",
  props: Schema.Struct({ route: StaffRoute.subset(["EditBundle"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    bundle: { query: GetBundle, args: ({ props: { route } }) => ({ params: route.params }) },
    groups: { query: ListProductGroups, args: () => ({}) },
    products: { query: ListProducts, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(page.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { bundle: wanted, groups: shelves, products: all } = h.queries;
      const known = AsyncResult.all({ bundle: wanted, groups: shelves, products: all });
      return LoadedPage(h, words, known, ({ bundle, groups, products }) =>
        Page(h, {
          props: { title: texts.titles.EditBundle },
          view: (heading) =>
            h.section.class("stack stack-l").children(
              Head(h, { title: heading.title(h.h1), about: words.translate(bundle.name) }),
              EditForm(h, {
                props: { subject: bundle.id, initial: filled(bundle) },
                onEmit: { Sent: () => Message.Saved() },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.sections(
                    BundleInputs(
                      h,
                      { words, texts, currencies: visit.site.currencies, groups, products },
                      fields,
                      form.whole,
                    ),
                    fields.save(),
                  );
                },
              }),
            ),
        }),
      );
    },
  })
  .pipe(
    Component.provide([
      GetBundle.layer,
      GetBundleChoosable.layer,
      ListProductGroups.layer,
      ListProducts.layer,
      ChangeBundle.layer,
    ]),
  );
