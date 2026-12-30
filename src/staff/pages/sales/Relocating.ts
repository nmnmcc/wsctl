/** A service that goes to another server of its panel: the form for that, and on its page how far it is. */
import { Array, Match, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Effects } from "#components/Effects";
import { Noted } from "#components/Everything";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { BareNotice, Facts, Stated, Status } from "#components/Show";
import { Rows } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { addDays } from "#domain/CalendarDate";
import { ServerId, ServiceId } from "#domain/Ids";
import { type Arrival, type ArrivalCheck, Relocation, RelocationInput } from "#domain/Relocations";
import { ServiceCourse } from "#domain/ServiceCourse";
import { StaffServiceView } from "#domain/Services";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, outside, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { mailTo } from "./EndingService.ts";

export class GetRelocation extends UiHttpApi.QueryService<GetRelocation>()("staff/GetRelocation", {
  ...queries,
  group: "staffServices",
  endpoint: "relocation",
  refetchInterval: (result) => {
    const step = AsyncResult.isSuccess(result) ? result.value.relocation?.step : undefined;
    return step === "planned" || step === "fetching" || step === "stopping" ? "10 seconds" : undefined;
  },
}) {}
class GetArrival extends UiHttpApi.QueryService<GetArrival>()("staff/GetArrival", {
  ...outside,
  group: "staffServices",
  endpoint: "arrival",
}) {}
class Relocate extends UiHttpApi.CommandService<Relocate>()("staff/Relocate", {
  ...commands,
  group: "staffServices",
  endpoint: "relocate",
}) {}
class Stay extends UiHttpApi.CommandService<Stay>()("staff/CancelRelocation", {
  ...commands,
  group: "staffServices",
  endpoint: "stay",
}) {}
class LeaveFormer extends UiHttpApi.CommandService<LeaveFormer>()("staff/DeleteFormerAccount", {
  ...commands,
  group: "staffServices",
  endpoint: "leave",
}) {}

const about = (id: ServiceId) => ({ params: { id } });
const StayButton = Action.make("StayButton", ServiceId, { command: Stay, needs: "services.commands", args: about });
const LeaveButton = Action.make("LeaveFormerButton", ServiceId, {
  command: LeaveFormer,
  needs: "services.commands",
  args: about,
});

const RelocateForm = Form.about("RelocateForm", ServiceId, {
  input: RelocationInput,
  command: Relocate,
  needs: "services.commands",
  args: (payload, id) => ({ params: { id }, payload }),
});

/** What the new server has of something that it needs. */
const valueOf = <M>(h: Html.H<M>, words: Wording, texts: StaffTexts, check: ArrivalCheck) => {
  const own = texts.sales.service.relocation;
  const size = (megabytes: number | null) =>
    megabytes === null ? own.unknown : words.format.fileSize(megabytes * 2 ** 20);
  return check._tag === "Space" ? own.space(size(check.needed), size(check.free)) : h.code(check.name);
};

/** All that the new server needs, and whether it has that. A move that has failed says nothing of the domain. */
const Checks = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  checks: Array.NonEmptyReadonlyArray<ArrivalCheck>,
  zone?: Arrival["zone"],
) => {
  const own = texts.sales.service.relocation;
  const asked = Array.map(checks, (check) => ({
    key: check._tag,
    name: own.check[check._tag],
    value: valueOf(h, words, texts, check),
    result: Status(h, check.isMet ? "good" : "bad", check.isMet ? own.met : own.missing),
  }));
  const isAutomatic = zone?.isAutomatic === true;
  return Rows(h, words, {
    rows:
      zone === undefined
        ? asked
        : [
            ...asked,
            {
              key: "Zone",
              name: own.zone,
              value: zone === null ? own.unknown : words.format.list(Array.map(zone.nameservers, words.format.host)),
              result: Status(h, isAutomatic ? "good" : "warn", isAutomatic ? own.byItself : own.byHand),
            },
          ],
    key: ({ key }) => key,
    columns: [
      { name: own.checks, cell: ({ name }) => name },
      { name: own.value, cell: ({ value }) => value },
      { name: own.result, cell: ({ result }) => result },
    ],
  });
};

/** The same, asked of a server that somebody has chosen. */
const TargetChecks = Html.component({
  name: "TargetChecks",
  props: Schema.Struct({ id: ServiceId, serverId: ServerId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    arrival: {
      query: GetArrival,
      args: ({ props: { id, serverId } }) => ({ params: { id }, query: { serverId } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      return Loaded(h, words, h.queries.arrival, ({ checks, zone }) => Checks(h, words, texts, checks, zone));
    },
  })
  .pipe(Component.provide([GetArrival.layer]));

const Message = UiSchema.TaggedEnum({ Ordered: {} });
const Events = UiSchema.TaggedEnum({ Finished: {} });
const isServer = Schema.is(ServerId);

export const Relocating = Html.component({
  name: "Relocating",
  props: Schema.Struct({ service: StaffServiceView, course: ServiceCourse }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
  queries: { place: { query: GetRelocation, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    update: { Ordered: ($) => $.emit(Events.Finished()) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const { frame, sales } = texts;
      const own = sales.service.relocation;
      const { course, service } = h.props;
      const { id, server } = service;
      return Loaded(h, words, h.queries.place, ({ targets }) => {
        const initial = {
          serverId: targets[0]?.id ?? "",
          startsAt: null,
          sshPort: 22,
          keptFor: 7,
          isMailed: true,
        };
        return RelocateForm(h, {
          props: { subject: id, initial },
          onEmit: { Sent: () => Message.Ordered() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { isMailed, keptFor, serverId, startsAt } = form.whole.value;
            const from = service.serverName ?? "";
            const begins = startsAt === null ? words.today : format.dayOf(startsAt);
            return fields.form(
              h.p.class("faint").children(own.from(from, server === null ? "" : format.host(server.hostname))),
              fields.select(fields.cell("serverId"), {
                label: own.target,
                options: Array.map(targets, ({ id: value, name }) => ({ value, label: name })),
              }),
              h.div
                .class("columns columns-s")
                .children(
                  fields.optionalMoment(fields.cell("startsAt"), { label: own.startsAt, hint: own.startsAtHint }),
                  fields.integer(fields.cell("sshPort"), { label: own.sshPort, hint: own.sshPortHint }),
                ),
              isServer(serverId) && TargetChecks(h, { key: serverId, props: { id, serverId } }),
              fields.integer(fields.cell("keptFor"), {
                label: own.keptFor,
                unit: texts.setup.settings.units.days(format.count(keptFor)),
              }),
              fields.checkbox(fields.cell("isMailed"), { label: texts.billing.refunding.notify }),
              Effects(h, words, [
                { icon: "server", name: own.stops, end: own.untilThere },
                { icon: "delete", name: own.former(from), end: format.day(addDays(begins, keptFor)) },
                ...(isMailed
                  ? [mailTo(words, frame.consequences.mails, course.readers === null ? [] : [course.readers.owner])]
                  : []),
              ]),
              fields.finish(own.link, StaffRoute.Service.href({ params: { id } })),
            );
          },
        });
      });
    },
  })
  .pipe(Component.provide([GetRelocation.layer, Relocate.layer]));

const NoticeMessage = UiSchema.TaggedEnum({ WentOn: {} });

/** How far a service is on its way to another server, and what can still be done about that. */
export const RelocationNotice = Html.component({
  name: "RelocationNotice",
  props: Schema.Struct({ id: ServiceId, relocation: Relocation }),
  model: Schema.Null,
  message: NoticeMessage,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    onPropsChange: ({ relocation }, previous) =>
      relocation.step === previous.relocation.step ? undefined : NoticeMessage.WentOn(),
    // A move goes on by itself, and then the service is elsewhere than the page says.
    update: { WentOn: ($) => $.run(Command.asNoop(Noted.make())) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const own = texts.sales.service.relocation;
      const { id, relocation } = h.props;
      const { doubt, failure, from, leavesAt, startsAt, step, to } = relocation;
      const dayOf = (at: typeof startsAt) => format.day(format.dayOf(at));
      const staying = StayButton(h, { props: { subject: id, label: own.stay, success: own.stayed } });
      if (step === "planned") {
        return BareNotice(h, "info")
          .class("stack")
          .children(h.h2(own.planned(to.name)), h.p(format.instantWithZone(startsAt)), staying);
      }
      if (step === "fetching") {
        return BareNotice(h, "info")
          .class("stack")
          .children(h.h2(own.fetching(to.name)), Facts(h, [[own.stops, own.untilThere]]), staying);
      }
      if (step === "stopping") {
        return BareNotice(h, "info")
          .class("stack")
          .children(h.h2(own.stopping(to.name)), Facts(h, [[own.stops, own.untilThere]]));
      }
      if (step === "left") {
        return BareNotice(h, doubt === null ? "info" : "warn")
          .class("stack")
          .children(
            h.h2(own.moved(to.name)),
            h.p(leavesAt === null || doubt !== null ? own.former(from.name) : own.leaves(from.name, dayOf(leavesAt))),
            doubt !== null && h.p(own.doubt[doubt]),
            LeaveButton(h, {
              props: {
                subject: id,
                label: own.leave,
                success: own.left,
                doubt: { question: own.leaveQuestion(from.name), consequence: own.leaveConsequence },
              },
            }),
          );
      }
      if (failure === null) return h.span.attr("hidden", "");
      const toCheck = h.p(own.toCheck(from.name, to.name));
      return BareNotice(h, "bad")
        .class("stack")
        .children(
          h.h2(own.failed(to.name)),
          ...Match.valueTags(failure, {
            // Nothing had begun yet.
            Unready: ({ lacking }) => [
              Facts(
                h,
                Array.map(lacking, (check) => [own.check[check._tag], valueOf(h, words, texts, check)] as const),
              ),
            ],
            Changed: () => [h.p(own.failure.Changed), toCheck],
            Late: () => [h.p(own.failure.Late), toCheck],
            Unclear: () => [h.p(own.failure.Unclear), toCheck],
            Said: ({ text }) => [h.p.class("written").children(Stated(h, text)), toCheck],
          }),
          h.p(own.stays(from.name)),
        );
    },
  })
  .pipe(Component.provide([Stay.layer, LeaveFormer.layer, Noted.layer]));
