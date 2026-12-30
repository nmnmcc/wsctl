/** The name servers of a domain, and whether others would answer the same as those that it has. */
import { Array, Equal, Number, Option, Schema, SchemaGetter, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Delegation, DelegationInput } from "#domain/Domains";
import { DomainId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import type { Compared } from "#domain/Zone";

import { Button } from "../Button.ts";
import { Effects } from "../Effects.ts";
import * as Fields from "../Fields.ts";
import * as Form from "../Form.ts";
import { Arriving } from "../Loaded.ts";
import { asked, told } from "../RegistrarClient.ts";
import { Words } from "../Words.ts";
import { Compare, Comparing, Comparison } from "./Comparison.ts";

class GetRecords extends UiHttpApi.QueryService<GetRecords>()("registrar/GetDelegatedRecords", {
  ...asked,
  endpoint: "records",
}) {}
class SetNameservers extends UiHttpApi.CommandService<SetNameservers>()("registrar/ChooseNameservers", {
  ...told,
  endpoint: "setNameservers",
}) {}

/** Fields that nobody has filled in name no server. */
const Filled = Schema.Array(Schema.String).pipe(
  Schema.decodeTo(Delegation, {
    decode: SchemaGetter.transform((names: ReadonlyArray<string>) => Array.filter(names, String.isNonEmpty)),
    encode: SchemaGetter.passthrough(),
  }),
);
const delegationOf = Schema.decodeUnknownOption(Filled);
const ServersInput = Schema.Struct({ ...DelegationInput.fields, nameservers: Schema.NullOr(Filled) });
type Entered = typeof ServersInput.Encoded;

const ServersForm = Form.about("ServersForm", DomainId, {
  input: ServersInput,
  command: SetNameservers,
  needs: "services.commands",
  args: (payload, id) => ({ params: { id }, payload }),
});

/** Whose name servers they are. */
type Provider = "host" | "other" | "registrar";

/** There is always a field for one more, up to as many as a domain can have. */
const fieldsFor = (names: ReadonlyArray<string>) => Number.clamp(names.length + 1, { minimum: 3, maximum: 13 });

const Message = UiSchema.TaggedEnum({ Sent: {} });
const Events = UiSchema.TaggedEnum({ Saved: {} });

export const Delegating = Html.component({
  name: "Delegating",
  props: Schema.Struct({
    id: DomainId,
    /** Those that it has, as far as anybody knows them. */
    nameservers: Schema.Array(HostName),
    /** Those of the operator, for the website of the domain if it has one here. */
    hostNameservers: Schema.Array(HostName),
    /** By what the operator is called. */
    host: Schema.String,
    /** Whether the registrar keeps records for it. */
    keepsRecords: Schema.Boolean,
    /** The page without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words },
  queries: {
    zone: {
      query: GetRecords,
      args: ({ props: { id, keepsRecords } }) => (keepsRecords ? { params: { id } } : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: { Sent: ($) => $.emit(Events.Saved()) },
    view: (h) => {
      const { words } = h.reads;
      const { format, messages } = words;
      const { servers: own } = messages.registry;
      const { back, host, hostNameservers, id, keepsRecords, nameservers } = h.props;
      const usual = Array.map(hostNameservers, format.host);
      // Whose name servers they are is known only then, and nobody chooses before it changes under their hand.
      if (keepsRecords && AsyncResult.isInitial(h.queries.zone)) return Arriving(h, words);
      const current = Array.map(nameservers, format.host);
      const initial: Entered = { nameservers: current, copiesMissing: true };
      /** What the registrar answers for the domain now, if it does, and would not once that is led elsewhere. */
      const served = Option.filter(AsyncResult.value(h.queries.zone), ({ isServed }) => isServed);
      const lost = Option.match(served, {
        onNone: () => 0,
        onSome: ({ others, records }) => (records?.length ?? 0) + others.length,
      });
      const isLedToRegistrar = Option.isSome(served) && Array.isReadonlyArrayNonEmpty(current);
      const providerOf = ({ nameservers: entered }: Entered): Provider => {
        if (entered === null) return "registrar";
        const names = Array.filter(entered, String.isNonEmpty);
        if (isLedToRegistrar && Equal.equals(names, current)) return "registrar";
        return Array.isReadonlyArrayNonEmpty(usual) && Equal.equals(names, usual) ? "host" : "other";
      };

      return ServersForm(h, {
        props: { subject: id, initial, success: own.saved },
        onEmit: { Sent: () => Message.Sent() },
        view: (parts) => {
          const fields = Fields.of(h, words, parts);
          const cell = fields.cell("nameservers");
          const names = cell.value ?? [];
          const provider = providerOf(parts.whole.value);
          const wanted = delegationOf(names);
          /** The box for what can be copied, as far as anybody knows that. Without any of it there is none. */
          const copying = (lines: ReadonlyArray<Compared> | null) => {
            const { comparison } = messages.registry;
            const isKnown = lines !== null && !Array.some(lines, ({ canBeCopied }) => canBeCopied === null);
            const count = Array.countBy(lines ?? [], ({ canBeCopied }) => canBeCopied === true);
            return (
              (!isKnown || count > 0) &&
              fields.checkbox(fields.cell("copiesMissing"), {
                label: isKnown ? comparison.copyCount(format.count(count)) : comparison.copyMissing,
              })
            );
          };
          return fields.beside(
            h.div.class("form").children(
              fields.radios(
                {
                  path: "provider",
                  value: provider,
                  set: (next: Provider) =>
                    cell.set(next === "registrar" ? null : next === "host" ? usual : provider === "other" ? names : []),
                },
                {
                  label: own.provider,
                  options: [
                    ...(Array.isReadonlyArrayNonEmpty(usual)
                      ? [{ value: "host" as const, label: host, about: format.list(usual) }]
                      : []),
                    ...(keepsRecords
                      ? [
                          {
                            value: "registrar" as const,
                            label: own.registrar,
                            ...(isLedToRegistrar ? { about: format.list(current) } : {}),
                          },
                        ]
                      : []),
                    { value: "other" as const, label: own.other },
                  ],
                },
              ),
              provider === "other" &&
                fields.composed(
                  { path: cell.path, value: names, set: cell.set },
                  { label: own.title },
                  ...Array.makeBy(fieldsFor(names), (index) =>
                    fields.text(
                      {
                        path: `nameservers.${index}`,
                        value: names[index] ?? "",
                        set: (next) =>
                          cell.set(
                            Array.makeBy(Math.max(names.length, index + 1), (at) =>
                              at === index ? next : (names[at] ?? ""),
                            ),
                          ),
                      },
                      { label: own.nth(format.number(index + 1)), isDemanded: index < 2 },
                    ),
                  ),
                ),
              fields.finish(messages.common.save, back),
            ),
            Comparing(h, {
              props: {
                id,
                nameservers: keepsRecords && provider !== "registrar" ? Option.getOrNull(wanted) : null,
                isAtOnce: provider === "host" && !Equal.equals(usual, current),
              },
              view: ({ check, lines }) =>
                h.aside
                  .class("stack stack-l")
                  .children(
                    provider !== "registrar" &&
                      lost > 0 &&
                      Effects(h, words, [{ icon: "close", name: own.recordsEnd, end: format.number(lost) }]),
                    provider === "host" &&
                      lines !== null &&
                      !AsyncResult.isInitial(lines) &&
                      copying(Option.getOrNull(AsyncResult.value(lines))),
                    keepsRecords &&
                      provider !== "registrar" &&
                      Option.isSome(wanted) &&
                      Comparison(
                        h,
                        words,
                        check(Button(h, { label: messages.registry.comparison.check, look: "text" })),
                        lines,
                      ),
                  ),
            }),
          );
        },
      });
    },
  })
  .pipe(Component.provide([Compare.layer, GetRecords.layer, SetNameservers.layer]));
