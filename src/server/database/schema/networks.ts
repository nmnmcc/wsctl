/** The IP addresses of the operator that services get, and which service has or had which one. */
import { sql } from "drizzle-orm";
import { check, index, primaryKey, snakeCase, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { Schema } from "effect";

import type { IpAssignmentId, IpRangeId, ServerId, ServiceId } from "#domain/Ids";
import { IpAddress } from "#domain/Network";

import { id, instant, ipAddress, json, network } from "../columns.ts";
import { servers } from "./catalog.ts";
import { services } from "./sales.ts";

/** Addresses of one network, from the first to the last that is given out. */
export const ipRanges = snakeCase.table(
  "ip_ranges",
  {
    id: id<IpRangeId>(),
    name: text().notNull(),
    network: network().notNull(),
    gateway: ipAddress().notNull(),
    /** Nothing for the first and the last one that a machine can have. */
    first: ipAddress(),
    last: ipAddress(),
    /** The ends of what is given out, with those that are meant if none was entered. Two ranges never have the same between them. */
    lowest: ipAddress().notNull(),
    highest: ipAddress().notNull(),
    /** Those between them that no service gets by itself. */
    kept: json(Schema.Array(IpAddress)).notNull(),
  },
  (t) => [
    check("ip_ranges_gateway", sql`family(${t.gateway}) = family(${t.network})`),
    check("ip_ranges_first", sql`${t.first} <<= ${t.network}`),
    check("ip_ranges_last", sql`${t.last} <<= ${t.network} and ${t.first} <= ${t.last}`),
  ],
);

/** The servers whose machines get their addresses of a range. */
export const ipRangeServers = snakeCase.table(
  "ip_range_servers",
  {
    rangeId: uuid()
      .$type<IpRangeId>()
      .notNull()
      .references(() => ipRanges.id, { onDelete: "cascade" }),
    serverId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.rangeId, t.serverId] }), index().on(t.serverId)],
);

/** Which service has an address, and which ones had it before. Two never have one at the same time. */
export const ipAssignments = snakeCase.table(
  "ip_assignments",
  {
    id: id<IpAssignmentId>(),
    /** What services had before stays known when the range is deleted. */
    rangeId: uuid()
      .$type<IpRangeId>()
      .references(() => ipRanges.id, { onDelete: "set null" }),
    ip: ipAddress().notNull(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    givenAt: instant().notNull(),
    returnedAt: instant(),
  },
  (t) => [
    uniqueIndex("ip_assignments_ip_taken")
      .on(t.ip)
      .where(sql`${t.returnedAt} is null`),
    index().on(t.ip),
    index().on(t.rangeId),
    index().on(t.serviceId),
    check("ip_assignments_range", sql`${t.returnedAt} is not null or ${t.rangeId} is not null`),
    check("ip_assignments_returned", sql`${t.returnedAt} >= ${t.givenAt}`),
  ],
);
