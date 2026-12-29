/** A service with which customers sign in, or the staff: how that goes, what the service has to know of wsctl, and who depends on it. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Facts, Moment } from "#components/Show";
import { Table } from "#components/Table";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { gathered } from "#domain/Completed";
import { ProviderEdit, ProviderEnding, ProviderInput, type ProviderView, realmOf } from "#domain/Identities";
import { IdentityProviderId, type RoleId } from "#domain/Ids";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { LastDays, LastTest, State } from "./ConnectionParts.ts";
import { ConnectionTest } from "./ConnectionTest.ts";
import { Credentials } from "./Credentials.ts";
import { IdentityProviderInputs, type Values } from "./IdentityProviderForm.ts";
import { ListRoles } from "./Parts.ts";
import { SignInColleagues } from "./SignInColleagues.ts";
import { SignInPeople } from "./SignInPeople.ts";

const group = "identityProviders";

class GetProvider extends UiHttpApi.QueryService<GetProvider>()("staff/GetProvider", {
  ...queries,
  group,
  endpoint: "get",
}) {}
class EditProvider extends UiHttpApi.CommandService<EditProvider>()("staff/EditProvider", {
  ...commands,
  group,
  endpoint: "edit",
}) {}
class OfferProvider extends UiHttpApi.CommandService<OfferProvider>()("staff/OfferProvider", {
  ...commands,
  group,
  endpoint: "offer",
}) {}
class WithdrawProvider extends UiHttpApi.CommandService<WithdrawProvider>()("staff/WithdrawProvider", {
  ...commands,
  group,
  endpoint: "withdraw",
}) {}
class RemoveProvider extends UiHttpApi.CommandService<RemoveProvider>()("staff/RemoveProvider", {
  ...commands,
  group,
  endpoint: "remove",
}) {}

const args = (id: IdentityProviderId) => ({ params: { id } });

const EditForm = Form.about("EditForm", IdentityProviderId, {
  input: ProviderEdit,
  command: EditProvider,
  args: (payload, id) => ({ params: { id }, payload }),
  forget: (values) => Struct.omit(values, ["secret"]),
});
const encoded = Form.filled(ProviderEdit);
const filled = (provider: ProviderView): Values =>
  encoded(Struct.omit(provider, ["id", "returnUrl", "people", "enabled"]));

/** The same with another secret, and nothing else asked. */
const SecretForm = Form.about("SecretForm", IdentityProviderId, {
  input: gathered(ProviderEdit, ProviderInput),
  command: EditProvider,
  args: (payload, id) => ({ params: { id }, payload }),
});

const WithdrawForm = Form.about("WithdrawForm", IdentityProviderId, {
  input: ProviderEnding,
  command: WithdrawProvider,
  args: (payload, id) => ({ params: { id }, payload }),
});
const OfferButton = Action.make("OfferButton", IdentityProviderId, {
  command: OfferProvider,
  needs: "settings.change",
  args,
});
const Menu = More.make("Menu", IdentityProviderId, {
  remove: More.doing({
    command: RemoveProvider,
    needs: "settings.delete",
    args,
    backTo: () => StaffRoute.Connections.href({ search: { kind: "signIn" } }),
  }),
});

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { IdentityProvider: address } = Router.navigable(StaffRoute);

export const IdentityProvider = Html.component({
  name: "IdentityProvider",
  props: Schema.Struct({ route: StaffRoute.subset(["IdentityProvider"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    service: { query: GetProvider, args: ({ props: { route } }) => ({ params: route.params }) },
    // Only those are asked for them who see the staff.
    roles: { query: ListRoles, args: ({ reads: { visit } }) => (visit.may("admins") ? {} : undefined) },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, vocabulary } = messages;
      const { connections } = texts;
      const own = texts.setup.identityProviders;
      const { params, search } = h.props.route;
      const { do: open, ...filter } = search;
      const { id } = params;
      const here = StaffRoute.IdentityProvider.href({ params });

      return LoadedPage(h, words, h.queries.service, ({ alone, provider, secrets, standing, today }) => {
        const { clientId, enabled, issuer, kind, name, people, registers, returnUrl, staff } = provider;
        const roles = Option.getOrNull(AsyncResult.value(h.queries.roles));
        const isForStaff = staff !== null;
        const seesPeople = !isForStaff && visit.may("customers");
        // Whoever says how the staff get in can let in anybody.
        const mayChange = !isForStaff || visit.may("admins.change");
        const roleName = (roleId: RoleId) =>
          Option.match(
            Array.findFirst(roles ?? [], (role) => role.id === roleId),
            { onNone: () => "–", onSome: (role) => role.name },
          );

        const edit = () =>
          EditForm(h, {
            props: { subject: id, initial: filled(provider) },
            onEmit: { Sent: () => Message.Saved() },
            view: (form) =>
              IdentityProviderInputs(h, words, texts, form, {
                back: here,
                isStored: true,
                site: visit.site,
                roles: visit.may("admins.change") ? roles : null,
                own: visit.session === null ? [] : visit.session.permissions,
              }),
          });
        const exchange = () =>
          SecretForm(h, {
            props: { subject: id, initial: { ...filled(provider), secretEndsOn: null } },
            onEmit: { Sent: () => Message.Saved() },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                fields.secret(fields.cell("secret"), { label: connections.newSecret, isStored: false }),
                fields.optionalDay(fields.cell("secretEndsOn"), { label: connections.endsOn }),
                fields.finish(connections.replace, here),
              );
            },
          });
        const withdraw = () =>
          WithdrawForm(h, {
            props: { subject: id, initial: { tells: alone > 0 } },
            onEmit: { Sent: () => Message.Saved() },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                Facts(h, [
                  [own.signsIn, format.number(people)],
                  // Who may see customers finds them below.
                  [without, alone > 0 && seesPeople ? null : format.number(alone)],
                ]),
                alone > 0 &&
                  seesPeople &&
                  h.div.class("stack").children(
                    h.h3(own.alone),
                    SignInPeople(h, {
                      key: "alone",
                      props: { id, filter: { ...filter, only: "alone" }, within: "off" },
                    }),
                  ),
                alone > 0 && fields.checkbox(fields.cell("tells"), { label: own.tells }),
                alone > 0 && form.whole.value.tells && Facts(h, [[own.mails, format.number(alone)]]),
                fields.finish(own.turnOff, here),
              );
            },
          });
        /** What those have who have set up nothing else: a code from a mail, or no way in at all. */
        const without = isForStaff ? own.onlyThis : own.alone;
        /** What is in front of the page, with what it is called. */
        const front = {
          edit: { title: name, form: edit },
          secret: { title: connections.replacing(own.secret), form: exchange },
          off: { title: own.turningOff(name), form: withdraw },
        } as const;
        const shown = open === undefined || !mayChange || (open === "off" && !enabled) ? null : front[open];

        return Page(h, {
          props: { title: name },
          view: (page) =>
            h.section
              .key(id)
              .class("stack stack-l")
              .children(
                Head(h, {
                  title: page.title(h.h1),
                  state: State(h, words, texts, standing),
                  ...(vocabulary.providerKind[kind] !== name && { about: vocabulary.providerKind[kind] }),
                  actions: [
                    mayChange &&
                      !enabled &&
                      OfferButton(h, { props: { subject: id, label: own.turnOn, success: own.on, look: "main" } }),
                    ConnectionTest(h, {
                      props: { connection: { _tag: "SignIn", id }, name, look: enabled ? "main" : "side" },
                    }),
                    mayChange &&
                      Opening(h, {
                        key: "edit",
                        props: {
                          label: common.edit,
                          href: StaffRoute.IdentityProvider.href({ params, search: { do: "edit" } }),
                        },
                      }),
                    mayChange &&
                      enabled &&
                      Opening(h, {
                        key: "off",
                        props: {
                          label: own.turnOff,
                          href: StaffRoute.IdentityProvider.href({ params, search: { do: "off" } }),
                        },
                      }),
                    mayChange &&
                      Menu(h, {
                        props: {
                          subject: id,
                          entries: [
                            {
                              name: "remove",
                              label: common.remove,
                              icon: "delete",
                              isBad: true,
                              doubt: { question: own.question(name), consequence: own.consequence },
                            },
                          ],
                        },
                      }),
                  ],
                }),
                Figures(h, [
                  [
                    connections.succeededAt,
                    standing.succeededAt === null ? "–" : Moment(h, words, standing.succeededAt),
                  ],
                  [own.people, format.number(people)],
                  [own.today, format.number(today.worked)],
                  [own.failedToday, format.number(today.failed)],
                ]),
                LastDays(h, words, texts, standing.days),
                h.div.class("columns columns-l").children(
                  LastTest(h, words, texts, standing.test),
                  h.section.class("card stack").children(
                    h.h2(connections.configuration),
                    Facts(h, [
                      [own.returnUrl, Copyable(h, { key: "address", props: { text: returnUrl } })],
                      [own.clientId, Copyable(h, { key: "client", props: { text: clientId } })],
                      [own.issuer, issuer === null ? null : issuer.href],
                      [own.who, own.realms[realmOf({ staff })]],
                      [own.registers, registers ? common.yes : common.no],
                      [own.claim, staff?.claim],
                      [own.secondStep, staff === null ? null : staff.secondStep ? common.yes : common.no],
                      [own.demanded, staff === null ? null : staff.demanded ? common.yes : common.no],
                    ]),
                  ),
                ),
                Credentials(h, words, texts, {
                  secrets,
                  labelOf: () => own.secret,
                  replacing: () => StaffRoute.IdentityProvider.href({ params, search: { do: "secret" } }),
                }),
                staff !== null &&
                  Array.isReadonlyArrayNonEmpty(staff.rules) &&
                  Part(
                    h,
                    { title: own.rules },
                    Table(h, words, {
                      rows: staff.rules,
                      key: ({ group: of }) => of,
                      columns: [
                        { name: own.group, cell: ({ group: of }) => of },
                        {
                          name: texts.setup.admins.role,
                          cell: ({ roleId }) =>
                            visit.sees("Role")
                              ? h.a
                                  .attr("href", StaffRoute.Role.href({ params: { id: roleId } }))
                                  .children(roleName(roleId))
                              : roleName(roleId),
                        },
                      ],
                    }),
                  ),
                isForStaff && visit.may("admins") && SignInColleagues(h, { props: { id } }),
                seesPeople &&
                  h.div.class("stack").children(
                    Views(h, own.people, [
                      {
                        label: own.people,
                        count: format.number(people),
                        href: here,
                        isCurrent: filter.only === undefined,
                      },
                      {
                        label: own.alone,
                        count: format.number(alone),
                        href: StaffRoute.IdentityProvider.href({ params, search: { only: "alone" } }),
                        isCurrent: filter.only === "alone",
                      },
                    ]),
                    SignInPeople(h, { key: "people", props: { id, filter } }),
                  ),
                Front(h, {
                  props: { title: shown === null ? null : shown.title, name: "do" },
                  slots: { form: h.div.key(open ?? "none").children(shown === null ? null : shown.form()) },
                }),
              ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetProvider.layer,
      EditProvider.layer,
      OfferProvider.layer,
      WithdrawProvider.layer,
      RemoveProvider.layer,
      ListRoles.layer,
    ]),
  );
