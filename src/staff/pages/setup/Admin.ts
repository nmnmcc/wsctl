/** One of the administrators: how they get in, what they work on, and what becomes of it when they leave. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { KeyState } from "#components/Keys";
import { Loaded, LoadedPage } from "#components/Loaded";
import { Log } from "#components/Log";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { languageOptions, ZoneField } from "#components/Profile";
import { Detail, Figures, Part, PartLink } from "#components/Record";
import { Day, Facts, Moment, Notice, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { AnsweredRequest } from "#domain/ContactRights";
import { AdminId, SessionId } from "#domain/Ids";
import { endonymOf } from "#domain/Language";
import { covers, grants, type Permission } from "#domain/Permission";
import type { SessionView } from "#domain/Sessions";
import { type AdminDetail, AdminInput, type ApiKeyView, type RoleView, WorkKind } from "#domain/Staff";
import type { DepartmentView } from "#domain/Support";
import { Place, placeName } from "#entrance/Security";

import { commands, queries } from "../../Client.ts";
import { permissionsOfKey } from "../../Keys.ts";
import { neededNames } from "../../Permissions.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { actorOf, entryName } from "../logs/EntryTexts.ts";
import { ListTimeline } from "../logs/LogParts.ts";
import { NoticeFields } from "../profile/Notices.ts";
import { ListDepartments } from "../support/Desk.ts";
import { AdminBadge, Face, stepsNamed, workNames } from "./AdminParts.ts";
import { ListKeys } from "./ApiKeys.ts";
import { Leave, LeavingForm } from "./LeavingForm.ts";
import { ListAdmins, ListRoles } from "./Parts.ts";

const group = "admins";
const needs = "admins.change";

class GetAdmin extends UiHttpApi.QueryService<GetAdmin>()("staff/GetAdmin", { ...queries, group, endpoint: "get" }) {}
class ListSessions extends UiHttpApi.QueryService<ListSessions>()("staff/ListAdminSessions", {
  ...queries,
  group,
  endpoint: "sessions",
}) {}
class EditAdmin extends UiHttpApi.CommandService<EditAdmin>()("staff/EditAdmin", {
  ...commands,
  group,
  endpoint: "edit",
}) {}
class SendReset extends UiHttpApi.CommandService<SendReset>()("staff/SendReset", {
  ...commands,
  group,
  endpoint: "sendReset",
}) {}
class ChooseEmergency extends UiHttpApi.CommandService<ChooseEmergency>()("staff/ChooseEmergency", {
  ...commands,
  group,
  endpoint: "chooseEmergency",
}) {}
class Stay extends UiHttpApi.CommandService<Stay>()("staff/StayAdmin", { ...commands, group, endpoint: "stay" }) {}
class Return extends UiHttpApi.CommandService<Return>()("staff/ReturnAdmin", {
  ...commands,
  group,
  endpoint: "return",
}) {}
class DeclineAccess extends UiHttpApi.CommandService<DeclineAccess>()("staff/DeclineAccess", {
  ...commands,
  group,
  endpoint: "declineAccess",
}) {}
class EndSession extends UiHttpApi.CommandService<EndSession>()("staff/EndAdminSession", {
  ...commands,
  group,
  endpoint: "endSession",
}) {}
class EndSessions extends UiHttpApi.CommandService<EndSessions>()("staff/EndAdminSessions", {
  ...commands,
  group,
  endpoint: "endSessions",
}) {}

const args = (id: AdminId) => ({ params: { id } });
const StayButton = Action.make("StayButton", AdminId, { command: Stay, needs, args });
const ReturnButton = Action.make("ReturnButton", AdminId, { command: Return, needs, args });
const SignOutEverywhere = Action.make("SignOutAdmin", AdminId, { command: EndSessions, needs, args });
const SignOut = Action.make("SignOutAdminOnce", Schema.Struct({ id: AdminId, sessionId: SessionId }), {
  command: EndSession,
  needs,
  args: (params) => ({ params }),
});
const DeclineButton = Action.make("DeclineAccess", Schema.Struct({ id: AdminId, ...AnsweredRequest.fields }), {
  command: DeclineAccess,
  needs,
  args: ({ id, ...query }) => ({ params: { id }, query }),
});
const Menu = More.make("AdminMenu", AdminId, {
  reset: More.doing({ command: SendReset, needs, args }),
  asEmergency: More.doing({
    command: ChooseEmergency,
    needs,
    args: (id) => ({ params: { id }, payload: { isEmergency: true } }),
  }),
  asOthers: More.doing({
    command: ChooseEmergency,
    needs,
    args: (id) => ({ params: { id }, payload: { isEmergency: false } }),
  }),
});

const EditForm = Form.about("EditForm", AdminId, {
  input: AdminInput,
  command: EditAdmin,
  needs,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(AdminInput);
type Values = typeof AdminInput.Encoded;

const { Admin: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Closed: {} });

/** How many entries of the log stand here. The rest is a page further. */
const most = 5;

interface Choices {
  readonly roles: ReadonlyArray<RoleView>;
  readonly departments: ReadonlyArray<DepartmentView>;
}

export const Admin = Html.component({
  name: "Admin",
  props: Schema.Struct({ route: StaffRoute.subset(["Admin"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    admin: { query: GetAdmin, args: ({ props }) => ({ params: props.route.params }) },
    admins: { query: ListAdmins, args: () => ({}) },
    roles: { query: ListRoles, args: () => ({}) },
    departments: { query: ListDepartments, args: () => ({}) },
    keys: { query: ListKeys, args: () => ({}) },
    sessions: {
      query: ListSessions,
      args: ({ props, reads: { visit } }) => (visit.may(needs) ? { params: props.route.params } : undefined),
    },
    activities: {
      query: ListTimeline,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Log") ? { query: { kind: "Activity" as const, adminId: route.params.id } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: { Closed: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, entrance } = messages;
      const { customers, logs, profile, setup, titles } = texts;
      const { access, people } = customers;
      const { devices } = entrance.security;
      const { admins: own } = setup;
      const { params, search } = h.props.route;

      const editing = (
        form: Fields.Parts<Values>,
        { departments, roles }: Choices,
        { isEmergency, services }: AdminDetail,
      ) => {
        const fields = Fields.of(h, words, form);
        const { roleId } = form.whole.value;
        const chosen = Array.findFirst(roles, ({ id }) => id === roleId);
        const may = (permission: Permission) =>
          Option.exists(chosen, ({ permissions }) => grants(permissions, permission));
        return fields.form(
          fields.text(fields.cell("name"), { label: profile.own.name }),
          fields.text(fields.cell("email"), { label: own.email, type: "email" }),
          fields.select(fields.cell("roleId"), {
            label: own.role,
            // Whatever is chosen here holds only until they come from there again.
            ...(!isEmergency && Array.some(services, ({ givesRole }) => givesRole) && { hint: own.roleHint }),
            // Nobody gives away more than they have.
            options: Array.map(
              Array.filter(roles, ({ permissions }) => covers(visit.session?.permissions ?? [], permissions)),
              ({ id, name }) => ({ value: id, label: name }),
            ),
          }),
          Array.isReadonlyArrayNonEmpty(departments) &&
            fields.checks(fields.cell("departments"), {
              label: own.departments,
              hint: own.departmentsHint,
              options: Array.map(departments, ({ id, name }) => ({ value: id, label: words.translate(name) })),
            }),
          fields.select(fields.cell("language"), {
            label: profile.own.language,
            options: languageOptions(visit.pagesIn, [fields.cell("language").value]),
          }),
          ZoneField(h, words, fields, fields.cell("timeZone"), {
            label: profile.own.timeZone,
            none: own.timeZoneNone,
          }),
          fields.group(
            "notices",
            { label: profile.own.notices },
            NoticeFields(h, fields, texts, fields.cell("notices"), may),
          ),
          fields.submit(common.save),
        );
      };

      const sessions = ({ id, name }: AdminDetail, all: ReadonlyArray<SessionView>) =>
        Part(
          h,
          {
            title: people.sessions,
            more:
              Array.isReadonlyArrayNonEmpty(all) &&
              SignOutEverywhere(h, {
                props: {
                  subject: id,
                  label: access.signOutAll,
                  look: "text",
                  doubt: { question: access.signOutQuestion(name), consequence: devices.consequence },
                },
              }),
          },
          Table(h, words, {
            rows: all,
            key: ({ id: sessionId }) => sessionId,
            empty: { text: people.nowhere, add: null },
            columns: [
              { name: devices.device, cell: ({ device }) => messages.device(device) },
              { name: devices.network, cell: (session) => Place(h, words, session) },
              { name: devices.since, cell: ({ createdAt }) => Recent(h, words, createdAt) },
              { name: words.messages.keys.lastUsedAt, cell: ({ seenAt }) => Recent(h, words, seenAt) },
              {
                name: null,
                isShort: true,
                cell: (session) =>
                  SignOut(h, {
                    key: session.id,
                    props: {
                      subject: { id, sessionId: session.id },
                      label: common.signOutThere,
                      object: placeName(words, session),
                      look: "text",
                    },
                  }),
              },
            ],
          }),
        );

      const keys = (all: ReadonlyArray<ApiKeyView>) =>
        Part(
          h,
          { title: setup.roles.keys },
          Table(h, words, {
            rows: all,
            key: ({ id }) => id,
            empty: { add: null },
            columns: [
              {
                name: setup.name,
                cell: ({ description, id }) =>
                  h.a.attr("href", StaffRoute.ApiKey.href({ params: { id } })).children(description),
              },
              {
                name: words.messages.keys.permissions,
                cell: permissionsOfKey(h, words, texts),
              },
              { name: setup.state, cell: (key) => KeyState(h, words, key) },
              {
                name: words.messages.keys.lastUsedAt,
                cell: ({ lastUse }) => (lastUse === null ? setup.never : Recent(h, words, lastUse.at)),
              },
              {
                name: words.messages.keys.expiresAt,
                isShort: true,
                cell: ({ expiresAt }) =>
                  expiresAt === null ? words.messages.keys.endless : Day(h, words, format.dayOf(expiresAt)),
              },
            ],
          }),
        );

      const details = (
        { departments: ids, language, notices, services, timeZone }: AdminDetail,
        { departments }: Choices,
      ) => {
        const theirs = Array.filter(departments, ({ id }) => Array.contains(ids, id));
        const told = Struct.keys(notices);
        return Part(
          h,
          { title: people.details },
          Facts(h, [
            [profile.own.language, endonymOf(language)],
            [profile.own.timeZone, timeZone ?? own.timeZoneNone],
            [own.services, format.list(Array.map(services, ({ name }) => name))],
            [own.departments, format.list(Array.map(theirs, ({ name }) => words.translate(name)))],
            [profile.own.notices, format.list(Array.map(told, (notice) => profile.own.notice[notice]))],
          ]),
        );
      };

      const work = ({ id, work: much }: AdminDetail) => {
        const names = workNames(texts);
        const hrefs: Readonly<Record<WorkKind, string | false>> = {
          tickets: visit.sees("Tickets") && StaffRoute.Tickets.href({ search: { assigneeId: id } }),
          todos: visit.sees("Todos") && StaffRoute.Todos.href({ search: { assignee: id } }),
          projects: visit.sees("Projects") && StaffRoute.Projects.href({ search: { assigneeId: id } }),
          waiting: visit.sees("Queue") && StaffRoute.Queue.href({ search: { assignee: id } }),
        };
        return Part(
          h,
          { title: own.assigned },
          Facts(
            h,
            Array.map(WorkKind.literals, (kind) => {
              const count = format.number(much[kind]);
              const href = hrefs[kind];
              return [names[kind], href === false ? count : h.a.attr("href", href).children(count)] as const;
            }),
          ),
        );
      };

      const found = AsyncResult.all({
        admin: h.queries.admin,
        choices: AsyncResult.all({ departments: h.queries.departments, roles: h.queries.roles }),
      });

      return LoadedPage(h, words, found, ({ admin, choices }) => {
        const { createdAt, disabled, email, hasJoined, id, isEmergency, lastLoginAt, leavesAt, name } = admin;
        const { request, roleId, secondSteps } = admin;
        const role = Array.findFirst(choices.roles, (one) => one.id === roleId);
        const mayChange =
          visit.may(needs) &&
          Option.exists(role, ({ permissions }) => covers(visit.session?.permissions ?? [], permissions));
        const isEditing = search.form === "edit" && mayChange;
        const isLeaving = search.form === "leave" && mayChange && !disabled;

        return Page(h, {
          props: { title: name },
          view: (page) =>
            Detail(
              h,
              {
                title: h.div.class("row").children(Face(h, visit, admin), page.title(h.h1)),
                state: AdminBadge(h, words, texts, admin),
                about: email === name ? null : email,
                actions: [
                  mayChange &&
                    LinkButton(h, {
                      label: common.edit,
                      icon: "edit",
                      href: StaffRoute.Admin.href({ params, search: { form: "edit" } }),
                    }),
                  mayChange && disabled && ReturnButton(h, { props: { subject: id, label: own.leave.back } }),
                  mayChange &&
                    leavesAt !== null &&
                    StayButton(h, { props: { subject: id, label: own.leave.stay, look: "side" } }),
                  Menu(h, {
                    props: {
                      subject: id,
                      about: name,
                      entries: More.possible([
                        mayChange &&
                          !disabled && {
                            name: "reset",
                            label: hasJoined ? own.sendReset : own.inviteAgain,
                            icon: "mail",
                            success: own.linkSent,
                          },
                        mayChange &&
                          Array.isReadonlyArrayNonEmpty(secondSteps) &&
                          !disabled && {
                            label: own.letIn.action,
                            icon: "key",
                            href: StaffRoute.LettingIn.href({ params }),
                          },
                        // It is there for the day on which the service of the company does not answer.
                        mayChange &&
                          !disabled &&
                          (isEmergency || Array.isReadonlyArrayNonEmpty(visit.services)) && {
                            name: isEmergency ? "asOthers" : "asEmergency",
                            label: isEmergency ? own.asOthers : own.asEmergency,
                            icon: "key",
                          },
                        visit.may("all") && {
                          label: titles.Notes,
                          icon: "note",
                          href: StaffRoute.Notes.href({ search: { author: id } }),
                        },
                        mayChange &&
                          !disabled && {
                            label: own.leave.action,
                            icon: "lock",
                            isBad: true,
                            href: StaffRoute.Admin.href({ params, search: { form: "leave" } }),
                          },
                      ]),
                    },
                  }),
                ],
                notices: [visit.may(needs) && !mayChange && Notice(h, "info", setup.beyondYou)],
                figures: Figures(h, [
                  [own.role, h.a.attr("href", StaffRoute.Role.href({ params: { id: roleId } })).children(admin.role)],
                  [own.twoStep, stepsNamed(words, secondSteps)],
                  [own.emergency, isEmergency ? common.yes : null],
                  [own.lastLogin, lastLoginAt === null ? setup.never : Moment(h, words, lastLoginAt)],
                  [own.addedOn, Day(h, words, format.dayOf(createdAt))],
                ]),
                aside: [work(admin), details(admin, choices)],
              },
              request !== null &&
                Part(
                  h,
                  {
                    title: own.asked,
                    more:
                      mayChange &&
                      DeclineButton(h, {
                        props: { subject: { id, askedAt: request.askedAt }, label: own.decline, look: "text" },
                      }),
                  },
                  Facts(h, [
                    [own.asks, neededNames(texts, words, request.needs)],
                    [own.askedAt, Moment(h, words, request.askedAt)],
                  ]),
                ),
              mayChange && Loaded(h, words, h.queries.sessions, (all) => sessions(admin, all)),
              Loaded(h, words, h.queries.keys, (all) => keys(Array.filter(all, (key) => key.admin.id === id))),
              visit.sees("Log") &&
                Part(
                  h,
                  {
                    title: logs.views.Activity,
                    more: PartLink(h, words, {
                      href: StaffRoute.Log.href({ search: { kind: "Activity", adminId: id } }),
                      label: common.seeAll,
                      of: logs.views.Activity,
                    }),
                  },
                  Loaded(h, words, h.queries.activities, ({ entries }) =>
                    Log(
                      h,
                      Array.map(Array.take(entries, most), (entry) => ({
                        key: entry.id,
                        when: format.instant(entry.createdAt),
                        who: actorOf(h.reads, entry),
                        what: entryName(h.reads)(entry),
                      })),
                    ),
                  ),
                ),
              Front(h, {
                props: {
                  title: isEditing ? own.edit : isLeaving ? own.leave.title(name) : null,
                  name: "form",
                },
                slots: {
                  form: isEditing
                    ? EditForm(h, {
                        props: {
                          subject: id,
                          initial: filled(
                            Struct.pick(admin, [
                              "name",
                              "email",
                              "language",
                              "timeZone",
                              "roleId",
                              "departments",
                              "notices",
                            ]),
                          ),
                        },
                        onEmit: { Sent: () => Message.Closed() },
                        view: (form) => editing(form, choices, admin),
                      })
                    : isLeaving
                      ? Loaded(h, words, h.queries.admins, (admins) =>
                          LeavingForm(h, h.reads, { admins, detail: admin, roles: choices.roles }, () =>
                            Message.Closed(),
                          ),
                        )
                      : null,
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetAdmin.layer,
      ListAdmins.layer,
      ListRoles.layer,
      ListDepartments.layer,
      ListKeys.layer,
      ListSessions.layer,
      ListTimeline.layer,
      EditAdmin.layer,
      SendReset.layer,
      ChooseEmergency.layer,
      Stay.layer,
      Return.layer,
      DeclineAccess.layer,
      EndSession.layer,
      EndSessions.layer,
      Leave.layer,
    ]),
  );
