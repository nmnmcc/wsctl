/** A campaign that was sent: when it begins, how far it has got, what became of each mail, and how it goes on once it rests. */
import { Array, DateTime, Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Detail, Figures, Part } from "#components/Record";
import { Facts, Moment, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Course, type Step } from "#components/Timeline";
import { Views } from "#components/Views";
import { Words, type Wording } from "#components/Words";
import { CampaignResumption, CampaignView, Reaction, ReceiptState } from "#domain/Campaigns";
import { Choices } from "#domain/Conditions";
import { CampaignId } from "#domain/Ids";
import { endonymOf } from "#domain/Language";
import type { Receipt } from "#domain/Receipts";
import { addressIn } from "#domain/Site";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { answerText } from "#localization/Refusals";

import { addresses, commands, queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { CampaignFiles } from "./CampaignFiles.ts";
import { PaceInputs } from "./CampaignForm.ts";
import { CampaignMenu, Taken, TakeStep } from "./CampaignMenu.ts";
import { GetReadership } from "./CampaignReaders.ts";
import { CustomerFacts } from "./Conditions.ts";
import { aboutOf, CampaignBadge, Crowd, Halted, limitText, ReceiptBadge } from "./Progress.ts";
import { ListSenders, SenderFact } from "./Senders.ts";
import { Written } from "./Writing.ts";

const group = "campaigns";

class ListReceipts extends UiHttpApi.QueryService<ListReceipts>()("staff/ListReceipts", {
  ...queries,
  group,
  endpoint: "receipts",
  refetchInterval: "15 seconds",
}) {}
class ResumeCampaign extends UiHttpApi.CommandService<ResumeCampaign>()("staff/ResumeCampaign", {
  ...commands,
  group,
  endpoint: "resume",
}) {}

const StepButton = Action.make("StepButton", Taken, {
  command: TakeStep,
  args: ({ id, step }) => ({ params: { id }, payload: { step } }),
});
const ResumeForm = Form.about("ResumeForm", CampaignId, {
  input: CampaignResumption,
  command: ResumeCampaign,
  args: (payload, id) => ({ params: { id }, payload }),
});

/** Its portions, where it is now, and the next one. */
const portionsOf = <M>(
  h: Html.H<M>,
  { format, messages }: Wording,
  { campaigns: own }: StaffTexts,
  { endedAt, nextAt, portion, portions, progress, startsAt, status }: CampaignView,
) => {
  const step = (when: Step["when"], name: string, at: DateTime.Utc): Step => ({
    when,
    name,
    at: DateTime.formatIso(at),
    time: format.instant(at),
  });
  const state = messages.vocabulary.campaignStatus[status];
  const last = Array.last(portions);
  const now = endedAt ?? (last._tag === "Some" ? last.value.at : startsAt);
  const next = (last._tag === "Some" ? last.value.number : 0) + 1;
  return Course(h, [
    ...Array.map(portions, ({ at, mails, number }) =>
      step("past", own.portionOf(format.number(number), format.count(mails)), at),
    ),
    ...(now === null ? [] : [status === "scheduled" ? step("next", own.starts, now) : step("now", state, now)]),
    ...(nextAt === null
      ? []
      : [step("next", own.portionOf(format.number(next), format.count(Math.min(portion, progress.waiting))), nextAt)]),
  ]);
};

const Message = UiSchema.TaggedEnum({ Resumed: {} });

export const CampaignCourse = Html.component({
  name: "CampaignCourse",
  props: Schema.Struct({ campaign: CampaignView, choices: Choices, route: StaffRoute.subset(["Campaign"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    receipts: {
      query: ListReceipts,
      args: ({ props: { campaign, route } }) =>
        campaign.status === "scheduled"
          ? undefined
          : { params: route.params, query: Struct.pick(route.search, ["before", "only", "state"]) },
    },
    /** Whom it is for is only settled when it begins. */
    readership: {
      query: GetReadership,
      args: ({ props: { campaign } }) =>
        campaign.status === "scheduled" ? { params: { id: campaign.id } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: { Resumed: ($) => $.run(Close.make({ name: "form" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { campaigns: own } = texts;
      const { format } = words;
      const { campaign, choices, route } = h.props;
      const { before, only, state } = route.search;
      const { id, income, progress, promotion, reactions, status } = campaign;
      const isPlanned = status === "scheduled";
      const mayChange = visit.may("customers.change");
      const at = (search: typeof route.search) => StaffRoute.Campaign.href({ params: { id }, search });
      const some = (number: number) => (number === 0 ? null : format.number(number));

      const recipients = () =>
        Part(
          h,
          { title: own.recipients },
          Crowd(h, words, texts, progress),
          Views(h, own.recipients, [
            {
              label: own.views.all,
              count: format.number(campaign.recipients),
              href: at({}),
              isCurrent: state === undefined && only === undefined,
            },
            ...Array.flatMap(Reaction.literals, (each) =>
              reactions[each] === 0 && each !== only
                ? []
                : [
                    {
                      label: own.reactions[each],
                      count: format.number(reactions[each]),
                      href: at({ only: each }),
                      isCurrent: only === each,
                    },
                  ],
            ),
            // Only what there is, and what one has come for.
            ...Array.flatMap(ReceiptState.literals, (each) =>
              progress[each] === 0 && each !== state
                ? []
                : [
                    {
                      label: own.receipts[each],
                      count: format.number(progress[each]),
                      href: at({ state: each }),
                      isCurrent: state === each,
                    },
                  ],
            ),
          ]),
          Loaded(h, words, h.queries.receipts, (page) =>
            h.div.class("stack").children(
              Table(h, words, {
                rows: page.entries,
                key: Struct.get("id"),
                empty: { text: own.nobody, add: null },
                columns: [
                  {
                    name: own.customer,
                    cell: ({ customer, id: whom }) =>
                      h.a.attr("href", StaffRoute.Customer.href({ params: { id: whom } })).children(customer.name),
                  },
                  {
                    name: own.state,
                    isShort: true,
                    cell: ({ id: whom, mailId, state: reached }) =>
                      mailId === null
                        ? ReceiptBadge(h, texts, reached)
                        : h.a
                            .attr("href", StaffRoute.CustomerMail.href({ params: { id: whom, mail: mailId } }))
                            .children(ReceiptBadge(h, texts, reached)),
                  },
                  { name: own.error, cell: ({ error }) => (error === null ? null : answerText(words.messages, error)) },
                  // As long as nobody has done anything after it, there is nothing to say of that.
                  ...(reactions.ordered === 0
                    ? []
                    : [
                        {
                          name: own.reactions.ordered,
                          isShort: true,
                          cell: ({ order }: Receipt) =>
                            order === null
                              ? null
                              : h.a
                                  .attr("href", StaffRoute.Order.href({ params: { id: order.id } }))
                                  .children(order.number),
                        },
                      ]),
                  ...(reactions.answered === 0
                    ? []
                    : [
                        {
                          name: own.answer,
                          isShort: true,
                          cell: ({ answer }: Receipt) =>
                            answer === null
                              ? null
                              : h.a
                                  .attr("href", StaffRoute.Ticket.href({ params: { id: answer.id } }))
                                  .children(answer.number),
                        },
                      ]),
                  ...(reactions.ended === 0
                    ? []
                    : [
                        {
                          name: own.reactions.ended,
                          cell: ({ endedNewsAt }: Receipt) =>
                            endedNewsAt === null ? null : Recent(h, words, endedNewsAt),
                        },
                      ]),
                  { name: own.language, isShort: true, cell: ({ language }) => endonymOf(language) },
                  {
                    name: own.inPortion,
                    cell: ({ portion }) => (portion === null ? null : format.number(portion)),
                    isNumber: true,
                  },
                  {
                    name: own.followUps.moment,
                    cell: ({ at: when }) => (when === null ? null : Recent(h, words, when)),
                    isNumber: true,
                  },
                ],
              }),
              Pager(h, before, page, (more) =>
                at({
                  ...(state === undefined ? {} : { state }),
                  ...(only === undefined ? {} : { only }),
                  ...more,
                }),
              ),
            ),
          ),
        );

      const planned = () =>
        Loaded(h, words, h.queries.readership, (readership) =>
          Figures(h, [
            [own.starts, campaign.startsAt === null ? null : Moment(h, words, campaign.startsAt)],
            [own.recipients, format.number(readership.customers)],
            [own.receipts.skipped, some(readership.skipped)],
            [own.excluded, some(readership.excluded)],
          ]),
        );

      const goingOn = () =>
        ResumeForm(h, {
          props: {
            subject: id,
            initial: { ...Struct.pick(campaign, ["portion", "minutes", "failureLimit"]), again: progress.failed > 0 },
          },
          onEmit: { Sent: () => Message.Resumed() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              PaceInputs(h, texts, fields),
              progress.failed > 0 && fields.checkbox(fields.cell("again"), { label: own.steps.retry }),
              fields.submit(own.steps.resume),
            );
          },
        });
      const isPaused = status === "paused" && mayChange;
      const isGoingOn = isPaused && route.search.form === "resume";

      const step = isPlanned
        ? "withdraw"
        : status === "sending"
          ? "pause"
          : status !== "paused" && progress.failed > 0
            ? "retry"
            : null;

      return Page(h, {
        props: { title: campaign.name },
        view: (page) =>
          Detail(
            h,
            {
              title: page.title(h.h1),
              state: CampaignBadge(h, words, status),
              about: aboutOf(texts, "campaign", campaign),
              actions: [
                isPaused &&
                  Opening(h, {
                    key: "resume",
                    props: { label: own.steps.resume, href: at({ form: "resume" }), look: "main" },
                  }),
                step !== null &&
                  StepButton(h, {
                    key: step,
                    props: { subject: { id, step }, label: own.steps[step], look: step === "retry" ? "side" : "main" },
                  }),
                !isPlanned &&
                  LinkButton(h, {
                    label: texts.reports.exports.export,
                    icon: "download",
                    look: "side",
                    href: addressIn(
                      visit.site,
                      addresses.campaigns.receiptsFile({
                        params: { id },
                        query: Struct.pick(route.search, ["only", "state"]),
                      }),
                    ),
                  }).attrs({ rel: "external", download: "" }),
                CampaignMenu(h, { props: { campaign } }),
              ],
              notices: [campaign.halt !== null && Halted(h, words, texts, campaign.halt, campaign.failureLimit)],
              figures: isPlanned
                ? planned()
                : Figures(h, [
                    [own.recipients, format.number(campaign.recipients)],
                    [own.receipts.sent, format.number(progress.sent)],
                    [
                      texts.titles.Promotion,
                      promotion === null
                        ? null
                        : visit.sees("Promotion")
                          ? h.a
                              .attr("href", StaffRoute.Promotion.href({ params: { id: promotion.id } }))
                              .children(promotion.code)
                          : promotion.code,
                    ],
                    [own.reactions.ordered, promotion === null ? null : format.number(reactions.ordered)],
                    [texts.catalog.promotions.income, income === null ? null : format.money(income)],
                    [own.reactions.answered, some(reactions.answered)],
                    [own.reactions.ended, some(reactions.ended)],
                    [own.receipts.failed, some(progress.failed)],
                    [own.receipts.returned, some(progress.returned)],
                    [own.receipts.skipped, some(progress.skipped)],
                    [own.receipts.waiting, some(progress.waiting)],
                    [own.starts, campaign.startsAt === null ? null : Moment(h, words, campaign.startsAt)],
                    [own.ends, campaign.endedAt === null ? null : Moment(h, words, campaign.endedAt)],
                  ]),
              timeline: portionsOf(h, words, texts, campaign),
              across: isPlanned ? null : recipients(),
              aside: [
                Part(h, { title: own.conditions }, CustomerFacts(h, words, texts, campaign, choices)),
                Part(
                  h,
                  { title: own.portions },
                  Facts(h, [
                    [own.portion, format.number(campaign.portion)],
                    [own.minutes, format.number(campaign.minutes)],
                    [own.failureLimit, limitText(words, texts, campaign.failureLimit)],
                  ]),
                ),
              ],
            },
            Part(
              h,
              { title: own.mail },
              SenderFact(h, { props: { sender: campaign.sender } }),
              ...Written(h, campaign.draft),
            ),
            CampaignFiles(h, { props: { campaign } }),
            Front(h, {
              props: { name: "form", title: isGoingOn ? own.steps.resume : null },
              slots: { form: isGoingOn ? goingOn() : null },
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      Close.layer,
      ListSenders.layer,
      ListReceipts.layer,
      GetReadership.layer,
      TakeStep.layer,
      ResumeCampaign.layer,
    ]),
  );
