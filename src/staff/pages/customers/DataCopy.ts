/** What is kept about a customer, in the parts that staff choose: as files for themselves, or as a copy for the customer. */
import { Array, Option, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Check, FieldSet, Radios } from "#components/Control";
import { Download } from "#components/Download";
import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { PatchAddress } from "#components/Searching";
import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import * as CalendarDate from "#domain/CalendarDate";
import { DataPart, DataQuery, DataWay, openParts, partsOf } from "#domain/CustomerData";
import { DataSending, type DataSurvey, usualDays } from "#domain/DataRequests";
import { CustomerId } from "#domain/Ids";
import { addressIn } from "#domain/Site";

import { addresses, commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "customerData";

class GetDataSurvey extends UiHttpApi.QueryService<GetDataSurvey>()("staff/GetDataSurvey", {
  ...queries,
  group,
  endpoint: "survey",
}) {}
class SendData extends UiHttpApi.CommandService<SendData>()("staff/SendData", {
  ...commands,
  group,
  endpoint: "send",
}) {}

const dayIn = Schema.decodeOption(CalendarDate.CalendarDate);
const isDays = Schema.is(DataSending.fields.days);

const Subject = Schema.Struct({ id: CustomerId, parts: DataSending.fields.parts });

const SendForm = Form.about("SendDataForm", Subject, {
  input: DataSending.mapFields(({ askedOn, days, words }) => ({ askedOn, days, words })),
  command: SendData,
  args: (payload, { id, parts }) => ({ params: { id }, payload: { ...payload, parts } }),
  isOnceOnly: true,
});

const Message = UiSchema.TaggedEnum({
  Toggled: { value: Schema.String },
  Chosen: { way: DataWay },
  Sent: {},
});

const { CustomerProfile: address } = Router.navigable(StaffRoute);

/** The choice of parts. What staff noted is not among them until somebody ticks it, as it can tell of other people. */
const chosenIn = (query: DataQuery) => (query.parts === undefined ? openParts : partsOf(query));

export const DataCopy = Html.component({
  name: "DataCopy",
  props: Schema.Struct({
    id: CustomerId,
    chosen: DataQuery,
    way: DataWay,
    /** Nobody gets into an account that is closed, so its customer could not load anything. */
    isClosed: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { survey: { query: GetDataSurvey, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: {
      // The address keeps what is chosen, and the parts keep their order.
      Toggled: ($, { value }) => {
        const chosen = chosenIn($.props.chosen);
        const parts = Array.filter(DataPart.literals, (part) => chosen.includes(part) !== (part === value));
        return $.run(
          PatchAddress.make({ patch: { parts: Array.join(parts, ",") }, isStep: false }).pipe(Command.asNoop),
        );
      },
      Chosen: ($, { way }) => $.run(PatchAddress.make({ patch: { way }, isStep: false }).pipe(Command.asNoop)),
      Sent: ($) => $.run(address.push({ params: { id: $.props.id } }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, today } = words;
      const { data: own, requests } = texts.customers;
      const { id, isClosed } = h.props;
      const chosen = chosenIn(h.props.chosen);
      const way = isClosed ? "download" : h.props.way;
      const query = { parts: Array.join(chosen, ",") };
      const back = StaffRoute.CustomerProfile.href({ params: { id } });

      const downloads = h.div.class("row").children(
        Download(h, {
          key: "pdf",
          props: {
            label: own.pdf,
            href: addressIn(visit.site, addresses.customerData.document({ params: { id }, query })),
          },
        }),
        Download(h, {
          key: "json",
          props: {
            label: own.download,
            href: addressIn(visit.site, addresses.customerData.file({ params: { id }, query })),
            isPlain: true,
          },
        }),
      );

      const sending = (parts: Array.NonEmptyReadonlyArray<DataPart>, { days: within, email }: DataSurvey) =>
        SendForm(h, {
          key: "send",
          props: { subject: { id, parts }, initial: { askedOn: today, days: usualDays, words: "" }, success: own.sent },
          onEmit: { Sent: () => Message.Sent() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { askedOn, days } = form.whole.value;
            const answerBy = Option.map(dayIn(askedOn), (day) =>
              own.answerBy(format.day(CalendarDate.addDays(day, within))),
            );
            return fields.form(
              h.div.class("form-pairs").children(
                h.div.class("stack").children(
                  fields.day(fields.cell("askedOn"), {
                    label: own.askedOn,
                    hint: Option.getOrUndefined(answerBy),
                  }),
                  fields.integer(fields.cell("days"), { label: own.days, unit: own.unit }),
                ),
              ),
              fields.area(fields.cell("words"), { label: requests.message, hint: requests.tellHint }),
              Effects(h, words, [
                { icon: "mail", name: texts.templates.title.DataTold, end: email },
                ...(isDays(days)
                  ? [{ icon: "calendar" as const, name: own.until, end: format.day(CalendarDate.addDays(today, days)) }]
                  : []),
              ]),
              fields.finish(own.link, back),
            );
          },
        });

      return Loaded(h, words, h.queries.survey, (survey) =>
        h.div.class("stack").children(
          h.p.children(own.about),
          FieldSet(
            h,
            words,
            { id: "data-parts", label: own.parts, isRequired: true },
            ...Array.map(DataPart.literals, (value) =>
              Check(h, {
                label: messages.vocabulary.dataPart[value],
                about: value === "notes" ? own.others : undefined,
                end: format.number(survey.counts[value]),
                isChecked: Array.contains(chosen, value),
                onToggle: () => Message.Toggled({ value }),
              }).key(value),
            ),
          ),
          !isClosed &&
            Radios(h, words, {
              id: "data-way",
              name: "way",
              label: own.way,
              isRequired: true,
              value: way,
              options: [
                { value: "link", label: own.link },
                { value: "download", label: own.file },
              ],
              onPick: (picked) => Message.Chosen({ way: picked }),
            }),
          !Array.isReadonlyArrayNonEmpty(chosen)
            ? h.p.class("faint").children(own.nothing)
            : way === "download"
              ? downloads
              : survey.waiting === null
                ? sending(chosen, survey)
                : Notice(
                    h,
                    "info",
                    h.div.class("stack").children(
                      h.p(own.waiting),
                      h.div.class("row").children(
                        LinkButton(h, {
                          label: requests.tell,
                          look: "main",
                          href: StaffRoute.DataRequest.href({
                            params: { id: survey.waiting },
                            search: { form: "tell" },
                          }),
                        }),
                      ),
                    ),
                  ),
        ),
      );
    },
  })
  .pipe(Component.provide([GetDataSurvey.layer, SendData.layer, PatchAddress.layer]));
