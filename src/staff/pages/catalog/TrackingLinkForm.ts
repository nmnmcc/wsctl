/** The form for a link that counts who follows it, whether it is new or there already. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import { TrackingLinkId } from "#domain/Ids";
import type { PromotionEntry } from "#domain/Promotions";
import { addressIn, type SiteView } from "#domain/Site";
import { Slug, slugOf } from "#domain/Text";
import { TrackingLinkInput } from "#domain/TrackingLinks";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";

class AddTrackingLink extends UiHttpApi.CommandService<AddTrackingLink>()("staff/AddTrackingLink", {
  ...commands,
  group: "staffTrackingLinks",
  endpoint: "add",
}) {}
class ChangeTrackingLink extends UiHttpApi.CommandService<ChangeTrackingLink>()("staff/ChangeTrackingLink", {
  ...commands,
  group: "staffTrackingLinks",
  endpoint: "edit",
}) {}

export const AddForm = Form.make("AddTrackingLinkForm", {
  input: TrackingLinkInput,
  command: AddTrackingLink,
  args: (payload) => ({ payload }),
});
export const addLayer = AddTrackingLink.layer;

export const EditForm = Form.about("EditTrackingLinkForm", TrackingLinkId, {
  input: TrackingLinkInput,
  command: ChangeTrackingLink,
  args: (payload, id) => ({ params: { id }, payload }),
});
export const editLayer = ChangeTrackingLink.layer;

export const filled = Form.filled(TrackingLinkInput);

export const blank: typeof TrackingLinkInput.Encoded = {
  name: "",
  slug: "",
  target: "/store",
  promotionId: null,
  days: 30,
};

/** The promotions that a link can bring: those that can be used, now or later, and the one that it has. */
export const offeredIn = (
  promotions: AsyncResult.AsyncResult<{ readonly entries: ReadonlyArray<PromotionEntry> }, unknown>,
  chosen: string | null,
) =>
  Array.filter(
    Option.match(AsyncResult.value(promotions), { onNone: () => [], onSome: ({ entries }) => entries }),
    ({ id, standing }) => id === chosen || standing === "running" || standing === "planned",
  );

const readSlug = Schema.decodeOption(Slug);

/** The whole address that people follow. */
export const addressOf = (site: Pick<SiteView, "url">, slug: Slug): string =>
  addressIn(site, CustomerRoute.TrackingLink.href({ params: { slug } }));

export const TrackingLinkInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  { catalog, titles }: StaffTexts,
  site: Pick<SiteView, "url">,
  form: Fields.Parts<typeof TrackingLinkInput.Encoded>,
  promotions: ReadonlyArray<PromotionEntry>,
  back: string,
) => {
  const own = catalog.trackingLinks;
  const fields = Fields.of(h, words, form);
  const { value } = form.whole;
  return fields.form(
    fields.text(
      {
        ...fields.cell("name"),
        // The address says the name as long as nobody has given it another one.
        set: (name) => ({ ...value, name, slug: value.slug === slugOf(value.name) ? slugOf(name) : value.slug }),
      },
      { label: catalog.name },
    ),
    fields.text(fields.cell("slug"), {
      label: own.address,
      hint: Option.getOrUndefined(Option.map(readSlug(value.slug), (slug) => addressOf(site, slug))),
    }),
    fields.text(fields.cell("target"), { label: own.target }),
    (Array.isReadonlyArrayNonEmpty(promotions) || value.promotionId !== null) &&
      fields.optionalSelect(fields.cell("promotionId"), {
        label: titles.Promotion,
        options: Array.map(promotions, ({ code, id }) => ({ value: id, label: code })),
      }),
    fields.integer(fields.cell("days"), { label: own.days }),
    fields.finish(words.messages.common.save, back),
  );
};
