/** The people of an account: its owner, who else gets into it, and who only gets copies of its mails. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import {
  CopiesField,
  isLimited,
  limitsIn,
  permissionsText,
  RightsFields,
  undecided,
  WhoFields,
} from "#components/Contact";
import { Editing } from "#components/Editing";
import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { languageOptions } from "#components/Profile";
import { Part, PartLink } from "#components/Record";
import { Cut, Recent, Status } from "#components/Show";
import { ContactBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Unfold } from "#components/Unfold";
import { Words } from "#components/Words";
import { ContactForm, contactName, CustomerView, type StaffContactView } from "#domain/Accounts";
import { invitedFor } from "#domain/ContactRights";
import { ContactId, CustomerId } from "#domain/Ids";
import type { Means } from "#domain/Users";
import { AccountMailKind, ContactPermission } from "#domain/Vocabulary";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { waysIn } from "./Means.ts";

export class ListContacts extends UiHttpApi.QueryService<ListContacts>()("staff/ListContacts", {
  ...queries,
  group: "customers",
  endpoint: "contacts",
}) {}
class AddContact extends UiHttpApi.CommandService<AddContact>()("staff/AddContact", {
  ...commands,
  group: "customers",
  endpoint: "addContact",
}) {}
class EditContact extends UiHttpApi.CommandService<EditContact>()("staff/EditContact", {
  ...commands,
  group: "customers",
  endpoint: "editContact",
}) {}
class RemoveContact extends UiHttpApi.CommandService<RemoveContact>()("staff/RemoveContact", {
  ...commands,
  group: "customers",
  endpoint: "removeContact",
}) {}
class InviteAgain extends UiHttpApi.CommandService<InviteAgain>()("staff/InviteAgain", {
  ...commands,
  group: "customers",
  endpoint: "inviteContact",
}) {}
class HandOver extends UiHttpApi.CommandService<HandOver>()("staff/HandOver", {
  ...commands,
  group: "customers",
  endpoint: "handOver",
}) {}
class ChoosePayer extends UiHttpApi.CommandService<ChoosePayer>()("staff/ChoosePayer", {
  ...commands,
  group: "customers",
  endpoint: "choosePayer",
}) {}

/** A contact is known only within the account. */
const Place = Schema.Struct({ id: CustomerId, contactId: ContactId });

const AddForm = Form.about("AddForm", CustomerId, {
  input: ContactForm,
  command: AddContact,
  needs: "customers.access",
  args: (payload, id) => ({ params: { id }, payload }),
});
const EditForm = Form.about("EditForm", Place, {
  input: ContactForm,
  command: EditContact,
  needs: "customers.access",
  args: (payload, params) => ({ params, payload }),
});
const filled = Form.filled(ContactForm);

const about = (params: typeof Place.Type) => ({ params });
const Menu = More.make("Menu", Place, {
  invite: More.doing({ command: InviteAgain, needs: "customers.access", args: about }),
  handOver: More.doing({
    command: HandOver,
    needs: "customers.access",
    args: ({ contactId, id }) => ({ params: { id }, payload: { contactId } }),
  }),
  bill: More.doing({ command: ChoosePayer, args: ({ contactId, id }) => ({ params: { id }, payload: { contactId } }) }),
  endBill: More.doing({ command: ChoosePayer, args: ({ id }) => ({ params: { id }, payload: { contactId: null } }) }),
  remove: More.doing({ command: RemoveContact, needs: "customers.access", args: about }),
});

/** Whether anything is known of a contact that stands folded away in the form. */
const isDescribed = (contact: StaffContactView | null) =>
  contact !== null &&
  (contact.address !== null || contact.phone !== null || contact.company !== "" || contact.taxId !== "");

/** A line of the table. The owner has all permissions, and gets whatever nobody has asked to be kept from them. */
interface Row {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly href: string | null;
  /** Nothing of the owner. */
  readonly contact: StaffContactView | null;
  readonly copies: ReadonlyArray<AccountMailKind>;
  readonly means: Means;
  readonly isTwoStep: boolean;
  readonly lastLoginAt: StaffContactView["lastLoginAt"];
}

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { CustomerProfile: address } = Router.navigable(StaffRoute);

export const People = Html.component({
  name: "People",
  props: Schema.Struct({
    customer: CustomerView,
    /** The contact whose form is in front of the page, or whether it is that for a new one. */
    edit: Schema.NullOr(Schema.String),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { contacts: { query: ListContacts, args: ({ props }) => ({ params: { id: props.customer.id } }) } },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push({ params: { id: $.props.customer.id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, vocabulary } = words.messages;
      const { contacts: own, fields: labels, people } = texts.customers;
      const { customer, edit } = h.props;
      const params = { id: customer.id };
      const opened = (form: ContactId | "contact") => StaffRoute.CustomerProfile.href({ params, search: { form } });

      /** The form for somebody new, or for a contact as they were before. */
      const inputs = (before: StaffContactView | null) => (form: Fields.Parts<typeof ContactForm.Encoded>) => {
        const fields = Fields.of(h, words, form);
        const { set, value } = form.whole;
        const rights = fields.cell("rights");
        // Whoever waits for one gets another at their new address.
        const waits = before?.state === "invited" || before?.state === "missed";
        const isLetIn = rights.value !== null && (before === null || before.rights === null);
        const isInvited = isLetIn || (rights.value !== null && waits && value.email !== before?.email);
        const who = { path: "", value, set: (details: Partial<typeof value>) => set({ ...value, ...details }) };
        return fields.form(
          h.div.class("form-pairs").children(
            h.div.class("stack").children(
              fields.text(fields.cell("email"), { label: words.messages.entrance.signIn.email, type: "email" }),
              fields.optionalText(fields.cell("name"), {
                label: labels.name,
                isDemanded: rights.value === null || value.address !== null,
              }),
            ),
          ),
          fields.switched(rights, { label: own.canSignIn, start: undecided }, (cell) =>
            RightsFields(h, words, fields, cell, { held: ContactPermission.literals, websites: null }),
          ),
          CopiesField(h, words, fields, fields.cell("copies"), own.copies),
          Unfold(
            h,
            own.more,
            h.div.class("stack").children(
              fields.select(fields.cell("language"), {
                label: labels.language,
                options: languageOptions(words.languages),
              }),
              ...WhoFields(h, words, fields, who, { labels, payer: null, country: visit.site.companyCountry }),
            ),
          ).attrs(isDescribed(before) ? { open: "" } : {}),
          isInvited &&
            value.email !== "" &&
            Effects(h, words, [
              { icon: "mail", name: own.invitation(words.format.days(invitedFor)), end: value.email },
              ...(isLetIn ? [{ icon: "mail" as const, name: own.notice, end: customer.owner.email }] : []),
            ]),
          fields.finish(isInvited ? own.saveAndInvite : common.save, StaffRoute.CustomerProfile.href({ params })),
        );
      };

      const menuOf = (contact: StaffContactView) => {
        const { address: place, id, isPayer, state, userId } = contact;
        const name = contactName(contact);
        return Menu(h, {
          key: id,
          props: {
            subject: { id: customer.id, contactId: id },
            about: name,
            entries: [
              userId !== null && {
                label: own.person,
                icon: "customer",
                href: StaffRoute.User.href({ params: { id: userId } }),
              },
              userId !== null && {
                name: "handOver",
                label: own.handOver,
                icon: "key",
                doubt: { question: own.handOverQuestion(name), consequence: own.handOverConsequence },
              },
              (state === "invited" || state === "missed") && {
                name: "invite",
                label: own.inviteAgain,
                icon: "send",
                success: own.invited,
              },
              isPayer && { name: "endBill", label: own.endPayer, icon: "invoice" },
              !isPayer && place !== null && { name: "bill", label: own.makePayer, icon: "invoice" },
              {
                name: "remove",
                label: common.remove,
                icon: "delete",
                isBad: true,
                doubt: { question: own.question(name), consequence: own.consequence },
              },
            ],
          },
        });
      };

      const roleOf = (contact: StaffContactView | null) =>
        contact === null ? people.owner : contact.rights === null ? vocabulary.contactState.copies : people.contact;

      return Loaded(h, words, h.queries.contacts, (contacts) => {
        const { owner } = customer;
        const rows: Array.NonEmptyArray<Row> = [
          {
            id: owner.id,
            name: owner.name,
            email: owner.email,
            href: visit.sees("User") ? StaffRoute.User.href({ params: { id: owner.id } }) : null,
            contact: null,
            copies: Array.difference(AccountMailKind.literals, customer.unwanted),
            means: owner,
            isTwoStep: owner.isTwoStep,
            lastLoginAt: owner.lastLoginAt,
          },
          ...Array.map(contacts, (contact) => ({
            id: contact.id,
            name: contactName(contact),
            email: contact.email,
            href: opened(contact.id),
            contact,
            copies: contact.copies,
            means: contact,
            isTwoStep: contact.isTwoStep,
            lastLoginAt: contact.lastLoginAt,
          })),
        ];
        return h.div.class("card").children(
          Part(
            h,
            {
              title: texts.titles.Users,
              more:
                visit.may("customers.access") &&
                PartLink(h, words, { href: opened("contact"), label: common.new, of: texts.titles.Users }),
            },
            Table(h, words, {
              rows,
              key: ({ id }) => id,
              empty: { add: null },
              columns: [
                {
                  name: labels.name,
                  cell: ({ email, href, name }) =>
                    h.div(
                      href === null ? Cut(h, name) : h.a.class("cut").attrs({ href, title: name }).children(name),
                      name !== email && h.div.class("small faint").children(Cut(h, email)),
                    ),
                },
                {
                  name: people.role,
                  cell: ({ contact }) =>
                    h.div(
                      roleOf(contact),
                      contact?.isPayer === true && h.div.class("small faint").children(own.isPayer),
                    ),
                },
                {
                  name: words.messages.rights.permissions,
                  cell: ({ contact }) =>
                    contact === null
                      ? vocabulary.permissionSet.everything
                      : contact.rights !== null &&
                        h.div(
                          permissionsText(words, contact.rights.permissions),
                          isLimited(contact.rights) &&
                            h.div.class("small faint").children(Cut(h, limitsIn(words, contact.rights))),
                        ),
                },
                {
                  name: own.copied,
                  cell: ({ copies }) =>
                    Array.isReadonlyArrayEmpty(Array.difference(AccountMailKind.literals, copies))
                      ? common.all
                      : Array.isReadonlyArrayNonEmpty(copies)
                        ? words.format.list(Array.map(copies, (kind) => vocabulary.mailKind[kind]))
                        : null,
                },
                {
                  name: people.signInWith,
                  cell: ({ contact, isTwoStep, means }) =>
                    contact !== null && contact.state !== "member"
                      ? contact.rights !== null && ContactBadge(h, words, contact.state)
                      : h.div(words.format.list(waysIn(words, means)), isTwoStep && Status(h, "good", people.twoStep)),
                },
                {
                  name: labels.lastLogin,
                  cell: ({ contact, lastLoginAt }) =>
                    lastLoginAt !== null
                      ? Recent(h, words, lastLoginAt)
                      : (contact === null || contact.rights !== null) && labels.never,
                },
                { name: null, cell: ({ contact }) => contact !== null && menuOf(contact) },
              ],
            }),
          ),
          Editing(h, edit === "contact" ? "new" : (edit ?? undefined), contacts, {
            name: "form",
            adding: {
              title: own.add,
              form: () =>
                AddForm(h, {
                  props: {
                    subject: customer.id,
                    initial: {
                      name: null,
                      company: "",
                      email: "",
                      phone: null,
                      address: null,
                      taxId: "",
                      language: customer.language,
                      rights: undecided,
                      copies: [],
                    },
                  },
                  onEmit: { Sent: () => Message.Saved() },
                  view: inputs(null),
                }),
            },
            changing: {
              title: own.edit,
              form: (contact) =>
                EditForm(h, {
                  props: { subject: { id: customer.id, contactId: contact.id }, initial: filled(contact) },
                  onEmit: { Sent: () => Message.Saved() },
                  view: inputs(contact),
                }),
            },
          }),
        );
      });
    },
  })
  .pipe(
    Component.provide([
      ListContacts.layer,
      AddContact.layer,
      EditContact.layer,
      RemoveContact.layer,
      InviteAgain.layer,
      HandOver.layer,
      ChoosePayer.layer,
    ]),
  );
