/** What the operator does at a payment provider so that it tells wsctl of payments, if wsctl does not do it by itself. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import { BareNotice } from "#components/Show";
import { Unfold } from "#components/Unfold";
import type { Wording } from "#components/Words";
import { type ModuleView, notificationsPath, type Subscribing } from "#domain/Modules";
import { addressIn, type SiteView } from "#domain/Site";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

export const Notifying = <M>(
  h: Html.H<M>,
  {
    texts: { setup },
    visit,
    words,
  }: { readonly texts: StaffTexts; readonly visit: { readonly site: Pick<SiteView, "url"> }; readonly words: Wording },
  { label, name, secrets, settings }: Pick<ModuleView, "label" | "name" | "secrets" | "settings">,
  { before, events, isArranged }: Subscribing,
) => {
  const own = setup.modules;
  const provider = words.translate(label);
  // A provider that sends all of its events has none to choose.
  const byHand = [
    h.p(own.address(provider)),
    h.p(Copyable(h, { key: "address", props: { text: addressIn(visit.site, notificationsPath(name)) } })),
    Array.isReadonlyArrayNonEmpty(events) && h.p(own.events),
    Array.isReadonlyArrayNonEmpty(events) &&
      h.ul(
        ...Array.map(events, (event) => h.li.key(event).children(Copyable(h, { key: event, props: { text: event } }))),
      ),
  ] as const;
  // What is there already stays, also where a form shows nothing of it.
  const isThere = Array.contains(secrets, before) || (settings?.[before] ?? "") !== "";
  return BareNotice(h, "info")
    .class("stack")
    .children(
      h.p(h.strong(own.notifications)),
      ...(isArranged && !isThere ? [h.p(own.arranged(provider)), Unfold(h, own.byHand, ...byHand)] : byHand),
    );
};
