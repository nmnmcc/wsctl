/** Puts a bundle together, anew or as a copy of another one. */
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
import { blank, BundleInputs, filled, GetBundle, GetBundleChoosable } from "./BundleForm.ts";
import { ListProductGroups, ListProducts } from "./Parts.ts";

class AddBundle extends UiHttpApi.CommandService<AddBundle>()("staff/AddBundle", {
  ...commands,
  group: "staffBundles",
  endpoint: "add",
}) {}

const AddForm = Form.make("AddBundleForm", {
  input: BundleInput,
  command: AddBundle,
  args: (payload) => ({ payload }),
});

const { Bundle: page } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Added: { id: BundleId } });

export const NewBundle = Html.component({
  name: "NewBundle",
  props: Schema.Struct({ route: StaffRoute.subset(["NewBundle"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    from: {
      query: GetBundle,
      args: ({ props: { route } }) =>
        route.search.from === undefined ? undefined : { params: { id: route.search.from } },
    },
    groups: { query: ListProductGroups, args: () => ({}) },
    products: { query: ListProducts, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: { Added: ($, { id }) => $.run(page.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { from, groups, products } = h.queries;
      const known = AsyncResult.all({
        // Without one to copy there is nothing to wait for.
        from: h.props.route.search.from === undefined ? AsyncResult.success(undefined) : from,
        shelves: AsyncResult.all({ groups, products }),
      });
      return LoadedPage(h, words, known, ({ from: original, shelves }) =>
        Page(h, {
          props: { title: texts.titles.NewBundle },
          view: (heading) =>
            h.section.class("stack stack-l").children(
              Head(h, { title: heading.title(h.h1) }),
              AddForm(h, {
                props: {
                  subject: null,
                  // Two bundles cannot have the same address.
                  initial: original === undefined ? blank : { ...filled(original), slug: `${original.slug}-2` },
                  success: null,
                },
                onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.sections(
                    BundleInputs(
                      h,
                      { words, texts, currencies: visit.site.currencies, ...shelves },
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
      AddBundle.layer,
    ]),
  );
