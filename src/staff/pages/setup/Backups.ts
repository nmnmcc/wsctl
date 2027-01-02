/** The backups of everything: how each was made, those that can be taken, and where they go. */
import { Array, Duration, Match, Number, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Copyable } from "#components/Copyable";
import { Download } from "#components/Download";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Beside, Figures, Head, Part } from "#components/Record";
import { Day, type Mood, Moment, Status, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import {
  AtHours,
  BackupPlan,
  type BackupRun,
  type BackupState,
  BackupStep,
  type CopyView,
  type RestoreTest,
  stateOf,
  Target,
  Timing,
  tookOf,
  troubleIn,
} from "#domain/Backups";
import type { Page as PageOf } from "#domain/Page";
import { addressIn } from "#domain/Site";

import { addresses, commands, queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { blankServer, SftpInputs } from "../../SftpInputs.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { often } from "../logs/Daily.ts";
import { TroubleText } from "../logs/TroubleText.ts";
import { Encryption } from "./Encryption.ts";

const group = "backups";

// Whoever has ordered one sees it begin, and then each step.
class GetBackups extends UiHttpApi.QueryService<GetBackups>()("staff/GetBackups", {
  ...queries,
  group,
  endpoint: "backups",
  refetchInterval: often,
}) {}
class ListBackupRuns extends UiHttpApi.QueryService<ListBackupRuns>()("staff/ListBackupRuns", {
  ...queries,
  group,
  endpoint: "backupRuns",
  refetchInterval: often,
}) {}
/** What lies in the place. That is asked again once another copy is there, and not all the time. */
class ListCopies extends UiHttpApi.QueryService<ListCopies>()("staff/ListCopies", {
  ...queries,
  group,
  endpoint: "copies",
  args: { newest: Schema.NullOr(Schema.String) },
  request: () => ({}),
}) {}
class ListStores extends UiHttpApi.QueryService<ListStores>()("staff/ListStores", {
  ...queries,
  group: "stores",
  endpoint: "files",
}) {}
class PlanBackups extends UiHttpApi.CommandService<PlanBackups>()("staff/PlanBackups", {
  ...commands,
  group,
  endpoint: "planBackups",
}) {}
class TryBackupPlace extends UiHttpApi.CommandService<TryBackupPlace>()("staff/TryBackupPlace", {
  ...commands,
  group,
  endpoint: "tryBackupPlace",
}) {}
class MakeBackupKey extends UiHttpApi.CommandService<MakeBackupKey>()("staff/MakeBackupKey", {
  ...commands,
  group,
  endpoint: "makeBackupKey",
}) {}
class MakeCopy extends UiHttpApi.CommandService<MakeCopy>()("staff/MakeCopy", {
  ...commands,
  group,
  endpoint: "makeCopy",
}) {}

const PlanForm = Form.make("PlanForm", { input: BackupPlan, command: PlanBackups, args: (payload) => ({ payload }) });
const TryButton = Action.make("TryButton", Target, { command: TryBackupPlace, args: (payload) => ({ payload }) });
const KeyButton = Action.make("KeyButton", Schema.Null, { command: MakeBackupKey, args: () => ({}) });
const CopyButton = Action.make("CopyButton", Schema.Null, { command: MakeCopy, args: () => ({}) });

type Values = typeof BackupPlan.Encoded;
type Kind = Target["_tag"] | "Elsewhere" | "None";

const planOf = Form.filled(BackupPlan);
/** Where they would go, once enough is filled in. */
const targetIn = Schema.decodeOption(Target);

const hours = Array.makeBy(24, (hour) => hour);
const intervals = AtHours.fields.every.literals;
/** An hour as something to choose, or that there is none. */
const hourChoice = (timing: Values["timing"]): `${number}` | "daily" =>
  timing._tag === "AtHours" ? `${timing.hour}` : "daily";
/** The interval that a choice stands for. */
const intervalOf = (choice: string): (typeof intervals)[number] =>
  Option.getOrElse(
    Array.findFirst(intervals, (every) => `${every}` === choice),
    () => 24 as const,
  );
/** Another hour leaves the interval as it was. */
const atHour = (timing: Values["timing"], hour: number): Values["timing"] => ({
  _tag: "AtHours",
  hour,
  every: timing._tag === "AtHours" ? timing.every : 24,
});

/** What each kind of place starts with when somebody chooses it. */
const blank = (kind: Kind, storeId: string): Values["target"] =>
  Match.value(kind).pipe(
    Match.whenOr("Elsewhere", "None", () => null),
    Match.when("Sftp", () => blankServer),
    Match.when("Store", () => ({ _tag: "Store" as const, storeId })),
    Match.when("Directory", () => ({ _tag: "Directory" as const })),
    Match.exhaustive,
  );

const moods = { verified: "good", failed: "bad", going_on: "info", broken_off: "bad" } as const satisfies Readonly<
  Record<BackupState, Mood>
>;

/** The line by which an SFTP server knows wsctl. */
const ServerKey = Html.component({
  name: "ServerKey",
  props: Schema.Struct({ publicKey: Schema.NullOr(Schema.String) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const own = h.reads.texts.setup.backups;
      const { publicKey } = h.props;
      return h.section.class("stack").children(
        h.div.class("row-apart").children(
          h.h3(own.serverKey),
          KeyButton(h, {
            props: {
              subject: null,
              label: publicKey === null ? own.makeKey : own.newKey,
              look: "text",
              ...(publicKey === null ? {} : { doubt: { question: own.newKey, consequence: own.newKeyConsequence } }),
            },
          }),
        ),
        h.p.class("faint small").children(publicKey === null ? own.noKey : own.keyHint),
        publicKey !== null && Copyable(h, { props: { text: publicKey, about: own.serverKey } }),
      );
    },
  })
  .pipe(Component.provide([MakeBackupKey.layer]));

const Message = UiSchema.TaggedEnum({ Saved: {} });

/** Where the backups go and for how long they stay. The place can be tried before it is saved. */
const PlanInFront = Html.component({
  name: "PlanInFront",
  props: Schema.Struct({}),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    plan: { query: GetBackups, args: () => ({}) },
    files: { query: ListStores, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(Close.make({ name: "do" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const own = texts.setup.backups;

      const trialPart = (subject: Target) =>
        h.section
          .class("stack")
          .children(
            h.div
              .class("row-apart")
              .children(
                h.h3(own.trial),
                TryButton(h, { props: { subject, label: own.tryPlace, look: "text", success: own.works } }),
              ),
            h.p.class("faint small").children(own.trialOf),
          );

      return Loaded(h, words, h.queries.plan, (plan) =>
        Loaded(h, words, h.queries.files, ({ stores }) =>
          PlanForm(h, {
            props: { subject: null, initial: planOf(plan) },
            onEmit: { Sent: () => Message.Saved() },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              const paired = (...short: ReadonlyArray<Form.Drawn<typeof Message.Type>>) =>
                h.div.class("form-pairs").children(h.div.class("stack").children(short));
              const target = fields.cell("target");
              const timing = fields.cell("timing");
              const isDaily = timing.value._tag !== "AtHours" || timing.value.every === 24;
              const chosen = Option.getOrNull(Option.flatMap(Option.fromNullOr(target.value), targetIn));
              return fields.form(
                fields.radios(
                  {
                    path: "target._tag",
                    value: target.value?._tag ?? (form.whole.value.isElsewhere ? "Elsewhere" : "None"),
                    set: (kind: Kind) => ({
                      ...form.whole.value,
                      isElsewhere: kind === "Elsewhere",
                      target: blank(
                        kind,
                        Option.getOrElse(
                          Option.map(Array.head(stores), ({ id }) => id),
                          () => "",
                        ),
                      ),
                    }),
                  },
                  {
                    label: own.place,
                    options: [
                      { value: "None", label: own.nowhere },
                      { value: "Sftp", label: own.sftp },
                      { value: "Store", label: own.store },
                      // Only whoever runs wsctl can name one, and learns here how.
                      {
                        value: "Directory",
                        label: own.inDirectory,
                        ...(plan.directory === null
                          ? {
                              about: words.messages.rule.backup_directory_missing,
                              isOff: target.value?._tag !== "Directory",
                            }
                          : {}),
                      },
                      { value: "Elsewhere", label: own.elsewhere },
                    ],
                  },
                ),
                ...(target.value === null
                  ? []
                  : Match.valueTags(target.value, {
                      Sftp: (sftp) => SftpInputs(h, texts, fields, { ...target, value: sftp }),
                      Directory: () => [
                        plan.directory !== null && h.p.class("faint small").children(own.directoryAt(plan.directory)),
                      ],
                      Store: (store) => [
                        Array.isReadonlyArrayNonEmpty(stores) &&
                          fields.select(Form.at({ ...target, value: store }, "storeId"), {
                            label: own.store,
                            hint: own.storeHint,
                            options: Array.map(stores, ({ id, name }) => ({ value: id, label: name })),
                          }),
                        h.a
                          .attr("href", StaffRoute.Files.href({ search: { edit: "new" } }))
                          .children(texts.setup.files.add),
                      ],
                    })),
                paired(
                  fields.select(
                    {
                      path: "timing.hour",
                      value: hourChoice(timing.value),
                      set: (choice) =>
                        timing.set(
                          Option.match(Number.parse(choice), {
                            onNone: (): Values["timing"] => ({ _tag: "AfterDailyWork" }),
                            onSome: (hour) => atHour(timing.value, hour),
                          }),
                        ),
                    },
                    {
                      label: own.hour,
                      hint: visit.site.timeZone,
                      options: [
                        { value: "daily", label: own.afterDaily },
                        ...Array.map(hours, (hour) => ({
                          value: `${hour}` as const,
                          label: words.format.hour(hour),
                        })),
                      ],
                    },
                  ),
                  ...(timing.value._tag === "AtHours"
                    ? [
                        fields.select(
                          {
                            path: "timing.every",
                            value: `${timing.value.every}`,
                            set: (choice) =>
                              timing.set(
                                Timing.match(timing.value, {
                                  AfterDailyWork: (one) => one,
                                  AtHours: (one) => ({ ...one, every: intervalOf(choice) }),
                                }),
                              ),
                          },
                          {
                            label: own.interval,
                            options: Array.map(intervals, (every) => ({
                              value: `${every}`,
                              label: every === 24 ? own.daily : own.every(words.format.count(every)),
                            })),
                          },
                        ),
                      ]
                    : []),
                  fields.integer(fields.cell("keepDays"), {
                    label: own.keepDays,
                    hint: isDaily ? undefined : own.thinned,
                  }),
                ),
                target.value?._tag === "Sftp" && ServerKey(h, { props: { publicKey: plan.publicKey } }),
                chosen !== null && trialPart(chosen),
                fields.checkbox(fields.cell("withStores"), { label: own.withStores }),
                fields.checkbox(fields.cell("isTested"), { label: own.isTested, hint: own.testHint }),
                h.p.class("faint small").children(own.holds),
                fields.finish(words.messages.common.save, StaffRoute.Backups.href()),
              );
            },
          }),
        ),
      );
    },
  })
  .pipe(Component.provide([GetBackups.layer, ListStores.layer, PlanBackups.layer, TryBackupPlace.layer, Close.layer]));

/** One line of the list: how it was made, or a file from before that was kept, and the file if it is there. */
interface Line {
  readonly name: string;
  readonly madeAt: BackupRun["startedAt"];
  readonly run: BackupRun | null;
  readonly copy: CopyView | null;
}

const linesOf = ({ entries, next }: PageOf<BackupRun>, copies: ReadonlyArray<CopyView>): ReadonlyArray<Line> => [
  ...Array.map(entries, (run) => ({
    name: run.name,
    madeAt: run.startedAt,
    run,
    copy: Option.getOrNull(Array.findFirst(copies, ({ name }) => name === run.name)),
  })),
  // Another installation, or this one before it was set up anew, has made them.
  ...(next === null
    ? Array.flatMap(copies, (copy) =>
        Array.some(entries, ({ name }) => name === copy.name)
          ? []
          : [{ name: copy.name, madeAt: copy.madeAt, run: null, copy }],
      )
    : []),
];

export const Backups = Html.component({
  name: "Backups",
  props: Schema.Struct({ route: StaffRoute.subset(["Backups"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    plan: { query: GetBackups, args: () => ({}) },
    runs: { query: ListBackupRuns, args: ({ props: { route } }) => ({ query: Struct.pick(route.search, ["before"]) }) },
    copies: {
      query: ListCopies,
      args: ({ queries: { runs } }) =>
        AsyncResult.isSuccess(runs)
          ? {
              newest: Option.getOrNull(
                Option.map(
                  Array.findFirst(runs.value.entries, (run) => stateOf(run) === "verified"),
                  ({ name }) => name,
                ),
              ),
            }
          : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { setup, titles } = texts;
      const own = setup.backups;
      const { format } = words;
      const { before, do: front } = h.props.route.search;
      const settings = StaffRoute.Backups.href({ search: { do: "settings" } });

      const lasted = (took: number) => format.duration(Duration.millis(took));
      const sized = (bytes: number | null | undefined) =>
        bytes === null || bytes === undefined ? null : format.fileSize(bytes);
      const became = ({ found, trouble }: RestoreTest) =>
        trouble !== null || found === null
          ? Status(h, "bad", own.state.failed)
          : found.lost > 0
            ? Status(h, "bad", own.lost(format.count(found.lost)))
            : Status(h, "good", own.restored);

      /** The steps of one that failed, up to the one that did, and what was answered then. */
      const broken = (run: BackupRun) => {
        const { attachmentBytes, databaseBytes, steps, writtenBytes } = run;
        const trouble = troubleIn(steps);
        const amounts: Readonly<Record<BackupStep, string | null>> = {
          dump: sized(databaseBytes),
          connect: null,
          write:
            writtenBytes === null || databaseBytes === null || attachmentBytes === null
              ? null
              : own.written(format.fileSize(writtenBytes), format.fileSize(databaseBytes + attachmentBytes)),
          verify: null,
        };
        return Beside(
          h,
          [
            trouble !== null &&
              Part(h, { title: own.answer }, h.div.class("card").children(TroubleText(h, { texts, words }, trouble))),
          ],
          Part(
            h,
            { title: own.tried },
            Table(h, words, {
              rows: BackupStep.literals,
              key: (step) => step,
              columns: [
                { name: own.stepName, cell: (step) => own.step[step] },
                {
                  name: own.result,
                  cell: (step) =>
                    Option.match(
                      Array.findFirst(steps, (taken) => taken.step === step),
                      {
                        onNone: () => Status(h, "quiet", own.skipped),
                        onSome: (taken) =>
                          taken.trouble === null ? Status(h, "good", own.done) : Status(h, "bad", own.state.failed),
                      },
                    ),
                },
                { name: own.size, isNumber: true, cell: (step) => amounts[step] },
                {
                  name: own.took,
                  isNumber: true,
                  cell: (step) =>
                    Option.getOrNull(
                      Option.map(
                        Array.findFirst(steps, (taken) => taken.step === step),
                        ({ took }) => lasted(took),
                      ),
                    ),
                },
              ],
            }),
          ),
        );
      };

      return Page(h, {
        props: { title: titles.Backups },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Loaded(h, words, h.queries.plan, (plan) =>
              Loaded(h, words, h.queries.runs, (runs) => {
                const copies = Option.getOrElse(AsyncResult.value(h.queries.copies), (): ReadonlyArray<CopyView> => []);
                const lines = linesOf(runs, copies);
                const latest = before === undefined ? Option.getOrNull(Array.head(runs.entries)) : null;
                const state = latest === null ? null : stateOf(latest);
                const failed = latest !== null && state === "failed" ? latest : null;
                const toSettings = { label: titles.Settings, icon: "settings", href: settings } as const;
                return h.div.class("stack stack-l").children(
                  Head(h, {
                    title: page.title(h.h1),
                    state: state === null ? null : Status(h, moods[state], own.state[state]),
                    actions: [
                      ...(plan.target === null
                        ? [
                            LinkButton(h, { ...toSettings, look: "main" }),
                            Download(h, {
                              props: {
                                label: own.takeBackup,
                                look: "side",
                                href: addressIn(visit.site, addresses.backups.takeBackup()),
                              },
                            }),
                          ]
                        : [
                            CopyButton(h, {
                              props: {
                                subject: null,
                                label: failed === null ? own.makeBackup : words.messages.common.retry,
                                look: "main",
                                success: own.ordered,
                              },
                            }),
                            LinkButton(h, toSettings),
                          ]),
                      LinkButton(h, {
                        label: own.sealing,
                        icon: "lock",
                        href: StaffRoute.Backups.href({ search: { do: "encryption" } }),
                      }),
                    ],
                  }),
                  plan.target !== null &&
                    Figures(h, [
                      [own.last, plan.madeAt === null ? null : Moment(h, words, plan.madeAt)],
                      failed === null
                        ? [own.next, plan.nextAt === null ? null : Moment(h, words, plan.nextAt)]
                        : [own.tried, Moment(h, words, failed.startedAt)],
                      [
                        own.attempts,
                        plan.failures === 0 ? null : h.span.class("late").children(format.number(plan.failures)),
                      ],
                      [own.place, plan.place],
                      [own.keeps, format.days(plan.keepDays)],
                      [
                        own.held,
                        Array.isReadonlyArrayNonEmpty(copies)
                          ? format.fileSize(Array.reduce(copies, 0, (sum, { size }) => sum + size))
                          : null,
                      ],
                      [
                        own.restoredOn,
                        plan.lastTest === null
                          ? null
                          : h.span.children(Moment(h, words, plan.lastTest.madeAt), " ", became(plan.lastTest)),
                      ],
                      // Beside the test, which opens a copy with a key of its own and says nothing of this one.
                      [own.confirmed, plan.seal === null ? null : Moment(h, words, plan.seal.provenAt)],
                    ]),
                  failed !== null && broken(failed),
                  plan.lastTest !== null &&
                    plan.lastTest.trouble !== null &&
                    Part(
                      h,
                      { title: own.restoredOn },
                      h.div.class("card").children(TroubleText(h, { texts, words }, plan.lastTest.trouble)),
                    ),
                  // The place itself may not answer, while what is known of the copies is here. A copy that failed has said why.
                  failed === null &&
                    AsyncResult.isFailure(h.queries.copies) &&
                    Loaded(h, words, h.queries.copies, () => h.span()),
                  Table(h, words, {
                    rows: lines,
                    key: ({ name }) => name,
                    empty: {
                      text: own.noBackups,
                      add: plan.target === null ? { label: own.settings, href: settings } : null,
                    },
                    columns: [
                      { name: own.made, cell: ({ madeAt }) => Recent(h, words, madeAt) },
                      {
                        name: texts.logs.calls.result,
                        isShort: true,
                        cell: ({ run }) => {
                          if (run === null) return null;
                          const ended = stateOf(run);
                          return Status(h, moods[ended], own.state[ended]);
                        },
                      },
                      { name: own.version, cell: ({ run }) => run?.version ?? null },
                      { name: own.database, isNumber: true, cell: ({ run }) => sized(run?.databaseBytes) },
                      { name: own.attachments, isNumber: true, cell: ({ run }) => sized(run?.attachmentBytes) },
                      { name: own.size, isNumber: true, cell: ({ copy }) => sized(copy?.size) },
                      {
                        name: own.took,
                        isNumber: true,
                        cell: ({ run }) => (run === null || run.isGoingOn ? null : lasted(tookOf(run.steps))),
                      },
                      ...(Array.some(lines, ({ run }) => run !== null && run.test !== null)
                        ? [
                            {
                              name: own.tested,
                              isShort: true,
                              cell: ({ run }: Line) => (run === null || run.test === null ? null : became(run.test)),
                            },
                          ]
                        : []),
                      {
                        name: own.keptUntil,
                        cell: ({ copy }) => (copy === null ? null : Day(h, words, format.dayOf(copy.keptUntil))),
                      },
                      {
                        name: null,
                        cell: ({ copy }) =>
                          copy === null
                            ? null
                            : Download(h, {
                                key: copy.name,
                                props: {
                                  label: own.download,
                                  href: addressIn(visit.site, addresses.backups.copy({ params: { name: copy.name } })),
                                  look: "text",
                                  object: copy.name,
                                },
                              }),
                      },
                    ],
                  }),
                  Pager(h, before, runs, (search) => StaffRoute.Backups.href({ search })),
                );
              }),
            ),
            Front(h, {
              props: {
                title: front === undefined ? null : front === "settings" ? own.settings : own.sealing,
                name: "do",
              },
              slots: {
                form:
                  front === undefined
                    ? null
                    : front === "settings"
                      ? PlanInFront(h, { props: {} })
                      : Loaded(h, words, h.queries.plan, ({ seal }) => Encryption(h, { props: { seal } })),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([GetBackups.layer, ListBackupRuns.layer, ListCopies.layer, MakeCopy.layer]));
