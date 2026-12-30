/** The steps from an empty installation to the first customer: what there is of each, and where it is done. */
import { Array, Schema } from "effect";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { type Mood, Recent, Status } from "#components/Show";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import {
  CompanyRule,
  Holding,
  isRequired,
  type RequiredStep,
  type Step,
  type StepState,
  stepsLeft,
} from "#domain/Health";
import type { Need } from "#domain/Permission";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { connectionsOf } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";

/** What it takes to do a step that has a page here. Without that there is nothing on the page but how far all of them are. */
export const needed: Readonly<Record<RequiredStep, Need>> = {
  company: "settings.change",
  mail: "all",
  payment: "settings.change",
  product: "catalog.change",
};

interface Place {
  /** The page that has what comes of the step. Whoever may not open it has nothing to do in the step either. */
  readonly tag: StaffRoute["_tag"];
  /** Where the step is done. */
  readonly work: () => string;
  /** Where there is what came of it, if that is another page. */
  readonly result?: () => string;
}

/** The page on which a step is done that nobody can do without. */
const here = (step: RequiredStep) => () => StaffRoute.FirstStep.href({ params: { step } });

const places: Readonly<Record<Step, Place>> = {
  company: { tag: "Settings", work: here("company") },
  mail: { tag: "Connections", work: here("mail") },
  payment: { tag: "Connections", work: here("payment") },
  product: { tag: "Products", work: here("product"), result: () => StaffRoute.Products.href() },
  server: { tag: "Servers", work: () => StaffRoute.NewServer.href(), result: () => StaffRoute.Servers.href() },
  registrar: {
    tag: "Connections",
    work: () => StaffRoute.NewConnection.href({ search: { kind: "registrar" } }),
    result: () => connectionsOf("registrar"),
  },
  extensions: { tag: "Extensions", work: () => StaffRoute.Extensions.href() },
  currencies: { tag: "Currencies", work: () => StaffRoute.Currencies.href() },
  colleagues: { tag: "Admins", work: () => StaffRoute.Admins.href() },
  security: { tag: "Security", work: () => StaffRoute.Security.href() },
  backups: {
    tag: "Backups",
    work: () => StaffRoute.Backups.href({ search: { do: "settings" } }),
    result: () => StaffRoute.Backups.href(),
  },
};

/** Whoever may open a page. */
interface Seeing {
  readonly may: (needed: Need) => boolean;
  readonly sees: (tag: StaffRoute["_tag"]) => boolean;
  readonly opens: (address: string) => boolean;
}

interface Reads {
  readonly texts: StaffTexts;
  readonly visit: Seeing;
  readonly words: Wording;
}

/** Where a step leads whoever looks, if they may go there and there is something for them. */
const wayTo = ({ visit }: Reads, { isDone, lacks, step }: StepState): string | undefined => {
  const { result, tag, work } = places[step];
  const isBegun = isDone || Array.isReadonlyArrayNonEmpty(lacks);
  const way =
    isBegun && result !== undefined ? result : isRequired(step) && !visit.may(needed[step]) ? undefined : work;
  const address = way?.();
  return address !== undefined && visit.sees(tag) && visit.opens(address) ? address : undefined;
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

const isCompanyRule = Schema.is(CompanyRule);

/** How a step stands, in a word, and how much that matters. */
const standingOf = (
  { texts: { health, settings }, words: { format } }: Reads,
  { isDone, isTest, lacks, step }: StepState,
): { readonly mood: Mood; readonly text: string } => {
  const { first: own } = health;
  if (isTest) return { mood: "warn", text: own.test };
  if (Array.isReadonlyArrayNonEmpty(lacks)) {
    const names = Array.map(lacks, (what) => (isCompanyRule(what) ? settings.setting[what].label : own.missing[what]));
    return { mood: "warn", text: own.lacks(format.list(names)) };
  }
  if (isDone) return { mood: "good", text: own.done };
  return { mood: isRequired(step) ? "warn" : "quiet", text: own.open };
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
