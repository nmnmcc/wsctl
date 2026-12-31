/** How staff have a service end: on which day, why, and what becomes of its data, its domain and what is paid ahead. */
import { Array, Option, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import type { Effect } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Words } from "#components/Words";
import { addDays, CalendarDate } from "#domain/CalendarDate";
import { Consequence } from "#domain/Consequences";
import { ServiceId } from "#domain/Ids";
import { ServiceCourse } from "#domain/ServiceCourse";
import { type EndingQuotes, type HeldData, ServiceEnding, StaffServiceView } from "#domain/Services";
import { ChosenEndCause, isLiveService } from "#domain/Vocabulary";

import { commands, queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { serviceTitle } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class QuoteEnding extends UiHttpApi.QueryService<QuoteEnding>()("staff/QuoteEnding", {
  ...queries,
  group: "staffServices",
  endpoint: "quoteEnding",
}) {}
class ForeseeEnding extends UiHttpApi.QueryService<ForeseeEnding>()("staff/ForeseeEnding", {
  ...queries,
  group: "staffServices",
  endpoint: "foreseeEnding",
}) {}
class EndService extends UiHttpApi.CommandService<EndService>()("staff/EndService", {
  ...commands,
  group: "staffServices",
  endpoint: "cancel",
}) {}

const isChosen = Schema.is(ChosenEndCause);

const EndForm = Form.about("EndForm", ServiceId, {
  input: ServiceEnding,
  command: EndService,
  args: (payload, id) => ({ params: { id }, payload }),
});

/** The addresses to which mails about a service go. */
export const mailTo = (
  words: Component.Shared.Value<typeof Words>,
  name: string,
  to: ReadonlyArray<string>,
): Effect => ({
  icon: "mail",
  name,
  end: words.format.list(to),
});

/** What is lost with an account at a panel. Nothing if the panel has never told. */
export const dataIn = (
  { format }: Component.Shared.Value<typeof Words>,
  { sales }: Component.Shared.Value<typeof Texts>,
  { diskMegabytes, mailboxes }: HeldData,
): string | null => {
  const parts = [
    ...(diskMegabytes === null ? [] : [format.fileSize(diskMegabytes * 2 ** 20)]),
    ...(mailboxes === null || mailboxes === 0 ? [] : [sales.service.mailboxes(format.count(mailboxes))]),
  ];
  return Array.isReadonlyArrayEmpty(parts) ? null : format.list(parts);
};

/** What comes of the end on a day. As long as none is chosen, there is nothing to say. */
const EndingEffects = Html.component({
  name: "EndingEffects",
  props: Schema.Struct({
    service: StaffServiceView,
    course: ServiceCourse,
    ending: ServiceEnding,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    quotes: {
      query: QuoteEnding,
      args: ({ props: { ending, service } }) => ({ params: { id: service.id }, query: { on: ending.endsOn } }),
    },
    found: {
      query: ForeseeEnding,
      // Neither the words nor the mails change what becomes of the invoices.
      args: ({ props: { ending, service } }) => ({
        params: { id: service.id },
        payload: { ...ending, cause: "other" as const, reason: "", stopDomain: false, isMailed: false },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const own = texts.sales.service.ending;
      const { course, ending, service } = h.props;
      const known = Option.getOrNull(AsyncResult.value(h.queries.quotes));
      const unused = known?.chosen?.credit ?? null;
      const data = dataIn(words, texts, course.holds);
      const found = Option.getOrElse(AsyncResult.value(h.queries.found), () => []);
      const isTold = ending.isMailed || Array.some(found, Consequence.guards.Mails);
      const more: ReadonlyArray<Effect | false> = [
        service.panel === null
          ? { icon: "server", name: own.remains }
          : service.sharedWith !== null
            ? { icon: "server", name: own.stays, end: serviceTitle(words, texts, service.sharedWith) }
            : {
                icon: "delete",
                name: data === null ? own.deletion : own.deletionOf(data),
                end: format.day(addDays(ending.endsOn, ending.keptFor ?? 0)),
              },
        // An add-on does not outlive its service.
        ...pipe(
          service.addons,
          Array.filter(({ status }) => isLiveService(status)),
          Array.map((addon) => ({
            icon: "delete" as const,
            name: serviceTitle(words, texts, addon),
            end: format.day(ending.endsOn),
          })),
        ),
        ending.isRefunded &&
          unused !== null &&
          unused.amount > 0 && { icon: "payment", name: own.credit, end: format.money(unused) },
        isTold && mailTo(words, texts.frame.consequences.mails, course.readers === null ? [] : [course.readers.owner]),
      ];
      return h.div.children(
        Consequences(
          h,
          words,
          texts,
          AsyncResult.map(
            h.queries.found,
            Array.filter((each) => !Consequence.guards.Mails(each)),
          ),
          Array.filter(more, (each) => each !== false),
        ),
      );
    },
  })
  .pipe(Component.provide([QuoteEnding.layer, ForeseeEnding.layer]));

const Message = UiSchema.TaggedEnum({ Ended: {} });
const Events = UiSchema.TaggedEnum({ Finished: {} });

const read = Schema.decodeUnknownOption(ServiceEnding);
const isDay = Schema.is(CalendarDate);

export const EndingService = Html.component({
  name: "EndingService",
  props: Schema.Struct({ service: StaffServiceView, course: ServiceCourse }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    quotes: { query: QuoteEnding, args: ({ props: { service } }) => ({ params: { id: service.id }, query: {} }) },
  },
})
  .make({
    init: () => null,
    update: { Ended: ($) => $.emit(Events.Finished()) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { endCause } = words.messages.vocabulary;
      const { sales } = texts;
      const own = sales.service;
      const next = own.ending;
      const { course, service } = h.props;
      const { cancellation, domain, id, registration } = service;
      // One that has the account of another service leaves it to that, and what no panel has stays as it is.
      const keepsData = service.keptFor !== null && service.panel !== null && service.sharedWith === null;
      // To end it at once is to have its panel delete it.
      const mayEndNow = visit.may("services.commands");

      return Loaded(h, words, h.queries.quotes, ({ due, today }: EndingQuotes) => {
        const days = [
          ...(due === null ? [] : [{ value: due.endsOn, label: next.due, credit: due.credit }]),
          ...(mayEndNow ? [{ value: today.endsOn, label: next.today, credit: today.credit }] : []),
        ];
        const [first] = days;
        // What was said before is what is changed.
        const known =
          cancellation === null
            ? {}
            : { ...cancellation, cause: isChosen(cancellation.cause) ? cancellation.cause : ("other" as const) };
        const initial = {
          endsOn: first?.value ?? "",
          cause: "wish" as const,
          reason: "",
          isRefunded: true,
          isMailed: true,
          ...(keepsData ? { keptFor: service.keptFor ?? 0 } : {}),
          ...known,
          stopDomain: false,
        };
        return EndForm(h, {
          props: { subject: id, initial },
          onEmit: { Sent: () => Message.Ended() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { path, set, value } = fields.cell("endsOn");
            const isListed = Array.some(days, (day) => day.value === value);
            const asked = Option.getOrNull(read(form.whole.value));
            const kept = fields.cell("keptFor").value ?? 0;
            const isEarly = due !== null && isDay(value) && value < due.endsOn;
            return fields.form(
              fields.radios(
                {
                  path: `${path}-listed`,
                  value: isListed ? value : "chosen",
                  set: (day) => set(day === "chosen" ? "" : day),
                },
                {
                  label: next.on,
                  options: [
                    ...Array.map(days, ({ credit, label, value: day }) => ({
                      value: day,
                      label: label(format.day(day)),
                      end: next.unused(format.money(credit)),
                    })),
                    { value: "chosen", label: next.chosen },
                  ],
                },
              ),
              !isListed && fields.day(fields.cell("endsOn"), { label: next.day }),
              fields.select(fields.cell("cause"), {
                label: next.cause,
                options: Array.map(ChosenEndCause.literals, (each) => ({ value: each, label: endCause[each] })),
              }),
              fields.area(fields.cell("reason"), { label: own.suspension.reason }),
              keepsData &&
                fields.integer(
                  { ...fields.cell("keptFor"), value: kept },
                  { label: next.keeps, unit: texts.setup.settings.units.days(format.count(kept)) },
                ),
              isEarly && fields.checkbox(fields.cell("isRefunded"), { label: next.refunds }),
              registration?.autoRenew === true &&
                domain !== null &&
                fields.checkbox(fields.cell("stopDomain"), { label: own.stopDomain(format.host(domain)) }),
              fields.checkbox(fields.cell("isMailed"), { label: texts.billing.refunding.notify }),
              asked !== null && EndingEffects(h, { props: { service, course, ending: asked } }),
              fields.finish(own.end, StaffRoute.Service.href({ params: { id } }), "bad"),
            );
          },
        });
      });
    },
  })
  .pipe(Component.provide([QuoteEnding.layer, EndService.layer]));
