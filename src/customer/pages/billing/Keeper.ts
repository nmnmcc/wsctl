/** At which provider a payment method is kept, which is a choice where there are several, with what that wants to be said. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import type { Fields } from "#components/Fields";
import type * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { GatewayName } from "#domain/Modules";
import { gatewayNotice, moduleName } from "#localization/Cells";

export const Keeper = <M, Whole extends object>(
  h: Html.H<M>,
  { messages: { common }, naming }: Wording,
  fields: Fields<M, Whole>,
  cell: Form.Cell<GatewayName, Whole>,
  gateways: ReadonlyArray<GatewayName>,
) => {
  const options = Array.map(gateways, (value) => ({
    value,
    label: moduleName(value, naming),
    about: gatewayNotice(value, naming),
  }));
  const [first] = options;
  return options.length > 1
    ? fields.radios(cell, { label: common.payMethods.way, options })
    : first !== undefined && first.about !== "" && h.p.class("small").children(first.about);
};
