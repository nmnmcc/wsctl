/**
 * The records of a domain at its registrar, who takes its mail, and what is forwarded. What staff change of the records
 * stays on the page until they publish all of it at once, and each change says so and can be taken back.
 */
import { Array, Option, Schema, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, IconButton } from "#components/Button";
import { Dialog } from "#components/Dialog";
import { Forwards } from "#components/domain/Forwards";
import { OwnServers } from "#components/domain/OwnServers";
import { blank, recordFields, type Written } from "#components/domain/RecordFields";
import { ZoneImport } from "#components/domain/ZoneImport";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { asked, told } from "#components/RegistrarClient";
import { Breaking, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { StaffDomainView } from "#domain/Domains";
import { DomainId } from "#domain/Ids";
import { addressIn } from "#domain/Site";
import {
  differenceOf,
  type RecordKind,
  recordKey,
  revisionsOf,
  shortly,
  typeOf,
  valueOf,
  ZoneRecord,
} from "#domain/Zone";
import { usualTtl } from "#domain/ZoneFile";

import { addresses } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetRecords extends UiHttpApi.QueryService<GetRecords>()("registrar/GetRecords", {
  ...asked,
  endpoint: "records",
}) {}
class ChangeRecords extends UiHttpApi.CommandService<ChangeRecords>()("registrar/ChangeRecords", {
  ...told,
  endpoint: "changeRecords",
}) {}

/** All that there shall be. Whether each can stand beside the others is for the server to say, which names the one that cannot. */
const ZoneDraft = Schema.Struct({ records: Schema.Array(ZoneRecord).check(Schema.isMaxLength(200)) });
type Draft = typeof ZoneDraft.Encoded;

const decode = Schema.decodeUnknownOption(ZoneRecord);
const filled = Form.filled(ZoneDraft);

const ZoneForm = Form.about("ZoneForm", DomainId, {
  input: ZoneDraft,
  command: ChangeRecords,
  needs: "services.commands",
  // Only what is different is sent, so that nothing is lost that somebody else has changed meanwhile.
  args: ({ records }, id, known) => ({
    params: { id },
    payload: differenceOf(Array.getSomes(Array.map(known.records, (record) => decode(record))), records),
  }),
});

const Message = UiSchema.TaggedEnum({
  /** One of them is looked at in front of the page, or a new one behind the last. */
  Opened: { at: Schema.Int },
  Closed: {},
  Added: {},
});

const { DomainPart: address } = Router.navigable(StaffRoute);

/** What a record says, with what decides which of several comes first before it, as zone files have it. */
const sayingOf = (record: ZoneRecord): string =>
  "priority" in record ? `${record.priority} ${valueOf(record)}` : valueOf(record);

/** Who takes the mail of a domain: the mailboxes on the server of its service, whoever it is forwarded to, or servers elsewhere. */
type Receiver = "forwards" | "here" | "other";

const takesMail = (record: Written): record is Extract<Written, { readonly _tag: "MX" }> =>
  record._tag === "MX" && record.host === "@";

/** The record that has a server take the mail of a domain. */
const takingBy = (target: string): Written => ({ _tag: "MX", host: "@", ttl: usualTtl, target, priority: 10 });

const DomainRecordsProps = Schema.Struct({
  ...Struct.pick(StaffDomainView.fields, ["actions", "extras", "extrasLeft", "id", "mailServer", "name"]),
  /** Whether a zone file is read in front of the page. */
  isImporting: Schema.Boolean,
});

/** Who that is by these records. Without any, the registrar takes the mail to pass it on. */
const receiverOf = (
  records: ReadonlyArray<Written>,
  { actions, mailServer, name }: typeof DomainRecordsProps.Type,
): Receiver | null => {
  const servers = Array.map(Array.filter(records, takesMail), Struct.get("target"));
  if (Array.isReadonlyArrayEmpty(servers)) return Array.contains(actions, "forwards") ? "forwards" : null;
  const own: ReadonlyArray<string> = mailServer === null ? [] : [mailServer.hostname, name, `mail.${name}`];
  return Array.every(servers, (server) => Array.contains(own, server)) ? "here" : "other";
};

export const DomainRecords = Html.component({
  name: "StaffDomainRecords",
  props: DomainRecordsProps,
  model: Schema.Struct({ open: Schema.NullOr(Schema.Int) }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    records: {
      query: GetRecords,
      args: ({ props: { actions, id } }) => (Array.contains(actions, "records") ? { params: { id } } : undefined),
    },
  },
})
  .make({
    init: () => ({ open: null }),
    update: {
      Opened: (_, { at }) => ({ open: at }),
      Closed: () => ({ open: null }),
      Added: ($) => $.run(address.push({ params: { id: $.props.id, part: "records" } }).pipe(Command.asNoop)),
    },
    view: (h, { open }) => {
      const { texts, visit, words } = h.reads;
      const { actions, extras, extrasLeft, id, isImporting, mailServer, name } = h.props;
      const params = { id, part: "records" } as const;
      const { format, messages } = words;
      const { common, registry } = messages;
      const { records: labels } = registry;
      const { domain: own } = texts.sales;
      const mayChange = visit.may("services.commands");
      const forwarding = Array.findFirst([...extras, ...extrasLeft], ({ extra }) => extra === "forwards");
      const Passing = () =>
        Array.contains(actions, "forwards") &&
        Part(
          h,
          { title: registry.part.forwards },
          Forwards(h, { props: { id, name, isMain: !Array.contains(actions, "records") } }),
        );

      const editing = (
        form: Fields.Parts<Draft>,
        before: ReadonlyArray<ZoneRecord>,
        kinds: ReadonlyArray<RecordKind>,
      ) => {
        const fields = Fields.of(h, words, form);
        const cell = fields.cell("records");
        const written = Array.map(cell.value, (record) => Option.getOrNull(decode(record)));
        const revisions = Array.map(revisionsOf(before, written), ({ at, was }) => ({
          at,
          was,
          now: at === null ? null : (written[at] ?? null),
          key: was === null ? `new.${at}` : recordKey(was),
        }));
        type Row = (typeof revisions)[number];
        const isSame = ({ now, was }: Row) =>
          was !== null && now !== null && differenceOf([was], [now]).added.length === 0;
        const changes = Array.filter(revisions, (row) => !isSame(row));
        const isWhole = Array.every(written, (record) => record !== null);

        /** The list without this change. */
        const without = ({ at, was }: Row): Draft => {
          if (at === null)
            return was === null ? form.whole.value : cell.set([...cell.value, ...filled({ records: [was] }).records]);
          return cell.set(
            was === null
              ? Array.remove(cell.value, at)
              : Array.flatMap(cell.value, (record, index) =>
                  index === at ? filled({ records: [was] }).records : [record],
                ),
          );
        };
        const stateOf = (row: Row) => {
          if (isSame(row)) return null;
          if (row.at === null) return Status(h, "bad", own.records.removed);
          if (row.now === null) return Status(h, "warn", texts.sales.sell.missing.rest);
          return row.was === null ? Status(h, "good", own.records.added) : Status(h, "warn", own.records.changed);
        };
        const labelOf = ({ now, was }: Row) =>
          Option.match(Option.fromNullishOr(now ?? was), { onNone: () => labels.add, onSome: shortly });

        const receiver = receiverOf(cell.value, h.props);
        const others = Array.filter(cell.value, (record) => !takesMail(record));
        const [server, ...further] = Array.filter(Form.entriesOf(cell), ({ value }) => takesMail(value));
        /** The records once somebody else takes the mail. Which servers elsewhere do is written into the first of theirs. */
        const received = (by: Receiver): Draft =>
          cell.set(
            by === "forwards"
              ? others
              : [...others, takingBy(by === "here" && mailServer !== null ? mailServer.hostname : "")],
          );
        const receiving: ReadonlyArray<{ readonly value: Receiver; readonly label: string; readonly end?: string }> = [
          ...(mailServer === null ? [] : [{ value: "here" as const, label: own.receiving.here(mailServer.name) }]),
          ...(Array.contains(actions, "forwards") && Option.isSome(forwarding)
            ? [
                {
                  value: "forwards" as const,
                  label: messages.vocabulary.domainExtra.forwards,
                  end: texts.sales.priceFor(format.money(forwarding.value.yearly), format.count(1)),
                },
              ]
            : []),
          { value: "other", label: own.receiving.other },
        ];

        const Receiving = () =>
          mayChange &&
          Array.contains(kinds, "MX") &&
          h.div.class("card stack").children(
            fields.radios<Receiver | null>(
              {
                path: "receiver",
                value: receiver,
                set: (by) => (by === null || by === receiver ? form.whole.value : received(by)),
              },
              { label: own.receiving.title, options: receiving },
            ),
            ...(receiver === "other" && server !== undefined && Array.isReadonlyArrayEmpty(further)
              ? recordFields(words, fields, server).value()
              : []),
            // Whoever wants it has to add it to the domain first.
            Array.some(extrasLeft, ({ extra }) => extra === "forwards") &&
              visit.may("services.change") &&
              h.a
                .attr("href", StaffRoute.EditDomain.href({ params: { id } }))
                .children(common.about(common.add, messages.vocabulary.domainExtra.forwards)),
          );

        /** The record that is looked at. The one behind the last is there as soon as something is written of it. */
        const looked: Form.Cell<Written, Draft> | null =
          open === null
            ? null
            : (Form.entriesOf(cell)[open] ?? {
                path: `${cell.path}.${open}`,
                value: blank(Option.getOrElse(Array.head(kinds), () => "A" as const)),
                set: (record) => Form.added(cell, record),
              });
        const lookedFields = looked === null ? null : recordFields(words, fields, looked);

        return h.div.class("stack stack-l").children(
          fields.sections(
            Part(
              h,
              {
                title: registry.part.records,
                more: h.div.class("row").children(
                  mayChange &&
                    Button(h, {
                      label: labels.add,
                      look: "text",
                      onPress: Message.Opened({ at: form.whole.value.records.length }),
                    }),
                  mayChange &&
                    h.a
                      .attr("href", StaffRoute.DomainPart.href({ params, search: { form: "import" } }))
                      .children(registry.zone.import),
                  h.a
                    .attrs({
                      href: addressIn(visit.site, addresses.staffDomains.zoneFile({ params: { id } })),
                      rel: "external",
                      download: "",
                    })
                    .children(registry.zone.export),
                ),
              },
              Table(h, words, {
                rows: revisions,
                key: ({ key }) => key,
                empty: { add: null },
                columns: [
                  {
                    name: labels.kind,
                    isShort: true,
                    cell: ({ now, was }) =>
                      h.code(Option.match(Option.fromNullishOr(now ?? was), { onNone: () => "–", onSome: typeOf })),
                  },
                  {
                    name: labels.host,
                    cell: ({ now, was }) => h.code(Breaking(h, now?.host ?? was?.host ?? "–")),
                  },
                  {
                    name: own.records.value,
                    cell: (row) => {
                      const { now, was } = row;
                      const isGone = was !== null && !isSame(row) && (now === null || sayingOf(was) !== sayingOf(now));
                      return h.code(
                        isGone && h.s(Breaking(h, sayingOf(was))),
                        isGone && now !== null && " ",
                        now !== null && Breaking(h, sayingOf(now)),
                      );
                    },
                  },
                  {
                    name: labels.ttl,
                    isNumber: true,
                    cell: ({ now, was }) => {
                      const ttl = now?.ttl ?? was?.ttl;
                      return ttl === undefined ? null : format.decimal(ttl);
                    },
                  },
                  { name: texts.sales.state, isShort: true, cell: stateOf },
                  ...(mayChange
                    ? [
                        {
                          name: null,
                          cell: (row: Row) => {
                            const { at } = row;
                            return h.div.class("actions").children(
                              !isSame(row) &&
                                form.changes(
                                  Button(h, { label: common.undo, look: "text" }).attr(
                                    "aria-label",
                                    common.about(common.undo, labelOf(row)),
                                  ),
                                  without(row),
                                ),
                              at !== null &&
                                Button(h, { label: common.edit, look: "text", onPress: Message.Opened({ at }) }).attr(
                                  "aria-label",
                                  common.about(common.edit, labelOf(row)),
                                ),
                              at !== null &&
                                row.was !== null &&
                                form.changes(
                                  IconButton(h, {
                                    icon: "delete",
                                    label: common.about(common.remove, labelOf(row)),
                                    isBare: true,
                                  }),
                                  Form.removed(cell, at),
                                ),
                            );
                          },
                        },
                      ]
                    : []),
                ],
              }),
            ),
            changes.length > 0 &&
              isWhole &&
              h.div
                .class("row")
                .children(
                  fields.submit(own.records.publish(format.count(changes.length))),
                  form.changes(Button(h, { label: common.undo, look: "side" }), form.former),
                ),
          ),
          h.div.class("parts").children(Receiving(), Passing()),
          // It stands beside the form and not in it, as the key that sends a form would publish what is only half written.
          Dialog(
            h,
            words,
            {
              title: open === null || open >= cell.value.length ? labels.add : common.edit,
              isOpen: looked !== null,
              onClosed: Message.Closed(),
            },
            h.div
              .class("front-body stack")
              .children(
                lookedFields !== null &&
                  h.div.class("columns columns-s").children(lookedFields.kind(kinds), lookedFields.ttl()),
                lookedFields?.host(format.host(name)) ?? null,
                ...(lookedFields?.value() ?? []),
                looked !== null &&
                  h.div
                    .class("row")
                    .children(Button(h, { label: common.close, look: "main", onPress: Message.Closed() })),
              ),
          ),
        );
      };

      if (!Array.contains(actions, "records")) return h.div.children(Passing());
      return Loaded(h, words, h.queries.records, ({ isServed, kinds, others, records }) =>
        h.div.class("stack stack-l").children(
          !isServed && OwnServers(h, { props: { id, name } }),
          // The registrar keeps no records for a domain that is served elsewhere, but still knows what it would forward.
          records === null && Passing(),
          records !== null &&
            ZoneForm(h, {
              props: {
                subject: id,
                initial: filled({ records }),
                success: labels.saved,
              },
              view: (form) => editing(form, records, kinds),
            }),
          records !== null &&
            Front(h, {
              props: { title: isImporting && mayChange ? registry.zone.importing : null, name: "form" },
              slots: {
                form:
                  isImporting &&
                  mayChange &&
                  ZoneImport(h, {
                    props: { id, name, records, back: StaffRoute.DomainPart.href({ params }) },
                    onEmit: { Added: () => Message.Added() },
                  }),
              },
            }),
          Array.isReadonlyArrayNonEmpty(others) &&
            Part(
              h,
              { title: labels.others },
              h.ul
                .class("lines")
                .children(...Array.map(others, (line, index) => h.li.key(`${index}`).children(h.code(line)))),
            ),
        ),
      );
    },
  })
  .pipe(Component.provide([GetRecords.layer, ChangeRecords.layer]));
