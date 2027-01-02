/**
 * Pages that a plugin brings: what they show and what somebody can do there.
 * A plugin describes them, and wsctl draws them as it draws its own, so they
 * fit every screen, and nothing of a plugin is markup or a script. Whoever may
 * not see one does not find it, and programs read it with the API.
 *
 * @since 0.1.0
 */
import { Effect, Record } from "effect";

import type { AdminId, CustomerId } from "#domain/Ids";
import type { Permission } from "#domain/Permission";
import type { PageArea } from "#domain/PluginPages";
import type { ContactPermission } from "#domain/Vocabulary";
import type { Failure } from "#server/database/Database";
import type { Lent } from "#server/modules/Connector";
import type { ModuleError } from "#server/modules/ModuleError";

import type { ConnectorKind, DeedKind, PageKind, Services, Viewed } from "./Kinds.ts";
import type { Part, Shown } from "./Part.ts";

export { PageArea } from "#domain/PluginPages";
export type { Viewed } from "./Kinds.ts";

/**
 * What a page for staff is told of whoever looks at it.
 *
 * @since 0.1.0
 */
export type ToStaff = Omit<Viewed, "customerId" | "id" | "who"> & { readonly adminId: AdminId };

/**
 * What a page for customers is told of whoever looks at it: a person in the
 * account, or an administrator who is there for them.
 *
 * @since 0.1.0
 */
export type ToCustomers = Omit<Viewed, "customerId" | "id"> & { readonly customerId: CustomerId };

/**
 * What a page may use: what every module may, and the connector that it names
 * with `by`.
 *
 * @since 0.1.0
 */
export type Uses<By> = Services | ([By] extends [ConnectorKind] ? Lent : never);

/**
 * What is written down of a page, and of a section. `parts` are what it shows,
 * from top to bottom, and `read` says what is in each of them at the moment,
 * or null if there is nothing to show. It has ten seconds. `deeds` are what
 * somebody can do there.
 *
 * @since 0.1.0
 */
export interface Written<
  Needs,
  Parts extends Readonly<Record<string, Part>>,
  Deeds extends Readonly<Record<string, DeedKind<Needs, Told, Uses<By>>>>,
  By extends ConnectorKind | null,
  Told,
> {
  /** What somebody has to be allowed to do to see it. */
  readonly needs: Needs;
  /** The connector of the plugin through which it speaks to another system. It is there only while that is in use. */
  readonly by?: By;
  readonly parts: Parts;
  readonly deeds?: Deeds;
  readonly read: (viewed: Told) => Effect.Effect<Shown<Parts> | null, ModuleError | Failure, Uses<NoInfer<By>>>;
}

/**
 * What has been written down of a page, from which it follows what words it needs.
 *
 * @since 0.1.0
 */
export interface Worded<Parts, Deeds> {
  readonly written: { readonly parts: Parts; readonly deeds?: Deeds };
}

/**
 * What pages and sections have alike as wsctl takes them, for whom it knows
 * more of whoever looks than `known` lets through.
 *
 * @since 0.1.0
 * @internal
 */
export const described = <
  Needs,
  Parts extends Readonly<Record<string, Part>>,
  Deeds extends Readonly<Record<string, DeedKind<Needs, Told, Uses<By>>>>,
  By extends ConnectorKind | null,
  Told,
>(
  { by, deeds, needs, parts, read }: Written<Needs, Parts, Deeds, By, Told>,
  known: (viewed: Viewed) => Effect.Effect<Told>,
) => ({
  needs,
  by: by ?? null,
  parts,
  deeds: Record.map(deeds ?? {}, (deed: DeedKind<Needs, Told, Uses<By>>): DeedKind<Needs> => ({
    ...deed,
    does: (viewed, row, filled) => Effect.flatMap(known(viewed), (told) => deed.does(told, row, filled)),
  })),
  read: (viewed: Viewed) => Effect.flatMap(known(viewed), read),
});

/**
 * What a page is never told, as wsctl asks each where it belongs.
 *
 * @since 0.1.0
 * @internal
 */
export const astray = Effect.die(new TypeError("A page was asked for in another place than its own."));

/**
 * A page for staff. They find it under **Plugin pages** in the menu. `needs` is
 * a permission of wsctl, which roles grant.
 *
 * @since 0.1.0
 */
export const forStaff = <
  const Parts extends Readonly<Record<string, Part>>,
  Deeds extends Readonly<Record<string, DeedKind<Permission, ToStaff, Uses<By>>>> = {},
  By extends ConnectorKind | null = null,
>(
  page: Written<Permission, Parts, Deeds, By, ToStaff>,
): PageKind & Worded<Parts, Deeds> => ({
  ...described(page, ({ language, timeZone, today, who }) =>
    who._tag === "Admin" ? Effect.succeed({ adminId: who.id, language, timeZone, today }) : astray,
  ),
  side: "staff",
  written: page,
});

/**
 * A page for customers, in an `area` of their menu. `needs` is what an owner
 * lets a member do. Members who get to one website only do not see it.
 *
 * @since 0.1.0
 */
export const forCustomers = <
  const Parts extends Readonly<Record<string, Part>>,
  Deeds extends Readonly<Record<string, DeedKind<ContactPermission, ToCustomers, Uses<By>>>> = {},
  By extends ConnectorKind | null = null,
>({
  area,
  ...page
}: Written<ContactPermission, Parts, Deeds, By, ToCustomers> & { readonly area: PageArea }): PageKind &
  Worded<Parts, Deeds> => ({
  ...described(page, ({ customerId, language, timeZone, today, who }) =>
    customerId === null ? astray : Effect.succeed({ customerId, language, timeZone, today, who }),
  ),
  side: "customer",
  area,
  written: page,
});
