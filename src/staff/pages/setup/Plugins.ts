/**
 * The plugins of the installation: what each brings, where it comes from and whether it is on, more about one of them,
 * and what plugins that are gone left behind.
 */
import { Array, Option, Order, pipe, Result, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Copyable } from "#components/Copyable";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { Facts, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { type PluginView, Remains } from "#domain/Plugins";

import { commands, queries } from "../../Client.ts";
import { modulePlace } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "setup";

/** What whoever runs the installation types in to have a newer version of a plugin. */
const steps = "wsctl plugins install && wsctl migrate && systemctl restart wsctl";

/** The part that tells more about one of them. */
const more = "plugin";

/** Whether whoever runs the installation has added it. */
const isAdded = ({ source }: PluginView) => source !== "bundled";

/** How often it and what it brings have failed lately. */
const failuresOf = ({ modules, own }: PluginView) =>
  Array.reduce([own, ...modules], 0, (sum, { failures }) => sum + failures);

const kindOf = ({ on }: PluginView["pages"][number]) => (on === null ? "page" : "section");

/** What ends when a plugin is switched off. */
const broughtBy = ({ commands: added, hears, modules, pages, reports }: PluginView) =>
  Array.dedupe([
    ...Array.map(modules, ({ kind }) => kind),
    ...(Array.isReadonlyArrayNonEmpty(reports) ? ["report" as const] : []),
    ...Array.map(pages, kindOf),
    ...(Array.isReadonlyArrayNonEmpty(added) ? ["command" as const] : []),
    ...(Array.isReadonlyArrayNonEmpty(hears) ? ["listener" as const] : []),
  ]);

class ListPlugins extends UiHttpApi.QueryService<ListPlugins>()("staff/ListPlugins", {
  ...queries,
  group,
  endpoint: "plugins",
}) {}
class SwitchPlugin extends UiHttpApi.CommandService<SwitchPlugin>()("staff/SwitchPlugin", {
  ...commands,
  group,
  endpoint: "switchPlugin",
}) {}
class ForgetRemains extends UiHttpApi.CommandService<ForgetRemains>()("staff/ForgetRemains", {
  ...commands,
  group,
  endpoint: "forgetRemains",
}) {}

const Switch = Action.make("SwitchPlugin", Schema.Struct({ name: Schema.String, enabled: Schema.Boolean }), {
  command: SwitchPlugin,
  args: ({ enabled, name }) => ({ params: { name }, payload: { enabled } }),
});
const Forget = Action.make("ForgetRemains", Remains, { command: ForgetRemains, args: (params) => ({ params }) });

export const Plugins = Html.component({
  name: "Plugins",
  props: Schema.Struct({ route: StaffRoute.subset(["Plugins"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { plugins: { query: ListPlugins, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common } = words.messages;
      const own = texts.setup.plugins;
      const { format } = words;
      const { only, open } = h.props.route.search;

      /** What people know it by: what its modules are called, or its own name where it has none. */
      const nameOf = ({ modules, name }: PluginView) =>
        Array.isReadonlyArrayNonEmpty(modules)
          ? format.list(Array.map(modules, ({ label }) => words.translate(label)))
          : name;
      const typeOf = (plugin: PluginView) => format.list(Array.map(broughtBy(plugin), (kind) => own.kind[kind]));

      /** What of its kind something is, as several of them can have one name. */
      const kindAs = (kind: string) => h.span.class("faint").children(` ${kind}`);

      const TurnOnOff = (plugin: PluginView) => {
        const { enabled, name } = plugin;
        const label = nameOf(plugin);
        return Switch(h, {
          key: name,
          props: {
            subject: { name, enabled: !enabled },
            label,
            isOn: enabled,
            ...(enabled
              ? { doubt: { question: own.offQuestion(label), consequence: own.offConsequence(broughtBy(plugin)) } }
              : {}),
          },
        });
      };

      const About = (plugin: PluginView) => {
        const {
          about,
          commands: added,
          enabled,
          hears,
          modules,
          name,
          newer,
          origin,
          own: itself,
          pages,
          reports,
        } = plugin;
        const failedAt = Array.filterMap([{ ...itself, name }, ...modules], ({ failedAt: at, name: module }) =>
          at === null ? Result.failVoid : Result.succeed({ at, module }),
        );
        return Part(
          h,
          { title: nameOf(plugin) },
          h.p.class("faint").children(words.translate(about)),
          Facts(h, [
            [texts.setup.name, h.code(name)],
            [own.packed, h.code(origin)],
            [
              own.brings,
              Array.isReadonlyArrayEmpty([...modules, ...reports, ...pages, ...added])
                ? null
                : h.ul.children(
                    ...Array.map(modules, ({ kind, label, name: module }) =>
                      h.li
                        .key(`${kind}:${module}`)
                        .children(
                          h.a.attr("href", modulePlace[kind](module).href).children(words.translate(label)),
                          kindAs(own.kind[kind]),
                        ),
                    ),
                    ...Array.map(reports, ({ name: report, title }) =>
                      h.li
                        .key(report)
                        .children(
                          enabled && visit.may(`reports.${report}`)
                            ? h.a
                                .attr("href", StaffRoute.Report.href({ params: { name: report } }))
                                .children(words.translate(title))
                            : words.translate(title),
                          kindAs(own.kind.report),
                        ),
                    ),
                    ...Array.map(pages, (page) => {
                      const isOpen =
                        page.on === null && Array.some(visit.site.pluginPages, (one) => one.name === page.name);
                      return h.li
                        .key(page.name)
                        .children(
                          isOpen
                            ? h.a
                                .attr("href", StaffRoute.PluginPage.href({ params: { name: page.name } }))
                                .children(words.translate(page.title))
                            : words.translate(page.title),
                          kindAs(
                            format.list([
                              own.kind[kindOf(page)],
                              page.isForStaff ? own.readers.staff : own.readers.customers,
                            ]),
                          ),
                        );
                    }),
                    ...Array.map(added, (command) =>
                      h.li
                        .key(`command ${command.name}`)
                        .children(h.code(`${name} ${command.name}`), kindAs(own.kind.command)),
                    ),
                  ),
            ],
            [
              own.hears,
              format.list(
                Array.map(
                  Array.dedupe([...hears, ...Array.flatMap(modules, Struct.get("hears"))]),
                  (event) => texts.hooks.name[event],
                ),
              ),
            ],
            [
              own.failedAt,
              Array.isReadonlyArrayEmpty(failedAt)
                ? null
                : h.ul.children(
                    ...Array.map(failedAt, ({ at, module }) =>
                      h.li
                        .key(module)
                        .children(
                          h.a
                            .attr("href", StaffRoute.Log.href({ search: { kind: "Call", module, only: "failed" } }))
                            .children(format.instant(at)),
                        ),
                    ),
                  ),
            ],
            [own.failures, format.number(failuresOf(plugin))],
          ]),
          newer !== null &&
            h.section
              .class("stack")
              .children(
                h.h3(own.updateTo(newer.version)),
                newer.isFit
                  ? Copyable(h, { props: { text: steps, about: own.updateTo(newer.version) } })
                  : h.p.class("faint small").children(own.unfit),
              ),
        )
          .key(name)
          .id(more);
      };

      return Page(h, {
        props: { title: texts.titles.Plugins },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            Loaded(h, words, h.queries.plugins, ({ plugins, remains }) => {
              const on = Array.filter(plugins, ({ enabled }) => enabled);
              const added = Array.filter(plugins, isAdded);
              const behind = Array.filter(plugins, ({ newer }) => newer !== null);
              const chosen = Array.findFirst(plugins, ({ name }) => name === open);
              return h.div.class("stack stack-l").children(
                Views(h, texts.titles.Plugins, [
                  {
                    label: common.all,
                    count: format.number(plugins.length),
                    href: StaffRoute.Plugins.href(),
                    isCurrent: only === undefined,
                  },
                  ...(Array.isReadonlyArrayNonEmpty(added)
                    ? [
                        {
                          label: own.added,
                          count: format.number(added.length),
                          href: StaffRoute.Plugins.href({ search: { only: "added" } }),
                          isCurrent: only === "added",
                        },
                      ]
                    : []),
                  {
                    label: own.on,
                    count: format.number(on.length),
                    href: StaffRoute.Plugins.href({ search: { only: "on" } }),
                    isCurrent: only === "on",
                  },
                  ...(Array.isReadonlyArrayNonEmpty(behind)
                    ? [
                        {
                          label: own.updates,
                          count: format.number(behind.length),
                          href: StaffRoute.Plugins.href({ search: { only: "behind" } }),
                          isCurrent: only === "behind",
                        },
                      ]
                    : []),
                ]),
                Option.match(chosen, { onNone: () => null, onSome: About }),
                Table(h, words, {
                  rows: pipe(
                    { all: plugins, added, on, behind }[only ?? "all"],
                    // Those that failed lately come first, and then those that were added.
                    Array.sortWith((plugin) => (failuresOf(plugin) > 0 ? 0 : isAdded(plugin) ? 1 : 2), Order.Number),
                  ),
                  key: ({ name }) => name,
                  current: open,
                  empty: { add: null },
                  columns: [
                    {
                      name: texts.setup.name,
                      cell: (plugin) =>
                        h.a
                          .class("words")
                          .attr(
                            "href",
                            `${StaffRoute.Plugins.href({ search: { ...(only === undefined ? {} : { only }), open: plugin.name } })}#${more}`,
                          )
                          .children(nameOf(plugin)),
                    },
                    { name: own.type, isShort: true, cell: typeOf },
                    { name: own.from, isShort: true, cell: ({ source }) => own.source[source] },
                    {
                      name: own.version,
                      isShort: true,
                      cell: ({ newer, version }) => (newer === null ? version : `${version} → ${newer.version}`),
                    },
                    {
                      name: texts.setup.state,
                      isShort: true,
                      cell: (plugin) => {
                        const failures = failuresOf(plugin);
                        if (!plugin.enabled) return Status(h, "quiet", own.off);
                        return failures === 0
                          ? Status(h, "good", own.on)
                          : Status(h, "bad", own.failing(format.count(failures)));
                      },
                    },
                    { name: null, cell: TurnOnOff },
                  ],
                }),
                Array.isReadonlyArrayNonEmpty(remains) &&
                  Part(
                    h,
                    { title: own.remains },
                    Table(h, words, {
                      rows: remains,
                      key: ({ kind, name }) => `${kind}:${name}`,
                      columns: [
                        { name: texts.setup.name, cell: ({ name }) => name },
                        { name: own.type, cell: ({ kind }) => own.kind[kind] },
                        {
                          name: null,
                          cell: (remain) =>
                            Forget(h, {
                              key: `${remain.kind}:${remain.name}`,
                              props: {
                                subject: remain,
                                label: own.forget,
                                look: "text",
                                doubt: {
                                  question: own.forgetQuestion(remain.name),
                                  consequence: own.forgetConsequence,
                                },
                              },
                            }),
                        },
                      ],
                    }),
                  ),
              );
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListPlugins.layer, SwitchPlugin.layer, ForgetRemains.layer]));
