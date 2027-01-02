/** The certificate that a service is for: what has to be done until it is there, and what its customer does with it then. */
import { Array, Match, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { DownloadButton, LinkButton } from "#components/Button";
import { Copyable } from "#components/Copyable";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import * as Revealed from "#components/Revealed";
import { Facts, Status } from "#components/Show";
import { ServiceBadge } from "#components/Status";
import { Words, type Wording } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { OwnServiceView } from "#domain/Services";
import type { CertificateRun, Proof, SiteCertificates } from "#domain/SiteCertificates";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { addresses, commands } from "../../Client.ts";
import { ServicePartSearch } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { hrefOf } from "./Address.ts";
import { CertificateForm, CertificatePlaceForm } from "./CertificateForm.ts";
import { Tabs, titleOf } from "./Frame.ts";
import { GetCertificate } from "./Queries.ts";
import { rightsOf } from "./Rights.ts";

const asking = { ...commands, group: "services" } as const;

class CheckCertificate extends UiHttpApi.CommandService<CheckCertificate>()("customer/CheckCertificate", {
  ...asking,
  endpoint: "checkCertificate",
}) {}
class GiveUpCertificate extends UiHttpApi.CommandService<GiveUpCertificate>()("customer/GiveUpCertificate", {
  ...asking,
  endpoint: "giveUpCertificate",
}) {}
class ShowCertificateKey extends UiHttpApi.CommandService<ShowCertificateKey>()("customer/ShowCertificateKey", {
  ...asking,
  endpoint: "showCertificateKey",
  invalidates: () => [],
}) {}

const CheckButton = Action.make("CheckCertificate", ServiceId, {
  command: CheckCertificate,
  args: (id) => ({ params: { id } }),
});
const GiveUpButton = Action.make("GiveUpCertificate", ServiceId, {
  command: GiveUpCertificate,
  args: (id) => ({ params: { id } }),
});
const CertificateKey = Revealed.make("CertificateKey", ServiceId, {
  command: ShowCertificateKey,
  args: (id) => ({ params: { id } }),
  secretOf: ({ key }) => key,
});

/** Whether somebody has to do something before it goes on. */
const isWaiting = ({ isEntered, proofs }: CertificateRun): boolean =>
  !isEntered && Array.isReadonlyArrayNonEmpty(proofs);

/** What one knows first: whether it is there, or what keeps it. */
const Standing = <M>(
  h: Html.H<M>,
  { format, today }: Pick<Wording, "format" | "today">,
  { services: { certificate: own } }: CustomerTexts,
  { current, run }: SiteCertificates,
) => {
  if (run !== null && run.step === "refused") return Status(h, "bad", own.states.refused);
  if (run !== null) return Status(h, "warn", isWaiting(run) ? own.states.waiting : own.states.issuing);
  if (current === null) return null;
  return format.dayOf(current.validUntil) < today
    ? Status(h, "bad", own.states.expired)
    : Status(h, "good", own.states.valid);
};

/** What somebody enters, puts somewhere or opens, as they need it there. */
const proofFacts = <M>(h: Html.H<M>, { services: { certificate: own } }: CustomerTexts, proof: Proof) => {
  const copied = (about: string, text: string) => Copyable(h, { key: about, props: { text, about } });
  return Match.valueTags(proof, {
    Record: ({ host, type, value }) =>
      Facts(h, [
        [own.record.type, type],
        [own.record.host, copied(own.record.host, host)],
        [own.record.value, copied(own.record.value, value)],
      ]),
    File: ({ address, content }) =>
      Facts(h, [
        [own.file.address, copied(own.file.address, address)],
        [own.file.content, copied(own.file.content, content)],
      ]),
    Mail: ({ address }) => Facts(h, [[own.mailTo, address]]),
  });
};

/** What has to be done for a certificate that is on its way, or that wsctl has done it. */
const Proving = <M>(h: Html.H<M>, words: Wording, texts: CustomerTexts, id: ServiceId, run: CertificateRun) => {
  const { certificate: own } = texts.services;
  return Part(
    h,
    { title: own.proof },
    run.isEntered && h.p(own.entered),
    h.div.class("stack stack-l").children(
      ...Array.map(run.proofs, (proof, index) =>
        h.section
          .key(`${index}`)
          .class("stack")
          .children(h.h3(words.format.host(proof.name)), proofFacts(h, texts, proof)),
      ),
    ),
    h.div.class("row").children(
      isWaiting(run) &&
        CheckButton(h, { props: { subject: id, label: own.check, look: "main", success: own.checked } }),
      GiveUpButton(h, {
        props: { subject: id, label: own.giveUp, doubt: { question: own.giveUpQuestion }, success: own.givenUp },
      }),
    ),
  );
};

export const Certificate = Html.component({
  name: "Certificate",
  props: Schema.Struct({ service: OwnServiceView, form: Schema.NullOr(ServicePartSearch.fields.form.schema) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    certificate: { query: GetCertificate, args: ({ props: { service } }) => ({ params: { id: service.id } }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { certificate: own, parts, pieces } = texts.services;
      const { form, service } = h.props;
      const { id, status } = service;
      const rights = rightsOf(visit, service);
      const name = titleOf(words, service);
      const known = Option.getOrNull(AsyncResult.value(h.queries.certificate));
      const current = known?.current ?? null;
      const orders = rights.edits && known !== null && known.way !== null;
      const places = rights.edits && known !== null && current !== null && current.hasKey && known.run === null;

      return Page(h, {
        props: { title: parts.certificate, headTitle: messages.common.about(parts.certificate, name), isPrivate: true },
        view: (page) =>
          h.article.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              state: rights.edits ? known !== null && Standing(h, words, texts, known) : ServiceBadge(h, words, status),
              actions: [
                current !== null &&
                  DownloadButton(h, visit.site, {
                    label: own.download,
                    path: addresses.services.certificateFile({ params: { id } }),
                  }),
                places &&
                  Array.isReadonlyArrayNonEmpty(known.places) &&
                  LinkButton(h, { label: own.install, href: hrefOf(service, "certificate", { form: "place" }) }),
                orders &&
                  current !== null &&
                  LinkButton(h, { label: own.again, href: hrefOf(service, "certificate", { form: "certificate" }) }),
              ],
            }),
            service.isWebsite && Tabs(h, words, texts, rights, service, "certificate"),
            Loaded(h, words, h.queries.certificate, (found) => {
              const { offer, renewsAt, run } = found;
              return h.div.class("stack stack-l").children(
                run !== null && run.step === "proving" && rights.edits && Proving(h, words, texts, id, run),
                current !== null &&
                  Facts(h, [
                    [own.names, format.list(Array.map(current.names, format.host))],
                    [own.product, offer.name],
                    [own.issuer, current.issuer],
                    [own.validFrom, format.moment(current.validFrom)],
                    [own.validUntil, format.moment(current.validUntil)],
                    [own.next, renewsAt === null ? null : format.day(format.dayOf(renewsAt))],
                    [own.place, current.installedAt === null ? null : format.host(current.installedAt)],
                    [
                      own.key,
                      current.hasKey ? CertificateKey(h, { props: { id, label: pieces.show, object: own.key } }) : null,
                    ],
                  ]),
                current === null && orders && CertificateForm(h, { props: { service, found } }),
                current !== null &&
                  Front(h, {
                    props: {
                      title:
                        form === "certificate" && orders ? own.again : form === "place" && places ? own.install : null,
                      name: "form",
                    },
                    slots: {
                      form:
                        form === "place"
                          ? CertificatePlaceForm(h, { props: { service, found } })
                          : CertificateForm(h, { props: { service, found } }),
                    },
                  }),
              );
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      GetCertificate.layer,
      CheckCertificate.layer,
      GiveUpCertificate.layer,
      ShowCertificateKey.layer,
    ]),
  );
