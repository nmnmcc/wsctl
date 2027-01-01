/** The certificate that a service is for, with what staff need to speak with its supplier. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Facts } from "#components/Show";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { moduleName } from "#localization/Cells";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class GetServiceCertificate extends UiHttpApi.QueryService<GetServiceCertificate>()("staff/GetServiceCertificate", {
  ...queries,
  group: "staffServices",
  endpoint: "certificate",
}) {}

export const ServiceCertificate = Html.component({
  name: "ServiceCertificate",
  props: Schema.Struct({ id: ServiceId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { certificate: { query: GetServiceCertificate, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, naming } = words;
      const { certificate: own } = texts.sales.service;
      const found = Option.getOrNull(AsyncResult.value(h.queries.certificate));
      if (found === null) return h.div();
      const { current, orderUntil, reference, run, supplier, trouble } = found;
      const names = (run ?? current)?.names ?? [];
      return Part(
        h,
        { title: own.title },
        Facts(h, [
          [own.names, format.list(Array.map(names, format.host))],
          [own.state, run === null ? null : own.steps[run.step]],
          [own.supplier, moduleName(supplier, naming)],
          [own.reference, reference],
          [own.trouble, trouble],
          [own.issuer, current === null ? null : current.issuer],
          [own.validUntil, current === null ? null : format.moment(current.validUntil)],
          [own.orderUntil, orderUntil === null ? null : format.moment(orderUntil)],
          [own.place, current === null || current.installedAt === null ? null : format.host(current.installedAt)],
        ]),
      );
    },
  })
  .pipe(Component.provide(GetServiceCertificate.layer));
