/** A customer who wants to know what is kept about them, or to have it erased, and what staff answer. */
import { Array, Option, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Prose, Unlinked } from "#components/Prose";
import { Detail, Figures } from "#components/Record";
import { Day, Facts, Moment, Notice } from "#components/Show";
import { DataRequestBadge } from "#components/Status";
import { Words } from "#components/Words";
import * as CalendarDate from "#domain/CalendarDate";
import { DataPart, openParts } from "#domain/CustomerData";
import {
  type DataRequestView,
  ErasureGround,
  ErasureRefusal,
  loadableUntil,
  Postponement,
  Telling,
  usualDays,
} from "#domain/DataRequests";
import { DataRequestId } from "#domain/Ids";

import { commands, queries } from "../../Client.ts";
import { CustomerBeside, CustomerFront, Sticking } from "../../CustomerBar.ts";
import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "dataRequests";

class GetDataRequest extends UiHttpApi.QueryService<GetDataRequest>()("staff/GetDataRequest", {
  ...queries,
  group,
  endpoint: "get",
}) {}
class TellData extends UiHttpApi.CommandService<TellData>()("staff/TellData", {
  ...commands,
  group,
  endpoint: "tell",
}) {}
class DeclineErasure extends UiHttpApi.CommandService<DeclineErasure>()("staff/DeclineErasure", {
  ...commands,
  group,
  endpoint: "decline",
}) {}
class PostponeAnswer extends UiHttpApi.CommandService<PostponeAnswer>()("staff/PostponeAnswer", {
  ...commands,
  group,
  endpoint: "postpone",
}) {}

const TellForm = Form.about("TellDataForm", DataRequestId, {
  input: Telling,
  command: TellData,
  args: (payload, id) => ({ params: { id }, payload }),
});
const DeclineForm = Form.about("DeclineErasureForm", DataRequestId, {
  input: ErasureRefusal,
  command: DeclineErasure,
  args: (payload, id) => ({ params: { id }, payload }),
});
const PostponeForm = Form.about("PostponeAnswerForm", DataRequestId, {
  input: Postponement,
  command: PostponeAnswer,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Message = UiSchema.TaggedEnum({ Finished: {} });

const { DataRequest: address } = Router.navigable(StaffRoute);

export const DataRequest = Html.component({
  name: "DataRequest",
  props: Schema.Struct({ route: StaffRoute.subset(["DataRequest"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { request: { query: GetDataRequest, args: ({ props: { route } }) => ({ params: route.params }) } },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { vocabulary } = messages;
      const { customers, titles } = texts;
      const { data, requests: own } = customers;
      const { params, search } = h.props.route;
      const back = StaffRoute.DataRequest.href({ params });
      const formAt = (form: NonNullable<typeof search.form>) =>
        StaffRoute.DataRequest.href({ params, search: { form } });
      const onEmit = { Sent: () => Message.Finished() };

      const telling = ({ counts, customer }: DataRequestView) =>
        TellForm(h, {
          key: "tell",
          props: { subject: params.id, initial: { words: "", parts: openParts, days: usualDays }, success: own.told },
          onEmit,
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.area(fields.cell("words"), { label: own.message, hint: own.tellHint }),
              fields.checks(fields.cell("parts"), {
                label: data.title,
                options: Array.map(DataPart.literals, (value) => ({
                  value,
                  label: vocabulary.dataPart[value],
                  ...(value === "notes"
                    ? { about: data.others }
                    : value === "assessments"
                      ? { about: data.assessed }
                      : {}),
                  end: format.number(counts[value]),
                })),
              }),
              counts.notes > 0 &&
                h.p.children(
                  h.a
                    .attr(
                      "href",
                      StaffRoute.CustomerProfile.href({
                        params: customer,
                        search: { form: "data", parts: "notes", way: "download" },
                      }),
                    )
                    .children(own.readNotes),
                ),
              Array.isReadonlyArrayNonEmpty(form.whole.value.parts) &&
                fields.integer(fields.cell("days"), { label: data.days, unit: data.unit }),
              fields.finish(own.tell, back),
            );
          },
        });
      const declining = ({ grounds }: DataRequestView) =>
        DeclineForm(h, {
          key: "decline",
          props: { subject: params.id, initial: { grounds, words: "" }, success: own.declined },
          onEmit,
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.checks(fields.cell("grounds"), {
                label: own.grounds,
                options: Array.map(ErasureGround.literals, (value) => ({
                  value,
                  label: vocabulary.erasureGround[value],
                })),
              }),
              fields.area(fields.cell("words"), { label: own.message }),
              fields.finish(own.decline, back, "bad"),
            );
          },
        });
      const postponing = ({ dueOn, latest }: DataRequestView) =>
        PostponeForm(h, {
          key: "postpone",
          props: {
            subject: params.id,
            initial: { until: CalendarDate.min(CalendarDate.addDays(dueOn, 30), latest), reason: "" },
            success: own.postponed,
          },
          onEmit,
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.day(fields.cell("until"), { label: own.until, hint: own.latest(format.day(latest)) }),
              fields.area(fields.cell("reason"), { label: own.reason, hint: own.mailed }),
              fields.finish(own.postpone, back),
            );
          },
        });
      const forms = { tell: telling, decline: declining, postpone: postponing };

      /** What gives the account a day for its erasure, on the page that has that. */
      const erasing = ({ customer, isClosed }: DataRequestView) =>
        isClosed
          ? visit.may("customers.delete") && {
              label: own.erase,
              href: StaffRoute.Customer.href({ params: customer, search: { form: "erasing" } }),
            }
          : visit.sees("EndCustomer") && { label: own.close, href: StaffRoute.EndCustomer.href({ params: customer }) };

      return LoadedPage(h, words, h.queries.request, (request) => {
        const { answered, answeredBy, askedAt, customer, dueOn, erasesOn, grounds, kind, latest, postponedFor, state } =
          request;
        const isWaiting = state === "waiting";
        const copy =
          answered?.answer._tag === "Told" && Array.isReadonlyArrayNonEmpty(answered.answer.parts)
            ? answered.answer
            : null;
        const onward = isWaiting && kind === "erasure" && erasing(request);
        const mayPostpone = isWaiting && dueOn < latest;
        // An address can ask for a form that the request has no use for.
        const form = Option.getOrNull(
          Option.filter(Option.fromUndefinedOr(search.form), (one) =>
            one === "postpone" ? mayPostpone : isWaiting && (one === "tell") === (kind === "access"),
          ),
        );
        return Page(h, {
          props: { title: vocabulary.dataRequestKind[kind] },
          view: (page) =>
            h.div.class("as-is").children(
              Detail(
                h,
                {
                  title: page.title(h.h1),
                  state: DataRequestBadge(h, words, state),
                  actions: [
                    isWaiting &&
                      kind === "access" &&
                      LinkButton(h, { label: own.tell, look: "main", href: formAt("tell") }),
                    onward !== false && LinkButton(h, { ...onward, look: "main" }),
                    isWaiting && kind === "erasure" && LinkButton(h, { label: own.decline, href: formAt("decline") }),
                    mayPostpone && LinkButton(h, { label: own.postpone, href: formAt("postpone") }),
                  ],
                  notices: [Sticking(h, customer.id)],
                  figures: Figures(h, [
                    [titles.Customer, CustomerLink(h, words, visit, customer)],
                    [own.askedAt, Moment(h, words, askedAt)],
                    [own.dueOn, isWaiting ? Day(h, words, dueOn) : null],
                    [own.erasesOn, erasesOn === null ? null : Day(h, words, erasesOn)],
                  ]),
                  aside: [CustomerBeside(h, { props: { customer } })],
                },
                isWaiting &&
                  Array.isReadonlyArrayNonEmpty(grounds) &&
                  kind === "erasure" &&
                  Notice(
                    h,
                    "warn",
                    h.div.children(
                      h.strong(own.blocks),
                      h.ul.children(
                        ...Array.map(grounds, (ground) => h.li.key(ground).children(vocabulary.erasureGround[ground])),
                      ),
                    ),
                  ),
                request.words !== "" && h.section.class("stack").children(h.h2(own.words), Unlinked(h, request.words)),
                postponedFor !== null &&
                  h.section.class("stack").children(h.h2(own.postponedFor), Prose(h, postponedFor)),
                answered !== null &&
                  h.section.class("stack").children(
                    h.h2(own.answer),
                    Facts(h, [
                      [messages.document.day, Moment(h, words, answered.at)],
                      [own.answeredBy, answeredBy],
                      [
                        own.grounds,
                        answered.answer._tag === "Declined"
                          ? format.list(
                              Array.map(answered.answer.grounds, (ground) => vocabulary.erasureGround[ground]),
                            )
                          : null,
                      ],
                      [
                        data.title,
                        copy === null ? null : format.list(Array.map(copy.parts, (part) => vocabulary.dataPart[part])),
                      ],
                      [data.until, copy === null ? null : Moment(h, words, loadableUntil(answered.at, copy))],
                    ]),
                    answered.answer._tag !== "Withdrawn" &&
                      answered.answer.words !== "" &&
                      Prose(h, answered.answer.words),
                  ),
              ),
              CustomerFront(h, customer.id, {
                props: { name: "form", title: form === null ? null : own[form] },
                slots: { form: form === null ? null : forms[form](request) },
              }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetDataRequest.layer, TellData.layer, DeclineErasure.layer, PostponeAnswer.layer]));
