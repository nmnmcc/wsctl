/** The tasks of the daily work in their order, and what wsctl asks of others by itself, in the form for both. */
import { Array, DateTime, Duration, Option, Schema } from "effect";
import type { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Breaking, Recent, Status } from "#components/Show";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import { type DailyCount, type DailySummary, DailyTask, LimitedTask } from "#domain/DailyWork";
import * as Outgoing from "#domain/Outgoing";
import type { SettingsForm } from "#domain/Settings";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { StaffRoute } from "../../routes.ts";

type Values = typeof SettingsForm.Encoded;

const isLimited = Schema.is(LimitedTask);

interface Row {
  readonly task: DailyTask;
  readonly index: number;
  /** How it went the last time, if it was done then. */
  readonly last: DailyCount | null;
}

/** What each task did the last time that all of them were done, and how much it may do in one go. */
export const TaskTable = <M>(
  h: Html.H<M>,
  words: Wording,
  { logs: { daily: own }, setup: { settings } }: StaffTexts,
  fields: Fields.Fields<M, Values>,
  latest: DailySummary | null,
) => {
  const { format } = words;
  const counts = latest?.counts ?? [];
  const rows = Array.map(DailyTask.literals, (task, index): Row => ({
    task,
    index,
    last: Option.getOrNull(Array.findFirst(counts, (one) => one.task === task)),
  }));
  return Rows(h, words, {
    rows,
    key: ({ task }) => task,
    columns: [
      { name: own.place, isShort: true, room: 2, cell: ({ index }) => format.number(index + 1) },
      {
        name: own.what,
        isName: true,
        cell: ({ task }) => h.a.attr("href", StaffRoute.DailyTask.href({ params: { task } })).children(own.tasks[task]),
      },
      {
        name: own.last,
        isNumber: true,
        cell: ({ last }) =>
          last === null
            ? null
            : last.failed > 0
              ? Status(h, "bad", own.failedCount(format.count(last.failed)))
              : format.number(last.done),
      },
      { name: own.took, isNumber: true, cell: ({ last }) => last && format.duration(last.took) },
      {
        name: settings.groups.limits,
        cell: ({ task }) =>
          isLimited(task) &&
          h.div.class("cell-field").children(
            fields.optionalInteger(Form.at(fields.cell("taskLimits"), task), {
              label: words.messages.common.about(settings.groups.limits, own.tasks[task]),
              none: own.unlimited,
            }),
          ),
      },
    ],
  });
};

const hostOf = (address: string): string => new URL(address).host;

/** The rules that let wsctl ask others, in the order in which it does so most often. */
const requests = [
  "watchServers",
  "lookAtDomains",
  "askForReleases",
  "askForPlugins",
  "ratesDaily",
  "askForCountries",
  "askForLeaks",
] as const;
type Request = (typeof requests)[number];

/** Whom one of them asks, how often, and when that was last. */
interface Asking {
  readonly whom: string;
  readonly every: string;
  readonly last: string | DateTime.Utc | null;
}

/** Whom wsctl asks by itself, and whether it may. */
export const RequestTable = <M>(
  h: Html.H<M>,
  words: Wording,
  { settings: { setting }, setup }: StaffTexts,
  fields: Fields.Fields<M, Values>,
  values: Pick<Values, Request>,
  { countries, domains, plugins, rates, releases, servers }: Outgoing.OutgoingRequests,
) => {
  const { requests: own } = setup;
  const { format } = words;
  const everyDay = format.duration(Duration.days(1));
  const asking: Readonly<Record<Request, Asking>> = {
    watchServers: {
      whom: format.list(servers.names),
      every: format.duration(Duration.minutes(1)),
      last: servers.askedAt,
    },
    lookAtDomains: { whom: own.names(format.count(domains.names)), every: everyDay, last: domains.askedAt },
    askForReleases: { whom: hostOf(Outgoing.releases), every: everyDay, last: releases.askedAt },
    askForPlugins: { whom: hostOf(Outgoing.plugins), every: everyDay, last: plugins.askedAt },
    ratesDaily: {
      whom: hostOf(Outgoing.exchangeRates),
      every: everyDay,
      last: rates.publishedOn === null ? null : format.day(rates.publishedOn),
    },
    askForCountries: {
      whom: hostOf(Outgoing.registries),
      every: format.duration(Duration.days(30)),
      last: countries.askedAt,
    },
    askForLeaks: { whom: hostOf(Outgoing.leakedPasswords), every: own.onPassword, last: null },
  };
  /** Those of other pages are switched there. */
  const elsewhere = {
    ratesDaily: StaffRoute.Currencies.href(),
    askForLeaks: StaffRoute.Settings.href({ params: { section: "security" } }),
  };
  const control = (rule: Request) => {
    if (rule === "ratesDaily" || rule === "askForLeaks") {
      return h.a.attr("href", elsewhere[rule]).children(values[rule] ? setup.isOn : setup.isOff);
    }
    const { path, set, value } = fields.cell(rule);
    return fields.rowSwitch(
      { path, value: value ? true : null, set: (isOn) => set(isOn !== null) },
      { label: setting[rule].label, start: true },
    );
  };
  return Rows(h, words, {
    rows: requests,
    key: (rule) => rule,
    columns: [
      { name: setup.name, cell: (rule) => setting[rule].label },
      { name: own.whom, cell: (rule) => Breaking(h, asking[rule].whom) },
      { name: own.every, cell: (rule) => asking[rule].every },
      {
        name: own.last,
        cell: (rule) => {
          const { last } = asking[rule];
          return DateTime.isDateTime(last) ? Recent(h, words, last) : last;
        },
      },
      { name: setup.state, isShort: true, cell: control },
    ],
  });
};
