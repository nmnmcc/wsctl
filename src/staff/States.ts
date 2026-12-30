/** States of the things in a list as its views, each with how many are in it, where that is known. */
import { Array, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { FilterChoice } from "#components/Filter";
import { type Mood, Status } from "#components/Show";
import { OrderBadge, QuoteBadge, ServiceBadge } from "#components/Status";
import type { ViewLink } from "#components/Views";
import type { Wording } from "#components/Words";
import type { AllBut } from "#domain/AllBut";
import type { Publication } from "#domain/Content";
import type { OrderState } from "#domain/Orders";
import type { QuoteEntry } from "#domain/Quotes";
import type { TranslationState } from "#domain/Translations";
import type { ServiceStatus } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

/** How texts look that have come so far in a language. */
export const translationMoods = {
  original: "info",
  current: "good",
  outdated: "warn",
  incomplete: "warn",
  missing: "quiet",
} as const satisfies Readonly<Record<TranslationState, Mood>>;

/** The same states as something that a view asks which somebody keeps. The list itself asks it by its own views. */
export const stateCondition = <State extends string>(
  name: string,
  label: string,
  names: Readonly<Record<State, string>>,
) =>
  FilterChoice({
    label,
    name,
    value: undefined,
    options: Array.map(Struct.keys(names), (value) => ({ value, label: names[value] })),
  });

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
}

/** What the states of orders are called. */
export const stateNames = ({ texts, words }: Reads): Readonly<Record<OrderState, string>> => ({
  ...words.messages.vocabulary.orderStatus,
  failed: texts.sales.services.states.failed,
  unpaid: texts.sales.orders.unpaid,
});

export const StateBadge = <M>(h: Html.H<M>, reads: Reads, state: OrderState) =>
  state === "failed" || state === "unpaid"
    ? Status(h, state === "failed" ? "bad" : "warn", stateNames(reads)[state])
    : OrderBadge(h, reads.words, state);

/** The status of a service for staff, who also have to know whether its panel could not set it up so far. */
export const SetupBadge = <M>(
  h: Html.H<M>,
  words: Wording,
  { sales }: StaffTexts,
  { hasFailed, status }: { readonly hasFailed: boolean; readonly status: ServiceStatus },
) => (hasFailed ? Status(h, "bad", sales.services.states.failed) : ServiceBadge(h, words, status));

/** All of the list, and one view for each of some states. */
export const stateViews = <State extends string>(
  { format, messages: { common } }: Wording,
  {
    all,
    counts,
    href,
    names,
    now,
  }: {
    /** The states in the order of the views, as people read them. */
    readonly names: Readonly<Record<State, string>>;
    readonly counts: Partial<Readonly<Record<NoInfer<State>, number>>>;
    /** How many there are of all, where that says something. */
    readonly all?: number | undefined;
    /** What the list shows now, which can also be a state that has no view. */
    readonly now: string | AllBut<string> | undefined;
    /** The list with nothing but what is in a state, or with everything. */
    readonly href: (state?: NoInfer<State>) => string;
  },
): Array.NonEmptyReadonlyArray<ViewLink<never> & { readonly href: string }> => [
  {
    label: common.all,
    count: all === undefined ? undefined : format.number(all),
    isCurrent: now === undefined,
    href: href(),
  },
  ...Array.map(Struct.keys(names), (state) => {
    const count = counts[state];
    return {
      label: names[state],
      count: count === undefined ? undefined : format.number(count),
      isCurrent: now === state,
      href: href(state),
    };
  }),
];

/** Whether a quote waits for its reader no longer, as its last day has passed. Of any other nobody cares about that day. */
export const isOver = ({ isExpired, stage }: Pick<QuoteEntry, "isExpired" | "stage">): boolean =>
  isExpired && stage === "delivered";

/** The state of a quote for staff, who offer it again once it has expired. */
export const QuoteState = <M>(h: Html.H<M>, { texts, words }: Reads, quote: Pick<QuoteEntry, "isExpired" | "stage">) =>
  isOver(quote) ? Status(h, "quiet", texts.billing.quotes.expired) : QuoteBadge(h, words, quote.stage);

export const publicationStates = ({ content }: StaffTexts): Readonly<Record<Publication, string>> => ({
  draft: content.announcements.draft,
  planned: content.announcements.planned,
  published: content.announcements.published,
});

const publicationMoods = { draft: "quiet", planned: "warn", published: "good" } as const satisfies Record<
  Publication,
  Mood
>;

export const Published = <M>(h: Html.H<M>, texts: StaffTexts, state: Publication) =>
  Status(h, publicationMoods[state], publicationStates(texts)[state]);
