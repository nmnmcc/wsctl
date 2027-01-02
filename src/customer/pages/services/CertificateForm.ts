/** What a customer says of a certificate: for which names it is, how they prove those, and where it goes. */
import { Array, Match, Option, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { rowsFor } from "#components/Control";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Part } from "#components/Record";
import { RegistrantFields, registrantOf } from "#components/Registrant";
import { Facts } from "#components/Show";
import { Words, type Wording } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { OwnServiceView } from "#domain/Services";
import {
  approvers,
  baseOf,
  CertificateOrder,
  CertificatePlacing,
  isFor,
  proofsFor,
  SiteCertificates,
} from "#domain/SiteCertificates";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { hrefOf, visit as going } from "./Address.ts";

class OrderCertificate extends UiHttpApi.CommandService<OrderCertificate>()("customer/OrderCertificate", {
  ...commands,
  group: "services",
  endpoint: "orderCertificate",
}) {}
class PlaceCertificate extends UiHttpApi.CommandService<PlaceCertificate>()("customer/PlaceCertificate", {
  ...commands,
  group: "services",
  endpoint: "placeCertificate",
}) {}

const OrderForm = Form.about("CertificateForm", ServiceId, {
  input: CertificateOrder,
  command: OrderCertificate,
  args: (payload, id) => ({ params: { id }, payload }),
});
const PlaceForm = Form.about("CertificatePlaceForm", ServiceId, {
  input: CertificatePlacing,
  command: PlaceCertificate,
  args: (payload, id) => ({ params: { id }, payload }),
});

type Written = typeof CertificateOrder.Encoded;
type Matter = Written["matter"];

const Message = UiSchema.TaggedEnum({ Ordered: {} });
const props = Schema.Struct({ service: OwnServiceView, found: SiteCertificates });
/** Goes back to the page behind the form. */
const goesBack = ($: { readonly props: typeof props.Type }) =>
  going($.props.service, "certificate").pipe(Command.asNoop);

/** The names that most want: the domain of the service and the same with `www`, which are two, or all that are below it. */
const usualNames = ({ domain, names, offer }: Pick<SiteCertificates, "domain" | "names" | "offer">) => {
  if (domain === null) return [];
  return offer.wildcards === "only" ? [`*.${domain}`] : Array.take([domain, `www.${domain}`], names);
};

/** The mailbox that is asked for if the names are proven by mail. */
const usualApprover = (names: ReadonlyArray<string>, domain: string | null): string => {
  const [first = domain ?? ""] = names;
  return first === "" ? "" : `${approvers[0]}@${baseOf(first)}`;
};

type Places = SiteCertificates["places"];

/** The website that shows one of some names. */
const firstPlace = (places: Places, names: ReadonlyArray<string>) =>
  Option.getOrNull(
    Option.map(
      Array.findFirst(places, ({ domain }) => isFor(names, domain)),
      ({ id }) => id,
    ),
  );

const optionsOf = ({ format }: Pick<Wording, "format">, places: Places) =>
  Array.map(places, ({ domain, id }) => ({ value: id, label: format.host(domain) }));

export const CertificateForm = Html.component({
  name: "CertificateFront",
  props,
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: { Ordered: ($) => $.run(goesBack($)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { certificate: own } = texts.services;
      const { found, service } = h.props;
      const { applicant, current, domain, names: most, offer, places, way } = found;
      const session = visit.session;
      /** One that is issued anew is for the same names, as nothing else was paid for. */
      const kept = way === "reissue" ? current : null;
      const names = kept === null ? usualNames(found) : kept.names;
      const asksWho = offer.validation !== "domain" || applicant === null;
      const blank: Readonly<Record<Matter["_tag"], Matter>> = {
        Names: { _tag: "Names", names },
        Request: { _tag: "Request", request: "" },
      };
      return OrderForm(h, {
        props: {
          subject: service.id,
          initial: {
            matter: blank[kept === null || kept.hasKey ? "Names" : "Request"],
            proof: proofsFor(offer, names)[0] ?? "dns",
            approver: null,
            applicant: asksWho
              ? (applicant ??
                registrantOf({ name: session?.name ?? "", email: session?.email ?? "" }, visit.reading.country))
              : null,
            placeId: firstPlace(places, names),
          },
          success: own.ordered,
        },
        onEmit: { Sent: () => Message.Ordered() },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const { applicant: whom, approver, matter, proof } = form.whole.value;
          const matterCell = fields.cell("matter");
          const written = matter._tag === "Names" ? matter.names : [];
          const proofs = proofsFor(offer, written);
          const proofCell = fields.cell("proof");
          return fields.form(
            fields.segments(
              { path: "matter._tag", value: matter._tag, set: (tag) => matterCell.set(blank[tag]) },
              {
                label: own.key,
                options: [
                  { value: "Names", label: own.keys.made },
                  { value: "Request", label: own.keys.own },
                ],
              },
            ),
            Match.valueTags(matter, {
              Names: (some) =>
                kept === null
                  ? fields.lines(Form.at({ ...matterCell, value: some }, "names"), {
                      label: own.names,
                      hint: own.most(format.number(most)),
                      rows: rowsFor(Math.min(most, 4)),
                    })
                  : Facts(h, [[own.names, format.list(kept.names)]]),
              Request: (some) =>
                fields.area(Form.at({ ...matterCell, value: some }, "request"), {
                  label: own.request,
                  rows: 6,
                }),
            }),
            fields.radios(
              {
                ...proofCell,
                set: (next) => ({
                  ...proofCell.set(next),
                  approver: next === "mail" ? usualApprover(written, domain) : null,
                }),
              },
              { label: own.proof, options: Array.map(proofs, (value) => ({ value, label: own.proofs[value] })) },
            ),
            proof === "mail" &&
              approver !== null &&
              fields.text(
                { ...fields.cell("approver"), value: approver },
                {
                  label: own.approver,
                  hint: format.list(Array.map(approvers, (one) => `${one}@`)),
                  type: "email",
                },
              ),
            matter._tag === "Names" &&
              Array.isReadonlyArrayNonEmpty(places) &&
              fields.optionalSelect(fields.cell("placeId"), {
                label: own.place,
                none: own.elsewhere,
                options: optionsOf(words, places),
              }),
            whom !== null &&
              Part(
                h,
                { title: own.applicant },
                RegistrantFields(h, words, fields, { ...fields.cell("applicant"), value: whom }),
              ),
            current === null ? fields.submit(own.order) : fields.finish(own.order, hrefOf(service, "certificate")),
          );
        },
      });
    },
  })
  .pipe(Component.provide(OrderCertificate.layer));

/** The website at which a certificate is installed that is there. */
export const CertificatePlaceForm = Html.component({
  name: "CertificatePlaceFront",
  props,
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: { Ordered: ($) => $.run(goesBack($)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { certificate: own } = texts.services;
      const { found, service } = h.props;
      const { current, places } = found;
      return PlaceForm(h, {
        props: {
          subject: service.id,
          initial: { placeId: firstPlace(places, current?.names ?? []) },
          success: own.placed,
        },
        onEmit: { Sent: () => Message.Ordered() },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            fields.optionalSelect(fields.cell("placeId"), {
              label: own.place,
              none: own.elsewhere,
              options: optionsOf(words, places),
            }),
            fields.finish(own.install, hrefOf(service, "certificate")),
          );
        },
      });
    },
  })
  .pipe(Component.provide(PlaceCertificate.layer));
