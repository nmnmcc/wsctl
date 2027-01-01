/** The key of a service that is software, where its program runs, and how it gets to another place. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LicenseFacts } from "#components/License";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";

import { commands, queries } from "../../Client.ts";

const group = "services";

class GetLicense extends UiHttpApi.QueryService<GetLicense>()("customer/GetLicense", {
  ...queries,
  group,
  endpoint: "license",
}) {}
class ReleaseLicense extends UiHttpApi.CommandService<ReleaseLicense>()("customer/ReleaseLicense", {
  ...commands,
  group,
  endpoint: "releaseLicense",
}) {}

const ReleaseButton = Action.make("ReleaseLicenseButton", ServiceId, {
  command: ReleaseLicense,
  args: (id) => ({ params: { id } }),
});

export const License = Html.component({
  name: "License",
  props: Schema.Struct({ id: ServiceId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
  queries: { license: { query: GetLicense, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { words } = h.reads;
      const { license: own } = words.messages;
      return Loaded(h, words, h.queries.license, (license) =>
        license === null
          ? h.span.attr("hidden", "")
          : Part(
              h,
              { title: own.title },
              LicenseFacts(h, words, license),
              license.place !== null &&
                license.movesLeft !== 0 &&
                ReleaseButton(h, {
                  props: {
                    subject: h.props.id,
                    label: own.release,
                    success: own.released,
                    doubt: { question: own.releaseQuestion, consequence: own.releaseConsequence, isHarmless: true },
                  },
                }),
            ),
      );
    },
  })
  .pipe(Component.provide([GetLicense.layer, ReleaseLicense.layer]));
