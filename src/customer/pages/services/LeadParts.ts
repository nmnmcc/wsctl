/** Where a domain goes on to that is there for a website: how whoever visits it gets there, and the mail to it. */
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { SelectField } from "#components/Control";
import { Part } from "#components/Record";
import { Settled } from "#components/Settled";
import { Notice } from "#components/Show";
import type { Wording } from "#components/Words";
import type { ServiceId } from "#domain/Ids";
import type { Lead, WebLead } from "#domain/SiteLeads";
import type { HostName } from "#domain/Text";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { CustomerRoute } from "../../routes.ts";

export const LeadParts = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: CustomerTexts,
  {
    asks,
    can,
    lead,
    name,
    onChosen,
    serviceId,
    site,
  }: {
    readonly name: HostName;
    readonly serviceId: ServiceId;
    /** Whether whoever looks may write to the support. */
    readonly asks: boolean;
    /** Which of both the domain is able to. */
    readonly can: { readonly web: boolean; readonly mail: boolean };
    readonly lead: Lead;
    readonly onChosen: (lead: Lead) => M;
    readonly site: HostName;
  },
) => {
  const { newDomain: own } = texts.services;
  const { forwarding, leads } = texts.domains;
  const { mail, web } = lead;
  const host = words.format.host(site);
  const none = { value: "none", label: own.none } as const;
  return [
    // Whoever gets a domain for a website expects to see the website there.
    !can.web &&
      Notice(
        h,
        "warn",
        h.p((can.mail ? own.visitsLost : own.allLost)(words.format.host(name), host)),
        asks &&
          LinkButton(h, {
            label: texts.titles.NewTicket,
            href: CustomerRoute.NewTicket.href({ search: { service: serviceId } }),
          }),
      ),
    Part(
      h,
      { title: leads.title },
      h.div.class("columns columns-s").children(
        SelectField<M, WebLead | "none">(h, words, {
          id: h.id("web"),
          name: "web",
          label: forwarding.kind,
          hint: can.web ? undefined : own.unable,
          isRequired: true,
          value: web ?? "none",
          options: [
            { value: "permanent", label: own.web.permanent, isOff: !can.web },
            { value: "temporary", label: own.web.temporary, isOff: !can.web },
            none,
          ],
          onPick: (picked) => onChosen({ mail, web: picked === "none" ? null : picked }),
        }),
        web !== null && Settled(h, words, { name: "web-target", label: forwarding.target, value: `https://${host}` }),
      ),
    ),
    Part(
      h,
      { title: forwarding.mail },
      h.div.class("columns columns-s").children(
        SelectField<M, "none" | "same">(h, words, {
          id: h.id("mail"),
          name: "mail",
          label: forwarding.kind,
          hint: can.mail ? undefined : own.unable,
          isRequired: true,
          value: mail ? "same" : "none",
          options: [{ value: "same", label: own.mail, isOff: !can.mail }, none],
          onPick: (picked) => onChosen({ web, mail: picked === "same" }),
        }),
        mail && Settled(h, words, { name: "mail-target", label: forwarding.target, value: `@${host}` }),
      ),
    ),
  ] as const;
};
