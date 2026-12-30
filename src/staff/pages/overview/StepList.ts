/** The steps from an empty installation to the first customer: what there is of each, and where it is done. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { type Mood, Recent, Status } from "#components/Show";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import { Holding, isRequired, type RequiredStep, type Step, type StepState, stepsLeft } from "#domain/Health";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { connectionsOf } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";

interface Place {
  /** The page that has what comes of the step. Whoever may not open it has nothing to do in the step either. */
  readonly tag: StaffRoute["_tag"];
  /** Where the step is done, or, once it is, where there is what came of it. */
  readonly href: (isDone: boolean) => string;
}

/** The page on which a step is done that nobody can do without. */
const here = (step: RequiredStep) => StaffRoute.FirstStep.href({ params: { step } });

const places: Readonly<Record<Step, Place>> = {
  company: { tag: "Settings", href: () => here("company") },
  mail: { tag: "Connections", href: () => here("mail") },
  payment: { tag: "Connections", href: () => here("payment") },
  product: { tag: "Products", href: (isDone) => (isDone ? StaffRoute.Products.href() : here("product")) },
  server: { tag: "Servers", href: (isDone) => (isDone ? StaffRoute.Servers : StaffRoute.NewServer).href() },
  registrar: {
    tag: "Connections",
    href: (isDone) =>
      isDone ? connectionsOf("registrar") : StaffRoute.NewConnection.href({ search: { kind: "registrar" } }),
  },
  extensions: { tag: "Extensions", href: () => StaffRoute.Extensions.href() },
  currencies: { tag: "Currencies", href: () => StaffRoute.Currencies.href() },
  colleagues: { tag: "Admins", href: () => StaffRoute.Admins.href() },
  security: { tag: "Security", href: () => StaffRoute.Security.href() },
  backups: {
    tag: "Backups",
    href: (isDone) => StaffRoute.Backups.href(isDone ? {} : { search: { do: "settings" } }),
  },
};

/** Whoever may open a page. */
interface Seeing {
  readonly sees: (tag: StaffRoute["_tag"]) => boolean;
  readonly opens: (address: string) => boolean;
}

interface Reads {
  readonly texts: StaffTexts;
  readonly visit: Seeing;
  readonly words: Wording;
}

/** Where a step leads whoever looks, if they may go there. */
const wayTo = ({ visit }: Reads, { isDone, step }: StepState): string | undefined => {
  const { href, tag } = places[step];
  const address = href(isDone);
  return visit.sees(tag) && visit.opens(address) ? address : undefined;
};

const heldText = ({ texts, words: { format, naming } }: Reads, holding: Holding): string =>
  Holding.match(holding, {
    Company: ({ name, place }) =>
      format.list(
        place === null
          ? [name]
          : [name, ...Array.filter([place.locality], (locality) => locality !== ""), format.country(place.country)],
      ),
    Names: ({ names }) => format.list(names),
    Modules: ({ modules }) => format.list(Array.map(modules, (name) => moduleName(name, naming))),
    Count: ({ count }) => format.number(count),
    Switch: ({ isOn }) => (isOn ? texts.health.first.on : texts.health.first.off),
  });

/** How a step stands, in a word, and how much that matters. */
const standingOf = (
  { texts: { health, settings }, words: { format } }: Reads,
  { isDone, isTest, lacks, step }: StepState,
): { readonly mood: Mood; readonly text: string } => {
  const { first: own } = health;
  if (isTest) return { mood: "warn", text: own.test };
  if (isDone) return { mood: "good", text: own.done };
  return {
    mood: isRequired(step) ? "warn" : "quiet",
    text: Array.isReadonlyArrayEmpty(lacks)
      ? own.open
      : own.lacks(format.list(Array.map(lacks, (rule) => settings.setting[rule].label))),
  };
};

/** A row for each step, which leads to where it is done. */
export const StepTable = <M>(h: Html.H<M>, reads: Reads, steps: Array.NonEmptyReadonlyArray<StepState>) => {
  const { texts, words } = reads;
  const { first: own } = texts.health;
  return Rows(h, words, {
    rows: steps,
    key: ({ step }) => step,
    columns: [
      {
        name: own.item,
        cell: (state) => {
          const href = wayTo(reads, state);
          const name = own.step[state.step];
          return href === undefined ? name : h.a.attr("href", href).children(name);
        },
      },
      { name: own.now, room: 14, cell: ({ holding }) => (holding === null ? null : heldText(reads, holding)) },
      {
        name: texts.setup.state,
        isBeside: true,
        cell: (state) => {
          const { mood, text } = standingOf(reads, state);
          return Status(h, mood, text);
        },
      },
      {
        name: own.changed,
        isNumber: true,
        cell: ({ changedAt }) => (changedAt === null ? null : Recent(h, words, changedAt)),
      },
    ],
  });
};

/** All of them beside what is asked for in one, so that everybody sees how far they are. */
export const StepList = <M>(h: Html.H<M>, reads: Reads, steps: ReadonlyArray<StepState>, current: Step) => {
  const { first: own } = reads.texts.health;
  return h.nav
    .class("step-list")
    .attr("aria-label", reads.texts.titles.FirstSteps)
    .children(
      ...Array.map(steps, (state) => {
        const { mood, text } = standingOf(reads, state);
        const said = [h.span(own.step[state.step]), mood !== "quiet" && Status(h, mood, text)] as const;
        const href = wayTo(reads, state);
        return href === undefined
          ? h.span.key(state.step).children(...said)
          : h.a
              .key(state.step)
              .attrs({ href, "aria-current": state.step === current ? "page" : undefined })
              .children(...said);
      }),
    );
};

/** The steps that are still to be done, on the page of all that is set up, until none is left. */
export const OpenSteps = <M>(h: Html.H<M>, reads: Reads, steps: ReadonlyArray<StepState>) => {
  const left = stepsLeft(steps);
  const open = Array.filter(steps, ({ step }) => Array.contains(left, step));
  const { texts } = reads;
  return (
    Array.isReadonlyArrayNonEmpty(open) &&
    Part(
      h,
      {
        title: texts.titles.FirstSteps,
        more: h.a.attr("href", StaffRoute.FirstSteps.href()).children(texts.health.first.all),
      },
      StepTable(h, reads, open),
    )
  );
};
