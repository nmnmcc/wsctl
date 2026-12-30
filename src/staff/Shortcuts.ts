/** The keys that do the same on every page, and the list of them that opens in front of it. */
import { Array, String } from "effect";
import type { Html } from "effect/ui/html";

import { IconButton } from "#components/Button";
import { barKey } from "#components/Several";
import type { Wording } from "#components/Words";
import type { StaffSession } from "#domain/Access";
import { hasCommandKey, type System } from "#domain/Sessions";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import * as Navigation from "./Navigation.ts";
import { StaffRoute } from "./routes.ts";

/** Where keys lead from a page. */
export const leadingFor = (session: Navigation.Session, route: StaffRoute) => {
  const { entered, made } = Navigation.madeBy(session, route);
  return Array.flatMap([...made, ...entered, ...Navigation.jumpsFor(session)], ({ href, keys, tag }) =>
    keys === undefined ? [] : [{ keys, tag, href }],
  );
};

/** How a key is written on the keyboard. */
export const caps = (keys: ReadonlyArray<string> = []): string => Array.join(Array.map(keys, String.toUpperCase), " ");

/** The two keys, as they are written, of which the first is the one for commands. wsctl hears both, whatever the keyboard has. */
const commandKeys = (texts: StaffTexts, system: System | null, key: string) =>
  [hasCommandKey(system) ? "⌘" : texts.frame.keys.control, key] as const;

/** The same where there is only room for a line of text. */
export const withCommand = (texts: StaffTexts, system: System | null, key: string): string =>
  Array.join(commandKeys(texts, system, key), " ");

/** What keys do on the page alone that somebody is on, each with its name. A list of tickets has one of them beside it. */
const onlyHere = ({ overview, sales, support, titles }: StaffTexts, route: StaffRoute) => {
  const { _tag: tag } = route;
  const { bill, merge, pin, plan, reply, watch } = Navigation.ticketKeys;
  if (tag === "Ticket" || (route._tag === "Tickets" && route.search.as === undefined)) {
    return {
      title: titles.Ticket,
      rows: [
        [support.ticket.answer, reply],
        [overview.notices.watch, watch],
        [support.tickets.deeds.pin, pin],
        [support.plans.add, plan],
        [support.merging.title, merge],
        [titles.NewBillable, bill],
      ],
    } as const;
  }
  return tag === "Order" || tag === "Orders"
    ? ({
        title: titles.Order,
        rows: [
          [sales.order.accept, "a"],
          [sales.order.refuse, "r"],
        ],
      } as const)
    : null;
};

/** What the keys do that are pressed together or after each other, and other keys that do the same, as long as any does. */
const Row = <M>(h: Html.H<M>, name: string, ...ways: ReadonlyArray<ReadonlyArray<string>>) =>
  Array.isReadonlyArrayNonEmpty(ways) &&
  h.div
    .key(name)
    .children(
      h.dt(name),
      ...Array.map(ways, (keys) =>
        h.dd.key(Array.join(keys, " ")).children(...Array.map(keys, (key) => h.kbd.key(key).children(key))),
      ),
    );

export const KeyList = <M>(
  h: Html.H<M>,
  { messages: { common } }: Wording,
  texts: StaffTexts,
  { route, session }: { readonly route: StaffRoute; readonly session: StaffSession },
  { isOpen, onClosed }: { readonly isOpen: boolean; readonly onClosed: M },
) => {
  const { keys } = texts.frame;
  const { entered, made } = Navigation.madeBy(session, route);
  const here = onlyHere(texts, route);
  const command = (key: string) => commandKeys(texts, session.system, key);
  /** Keys that are pressed alone, or after each other, for whoever has not switched them off. */
  const single = (...pressed: ReadonlyArray<string>) => (session.singleKeys ? [pressed] : []);
  const leading = (all: ReadonlyArray<Pick<Navigation.Making, "keys" | "tag">>) =>
    Array.flatMap(all, ({ keys: pressed, tag }) =>
      pressed === undefined ? [] : [Row(h, texts.titles[tag], ...single(...Array.map(pressed, String.toUpperCase)))],
    );
  return h.dialog
    .class("panel")
    .attr("aria-label", keys.title)
    .modal(isOpen)
    .on("cancel", onClosed)
    .children(
      h.div
        .class("front-head")
        .children(
          h.h2(keys.title),
          IconButton(h, { icon: "close", label: common.close, isBare: true, onPress: onClosed }),
        ),
      h.div
        .class("shortcuts")
        .children(
          h.section.children(
            h.h3(keys.list),
            h.dl.children(
              Row(h, keys.next, ...single("J"), ["↓"]),
              Row(h, keys.previous, ...single("K"), ["↑"]),
              Row(h, keys.ends, ["Home"], ["End"]),
              Row(h, keys.open, ["Enter"]),
              Row(h, keys.tick, ...single("X")),
              Row(h, keys.range, ...single("⇧", "X")),
              Row(h, common.several.deed, ...single(barKey)),
              Row(h, texts.overview.queue.assign, ...single("A")),
              Row(h, common.undo, ...single("Z")),
            ),
          ),
          h.section.children(
            h.h3(keys.everywhere),
            h.dl.children(
              Row(h, texts.search.label, command("K"), ...single("/")),
              Row(h, keys.send, command("Enter")),
              Row(h, common.close, ["Esc"]),
              ...leading([...made, ...entered]),
              Row(h, keys.title, command("/"), ...single("?")),
            ),
          ),
          here !== null &&
            session.singleKeys &&
            h.section.children(
              h.h3(here.title),
              h.dl.children(...Array.map(here.rows, ([name, key]) => Row(h, name, [String.toUpperCase(key)]))),
            ),
          session.singleKeys &&
            h.section.children(h.h3(keys.jumps), h.dl.children(...leading(Navigation.jumpsFor(session)))),
        ),
      h.p(h.a.attr("href", StaffRoute.Profile.href()).children(texts.profile.own.singleKeys)),
    );
};
