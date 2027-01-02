/** The license of a service that is software: its key, where its program runs, and all that programs have asked with it. */
import { Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { LicenseFacts, PlaceText } from "#components/License";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Part } from "#components/Record";
import { Recent, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { NewLicenseKey } from "#domain/Licenses";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "staffServices";

class GetLicense extends UiHttpApi.QueryService<GetLicense>()("staff/GetLicense", {
  ...queries,
  group,
  endpoint: "license",
}) {}
class ReleaseLicense extends UiHttpApi.CommandService<ReleaseLicense>()("staff/ReleaseLicense", {
  ...commands,
  group,
  endpoint: "releaseLicense",
}) {}
class ReplaceKey extends UiHttpApi.CommandService<ReplaceKey>()("staff/ReplaceLicenseKey", {
  ...commands,
  group,
  endpoint: "replaceLicenseKey",
}) {}

const ReleaseButton = Action.make("ReleaseLicenseButton", ServiceId, {
  command: ReleaseLicense,
  args: (id) => ({ params: { id } }),
});

const KeyForm = Form.about("LicenseKeyForm", ServiceId, {
  input: NewLicenseKey,
  command: ReplaceKey,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Message = UiSchema.TaggedEnum({ Finished: {} });

const { Service: address } = Router.navigable(StaffRoute);

const moods = { active: "good", suspended: "warn", ended: "quiet", elsewhere: "bad", unknown: "quiet" } as const;

export const ServiceLicense = Html.component({
  name: "ServiceLicense",
  props: Schema.Struct({ id: ServiceId, isReplacing: Schema.Boolean }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { license: { query: GetLicense, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.run(address.push({ params: { id: $.props.id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, license: shared } = words.messages;
      const own = texts.sales.service.license;
      const { id, isReplacing } = h.props;
      const params = { id };
      return Loaded(h, words, h.queries.license, (license) => {
        if (license === null) return h.span.attr("hidden", "");
        const { place, uses } = license;
        return Part(
          h,
          { title: shared.title },
          LicenseFacts(h, words, license),
          visit.may("services.change") &&
            h.div.class("row").children(
              place !== null &&
                ReleaseButton(h, {
                  props: {
                    subject: id,
                    label: shared.release,
                    success: shared.released,
                    doubt: {
                      question: shared.releaseQuestion,
                      consequence: shared.releaseConsequence,
                      isHarmless: true,
                    },
                  },
                }),
              Opening(h, {
                key: "license",
                props: { label: own.replace, href: StaffRoute.Service.href({ params, search: { form: "license" } }) },
              }),
            ),
          Table(h, words, {
            rows: uses,
            key: (use) => use.id,
            empty: { text: own.none, add: null },
            columns: [
              { name: shared.place, cell: (use) => PlaceText(h, use) },
              { name: own.answer, cell: ({ answer }) => Status(h, moods[answer], own.state[answer]) },
              { name: own.version, cell: ({ version }) => version },
              { name: own.count, cell: ({ count }) => words.format.number(count), isNumber: true },
              { name: shared.checkedAt, cell: ({ lastAt }) => Recent(h, words, lastAt) },
            ],
          }),
          Front(h, {
            key: "license",
            props: { name: "form", title: isReplacing ? own.replace : null },
            slots: {
              form: isReplacing
                ? KeyForm(h, {
                    props: { subject: id, initial: { key: null }, success: own.replaced },
                    onEmit: { Sent: () => Message.Finished() },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        // Whoever types a key in knows it.
                        visit.may("services.passwords") &&
                          fields.optionalText(fields.cell("key"), { label: own.newKey, hint: own.newKeyHint }),
                        h.p(own.consequence),
                        fields.finish(common.save, StaffRoute.Service.href({ params })),
                      );
                    },
                  })
                : null,
            },
          }),
        );
      });
    },
  })
  .pipe(Component.provide([GetLicense.layer, ReleaseLicense.layer, ReplaceKey.layer]));
