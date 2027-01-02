/** Everything that the operator sets up, with what is set now, and a field that finds a place by what is set there. */
import { Array, Option, Result, Schema, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { IconButton, LinkButton } from "#components/Button";
import { Filter, FilterText } from "#components/Filter";
import { Lines } from "#components/Lines";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Moment } from "#components/Show";
import { Words } from "#components/Words";
import { stepsLeft } from "#domain/Health";

import * as Navigation from "../../Navigation.ts";
import { pagesBesideRules, placesElsewhere, pluginsFor, pluginsIn } from "../../PagesFound.ts";
import { StaffRoute } from "../../routes.ts";
import { rulesNamed } from "../../SetupPlaces.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetFirstSteps } from "../overview/Counts.ts";
import { OpenSteps } from "../overview/StepList.ts";
import { type CurrentValues, currentValues } from "./CurrentValues.ts";
import { GetSettings, GetSetupState, ListPlugins } from "./Parts.ts";
import { RulesFound } from "./RulesFound.ts";

const Message = UiSchema.TaggedEnum({
  /** In a small window the places of one group are shown at a time. */
  Unfolded: { group: Schema.String },
});

export const Setup = Html.component({
  name: "Setup",
  props: Schema.Struct({ route: StaffRoute.subset(["Setup"]) }),
  model: Schema.Struct({ unfolded: Schema.NullOr(Schema.String) }),
  message: Message,
  reads: { texts: Texts, visit: Visit, words: Words },
  queries: {
    steps: { query: GetFirstSteps, args: ({ reads: { visit } }) => (visit.sees("FirstSteps") ? {} : undefined) },
    settings: { query: GetSettings, args: ({ reads: { visit } }) => (visit.sees("Settings") ? {} : undefined) },
    state: { query: GetSetupState, args: ({ reads: { visit } }) => (visit.sees("Settings") ? {} : undefined) },
    plugins: {
      query: ListPlugins,
      args: ({ props: { route }, reads: { visit } }) => pluginsFor(visit, route.search.find ?? ""),
    },
  },
})
  .make({
    init: () => ({ unfolded: null }),
    update: {
      Unfolded: ($, { group }) => ({ unfolded: $.model.unfolded === group ? null : group }),
    },
    view: (h, { unfolded }) => {
      const { texts, visit, words } = h.reads;
      const { hub, versions } = texts.setup;
      const { common } = words.messages;
      const groups = visit.session === null ? [] : Navigation.setupFor(visit.session, visit.site);
      const text = String.trim(h.props.route.search.find ?? "");
      const isSought = String.isNonEmpty(text);
      const rules = isSought && visit.sees("Settings") ? rulesNamed(texts, text) : [];
      const found = pagesBesideRules({ texts, words, visit, plugins: pluginsIn(h.queries.plugins) }, text);
      const [here, elsewhere] = Array.partition(found, (page) =>
        page.isSetup ? Result.succeed(page) : Result.fail(page),
      );
      const linesOf = (label: string, pages: typeof found) =>
        Lines(
          h,
          label,
          Array.map(pages, ({ about, href, icon, name }) => ({ key: href, name, icon, about, href })),
        );
      const state = Option.getOrNull(AsyncResult.value(h.queries.state));
      const left = Option.match(AsyncResult.value(h.queries.steps), {
        onNone: () => null,
        onSome: ({ steps }) => stepsLeft(steps).length,
      });
      const now: CurrentValues = Option.match(AsyncResult.value(h.queries.settings), {
        onNone: () => ({}),
        onSome: (settings) => (state === null ? {} : currentValues(words, texts, settings, state, left)),
      });
      return Page(h, {
        props: { title: texts.frame.areas.setup },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              actions:
                state === null
                  ? []
                  : [
                      state.drafts > 0 &&
                        LinkButton(h, {
                          label:
                            state.publishable > 0
                              ? versions.publish(words.format.count(state.publishable))
                              : texts.titles.SettingsDraft,
                          href: StaffRoute.SettingsDraft.href(),
                          look: "main",
                        }),
                      LinkButton(h, {
                        label: texts.titles.SettingsVersions,
                        href: StaffRoute.SettingsVersions.href(),
                        icon: "schedule",
                      }),
                    ],
            }),
            !isSought &&
              state !== null &&
              Figures(h, [
                [
                  versions.current,
                  h.a
                    .attr("href", StaffRoute.SettingsVersions.href())
                    .children(words.format.number(state.version.number)),
                ],
                [versions.publishedAt, Moment(h, words, state.version.publishedAt)],
                [texts.setup.roles.staff, state.version.admin ?? "–"],
                [
                  texts.titles.SettingsDraft,
                  h.a
                    .attr("href", StaffRoute.SettingsDraft.href())
                    .children(common.unsaved(words.format.count(state.drafts))),
                ],
              ]),
            // Until they are done, the first steps come first.
            !isSought &&
              Option.match(AsyncResult.value(h.queries.steps), {
                onNone: () => null,
                onSome: ({ steps }) => OpenSteps(h, h.reads, steps),
              }),
            Filter(h, FilterText({ label: hub.find, name: "find", value: h.props.route.search.find })),
            Array.isReadonlyArrayNonEmpty(rules) && RulesFound(h, { props: { rules } }),
            ...(isSought
              ? [
                  Array.isReadonlyArrayNonEmpty(here) && linesOf(texts.frame.areas.setup, here),
                  Array.isReadonlyArrayNonEmpty(elsewhere) &&
                    Part(h, { title: texts.search.pages }, linesOf(texts.search.pages, elsewhere)),
                  Array.isReadonlyArrayEmpty(found) &&
                    Array.isReadonlyArrayEmpty(rules) &&
                    h.div
                      .class("empty stack")
                      .attr("role", "status")
                      .children(
                        h.p(common.notFound),
                        h.div
                          .class("row")
                          .children(
                            ...Array.map(placesElsewhere(texts, text), ({ label, ...link }) =>
                              h.a.key(label).attrs(link).children(label),
                            ),
                          ),
                      ),
                ]
              : [
                  h.div.class("directory").children(
                    ...Array.map(groups, ({ group, places }) => {
                      const title = hub.groups[group];
                      const isUnfolded = unfolded === group;
                      const list = h.id(`group-${group}`);
                      return h.section
                        .key(group)
                        .id(group)
                        .class("stack setup-part", isUnfolded && "setup-part-unfolded")
                        .children(
                          h.div.class("row-apart").children(
                            h.h2(title),
                            h.span.class("setup-part-size").children(words.format.number(places.length)),
                            IconButton(h, {
                              icon: isUnfolded ? "up" : "down",
                              label: title,
                              isBare: true,
                              onPress: Message.Unfolded({ group }),
                            }).attrs({ "aria-expanded": `${isUnfolded}`, "aria-controls": list }),
                          ),
                          Lines(
                            h,
                            title,
                            Array.map(places, (place) => ({
                              key: place.name,
                              name: Navigation.placeName(texts, place),
                              href: place.href(),
                              about: now[place.name],
                            })),
                          ).id(list),
                        );
                    }),
                  ),
                ]),
          ),
      });
    },
  })
  .pipe(Component.provide([GetFirstSteps.layer, GetSettings.layer, GetSetupState.layer, ListPlugins.layer]));
