/**
 * A service: how it stands and what comes next, what it consists of, its account, and what was agreed about it. One that
 * is late or suspended says first what that is about.
 */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { keptFactsWith, withGaps } from "#components/CustomFields";
import { inFront } from "#components/Deeds";
import { Leave } from "#components/Leave";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Detail, Figures, Part, PartLink } from "#components/Record";
import * as Revealed from "#components/Revealed";
import { BareNotice, Day, Facts, Notice, Status } from "#components/Show";
import { lateText, ServiceBadge } from "#components/Status";
import { Timeline } from "#components/Timeline";
import { type Wording, Words } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import { FieldKey } from "#domain/CustomFields";
import { isRecurring } from "#domain/Cycle";
import { ServiceId } from "#domain/Ids";
import { isUnderWay } from "#domain/Relocations";
import type { ServiceStep } from "#domain/ServiceCourse";
import { Suspension } from "#domain/Suspension";
import { isOpenService } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { counted } from "#localization/Counted";

import { commands } from "../../Client.ts";
import { CustomerBeside, CustomerFront, Sticking } from "../../CustomerBar.ts";
import { History } from "../../History.ts";
import { CustomerLink, DomainLink, InvoiceLink, OrderLink, QuoteLink, ServerLink, ServiceLink } from "../../Links.ts";
import { NotesAbout } from "../../NotesAbout.ts";
import { PluginSections } from "../../PluginPages.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListWatched, watchEntryOf } from "../../Watch.ts";
import { wayText } from "../billing/InvoiceState.ts";
import { UnpaidInvoices } from "../billing/UnpaidInvoices.ts";
import { DecisionsOf } from "../logs/DecisionParts.ts";
import { TroubleText } from "../logs/TroubleText.ts";
import { DeedForm } from "./DeedForm.ts";
import { AtServer, Attempts, FailedFigures } from "./FailedSetup.ts";
import { GetCourse, GetService } from "./GetService.ts";
import { Machine } from "./Machine.ts";
import { Metering } from "./Metering.ts";
import { Recurring } from "./Recurring.ts";
import { GetRelocation, RelocationNotice } from "./Relocating.ts";
import { ServiceAccount } from "./ServiceAccount.ts";
import { ServiceAddresses } from "./ServiceAddresses.ts";
import { ServiceCertificate } from "./ServiceCertificate.ts";
import { ServiceContents } from "./ServiceContents.ts";
import { ServiceForms } from "./ServiceForms.ts";
import { ServiceLicense } from "./ServiceLicense.ts";
import { entriesOf, GetAbilities, ServiceDeeds, SignInButton } from "./ServiceMenu.ts";
import { ServiceLeniency } from "./ServiceOverdue.ts";
import { WaitingChange } from "./WaitingChange.ts";

class ShowAnswer extends UiHttpApi.CommandService<ShowAnswer>()("staff/ShowServiceAnswer", {
  ...commands,
  invalidates: () => [],
  group: "staffServices",
  endpoint: "showAnswer",
}) {}
const FieldPassword = Revealed.make("ServiceFieldPassword", Schema.Struct({ id: ServiceId, key: FieldKey }), {
  command: ShowAnswer,
  needs: "services.passwords",
  args: (params) => ({ params }),
  secretOf: ({ password }) => password,
});
const Message = UiSchema.TaggedEnum({ Finished: {}, SignedIn: { url: Schema.URLFromString } });

const { Service: address } = Router.navigable(StaffRoute);

/** What happens on a day of the course. */
const stepText = (
  { format, messages: { document, vocabulary } }: Wording,
  { sales: { service: own } }: StaffTexts,
  { amount, invoice, kind }: ServiceStep,
): string => {
  const { charge, declined, due, renewal } = own.steps;
  const { invoice: numbered } = vocabulary.documentKind;
  switch (kind) {
    case "invoice":
      return typeof invoice?.number === "string" ? document.numbered(numbered, invoice.number) : numbered;
    case "charge":
      return amount === null ? vocabulary.pursuitStep.charge : charge(format.money(amount));
    case "due":
      return amount === null ? own.steps.payment : due(format.money(amount));
    case "declined":
      return declined;
    case "renewal":
      return renewal;
    default:
      return vocabulary.pursuitStep[kind];
  }
};

export const Service = Html.component({
  name: "Service",
  props: Schema.Struct({ route: StaffRoute.subset(["Service"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    service: { query: GetService, args: ({ props: { route } }) => ({ params: route.params }) },
    abilities: { query: GetAbilities, args: ({ props: { route } }) => ({ params: route.params }) },
    course: { query: GetCourse, args: ({ props: { route } }) => ({ params: route.params }) },
    watched: { query: ListWatched, args: () => ({}) },
    relocation: { query: GetRelocation, args: ({ props: { route } }) => ({ params: route.params }) },
  },
})
  .make({
    init: () => null,
    update: {
      Finished: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)),
      SignedIn: ($, { url }) => $.run(Leave.make({ to: url.href }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, translate } = words;
      const { common, vocabulary } = messages;
      const { billing, frame, sales, titles } = texts;
      const own = sales.service;
      const { form = null } = h.props.route.search;
      // How much of it is used and its license have forms of their own.
      const isAboutUse = form === "reading" || form === "limit";
      const isOfPart = isAboutUse || form === "license" || form === "address";
      const found = AsyncResult.all({
        service: h.queries.service,
        abilities: h.queries.abilities,
        course: h.queries.course,
      });

      return LoadedPage(h, words, found, ({ abilities, course, service }) => {
        const { cancellation, customer, domain, failedSetup, id, nextDue, order, parent, registration, status } =
          service;
        const { suspension } = service;
        const { cost, overdueSince, paidUntil, steps, suspendAfter, suspendedBy, tickets, way } = course;
        const product = counted(words, translate(service.product), service.quantity);
        const title = domain === null ? product : sales.named(product, format.host(domain));
        const isSuspended = status === "suspended";
        const isLate = overdueSince !== null && !isSuspended;
        /** What only its panel does, and is about to be done. */
        const asked = Array.findFirst(abilities.deeds, ({ name }) => name === h.props.route.search.deed);
        const signsIn = abilities.login && Array.contains(service.actions, "login");
        const mayChange = visit.may("services.change");
        const place = Option.getOrNull(AsyncResult.value(h.queries.relocation));
        const { front, rest } = entriesOf(h.reads, service, {
          abilities,
          isLate,
          isMovable: place !== null && Array.isReadonlyArrayNonEmpty(place.targets) && !isUnderWay(place.relocation),
          title,
          watched: watchEntryOf(texts, h.queries.watched, id),
        });

        const dayOf = (day: CalendarDate | null) => (day === null ? null : Day(h, words, day));
        const none = h.span.class("faint").children("–");
        const editing = (of: string) =>
          mayChange &&
          PartLink(h, words, { href: StaffRoute.EditService.href({ params: { id } }), label: common.edit, of });

        const whose = [titles.Customer, CustomerLink(h, words, visit, customer)] as const;
        const where = [titles.Server, ServerLink(h, visit, service)] as const;
        /** Its last day, whether that was agreed on or asked for. If nothing is due until then, nothing is due any more. */
        const lastDay = service.cancellation?.endsOn ?? service.endsOn;
        const isPaidUp = cost === null && lastDay !== null && isOpenService(status);
        const price = [
          sales.price,
          cost === null
            ? isPaidUp
              ? own.paidUp
              : null
            : Recurring(h, words, cost.total, vocabulary.cycle[service.cycle]),
        ] as const;
        const howPaid = [
          common.payMethods.method,
          way === null
            ? null
            : way.method?.isEnded === true
              ? h.span.class("late").children(wayText(words, texts, way))
              : wayText(words, texts, way),
        ] as const;
        const stop = Array.findFirst(steps, ({ kind }) => kind === "suspension");

        const figures = isSuspended
          ? Figures(h, [
              whose,
              [own.suspendedOn, dayOf(service.suspendedOn)],
              [
                own.suspendedBy,
                suspendedBy === null ? null : (suspendedBy.name ?? vocabulary.actorKind[suspendedBy.kind]),
              ],
              [sales.reason, suspension === null ? null : Suspension.match(suspension, messages.suspension)],
              [
                own.resumes,
                dayOf(service.resumesOn) ??
                  (suspension === null ? null : Suspension.match(suspension, own.resumesWhen)),
              ],
              price,
            ])
          : isLate
            ? Figures(h, [
                whose,
                where,
                [own.paidUntil, dayOf(paidUntil)],
                [
                  vocabulary.pursuitStep.suspension,
                  Option.match(stop, {
                    onNone: () => own.never,
                    onSome: ({ on }) => h.span.class("late").children(Day(h, words, on)),
                  }),
                ],
                howPaid,
                price,
              ])
            : Figures(h, [
                whose,
                where,
                isPaidUp ? [own.lastDay, dayOf(lastDay)] : [sales.nextDue, dayOf(nextDue)],
                howPaid,
                price,
              ]);

        // One that staff have suspended stays so whatever is paid.
        const isGoingOn = isOpenService(status) && (!isSuspended || suspension?._tag === "Overdue");
        const now = isLate ? lateText(words, overdueSince) : vocabulary.serviceStatus[status];
        const timeline = Timeline(h, words, isGoingOn ? now : null, [
          ...(isLate ? [] : [[own.since, service.registeredOn] as const]),
          ...(isGoingOn ? Array.map(steps, (step) => [stepText(words, texts, step), step.on] as const) : []),
          [own.moves, service.move?.day ?? null],
          [own.lastDay, lastDay],
          [own.completesOn, service.completesOn],
          [sales.endedOn, service.terminatedOn],
          [sales.keptUntil, service.keptUntil],
        ]);

        const agreed = Part(
          h,
          { title: frame.areas.billing, more: editing(frame.areas.billing) },
          Facts(h, [
            [own.cycle, vocabulary.cycle[service.cycle]],
            [own.paidUntil, dayOf(paidUntil) ?? none],
            [sales.first, format.money(service.first)],
            [
              sales.priceChange.next,
              service.planned === null
                ? null
                : common.priceFrom(format.money(service.planned.price), format.day(service.planned.from)),
            ],
            [common.priceGuaranteedUntil, dayOf(service.priceGuaranteedUntil)],
            [own.moves, service.move === null ? null : InvoiceLink(h, words, visit, service.move.invoice)],
            [own.subscription, service.subscription],
            [titles.Promotion, service.promotion ?? none],
            [
              own.suspension.billing,
              suspension?._tag !== "Staff"
                ? null
                : service.billingPausedOn === null
                  ? own.suspension.billed
                  : own.suspension.paused,
            ],
            [own.completesOn, dayOf(service.completesOn)],
            [own.lastDay, dayOf(lastDay) ?? none],
            [
              own.whenUnpaid,
              suspendAfter === null
                ? own.never
                : isRecurring(service.cycle)
                  ? own.suspendedAfter(format.count(suspendAfter))
                  : null,
            ],
            [own.spareUntil, dayOf(service.spareUntil)],
          ]),
        );
        const related = [
          [
            titles.Domain,
            registration === null || domain === null
              ? null
              : DomainLink(h, words, visit, { id: registration.id, name: domain }),
          ],
          [own.parent, parent === null ? null : ServiceLink(h, words, visit, parent)],
          [titles.Quote, course.quote === null ? null : QuoteLink(h, visit, course.quote)],
          [titles.Order, order === null ? null : OrderLink(h, visit, order)],
          [
            titles.Invoices,
            course.invoices === 0
              ? null
              : visit.sees("Invoices")
                ? h.a
                    .attr("href", StaffRoute.Invoices.href({ search: { serviceId: id } }))
                    .children(billing.invoices.count(format.count(course.invoices)))
                : billing.invoices.count(format.count(course.invoices)),
          ],
          [
            titles.Tickets,
            Array.isReadonlyArrayEmpty(tickets)
              ? null
              : h.div.children(
                  ...Array.map(tickets, (ticket) =>
                    h.div
                      .key(ticket.id)
                      .children(
                        h.a.attr("href", StaffRoute.Ticket.href({ params: { id: ticket.id } })).children(ticket.number),
                      ),
                  ),
                ),
          ],
        ] as const;
        const history = History(h, { props: { kind: "Service", id } });
        const isInTrouble = isLate || isSuspended;
        const isOwing = isLate || suspension?._tag === "Overdue";

        return Page(h, {
          props: { title },
          view: (page) =>
            h.div.class("as-is").children(
              Detail(
                h,
                {
                  title: page.title(h.h1),
                  state:
                    failedSetup !== null
                      ? Status(h, "bad", sales.services.states.failed)
                      : isLate
                        ? Status(h, "bad", now)
                        : ServiceBadge(h, words, status),
                  actions: [
                    failedSetup !== null &&
                      visit.may("services.commands") &&
                      LinkButton(h, {
                        label: own.failed.byHand,
                        href: StaffRoute.Service.href({ params: { id }, search: { form: "hand" } }),
                      }),
                    isLate &&
                      visit.may("billing.change") &&
                      LinkButton(h, {
                        label: billing.invoice.enter,
                        look: "main",
                        href: StaffRoute.NewTransaction.href({ params: { id: customer.id } }),
                      }),
                    signsIn &&
                      SignInButton(h, {
                        props: { subject: id, label: own.signIn, look: isLate ? "side" : "main" },
                        onEmit: { Done: ({ result }) => Message.SignedIn({ url: result }) },
                      }),
                    ServiceDeeds(h, {
                      props: { subject: id, entries: [...front, ...rest], shown: front.length },
                    }),
                  ],
                  notices: [
                    Sticking(h, customer.id),
                    place !== null &&
                      place.relocation !== null &&
                      RelocationNotice(h, { props: { id, relocation: place.relocation } }),
                    service.awaitsUser && Notice(h, "info", own.awaitsUser),
                    abilities.obstacle !== null &&
                      Notice(
                        h,
                        "bad",
                        h.div.children(
                          h.strong(ServerLink(h, visit, service)),
                          h.div(messages.rule[abilities.obstacle]),
                        ),
                      ),
                    failedSetup !== null && Notice(h, "bad", TroubleText(h, { texts, words }, failedSetup.trouble)),
                    WaitingChange(h, h.reads, service),
                    cancellation !== null &&
                      BareNotice(h, "warn")
                        .class("stack")
                        .children(
                          h.h2(
                            cancellation.endsOn > words.today
                              ? own.endsOn(format.day(cancellation.endsOn))
                              : own.endsNow,
                          ),
                          h.p(words.messages.vocabulary.endCause[cancellation.cause]),
                          cancellation.reason !== "" && h.p.class("written").children(cancellation.reason),
                          mayChange &&
                            LinkButton(h, {
                              label: own.dismiss,
                              href: StaffRoute.Service.href({ params: { id }, search: { form: "keep" } }),
                            }),
                        ),
                  ],
                  figures: failedSetup === null ? figures : FailedFigures(h, h.reads, service, failedSetup),
                  timeline: failedSetup === null && !(isSuspended && !isGoingOn) ? timeline : null,
                  aside: [
                    failedSetup !== null &&
                      service.serverId !== null &&
                      AtServer(h, { props: { id: service.serverId, account: service.account } }),
                    isLate && mayChange && ServiceLeniency(h, { props: { service } }),
                    service.suspensionRemark !== "" &&
                      Part(
                        h,
                        { title: own.suspension.remark },
                        h.p.class("written").children(service.suspensionRemark),
                      ),
                    agreed,
                    Array.some(related, ([, value]) => value !== null) &&
                      Part(h, { title: frame.related }, Facts(h, related)),
                    Part(
                      h,
                      { title: sales.notes, more: editing(sales.notes) },
                      service.notes === "" ? h.p(none) : h.p.class("written").children(service.notes),
                    ),
                    CustomerBeside(h, { props: { customer } }),
                    NotesAbout(h, { props: { about: { _tag: "Service", id } } }),
                    isInTrouble && history,
                  ],
                },
                failedSetup !== null && Attempts(h, { props: { service } }),
                // All of them, as a payment is often for more than one thing.
                isOwing && visit.sees("Invoices") && UnpaidInvoices(h, { props: { of: { customerId: customer.id } } }),
                (abilities.machine || Array.isReadonlyArrayNonEmpty(abilities.actions)) &&
                  Machine(h, { props: { service, abilities, title } }),
                ServiceContents(h, h.reads, service, course),
                ServiceCertificate(h, { props: { id } }),
                failedSetup === null && ServiceAccount(h, { props: { service, abilities } }),
                ServiceAddresses(h, {
                  props: {
                    id,
                    serverId: service.serverId,
                    isOpen: isOpenService(status) && !service.needsNothing,
                    isGiving: form === "address",
                  },
                }),
                service.isLicense && ServiceLicense(h, { props: { id, isReplacing: form === "license" } }),
                service.productId !== null && Metering(h, { props: { service, form: isAboutUse ? form : null } }),
                Array.isReadonlyArrayNonEmpty(service.fields) &&
                  Part(
                    h,
                    {
                      title: titles.CustomFields,
                      more:
                        mayChange &&
                        PartLink(h, words, {
                          href: StaffRoute.Service.href({ params: { id }, search: { form: "fields" } }),
                          label: common.edit,
                          of: titles.CustomFields,
                        }),
                    },
                    Facts(
                      h,
                      withGaps(
                        words,
                        keptFactsWith(words, service.fields, ({ key, name }) =>
                          FieldPassword(h, {
                            props: { id: { id, key }, label: own.showPassword, object: words.translate(name) },
                          }),
                        ),
                      ),
                    ),
                  ),
                DecisionsOf(h, { props: { kind: "Service", id } }),
                ...PluginSections(h, visit, { _tag: "Service", id }, h.props.route),
                !isInTrouble && history,
              ),
              ServiceForms(h, {
                props: {
                  service,
                  course,
                  abilities,
                  form: isOfPart || (form === "keep" && cancellation === null) ? null : form,
                },
                onEmit: { Finished: () => Message.Finished() },
              }),
              CustomerFront(h, customer.id, {
                props: { name: inFront, title: Option.isNone(asked) ? null : translate(asked.value.label) },
                slots: {
                  form: Option.isNone(asked)
                    ? null
                    : DeedForm(h, {
                        key: asked.value.name,
                        props: { id, deed: asked.value, back: StaffRoute.Service.href({ params: { id } }) },
                      }),
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetService.layer,
      GetAbilities.layer,
      GetCourse.layer,
      ListWatched.layer,
      GetRelocation.layer,
      ShowAnswer.layer,
    ]),
  );
