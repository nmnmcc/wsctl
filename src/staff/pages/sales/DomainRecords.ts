/**
 * The records of a domain at its registrar. What staff change stays on the page until they publish all of it at once, and
 * each change says so and can be taken back.
 */
import { Array, Option, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, IconButton } from "#components/Button";
import { Dialog } from "#components/Dialog";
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
import { DomainId } from "#domain/Ids";
import { addressIn } from "#domain/Site";
import { HostName } from "#domain/Text";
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

export const DomainRecords = Html.component({
  name: "StaffDomainRecords",
  props: Schema.Struct({
    id: DomainId,
    name: HostName,
    /** Whether a zone file is read in front of the page. */
    isImporting: Schema.Boolean,
  }),
  model: Schema.Struct({ open: Schema.NullOr(Schema.Int) }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { records: { query: GetRecords, args: ({ props: { id } }) => ({ params: { id } }) } },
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
      const { id, isImporting, name } = h.props;
      const params = { id, part: "records" } as const;
      const { format, messages } = words;
      const { common, registry } = messages;
      const { records: labels } = registry;
      const { domain: own } = texts.sales;
      const mayChange = visit.may("services.commands");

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

        return h.div.class("stack").children(
          fields.sections(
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
            changes.length > 0 &&
              isWhole &&
              h.div
                .class("row")
                .children(
                  fields.submit(own.records.publish(format.count(changes.length))),
                  form.changes(Button(h, { label: common.undo, look: "side" }), form.former),
                ),
          ),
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

      return Loaded(h, words, h.queries.records, ({ isServed, kinds, others, records }) =>
        h.div.class("stack stack-l").children(
          !isServed && OwnServers(h, { props: { id, name } }),
          records !== null &&
            ZoneForm(h, {
              props: {
                subject: id,
                initial: filled({ records }),
                success: labels.saved,
              },
              view: (form) =>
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
                  editing(form, records, kinds),
                ),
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
