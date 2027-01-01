/** A domain of an account with all that its pages tell its customer, and the staff. */
import { Array, Effect, Option, Order, pipe, Struct } from "effect";

import { type CustomerSession, mayAccess } from "#domain/Access";
import * as Amount from "#domain/Amount";
import { addDays, isAfter } from "#domain/CalendarDate";
import type { StaffDomainView } from "#domain/Domains";
import type { DomainId, ServiceId } from "#domain/Ids";
import { ExpiryMessage } from "#domain/Message";
import type { OwnDomainView } from "#domain/OwnDomains";
import type { HostName } from "#domain/Text";
import { isLiveDomain, OpenDomainStatus } from "#domain/Vocabulary";

import * as CodeLinks from "./CodeLinks.ts";
import { Database } from "./database/Database.ts";
import * as DomainExtras from "./DomainExtras.ts";
import * as DomainOffers from "./DomainOffers.ts";
import * as Domains from "./Domains.ts";
import { Account, asked, ofAccount, Office } from "./Operation.ts";
import * as Outlook from "./Outlook.ts";
import * as OwnServices from "./OwnServices.ts";
import * as Pricing from "./Pricing.ts";
import * as Provisioning from "./Provisioning.ts";
import * as Renewals from "./Renewals.ts";
import * as Services from "./Services.ts";
import * as SiteLeads from "./SiteLeads.ts";
import * as Taxes from "./Taxes.ts";

/** A domain of the account, as far as whoever asks may see what belongs to it. */
export const view = Effect.fn("OwnDomains.view")(function* (session: CustomerSession, id: DomainId) {
  const domain = yield* Domains.view(id);
  const lead = mayAccess(session, "services") ? yield* SiteLeads.awaited(id) : null;
  const website = mayAccess(session, "services") ? yield* OwnServices.websiteOf(domain.name) : null;
  const leadsOn =
    website !== null &&
    mayAccess(session, "services.access") &&
    (yield* Provisioning.abilitiesOf(yield* Services.serviceOf(website.id))).redirects;
  return {
    ...domain,
    outlook: yield* Outlook.ofDomain(session, id),
    owedExtras: yield* Outlook.extrasOf(session, domain),
    late: yield* Renewals.phases(id),
    website,
    redirectsAt: leadsOn ? website.id : null,
    goesOnTo: lead === null ? null : Struct.pick(lead, ["mail", "site", "web"]),
    handover:
      isLiveDomain(domain.status) && mayAccess(session, "domains.transfer")
        ? { offer: yield* DomainOffers.ofDomain(id) }
        : null,
  } satisfies OwnDomainView;
});

/** What the customer is still told of the expiry of a domain, on the days of the settings and when it is lost. */
const noticesAhead = Effect.fnUntraced(function* ({
  expiresOn,
  late,
  status,
}: Pick<StaffDomainView, "expiresOn" | "late" | "status">) {
  if (!isLiveDomain(status) || expiresOn === null) return [];
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const silent = yield* read.query.mailTemplates.findMany({
    columns: { message: true },
    where: { disabled: true, message: { in: [...ExpiryMessage.literals] } },
  });
  const lastDay = Option.match(Array.last(late), { onNone: () => expiresOn, onSome: Struct.get("until") });
  return pipe(
    [
      ...Array.map(settings.domainNoticesBefore, (days) => ({
        message: "DomainExpiring" as const,
        on: addDays(expiresOn, -days),
      })),
      ...Array.map(settings.domainNoticesAfter, (days) => ({
        message: "DomainExpired" as const,
        on: addDays(expiresOn, days),
      })),
      { message: "DomainEnded" as const, on: addDays(lastDay, 1) },
    ],
    Array.filter(
      ({ message, on }) =>
        isAfter(on, today) && on <= addDays(lastDay, 1) && !Array.some(silent, (one) => one.message === message),
    ),
    Array.sortWith(({ on }) => on, Order.String),
  );
});

/** The server on which a service has its account. */
const serverOf = Effect.fnUntraced(function* (id: ServiceId) {
  const { read } = yield* Database;
  const service = yield* read.query.services.findFirst({
    columns: { id: true },
    where: { id },
    with: { server: { columns: { name: true, hostname: true } } },
  });
  return service?.server ?? null;
});

/** The same for staff. */
export const staffView = Effect.fn("OwnDomains.staffView")(function* (id: DomainId) {
  const domain = yield* Domains.staffView(id);
  return yield* ofAccount(domain.customer.id)(
    Effect.gen(function* () {
      const { customer } = yield* Account;
      const website = yield* OwnServices.websiteOf(domain.name);
      const late = yield* Renewals.phases(id);
      const taxed = (yield* Taxes.ofDomains)(domain.name);
      const kept = Array.filter(domain.extras, ({ endsOn, status }) => endsOn === null && status === "active");
      return {
        ...domain,
        late,
        codeLink: yield* CodeLinks.ofDomain(id),
        extrasLeft: Array.map(yield* DomainExtras.offers(id), Struct.pick(["extra", "yearly"])),
        renewal: yield* Pricing.invoiced(yield* Pricing.buyerOf(customer), [
          { amount: domain.recurring.amount, ...taxed },
          ...Array.map(kept, ({ yearly }) => ({ amount: Amount.times(yearly.amount, domain.years), ...taxed })),
        ]),
        isRenewable: Array.some(
          (yield* Renewals.renewable({ domains: [id] })).entries,
          ({ offers }) => offers.length > 0,
        ),
        noticesAhead: yield* noticesAhead({ ...domain, late }),
        coming: yield* Outlook.invoiceOfDomain(id),
        website: website === null ? null : Struct.pick(website, ["id", "product", "domain"]),
        mailServer: website === null ? null : yield* serverOf(website.id),
      } satisfies StaffDomainView;
    }),
  );
});

/**
 * The domain of the account that has a name. One that went away and came back is there more than once: what goes on
 * comes before what has ended, and then the newest.
 */
export const named = Effect.fn("OwnDomains.named")(function* (session: CustomerSession, name: HostName) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const own = { customerId: customer.id, name } as const;
  const latest = { columns: { id: true }, orderBy: { id: "desc" } } as const;
  const open = yield* read.query.domains.findFirst({
    where: { ...own, status: { in: [...OpenDomainStatus.literals] } },
    ...latest,
  });
  const { id } = open ?? (yield* asked(read.query.domains.findFirst({ where: own, ...latest })));
  return yield* view(session, id);
});
