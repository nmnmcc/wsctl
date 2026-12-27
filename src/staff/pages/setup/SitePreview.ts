/** The pages for customers as the draft of the rules would make them, beside the form for the draft. */
import { Array, DateTime, Effect, Equal, Schema, Stream } from "effect";
import { Mount, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Choices } from "#components/Views";
import { Words } from "#components/Words";
import { PagePart, StartPart } from "#domain/Front";
import { endonyms, Language } from "#domain/Language";
import { Preview, PreviewPage, previewOf } from "#domain/Preview";
import { SettingsDraft } from "#domain/SettingsVersions";
import { addressIn } from "#domain/Site";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Marked, MarkedPage, Told } from "./MarkedPage.ts";

/** What is chosen in the form and waits nowhere yet. */
const { brandColor, brandCorners, brandPalette } = Preview.fields;
const Chosen = Schema.Struct({ brandColor, brandCorners, brandPalette });

const Width = Schema.Literals(["wide", "narrow"]);

const isOfStart = Schema.is(StartPart);

const Message = UiSchema.TaggedEnum({
  ChosePage: { page: PreviewPage },
  ChoseWidth: { width: Width },
  ChoseLanguage: { language: Language },
  Rested: {},
  Told: { told: Told },
});
const Events = UiSchema.TaggedEnum({
  Chose: { part: PagePart },
  ChoseText: { id: Schema.String },
  ChoseLanguage: { language: Language },
  /** In how many places of the page the text stands that is chosen. */
  Counted: { places: Schema.Int },
});

const partOf = (marked: Marked | undefined) => (marked?._tag === "Part" ? marked.part : undefined);

export const SitePreview = Html.component({
  name: "SitePreview",
  props: Schema.Struct({
    /** Those that show what the form is about. */
    pages: Schema.NonEmptyArray(PreviewPage),
    language: Language,
    /** Those that the pages can be seen in from here, if there is a choice. */
    languages: Schema.optionalKey(Schema.Array(Language)),
    chosen: Chosen,
    /** What waits. Whenever that is something else, the pages come anew. */
    changes: SettingsDraft.fields.changes,
    /** The same for what does not wait: another number brings the pages anew. */
    edition: Schema.optionalKey(Schema.Int),
    /** What is worked on, if the form is about a part or a text. Then all of the page is seen, and another can be chosen. */
    marked: Schema.optionalKey(Marked),
  }),
  model: Schema.Struct({
    page: PreviewPage,
    width: Width,
    /** What was chosen when they last came to rest. */
    shown: Chosen,
    height: Schema.NullOr(Schema.Finite),
  }),
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
}).make({
  init: ({ props }) => ({
    page: props.pages[0],
    // One that stands alone is beside its form, where there is room for a telephone.
    width: props.pages.length > 1 ? "wide" : "narrow",
    shown: props.chosen,
    height: null,
  }),
  // Only the first page has its parts.
  onPropsChange: ({ marked }, before) =>
    isOfStart(partOf(marked)) && partOf(marked) !== partOf(before.marked)
      ? Message.ChosePage({ page: "home" })
      : undefined,
  update: {
    ChosePage: ($, { page }) => $.evolve({ page: () => page }),
    ChoseWidth: ($, { width }) => $.evolve({ width: () => width }),
    ChoseLanguage: ($, { language }) => $.emit(Events.ChoseLanguage({ language })),
    Rested: ($) => $.evolve({ shown: () => $.props.chosen }),
    Told: ($, { told }) =>
      Told.match(told, {
        Measured: ({ height }) => $.evolve({ height: () => height }),
        Counted: ({ places }) => $.emit(Events.Counted({ places })),
        Pressed: ({ part }) => $.emit(Events.Chose({ part })),
        ChoseText: ({ id }) => $.emit(Events.ChoseText({ id })),
      }),
  },
  subscriptions: ({ model: { shown }, props: { chosen } }) => {
    const { brandColor: color = null, brandCorners: corners = null, brandPalette: palette = null } = chosen;
    return [
      !Equal.equals(shown, chosen) &&
        Subscription.make("resting", [color, corners, palette], () =>
          Stream.fromEffect(Effect.as(Effect.sleep("300 millis"), Message.Rested())),
        ),
    ];
  },
  view: (h, { height, page, shown, width }) => {
    const { texts, visit, words } = h.reads;
    const { changes, edition, language, languages = [], marked, pages } = h.props;
    const { preview: own } = texts.setup;
    const { modes } = words.messages.common;
    const waiting = Array.map(changes, ({ changedAt, rule }) => `${rule} ${DateTime.formatIso(changedAt)}`);
    return h.section
      .class("stack preview")
      .attr("aria-label", own.title)
      .children(
        h.div.class("row").children(
          pages.length > 1 &&
            Choices(
              h,
              own.page,
              Array.map(pages, (each) => ({
                label: own.pages[each],
                isCurrent: each === page,
                onPress: Message.ChosePage({ page: each }),
              })),
            ),
          Choices(
            h,
            own.width,
            Array.map(Width.literals, (each) => ({
              label: own.widths[each],
              isCurrent: each === width,
              onPress: Message.ChoseWidth({ width: each }),
            })),
          ),
          languages.length > 1 &&
            Choices(
              h,
              words.messages.common.language,
              Array.map(languages, (each) => ({
                label: endonyms[each],
                isCurrent: each === language,
                onPress: Message.ChoseLanguage({ language: each }),
              })),
            ),
        ),
        ...Array.map(
          marked === undefined && pages.length > 1 ? (["light", "dark"] as const) : (["light"] as const),
          (mode) => {
            const isForTexts = marked?._tag === "Text";
            const address = addressIn(
              visit.site,
              previewOf({ page, language, mode, ...shown, ...(isForTexts ? { texts: "marked" } : {}) }),
            );
            const picture = h.iframe
              // Another one comes in its place, so that the way back does not lead through all that was tried.
              .key(Array.join([address, `${edition ?? ""}`, ...waiting], "\n"))
              .attrs({
                src: address,
                sandbox: "allow-same-origin",
                title: Array.join([own.title, own.pages[page], modes[mode]], " · "),
              });
            return h.div
              .key(mode)
              .class("preview-window", width === "narrow" && "preview-narrow", marked !== undefined && "preview-whole")
              .style(marked === undefined || height === null ? {} : { "--high": `${height}px` })
              .children(
                marked === undefined
                  ? picture
                  : picture.onMount(MarkedPage({ marked }).pipe(Mount.map((told) => Message.Told({ told })))),
              );
          },
        ),
      );
  },
});
