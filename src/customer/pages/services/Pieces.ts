/** What a website is made of, one part in each row: how each stands, until when, what it costs, and what one does there. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Breaking, Status } from "#components/Show";
import { CertificateBadge, DomainBadge, LeadingBadge, ServiceBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import { ServiceId } from "#domain/Ids";
import { OwnServiceView, type ServiceEntry } from "#domain/Services";
import { addressIn } from "#domain/Site";
import { isLiveDomain, isLiveService, isOpenService } from "#domain/Vocabulary";
import { counted } from "#localization/Counted";

import { addresses } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { priceName, spaceIn } from "../products/Cells.ts";
import { hrefOf } from "./Address.ts";
import { LookButton } from "./Deeds.ts";
import { planOf } from "./Frame.ts";
import { OpenPanel } from "./OpenPanel.ts";
import { GetBackups, GetMail } from "./Queries.ts";
import { partsOf, rightsOf } from "./Rights.ts";
import { sizeOf, usedTogether } from "./Used.ts";

/** How many mailboxes and forwards there are, as soon as the panel has said that. It is no news: alone, nobody knew what it is about. */
const MailboxCount = Html.component({
  name: "MailboxCount",
  props: Schema.Struct({ id: ServiceId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { mail: { query: GetMail, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      return h.span(
        Option.match(AsyncResult.value(h.queries.mail), {
          onNone: () => "–",
          onSome: ({ forwards, mailboxes }) => {
            const used = usedTogether(mailboxes);
            const { format } = words;
            const boxes = texts.services.pieces.mailboxes(
              format.count(mailboxes.length),
              used === null ? null : sizeOf(words, used),
            );
            return Array.isReadonlyArrayNonEmpty(forwards)
              ? format.list([boxes, texts.domains.leads.forwards(format.count(forwards.length))])
              : boxes;
          },
        }),
      );
    },
  })
  .pipe(Component.provide(GetMail.layer));

const About = Schema.Literals(["often", "last", "file"]);

/** What the panel says of the backups, as soon as it has: how often they are made, when the last one was, or that one as a file. */
const BackupFact = Html.component({
  name: "BackupFact",
  props: Schema.Struct({ id: ServiceId, about: About }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { backups: { query: GetBackups, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { backups: own, pieces } = texts.services;
      const { about, id } = h.props;
      const found = Option.getOrNull(AsyncResult.value(h.queries.backups));
      const [last] = found?.backups ?? [];
      const download = (href: string) =>
        h.a
          .attrs({
            href: addressIn(visit.site, href),
            rel: "external",
            download: "",
            "aria-label": words.messages.common.about(own.download, pieces.backups),
          })
          .children(own.download);
      const often = Array.map(found?.turns ?? [], ({ _tag }) => own.turns[_tag]);
      return h.span.children(
        {
          often: () =>
            format.list(often) || (found === null ? "–" : pieces.backupCount(format.count(found.backups.length))),
          last: () => (last === undefined ? "–" : format.moment(last.madeAt)),
          file: () =>
            found === null
              ? null
              : last !== undefined && found.downloads
                ? download(addresses.services.downloadBackup({ params: { id, backup: last.id } }))
                : Array.contains(found.packs, "website") &&
                  download(addresses.services.packBackup({ params: { id, content: "website" } })),
        }[about](),
      );
    },
  })
  .pipe(Component.provide(GetBackups.layer));

const Piece = Schema.TaggedUnion({
  Domain: {},
  Hosting: {},
  Certificate: {},
  Mail: {},
  Backups: {},
  Addon: { index: Schema.Int },
});
type Piece = typeof Piece.Type;

const keyOf = (piece: Piece): string => (piece._tag === "Addon" ? `Addon ${piece.index}` : piece._tag);

export const Pieces = Html.component({
  name: "Pieces",
  props: Schema.Struct({ service: OwnServiceView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, visit, words } = h.reads;
    const { format, messages, translate } = words;
    const { pieces: own } = texts.services;
    const { service } = h.props;
    const { addons, cancellation, domain, id, look, registration } = service;
    /** The last day of everything that ends with the website. The domain has its own. */
    const lastDay = isLiveService(service.status) && cancellation !== null ? cancellation.endsOn : null;
    /** What stands beside everything that is off with the website while that is suspended. */
    const halted = service.status === "suspended" ? service.suspendedOn : null;
    const isHalted = service.status === "suspended";
    const ending = isHalted
      ? ServiceBadge(h, words, service.status)
      : lastDay === null
        ? null
        : Status(h, "warn", texts.services.service.asked);
    const rights = rightsOf(visit, service);
    const parts = partsOf(rights, service);
    const { may } = rights;
    const seen = rights.isLooked ? look : null;

    const pieces: ReadonlyArray<Piece> = [
      Piece.cases.Domain.make({}),
      Piece.cases.Hosting.make({}),
      ...(seen === null ? [] : [Piece.cases.Certificate.make({})]),
      ...(Array.contains(parts, "mail") ? [Piece.cases.Mail.make({})] : []),
      ...(rights.backups || Array.contains(rights.shortcuts, "backups") ? [Piece.cases.Backups.make({})] : []),
      ...Array.map(addons, (_, index) => Piece.cases.Addon.make({ index })),
    ];
    const addonIn = ({ index }: Extract<Piece, { readonly _tag: "Addon" }>) =>
      Option.getOrNull(Array.get(addons, index));

    const until = (day: CalendarDate | null) => day !== null && own.until(format.day(day));
    const price = ({ cycle, recurring, status }: Pick<ServiceEntry, "cycle" | "recurring" | "status">) =>
      isOpenService(status) && recurring.amount > 0 && texts.store.price[cycle](format.money(recurring));

    const name = (piece: Piece) =>
      Piece.match(piece, {
        Domain: () => own.domain,
        Hosting: () => own.hosting,
        Certificate: () => own.certificate,
        Mail: () => own.mail,
        Backups: () => own.backups,
        Addon: () => own.addon,
      });
    const contents = (piece: Piece) =>
      Piece.match(piece, {
        Domain: () =>
          registration !== null && may("domains")
            ? h.a
                .attr("href", CustomerRoute.Domain.href({ params: { name: registration.name } }))
                .children(Breaking(h, format.host(registration.name)))
            : domain !== null && Breaking(h, format.host(domain)),
        Hosting: () => {
          const space = spaceIn(words, texts, service.space);
          const plan = planOf(words, service);
          return space === null ? plan : own.plan(plan, space);
        },
        Certificate: () => seen !== null && seen.certificate._tag === "Shown" && seen.certificate.issuer,
        Mail: () => (rights.mail ? MailboxCount(h, { key: keyOf(piece), props: { id } }) : null),
        Backups: () => (rights.backups ? BackupFact(h, { key: `often ${id}`, props: { id, about: "often" } }) : null),
        Addon: (which) => {
          const addon = addonIn(which);
          return (
            addon !== null &&
            h.a
              .attr("href", CustomerRoute.Service.href({ params: { id: addon.id } }))
              .children(counted(words, translate(addon.product), addon.quantity))
          );
        },
      });
    const state = (piece: Piece) =>
      Piece.match(piece, {
        // Where it leads matters more than how it stands, as long as it is there.
        Domain: () =>
          lastDay !== null && registration !== null
            ? Status(
                h,
                registration.autoRenew ? "good" : "warn",
                registration.autoRenew ? texts.renewals.automatic : texts.services.times.domainEnds,
              )
            : seen !== null
              ? LeadingBadge(h, words, seen.leading)
              : registration !== null && DomainBadge(h, words, registration.status),
        Hosting: () => ending ?? ServiceBadge(h, words, service.status),
        Certificate: () => seen !== null && CertificateBadge(h, words, seen.certificateState),
        Mail: () => ending,
        Backups: () => ending,
        Addon: (which) => {
          const addon = addonIn(which);
          return addon !== null && (ending ?? ServiceBadge(h, words, addon.status));
        },
      });
    const since = halted !== null && format.day(halted);
    const day = (piece: Piece) =>
      Piece.match(piece, {
        Domain: () => registration !== null && until(registration.expiresOn ?? registration.nextDue),
        Hosting: () => (isHalted ? since : until(lastDay ?? service.nextDue)),
        Certificate: () =>
          seen !== null && seen.certificate._tag === "Shown" && until(format.dayOf(seen.certificate.validUntil)),
        Mail: () => (isHalted ? since : until(lastDay)),
        Backups: () =>
          isHalted
            ? since
            : lastDay !== null
              ? until(lastDay)
              : rights.backups && BackupFact(h, { key: `last ${id}`, props: { id, about: "last" } }),
        Addon: (which) => until(lastDay ?? addonIn(which)?.nextDue ?? null),
      });
    const cost = (piece: Piece) =>
      Piece.match(piece, {
        Domain: () =>
          registration !== null &&
          (registration.inclusion !== null
            ? messages.invoice.includedWith(translate(registration.inclusion.service.product))
            : registration.years === 1
              ? texts.store.price.annually(format.money(registration.recurring))
              : texts.products.perYears(format.money(registration.recurring), format.number(registration.years))),
        Hosting: () => price(service),
        Certificate: () => null,
        Mail: () => null,
        Backups: () => null,
        Addon: (which) => {
          const addon = addonIn(which);
          return addon !== null && price(addon);
        },
      });
    const link = (label: string, href: string, piece: Piece) =>
      h.a.attrs({ href, "aria-label": messages.common.about(label, name(piece)) }).children(label);
    const deed = (piece: Piece) =>
      Piece.match(piece, {
        Domain: () =>
          registration !== null &&
          isLiveDomain(registration.status) &&
          may("orders") &&
          link(texts.products.renew, CustomerRoute.Renewals.href({ search: { renew: [registration.id] } }), piece),
        Hosting: () => Array.contains(parts, "plan") && link(own.changePlan, hrefOf(service, "plan"), piece),
        Certificate: () =>
          may("services.change") &&
          LookButton(h, {
            key: keyOf(piece),
            props: { subject: id, label: own.check, look: "text", success: own.checked, object: name(piece) },
          }),
        Mail: () => !isHalted && link(own.show, hrefOf(service, "mail"), piece),
        Backups: () =>
          isHalted
            ? BackupFact(h, { key: `file ${id}`, props: { id, about: "file" } })
            : rights.backups
              ? link(own.show, hrefOf(service, "backups"), piece)
              : OpenPanel(h, {
                  key: keyOf(piece),
                  props: { entrance: { id }, to: "backups", label: own.open, look: "text", object: name(piece) },
                }),
        Addon: () => null,
      });

    const adds = rights.adds && Array.contains(parts, "plan");
    return Part(
      h,
      {
        title: own.title,
        more: adds && h.a.attr("href", hrefOf(service, "plan")).children(texts.services.addons.available),
      },
      Table(h, words, {
        rows: pieces,
        key: keyOf,
        empty: { add: null },
        columns: [
          { name: own.piece, cell: name },
          { name: own.contents, cell: contents },
          { name: texts.services.list.status, cell: state },
          { name: own.date, cell: day },
          { name: priceName(texts, visit), cell: cost, isNumber: true },
          { name: null, cell: deed },
        ],
      }),
    );
  },
});
