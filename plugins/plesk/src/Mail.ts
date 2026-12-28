/**
 * The mail of the website of a subscription at Plesk. Everything that has an
 * address is a mail account there, which can have a mailbox, forward, or both.
 *
 * To set something of a mail account, Plesk takes all of it, so what is there
 * already is sent back with what changes.
 */
import { Xml as Elements, Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Predicate, Record, Redacted, Schema } from "effect";
import type { Xml } from "effect/encoding";

import { textsAt, within } from "./Reading.ts";

/** What Plesk is asked and told, as the driver does it. */
export interface Asking {
  readonly one: (operator: string, operation: Xml.Element) => Effect.Effect<unknown, Failure.ModuleError>;
  readonly read: (
    operator: string,
    operation: Xml.Element,
  ) => Effect.Effect<ReadonlyArray<Xml.Element>, Failure.ModuleError>;
}

/** What the schema of Plesk lets a mail account be set to, in this order. */
const parts = [
  "name",
  "cp-access",
  "mailbox",
  "forwarding",
  "alias",
  "autoresponder",
  "password",
  "antivir",
  "outgoing-messages-mbox-limit",
  "description",
] as const;

const { element } = Elements;

const readNumber = Schema.decodeOption(Schema.FiniteFromString);

/** Plesk writes sizes in bytes, and -1 for no limit. */
const megabytesIn = (bytes: string | undefined): number | null =>
  bytes === undefined
    ? null
    : Option.getOrNull(
        pipe(
          readNumber(bytes),
          Option.filter((count) => count >= 0),
          Option.map((count) => count / 2 ** 20),
        ),
      );

const mailboxElement = (megabytes: number | null): Xml.Element =>
  element(
    "mailbox",
    element("enabled", "true"),
    element("quota", megabytes === null ? "-1" : `${megabytes * 2 ** 20}`),
  );
const noMailbox = element("mailbox", element("enabled", "false"));

const passwordElement = (password: Redacted.Redacted): Xml.Element =>
  element("password", element("value", Redacted.value(password)));

const forwardingTo = (targets: ReadonlyArray<string>, isNew = true): Xml.Element =>
  element(
    "forwarding",
    ...(isNew ? [element("enabled", "true")] : []),
    ...Array.map(targets, (target) => element("address", target)),
  );

const nameOf = (account: Xml.Element): string => textsAt(account)["name"] ?? "";
const hasMailbox = (account: Xml.Element): boolean => textsAt(account, "mailbox")["enabled"] === "true";

/** Where a mail account forwards to, if it does. */
const targetsOf = (account: Xml.Element): ReadonlyArray<string> =>
  textsAt(account, "forwarding")["enabled"] === "true"
    ? Array.flatMap(within(account, "forwarding", "address"), (address) => {
        const target = Elements.contentOf(address);
        return Predicate.isString(target) ? [target] : [];
      })
    : [];

const targetsIn = (all: ReadonlyArray<Xml.Element>): Panel.Targets =>
  Record.fromEntries(Array.map(all, (one) => [nameOf(one), targetsOf(one)] as const));

const named = (all: ReadonlyArray<Xml.Element>, name: string) =>
  Array.findFirst(all, (account) => nameOf(account) === name);

/** A mail account as it is, but for these parts. */
const changed = (account: Xml.Element, ...changes: ReadonlyArray<Xml.Element>): Xml.Element =>
  element(
    "mailname",
    ...Array.flatMap(parts, (part) => {
      const change = Array.filter(changes, ({ name }) => name === part);
      if (Array.isReadonlyArrayNonEmpty(change)) return change;
      // Plesk tells of a password only that there is one.
      return part === "password" ? [] : within(account, part);
    }),
  );

const restIn = (rest: Xml.Element | undefined): Panel.Unmatched | null => {
  if (rest === undefined) return null;
  const [forward] = within(rest, "forward");
  if (forward === undefined) return { _tag: "Refused" };
  const mailbox = Elements.contentOf(forward);
  return Predicate.isString(mailbox) ? { _tag: "Kept", mailbox } : null;
};

export const mailOf = (
  { one, read }: Asking,
  /** The ID of the website that an account has for its domain. */
  siteOf: (account: Panel.Mailed) => Effect.Effect<string, Failure.ModuleError>,
): Panel.PanelMail => {
  const accountsAt = (site: string) =>
    Effect.map(
      read(
        "mail",
        element(
          "get_info",
          element("filter", element("site-id", site)),
          element("mailbox"),
          element("mailbox-usage"),
          element("forwarding"),
          element("aliases"),
          element("autoresponder"),
        ),
      ),
      Array.flatMap((result) => within(result, "mailname")),
    );
  const create = (site: string, name: string, ...values: ReadonlyArray<Xml.Element>) =>
    one(
      "mail",
      element(
        "create",
        element("filter", element("site-id", site), element("mailname", element("name", name), ...values)),
      ),
    );
  const update = (how: "add" | "remove" | "set", site: string, account: Xml.Element) =>
    one("mail", element("update", element(how, element("filter", element("site-id", site), account))));
  const remove = (site: string, name: string) =>
    one("mail", element("remove", element("filter", element("site-id", site), element("name", name))));

  return {
    mailboxes: Effect.fn("Plesk.mailboxes")(function* (account) {
      return Array.map(Array.filter(yield* accountsAt(yield* siteOf(account)), hasMailbox), (found) => {
        const { quota, usage } = textsAt(found, "mailbox");
        return {
          address: `${nameOf(found)}@${account.domain}`,
          usedMegabytes: megabytesIn(usage),
          quotaMegabytes: megabytesIn(quota),
          // Plesk suspends whole subscriptions and no single mailbox.
          suspended: false,
        };
      });
    }),
    forwards: (account) =>
      Effect.map(Effect.flatMap(siteOf(account), accountsAt), (all) => Panel.forwardsIn(targetsIn(all))),
    unmatched: Effect.fn("Plesk.unmatched")(function* (account) {
      const results = yield* read(
        "mail",
        element("get_prefs", element("filter", element("site-id", yield* siteOf(account)))),
      );
      return restIn(Array.flatMap(results, (result) => within(result, "prefs", "nonexistent-user"))[0]);
    }),
    addMailbox: Effect.fn("Plesk.addMailbox")(function* (account, { name, password, quotaMegabytes }) {
      const site = yield* siteOf(account);
      const there = Option.filter(named(yield* accountsAt(site), name), (found) => !hasMailbox(found));
      yield* Option.isNone(there)
        ? create(
            site,
            name,
            // Without a number, the plan says how large it is.
            quotaMegabytes === null ? element("mailbox", element("enabled", "true")) : mailboxElement(quotaMegabytes),
            passwordElement(password),
          )
        : // An address that only forwards gets a mailbox, and goes on to forward.
          update("set", site, changed(there.value, mailboxElement(quotaMegabytes), passwordElement(password)));
    }),
    editMailbox: Effect.fn("Plesk.editMailbox")(function* (account, address, { password, quotaMegabytes }) {
      const site = yield* siteOf(account);
      const there = named(yield* accountsAt(site), Panel.mailboxIn(address));
      if (Option.isNone(there)) return yield* Failure.refused("Plesk has no such mailbox.");
      const secret = password === null ? [] : [passwordElement(password)];
      return yield* Effect.asVoid(update("set", site, changed(there.value, mailboxElement(quotaMegabytes), ...secret)));
    }),
    removeMailbox: Effect.fn("Plesk.removeMailbox")(function* (account, address) {
      const site = yield* siteOf(account);
      const name = Panel.mailboxIn(address);
      const targets = Option.match(named(yield* accountsAt(site), name), { onNone: () => [], onSome: targetsOf });
      yield* remove(site, name);
      // What was forwarded besides still is.
      if (Array.isReadonlyArrayNonEmpty(targets)) yield* create(site, name, noMailbox, forwardingTo(targets));
    }),
    changeForwards: Effect.fn("Plesk.changeForwards")(function* (account, change) {
      const site = yield* siteOf(account);
      const all = yield* accountsAt(site);
      yield* Effect.forEach(
        Panel.retargeted(targetsIn(all), change),
        Effect.fnUntraced(function* ({ added, after, mailbox, removed }) {
          const there = named(all, mailbox);
          const name = element("name", mailbox);
          if (Option.isNone(there)) {
            if (Array.isReadonlyArrayNonEmpty(added)) {
              yield* create(site, mailbox, noMailbox, forwardingTo(added));
            }
            return;
          }
          // An address that goes nowhere any more is none.
          if (Array.isReadonlyArrayEmpty(after) && !hasMailbox(there.value)) {
            yield* remove(site, mailbox);
            return;
          }
          if (Array.isReadonlyArrayNonEmpty(added)) {
            yield* update("add", site, element("mailname", name, forwardingTo(added)));
          }
          if (Array.isReadonlyArrayNonEmpty(removed)) {
            yield* update("remove", site, element("mailname", name, forwardingTo(removed, false)));
          }
        }),
        { discard: true },
      );
    }),
    fates: ["Refused", "Kept"],
    setUnmatched: Effect.fn("Plesk.setUnmatched")(function* (account, unmatched) {
      if (unmatched._tag === "Discarded") return yield* Failure.unsupported("Plesk discards no mail.");
      const rest = unmatched._tag === "Refused" ? element("reject") : element("forward", unmatched.mailbox);
      return yield* Effect.asVoid(
        one(
          "mail",
          element(
            "set_prefs",
            element("filter", element("site-id", yield* siteOf(account))),
            element("prefs", element("nonexistent-user", rest)),
          ),
        ),
      );
    }),
  };
};
