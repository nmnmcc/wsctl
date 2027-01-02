/** The first page about a service: how it stands, when what happens with it, what it is made of, and what it uses. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton, LinkButton } from "#components/Button";
import { keptFacts } from "#components/CustomFields";
import { inFront } from "#components/Deeds";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { limitIn } from "#components/Metering";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Day, Facts, Moment, Status } from "#components/Show";
import { LeadingBadge, OwnServiceBadge } from "#components/Status";
import { type Event, Timeline } from "#components/Timeline";
import { Words } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import { isUseful } from "#domain/Machines";
import { OwnServiceView } from "#domain/Services";
import { Suspension } from "#domain/Suspension";
import { isLiveService, isOpenService } from "#domain/Vocabulary";
import { counted } from "#localization/Counted";
import { choiceText } from "#localization/Measures";
import { priceWithTerm } from "#localization/Priced";

import { addresses } from "../../Client.ts";
import { History } from "../../History.ts";
import { CustomerRoute, ServiceDeeds } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Charged } from "../billing/Charged.ts";
import { GetOwed, OwedTable } from "../billing/Owed.ts";
import { payLink } from "../billing/PayLink.ts";
import { priceName, Prices } from "../products/Cells.ts";
import { Running } from "../withdrawals/Running.ts";
import { Access, addressOf, ShowPassword } from "./Access.ts";
import { Addons } from "./Addons.ts";
import { deedOf, hrefOf } from "./Address.ts";
import { AwaitedChange } from "./AwaitedChange.ts";
import { Checks, checksOf } from "./Checks.ts";
import { DeedForm } from "./DeedForm.ts";
import { KeepButton, LookButton, ServiceMenu } from "./Deeds.ts";
import { planOf, Tabs, titleOf } from "./Frame.ts";
import { LeadHome, RecordChanges } from "./LeadHome.ts";
import { License } from "./License.ts";
import * as Machine from "./Machine.ts";
import { OpenPanel } from "./OpenPanel.ts";
import { Pieces } from "./Pieces.ts";
import { GetBackups, GetMachine, GetMetering, GetUsage } from "./Queries.ts";
import { ReinstallForm } from "./ReinstallForm.ts";
import { ReverseForm } from "./ReverseForm.ts";
import { partsOf, rightsOf, websiteAt } from "./Rights.ts";
import { ServiceFiles } from "./ServiceFiles.ts";
import { ServiceIssues } from "./ServiceIssues.ts";
import { SpaceInShort } from "./Space.ts";
import { Meters } from "./Used.ts";

const icons = { start: "play", shutdown: "suspend", reboot: "renew" } as const;

export const Summary = Html.component({
  name: "Summary",
  props: Schema.Struct({ service: OwnServiceView, deeds: ServiceDeeds }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    usage: {
      query: GetUsage,
      args: ({ props: { service } }) =>
        service.abilities.usage || service.space !== null ? { params: { id: service.id } } : undefined,
    },
    machine: {
      query: GetMachine,
      args: ({ props: { service } }) => (service.abilities.machine ? { params: { id: service.id } } : undefined),
    },
    metering: {
      query: GetMetering,
      args: ({ props: { service } }) => (service.isMetered ? { params: { id: service.id } } : undefined),
    },
    /** What its customer can still have of it while it is suspended. */
    backups: {
      query: GetBackups,
      args: ({ props: { service }, reads: { visit } }) =>
        service.status === "suspended" && rightsOf(visit, service).backups ? { params: { id: service.id } } : undefined,
    },
    owed: {
      query: GetOwed,
      args: ({ props: { service }, reads: { visit } }) =>
        service.status === "suspended" && rightsOf(visit, service).may("billing") ? {} : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { metering, vocabulary } = messages;
      const { pieces, service: own, times, usage: usageTexts } = texts.services;
      const { deeds, service } = h.props;
      const { addons, cancellation, changes, completesOn, deletedOn, domain, endsOn, id, isWebsite, look } = service;
      const { awaitedChange, later, options, order, outlook, owed, parent, registration, renewsAs, server, status } =
        service;
      const { abilities, sshKey, suspendedOn, suspension } = service;
      const rights = rightsOf(visit, service);
      const { isAstray, may } = rights;
      const parts = partsOf(rights, service);
      const has = (part: (typeof parts)[number]) => Array.contains(parts, part);
      const title = titleOf(words, service);
      const isLive = isLiveService(status);
      const seenAt = websiteAt(service);
      const machine = Option.getOrNull(AsyncResult.value(h.queries.machine));
      /** The address that gets another name. */
      const named = Array.findFirst(
        rights.names ? (machine?.addresses ?? []) : [],
        ({ address }) => address === deeds.reverse,
      );
      /** What only its panel does, and is about to be done. */
      const asked = Array.findFirst(rights.deeds, ({ name }) => name === deeds.deed);
      /** The last backup, or what the panel packs now, while it is suspended. */
      const shelf = Option.getOrNull(AsyncResult.value(h.queries.backups));
      const [newest] = shelf?.backups ?? [];
      const saved =
        shelf === null
          ? null
          : newest !== undefined && shelf.downloads
            ? addresses.services.downloadBackup({ params: { id, backup: newest.id } })
            : Array.contains(shelf.packs, "website")
              ? addresses.services.packBackup({ params: { id, content: "website" } })
              : null;
      const isEnding = isLive && cancellation !== null;
      /** The day of its end, unless that is under way already. */
      const lastDay = cancellation !== null && cancellation.endsOn > words.today ? cancellation.endsOn : null;
      /** The day on which it ends although nobody has asked for that, as a trial does. */
      const ownEnd = isLive && !isEnding ? endsOn : null;
      const dayOf = (day: CalendarDate | null) => (day === null ? null : Day(h, words, day));
      const { priceGuaranteedUntil } = service;
      const guarantee =
        priceGuaranteedUntil !== null && priceGuaranteedUntil >= words.today && isLiveService(status)
          ? dayOf(priceGuaranteedUntil)
          : null;
      /** What it costs with its add-ons from another day on, if that is planned. */
      const newPrice =
        later === null
          ? null
          : format.list(Array.map(later.prices, ({ cycle, price }) => priceWithTerm(words, price, cycle)));
      const payable = owed === null ? null : payLink(owed);

      const state = isEnding
        ? Status(h, "warn", lastDay === null ? own.endsNow : texts.home.endsOn(format.day(lastDay)))
        : isAstray && look !== null
          ? LeadingBadge(h, words, look.leading)
          : machine !== null && !machine.isRunning
            ? Status(h, "quiet", messages.machine.off)
            : ownEnd !== null && status === "active"
              ? Status(h, "warn", texts.home.endsOn(format.day(ownEnd)))
              : OwnServiceBadge(h, words, service);

      /** What people come to the page for as it stands now. */
      const first =
        status === "suspended" && suspension?._tag === "Overdue" && owed !== null && payable !== null
          ? LinkButton(h, {
              label: texts.billing.invoice.payAmount(format.money(owed.balance)),
              href: payable,
              look: "main",
            })
          : isEnding && lastDay !== null && rights.keeps
            ? KeepButton(h, { props: { subject: id, label: own.withdraw, look: "main", success: own.withdrawn } })
            : status === "suspended" && suspension?._tag === "Limit" && may("services.change")
              ? LinkButton(h, {
                  label: metering.setLimit,
                  href: hrefOf(service, "usage", { form: "limit" }),
                  look: "main",
                })
              : isAstray && registration !== null && may("domains.change")
                ? LeadHome(h, {
                    props: { ...Struct.pick(registration, ["id", "name"]), address: addressOf(service) },
                  })
                : rights.certificate
                  ? LinkButton(h, {
                      label: texts.services.parts.certificate,
                      href: hrefOf(service, "certificate"),
                      look: "main",
                    })
                  : rights.signsIn &&
                    OpenPanel(h, {
                      props: { entrance: { id }, to: null, label: texts.services.panel.open, look: "main" },
                    });

      /** What can be done to a machine as it is now, as far as that is known. */
      const actions = Array.filter(
        ["reboot", "shutdown", "start"] as const,
        (action) => Array.contains(rights.actions, action) && isUseful(action, machine),
      );
      const menu = ServiceMenu(h, {
        props: {
          subject: id,
          // What is done to a machine stands beside the menu, but not what deletes everything on it.
          shown: actions.length,
          entries: [
            ...Array.map(actions, (action) => ({
              name: action,
              label: vocabulary.machineAction[action],
              icon: icons[action],
              success: vocabulary.machineActed[action],
            })),
            has("console") && {
              label: texts.services.parts.console,
              icon: "cloud",
              href: hrefOf(service, "console"),
            },
            ...Array.map(rights.deeds, ({ label, name }) => ({
              label: words.translate(label),
              icon: "gear" as const,
              href: deedOf(service, { deed: name }),
            })),
            Array.contains(rights.actions, "reinstall") && {
              label: vocabulary.machineAction.reinstall,
              icon: "undo",
              href: deedOf(service, { do: "reinstall" }),
              isBad: true,
            },
            has("plan") && { label: pieces.changePlan, icon: "plan", href: hrefOf(service, "plan") },
            domain !== null &&
              rights.addsDomains && {
                label: texts.titles.NewSiteDomain,
                icon: "domain",
                href: CustomerRoute.NewSiteDomain.href({ params: { domain } }),
              },
            rights.renews && {
              label: texts.products.renew,
              icon: "renew",
              href: CustomerRoute.Renewals.href({ search: { renew: [id] } }),
            },
            may("support") && {
              label: texts.titles.NewTicket,
              icon: "ticket",
              href: CustomerRoute.NewTicket.href({ search: { service: id } }),
            },
            has("cancel") && {
              label: texts.services.cancel.title,
              icon: "close",
              isBad: true,
              href: hrefOf(service, "cancel"),
            },
          ],
        },
      });

      const reason =
        suspension !== null &&
        (suspension._tag === "Overdue" && owed !== null && owed.number !== null
          ? own.overdue(owed.number)
          : Suspension.match(suspension, messages.suspension));
      const plan: readonly [string, string | null] = [
        texts.home.plan,
        domain === null || parent !== null ? null : planOf(words, service),
      ];
      const figures =
        status === "suspended"
          ? Figures(h, [
              plan,
              [own.suspended, dayOf(suspendedOn)],
              [own.reason, reason !== false ? h.span.class("late").children(reason) : null],
              [own.toPay, owed === null ? null : format.money(owed.balance)],
              [
                messages.common.payMethods.method,
                outlook === null || outlook.method === null ? null : Charged(h, words, outlook.method, words.today),
              ],
              [own.resumes, service.runsOncePaid ? own.runsOncePaid : dayOf(service.resumesOn)],
              [own.deletion, dayOf(deletedOn)],
            ])
          : isEnding
            ? Figures(h, [
                plan,
                [own.asked, Moment(h, words, cancellation.askedAt)],
                [own.ends, dayOf(lastDay)],
                [own.deletion, dayOf(deletedOn)],
                [own.reason, cancellation.reason],
              ])
            : isAstray && look !== null
              ? Figures(h, [
                  plan,
                  [own.server, server === null ? null : format.host(server.hostname)],
                  [
                    texts.services.checks.wrong,
                    h.span
                      .class("late")
                      .children(
                        format.number(Array.countBy(checksOf(words, texts, service, look), ({ isMet }) => !isMet)),
                      ),
                  ],
                  [texts.services.checks.checkedAt, Moment(h, words, look.checkedAt)],
                  [own.deletion, ownEnd === null ? null : dayOf(deletedOn)],
                ])
              : service.keptUntil !== null
                ? Figures(h, [plan, [own.deletion, dayOf(service.keptUntil)]])
                : Figures(h, [
                    plan,
                    [own.server, server === null ? service.location : format.host(server.hostname)],
                    // What a machine has more of is among the ways into it.
                    [own.ip, abilities.machine ? null : addressOf(service)],
                    [texts.home.renewal, outlook === null ? null : dayOf(outlook.day)],
                    [own.deletion, ownEnd === null ? null : dayOf(deletedOn)],
                    [
                      messages.common.payMethods.method,
                      outlook === null || outlook.method === null
                        ? null
                        : Charged(h, words, outlook.method, outlook.day),
                    ],
                    [
                      priceName(texts, visit),
                      !isOpenService(status)
                        ? null
                        : h.div(
                            Prices(h, words, service),
                            later !== null &&
                              newPrice !== null &&
                              h.div
                                .class("small faint")
                                .children(messages.common.priceFrom(newPrice, format.day(later.from))),
                          ),
                    ],
                  ]);

      const goesOn = isLive && cancellation === null;
      const certificate = rights.isLooked && look?.certificate._tag === "Shown" ? look.certificate : null;
      const events: ReadonlyArray<Event> = [
        [times.start, service.registeredOn],
        ...Array.map(changes, (change): Event => [times.changed(planOf(words, { ...change, domain })), change.on]),
        [own.suspended, suspendedOn],
        [own.resumes, service.resumesOn],
        ...(goesOn && outlook !== null
          ? [
              [
                (outlook.method === null ? times.due : times.charge)(format.money(outlook.price)),
                outlook.day,
              ] satisfies Event,
            ]
          : []),
        ...(goesOn && renewsAs !== null
          ? [
              [
                messages.common.change.coming(
                  counted(words, words.translate(renewsAs.product.name), renewsAs.quantity),
                ),
                renewsAs.from,
              ] satisfies Event,
            ]
          : []),
        ...(goesOn && later !== null && newPrice !== null
          ? [[texts.products.newPrice(newPrice), later.from] satisfies Event]
          : []),
        [own.ends, isEnding ? lastDay : endsOn],
        [times.paidInFull, goesOn ? completesOn : null],
        [times.certificate, certificate === null ? null : format.dayOf(certificate.validUntil)],
        ...(registration === null || !isLive
          ? []
          : [
              registration.autoRenew
                ? ([times.domainRenews(format.money(registration.recurring)), registration.nextDue] satisfies Event)
                : ([times.domainEnds, registration.expiresOn ?? registration.nextDue] satisfies Event),
            ]),
        [own.deletion, deletedOn],
      ];

      /** What its panel has counted so far. */
      const isCounted = abilities.usage || service.space !== null;
      // Of a machine whose panel says nothing now, there may be nothing else to tell.
      const usage =
        (machine !== null || (has("usage") && (isCounted || service.isMetered))) &&
        Part(
          h,
          {
            title: texts.services.parts.usage,
            more:
              machine !== null
                ? Machine.AsOf(h, words, texts, service, machine)
                : h.a
                    .attrs({
                      href: hrefOf(service, "usage"),
                      "aria-label": messages.common.about(messages.common.seeAll, texts.services.parts.usage),
                    })
                    .children(messages.common.seeAll),
          },
          machine !== null
            ? Machine.Doing(
                h,
                words,
                texts,
                machine,
                Option.getOrNull(AsyncResult.value(h.queries.usage))?.last ?? null,
              )
            : isCounted &&
                Loaded(h, words, h.queries.usage, ({ last }) =>
                  last !== null
                    ? Meters(h, words, texts, last)
                    : rights.space
                      ? SpaceInShort(h, { props: { service } })
                      : h.p.class("faint").children(usageTexts.unknown),
                ),
          service.isMetered &&
            Loaded(h, words, h.queries.metering, ({ cost, limit }) =>
              Facts(h, [
                [metering.untilNow, format.money(cost)],
                [metering.limit, limitIn(words, cost.currency, limit)],
              ]),
            ),
        );

      const access =
        !isWebsite &&
        isLive &&
        (server !== null || service.ip !== "" || service.username !== "" || rights.seesPassword) &&
        Part(
          h,
          {
            title: texts.services.parts.access,
            more:
              has("access") &&
              (rights.password !== null || Array.isReadonlyArrayNonEmpty(rights.shortcuts)) &&
              h.a
                .attrs({
                  href: hrefOf(service, "access"),
                  "aria-label": messages.common.about(messages.common.seeAll, texts.services.parts.access),
                })
                .children(messages.common.seeAll),
          },
          Access(h, words, texts, service, rights.seesPassword),
        );

      const kept = [
        [
          own.parent,
          parent === null
            ? null
            : h.a
                .attr("href", CustomerRoute.Service.href({ params: { id: parent.id } }))
                .children(titleOf(words, { ...parent, quantity: 1 })),
        ],
        ...Array.map(options, (option): [string, string] => [words.translate(option.name), choiceText(words, option)]),
        ...keptFacts(words, service.fields),
        [
          own.order,
          order === null
            ? null
            : may("orders")
              ? h.a.attr("href", CustomerRoute.Order.href({ params: { id: order.id } })).children(order.number)
              : order.number,
        ],
        [messages.common.priceGuaranteedUntil, guarantee],
      ] as const;
      const details =
        Array.some(kept, ([, value]) => value !== null && value !== "") &&
        Part(h, { title: own.details }, Facts(h, kept));

      return Page(h, {
        props: { title, isPrivate: true },
        view: (page) =>
          h.article.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              state,
              actions: [
                first,
                saved !== null &&
                  DownloadButton(h, visit.site, { label: texts.services.backups.downloadLatest, path: saved }),
                ownEnd !== null &&
                  has("plan") &&
                  LinkButton(h, { label: pieces.changePlan, href: hrefOf(service, "plan") }),
                isAstray
                  ? may("services.change") &&
                    LookButton(h, { props: { subject: id, label: pieces.check, success: pieces.checked } })
                  : seenAt !== null &&
                    LinkButton(h, { label: own.visit, href: seenAt }).attrs({
                      rel: "external noopener",
                      target: "_blank",
                    }),
                menu,
              ],
            }),
            isWebsite && Tabs(h, words, texts, rights, service),
            isLive && awaitedChange !== null && AwaitedChange(h, words, texts, rights, awaitedChange, false),
            isLive && ServiceIssues(h, { props: { id } }),
            figures,
            Running(h, { props: { about: id } }),
            Timeline(h, words, isLive ? vocabulary.serviceStatus[status] : null, events),
            isAstray && look !== null && Checks(h, words, texts, service, look),
            isAstray &&
              registration !== null &&
              may("domains.change") &&
              RecordChanges(h, { props: { id: registration.id } }),
            isWebsite && Pieces(h, { props: { service } }),
            rights.seesLicense && License(h, { props: { id } }),
            status === "suspended" &&
              Option.match(AsyncResult.value(h.queries.owed), {
                onNone: () => null,
                onSome: ({ invoices }) =>
                  Array.isReadonlyArrayNonEmpty(invoices) &&
                  Part(h, { title: texts.billing.owed.title }, OwedTable(h, words, texts, invoices)),
              }),
            abilities.machine
              ? h.div
                  .class("columns columns-l")
                  .children(Machine.SignIn(h, words, texts, service, machine, rights), usage)
              : null,
            isLive && sshKey !== null && Machine.Key(h, words, texts, sshKey),
            h.div
              .class("columns columns-l")
              .children(
                ...(abilities.machine
                  ? [Machine.System(h, words, texts, service, machine, rights), details]
                  : [access, usage, History(h, { props: { about: id } }), details]),
              ),
            abilities.machine ? History(h, { props: { about: id } }) : null,
            !isWebsite && parent === null && Addons(h, { props: { id, addons, canAdd: rights.adds } }),
            status === "active" && ServiceFiles(h, { props: { id } }),
            Front(h, {
              key: "reinstall",
              props: {
                title:
                  deeds.do === "reinstall" && Array.contains(rights.actions, "reinstall")
                    ? messages.machine.reinstallQuestion(title)
                    : null,
                name: "do",
              },
              slots: { form: ReinstallForm(h, { props: { service, used: machine?.diskMegabytes ?? null } }) },
            }),
            Front(h, {
              key: "deed",
              props: { title: Option.isNone(asked) ? null : words.translate(asked.value.label), name: inFront },
              slots: {
                form:
                  Option.isSome(asked) &&
                  DeedForm(h, {
                    key: asked.value.name,
                    props: { id: service.id, deed: asked.value, back: hrefOf(service) },
                  }),
              },
            }),
            Front(h, {
              key: "reverse",
              props: {
                title: Option.isNone(named)
                  ? null
                  : messages.common.about(texts.services.machine.reverse, named.value.address),
                name: "reverse",
              },
              slots: {
                form:
                  Option.isSome(named) &&
                  ReverseForm(h, { key: named.value.address, props: { service, about: named.value } }),
              },
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      GetBackups.layer,
      GetUsage.layer,
      GetMachine.layer,
      GetMetering.layer,
      GetOwed.layer,
      ShowPassword.layer,
    ]),
  );
