/** The contacts of a domain, as the registry has them and as they shall be. */
import { Array, Equal, Option, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Address } from "#domain/Address";
import { DomainOutcome } from "#domain/Domains";
import { DomainId } from "#domain/Ids";
import {
  ContactsInput,
  identity,
  isSamePerson,
  nameOf,
  type Registrant,
  type RegistrantTerms,
  Role,
} from "#domain/Registrant";
import { HostName } from "#domain/Text";

import { WrittenAddress } from "../Address.ts";
import { Button } from "../Button.ts";
import { type Effect, Effects } from "../Effects.ts";
import * as Fields from "../Fields.ts";
import * as Form from "../Form.ts";
import { Loaded } from "../Loaded.ts";
import { Part } from "../Record.ts";
import { RegistrantFields } from "../Registrant.ts";
import { asked, told } from "../RegistrarClient.ts";
import { Table } from "../Table.ts";
import * as Toasts from "../Toasts.ts";
import { type Wording, Words } from "../Words.ts";
import { ChangeMany, Outcomes } from "./Outcomes.ts";

class GetContacts extends UiHttpApi.QueryService<GetContacts>()("registrar/GetContacts", {
  ...asked,
  endpoint: "contacts",
}) {}
class SetContacts extends UiHttpApi.CommandService<SetContacts>()("registrar/SetContacts", {
  ...told,
  endpoint: "setContacts",
}) {}

const Wanted = Schema.Struct({
  contacts: ContactsInput,
  /** The other domains that get the same ones. */
  also: Schema.Array(DomainId),
  /** Whether whoever has it refuses the lock that another registrant brings. */
  refusesLock: Schema.Boolean,
});

/** One domain needs fewer rights than several at once, and says by itself why it was refused. */
const Give: Form.Sender<
  typeof Wanted.Type & { readonly id: DomainId },
  ReadonlyArray<DomainOutcome> | void,
  ChangeMany | SetContacts
> = {
  success: Schema.Union([ChangeMany.success, SetContacts.success]),
  make: ({ also, contacts: chosen, id, refusesLock }) => {
    const contacts = { ...chosen, refusesLock };
    return Array.isReadonlyArrayEmpty(also)
      ? SetContacts.make({ params: { id }, payload: contacts })
      : ChangeMany.make({ payload: { ids: [id, ...also], change: { _tag: "Contacts", contacts } } });
  },
};

const ContactsForm = Form.about("ContactsForm", DomainId, {
  input: Wanted,
  command: Give,
  needs: "services.commands",
  args: (wanted, id) => ({ ...wanted, id }),
});

const others = Role.pick(["admin", "tech", "billing"]).literals;

type Written = typeof Registrant.Encoded;

const parts = [...identity, "phone", "address"] as const;

const addressOf = Schema.decodeUnknownOption(Address);

/** What somebody is called whose name may not be written to the end yet. */
const writtenName = ({ address, familyName, givenName }: Written): string =>
  Option.match(addressOf(address), {
    onNone: () => `${givenName} ${familyName}`,
    onSome: (known) => nameOf({ address: known, familyName, givenName }),
  });

/** What will be different, as it was and as it shall be. */
const Differences = <M>(h: Html.H<M>, words: Wording, before: Written, after: Written) => {
  const { common, registry } = words.messages;
  const { changes: own } = registry.contacts;
  const changed = Array.filter(parts, (part) => !Equal.equals(before[part], after[part]));
  const written = { before, after };
  const saidOf = (side: keyof typeof written, part: (typeof parts)[number]) =>
    part === "address"
      ? Option.match(addressOf(written[side].address), {
          onNone: () => "–",
          onSome: (address) => WrittenAddress(h, { key: side, props: { address, names: [] } }),
        })
      : written[side][part] || "–";
  return Part(
    h,
    { title: own.title },
    Table(h, words, {
      rows: changed,
      key: (part) => part,
      empty: { add: null },
      columns: [
        { name: own.field, cell: (part) => (part === "address" ? common.address : registry.person[part]) },
        { name: own.before, cell: (part) => saidOf("before", part) },
        { name: own.after, cell: (part) => saidOf("after", part) },
      ],
    }),
  );
};

/** What the registrar does before it takes somebody else, at the address that the registry knows and at the new one, and after it. */
const consequencesOf = (
  { format, messages }: Wording,
  { asks, lock }: RegistrantTerms,
  before: Written,
  after: Written,
  refusesLock: boolean,
): ReadonlyArray<Effect> => {
  const { effects: own } = messages.registry.contacts;
  const emails = { former: before.email, next: after.email };
  const mayAgree = Array.map(asks, (party) => emails[party]);
  return [
    ...Array.map(Array.dedupe([emails.former, emails.next]), (email) => ({
      icon: "mail" as const,
      name: Array.contains(mayAgree, email) ? own.consent : own.notice,
      end: email,
    })),
    ...(lock === null || (refusesLock && lock.canBeRefused)
      ? []
      : [{ icon: "lock" as const, name: own.lock, end: own.lockedFor(format.count(lock.days)) }]),
  ];
};

const Message = UiSchema.TaggedEnum({ Sent: { outcomes: Schema.Array(DomainOutcome) } });

export const Contacts = Html.component({
  name: "DomainContacts",
  props: Schema.Struct({
    id: DomainId,
    /** Other domains of the same customer that can get the same contacts. */
    beside: Schema.Array(Schema.Struct({ id: DomainId, name: HostName })),
  }),
  /** How it went with each, if any of several was refused. */
  model: Schema.Struct({ outcomes: Schema.Array(DomainOutcome) }),
  message: Message,
  reads: { words: Words },
  queries: { contacts: { query: GetContacts, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => ({ outcomes: [] }),
    update: {
      Sent: ($, { outcomes }) =>
        Array.some(outcomes, ({ refused }) => refused !== null)
          ? { outcomes }
          : $.set({ outcomes: [] }).send(ToastProvider, Toasts.told($.reads.words.messages.registry.contacts.saved)),
    },
    view: (h, { outcomes }) => {
      const { words } = h.reads;
      const { beside, id } = h.props;
      const { common, registry } = words.messages;
      const own = registry.contacts;
      return Loaded(h, words, h.queries.contacts, ({ contacts, hasOthers, onNewRegistrant: terms, usual }) =>
        ContactsForm(h, {
          props: { subject: id, initial: { contacts, also: [], refusesLock: false }, success: null },
          onEmit: { Sent: ({ result }) => Message.Sent({ outcomes: result ?? [] }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const wanted = fields.cell("contacts");
            const { registrant } = wanted.value;
            const before = form.known.contacts.registrant;
            const isAnother = terms !== null && !isSamePerson(before, registrant);
            const refusal = fields.cell("refusesLock");
            const effects = isAnother ? consequencesOf(words, terms, before, registrant, refusal.value) : [];
            return fields.beside(
              h.div.class("stack").children(
                h.div
                  .class("form form-sheet form-pairs")
                  .children(
                    fields.group(
                      "who",
                      { label: words.messages.vocabulary.contactRole.registrant },
                      RegistrantFields(h, words, fields, Form.at(wanted, "registrant")),
                    ),
                  ),
                hasOthers &&
                  Part(
                    h,
                    { title: own.others },
                    Table(h, words, {
                      rows: others,
                      key: (role) => role,
                      empty: { add: null },
                      columns: [
                        { name: own.roles.role, cell: (role) => words.messages.vocabulary.contactRole[role] },
                        {
                          name: registry.hosts.name,
                          cell: (role) => writtenName(Form.at(wanted, role).value ?? usual ?? registrant),
                        },
                        {
                          name: own.roles.source,
                          cell: (role) =>
                            Form.at(wanted, role).value === null
                              ? own.sources[usual === null ? "registrant" : "settings"]
                              : own.sources.own,
                        },
                        {
                          name: null,
                          cell: (role) => {
                            const cell = Form.at(wanted, role);
                            const label = cell.value === null ? common.edit : common.takeOut;
                            return form.changes(
                              Button(h, { label, look: "text" }).attr(
                                "aria-label",
                                common.about(label, words.messages.vocabulary.contactRole[role]),
                              ),
                              cell.set(cell.value === null ? (usual ?? registrant) : null),
                            );
                          },
                        },
                      ],
                    }),
                  ),
                ...Array.map(others, (role) => {
                  const cell = Form.at(wanted, role);
                  const contact = cell.value;
                  return (
                    contact !== null &&
                    h.div
                      .key(role)
                      .class("form form-sheet form-pairs")
                      .children(
                        fields.group(
                          `${role}.who`,
                          { label: words.messages.vocabulary.contactRole[role] },
                          RegistrantFields(h, words, fields, { ...cell, value: contact }),
                        ),
                      )
                  );
                }),
              ),
              h.aside.class("stack stack-l sum").children(
                h.div.attr("role", "status").children(outcomes.length > 0 && Outcomes(h, words, outcomes)),
                Differences(h, words, before, registrant),
                beside.length > 0 &&
                  h.div
                    .class("card")
                    .children(
                      fields.group(
                        "also",
                        { label: own.also },
                        ...Array.map(beside, (other) =>
                          fields.member(fields.cell("also"), other.id, { label: words.format.host(other.name) }),
                        ),
                      ),
                    ),
                Array.isReadonlyArrayNonEmpty(effects) && Effects(h, words, effects),
                isAnother &&
                  terms.lock?.canBeRefused === true &&
                  h.div.class("card").children(fields.checkbox(refusal, { label: own.effects.refuse })),
                // In a narrow window all of this stands below the fields, and is to be read before.
                fields.save(),
              ),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([GetContacts.layer, SetContacts.layer, ChangeMany.layer]));
