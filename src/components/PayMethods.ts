/**
 * The payment methods that providers keep for a customer, as the customer
 * and the staff see them: what each is, and the form in which it is changed.
 */
import { Array, Option, Order, pipe, String } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { CalendarDate } from "#domain/CalendarDate";
import type { GatewayName } from "#domain/Modules";
import { hasEnded, type PayMethodEdit, type PayMethodView } from "#domain/Payments";
import type { CountryCode } from "#domain/Text";
import { gatewayChoices } from "#localization/Cells";

import { AddressFields, blankAddress } from "./Address.ts";
import type { Fields } from "./Fields.ts";
import * as Form from "./Form.ts";
import { Day, Status } from "./Show.ts";
import { Table } from "./Table.ts";
import type { Wording } from "./Words.ts";

type Content<M> = View.Children<M>[number];

/** Until when a card is valid. Other methods have no end. */
export const ExpiryText = ({ format }: Pick<Wording, "format">, expires: PayMethodView["expires"]) =>
  expires === null ? null : format.month(CalendarDate.make(`${expires}-01`));

/** Whether something can be charged to it. */
export const MethodState = <M>(h: Html.H<M>, words: Wording, method: PayMethodView) => {
  const { payMethods: own } = words.messages.common;
  if (hasEnded(method, words.today)) return Status(h, "bad", own.expired);
  return method.isUsable ? Status(h, "good", own.valid) : Status(h, "warn", own.unusable);
};

/** The methods of a customer as they are charged, with the place of each in that order and with what can be done with it. */
export const PayMethodTable = <M, Place extends Content<M>, Actions extends Content<M>>(
  h: Html.H<M>,
  words: Wording,
  {
    actions,
    methods,
    place,
  }: {
    readonly methods: Array.NonEmptyReadonlyArray<PayMethodView>;
    readonly place: (method: PayMethodView) => Place;
    readonly actions: (method: PayMethodView) => Actions;
  },
) => {
  const { common, document } = words.messages;
  const own = common.payMethods;
  const { modules, translate } = words.naming;
  return Table(h, words, {
    rows: methods,
    key: ({ id }) => id,
    columns: [
      {
        name: own.method,
        cell: ({ gateway, label }) => {
          const provider = modules[gateway];
          // What is not in use may have no name that anybody knows, only the one under which it is stored.
          return h.div(label, provider !== undefined && h.div.class("small faint").children(translate(provider.label)));
        },
      },
      { name: common.places.name, cell: place },
      { name: own.name, cell: ({ name }) => name },
      {
        name: document.validUntil,
        cell: ({ expires }) => ExpiryText(words, expires),
      },
      { name: own.added, cell: ({ keptAt }) => Day(h, words, words.format.dayOf(keptAt)) },
      {
        name: own.state,
        cell: (method) => MethodState(h, words, method),
      },
      { name: null, cell: actions },
    ],
  });
};

type Edit = typeof PayMethodEdit.Encoded;

/** The months of a card, and the years in which one can end, with the one that it has now. */
const months = Array.map(Array.range(1, 12), (month) => String.padStart(2, "0")(`${month}`));
const yearsWith = (now: string, today: CalendarDate) => {
  const year = Number.parseInt(String.slice(0, 4)(today), 10);
  const usual = Array.map(Array.range(year - 1, year + 20), (each) => `${each}`);
  return Array.sort(Array.dedupe([now, ...usual]), Order.String);
};

/** The address to which a method belongs, if that is not the one of the account. */
export const OwnAddress = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  cell: Form.Cell<typeof PayMethodEdit.Encoded.address, Whole>,
  country: CountryCode | null,
) =>
  fields.switched(cell, { label: words.messages.common.payMethods.address, start: blankAddress(country) }, (address) =>
    AddressFields(h, words, fields, address),
  );

/** What the holder can change of a method: what they call it, the end of a card that the bank sent anew, and its address. */
export const PayMethodInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Edit>,
  { back, country }: { readonly country: CountryCode | null; readonly back: string },
) => {
  const { common, document } = words.messages;
  const own = common.payMethods;
  const expires = fields.cell("expires");
  const address = fields.cell("address");
  const [year, month = ""] = String.split(expires.value ?? "", "-");
  return fields.form(
    fields.text(fields.cell("name"), { label: own.name }),
    expires.value !== null &&
      fields.group(
        expires.path,
        { label: document.validUntil },
        h.div.class("row").children(
          fields.select(
            { path: `${expires.path}-month`, value: month, set: (next) => expires.set(`${year}-${next}`) },
            {
              label: own.month,
              options: Array.map(months, (value) => ({
                value,
                label: words.format.monthOfYear(CalendarDate.make(`2000-${value}-01`)),
              })),
            },
          ),
          fields.select(
            { path: `${expires.path}-year`, value: year, set: (next) => expires.set(`${next}-${month}`) },
            { label: own.year, options: Array.map(yearsWith(year, words.today), (value) => ({ value, label: value })) },
          ),
        ),
      ),
    OwnAddress(h, words, fields, address, country),
    fields.finish(common.save, back),
  );
};

/** The payment provider through which something is paid and charged, or none for any. */
export const WayField = <M, Whole extends object>(
  fields: Fields<M, Whole>,
  words: Wording,
  cell: Form.Cell<GatewayName | null, Whole>,
) =>
  fields.optionalSelect(cell, {
    label: words.messages.common.payMethods.way,
    none: words.messages.common.payMethods.anyWay,
    options: gatewayChoices(words.naming),
  });

/** The same with what is kept of the customer, one of which can go before all others. */
export const MethodField = <M, Whole extends object>(
  fields: Fields<M, Whole>,
  words: Wording,
  cell: Form.Cell<{ readonly gateway: string | null; readonly payMethodId: string | null }, Whole>,
  kept: ReadonlyArray<Pick<PayMethodView, "gateway" | "id" | "label" | "name">>,
) => {
  const own = words.messages.common.payMethods;
  return fields.optionalSelect(
    {
      ...Form.at(cell, "gateway"),
      value: cell.value.payMethodId ?? cell.value.gateway,
      set: (chosen) =>
        cell.set(
          pipe(
            Array.findFirst(kept, ({ id }) => id === chosen),
            Option.match({
              onNone: () => ({ gateway: chosen, payMethodId: null }),
              onSome: ({ gateway, id }) => ({ gateway, payMethodId: id }),
            }),
          ),
        ),
    },
    {
      label: own.method,
      none: own.anyWay,
      options: [
        ...Array.map(kept, ({ id, label, name }) => ({
          value: id,
          label: name === "" ? label : words.messages.common.about(name, label),
        })),
        ...gatewayChoices(words.naming),
      ],
    },
  );
};
