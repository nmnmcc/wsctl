/**
 * Sections that a plugin adds to the pages of wsctl, at the end of the page of
 * a customer, a service, a domain, an invoice or a ticket. Each loads by
 * itself, so a page never waits for a plugin. One that has nothing to show is
 * not there.
 *
 * @since 0.1.0
 */
import { Effect, Schema, Struct } from "effect";

import { CustomerId, DomainId, InvoiceId, ServiceId, TicketId } from "#domain/Ids";
import type { Permission } from "#domain/Permission";
import type { HolderKind } from "#domain/PluginPages";
import type { ContactPermission } from "#domain/Vocabulary";

import type { ConnectorKind, DeedKind, SectionKind, Viewed } from "./Kinds.ts";
import { astray, described, type ToCustomers, type ToStaff, type Uses, type Worded, type Written } from "./Page.ts";
import type { Part } from "./Part.ts";

export { HolderKind } from "#domain/PluginPages";

const ids = {
  Customer: CustomerId,
  Service: ServiceId,
  Domain: DomainId,
  Invoice: InvoiceId,
  Ticket: TicketId,
} as const satisfies Readonly<Record<HolderKind, unknown>>;

/**
 * The record on whose page a section is, as `id`.
 *
 * @since 0.1.0
 */
export interface Held<On extends HolderKind> {
  readonly id: (typeof ids)[On]["Type"];
}

/**
 * What a section for staff is told: who looks, the record, and whose it is. A
 * ticket can be that of somebody without an account.
 *
 * @since 0.1.0
 */
export type OnStaffPage<On extends HolderKind> = ToStaff & Held<On> & { readonly customerId: CustomerId | null };

/**
 * What a section for customers is told: who looks, the record, and the account.
 *
 * @since 0.1.0
 */
export type OnCustomerPage<On extends HolderKind> = ToCustomers & Held<On>;

/** The ID of the record, if it is one of that kind. */
const idOf = <On extends HolderKind>(on: On, { id }: Viewed): Effect.Effect<Held<On>["id"]> => {
  const kind = Struct.get(ids, on);
  return Schema.is(kind)(id) ? Effect.succeed(id) : astray;
};

/**
 * A section on the pages for staff. Who does not see the page does not see it
 * either, and `needs` is what it takes besides.
 *
 * @since 0.1.0
 */
export const forStaff = <
  const On extends HolderKind,
  const Parts extends Readonly<Record<string, Part>>,
  Deeds extends Readonly<Record<string, DeedKind<Permission, OnStaffPage<On>, Uses<By>>>> = {},
  By extends ConnectorKind | null = null,
>(
  on: On,
  section: Written<Permission, Parts, Deeds, By, OnStaffPage<On>>,
): SectionKind & Worded<Parts, Deeds> => ({
  ...described(section, (viewed) => {
    const { who, ...told } = viewed;
    return who._tag === "Admin" ? Effect.map(idOf(on, viewed), (id) => ({ ...told, adminId: who.id, id })) : astray;
  }),
  side: "staff",
  on,
  written: section,
});

/**
 * A section on the pages for customers. A member of an account finds it on what
 * they get to there, and `needs` is what it takes besides.
 *
 * @since 0.1.0
 */
export const forCustomers = <
  const On extends HolderKind,
  const Parts extends Readonly<Record<string, Part>>,
  Deeds extends Readonly<Record<string, DeedKind<ContactPermission, OnCustomerPage<On>, Uses<By>>>> = {},
  By extends ConnectorKind | null = null,
>(
  on: On,
  section: Written<ContactPermission, Parts, Deeds, By, OnCustomerPage<On>>,
): SectionKind & Worded<Parts, Deeds> => ({
  ...described(section, (viewed) => {
    const { customerId, ...told } = viewed;
    return customerId === null ? astray : Effect.map(idOf(on, viewed), (id) => ({ ...told, customerId, id }));
  }),
  side: "customer",
  on,
  written: section,
});
