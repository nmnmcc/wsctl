/** Where that goes what a credit note has given back: it stays credit, or goes back to what the invoice was paid with. */
import { Array, Schema } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { OwnCorrectionView } from "#domain/Corrections";
import { CorrectionId } from "#domain/Ids";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { paymentName } from "#localization/Cells";

import { commands } from "../../Client.ts";

export class RefundCorrection extends UiHttpApi.CommandService<RefundCorrection>()("customer/RefundCorrection", {
  ...commands,
  group: "billing",
  endpoint: "refundCorrection",
}) {}

const Sheet = Form.about("DestinationForm", CorrectionId, {
  input: Schema.Struct({ to: Schema.Literals(["Credit", "Refund"]) }),
  command: RefundCorrection,
  args: (_, id) => ({ params: { id } }),
});

export const DestinationForm = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing: { corrections: own } }: CustomerTexts,
  {
    back: { amount, ways },
    id,
  }: Pick<OwnCorrectionView, "id"> & { readonly back: NonNullable<OwnCorrectionView["back"]> },
) => {
  const { format, messages, naming } = words;
  const methods = Array.dedupe(Array.map(ways, (way) => paymentName(way, naming)));
  return h.div.class("card").children(
    Sheet(h, {
      props: { subject: id, initial: { to: "Credit" }, success: own.requested },
      view: (form) => {
        const fields = Fields.of(h, words, form);
        return fields.form(
          fields.radios(fields.cell("to"), {
            label: own.destination,
            options: [
              { value: "Credit", label: messages.document.credit, about: own.atOnce },
              { value: "Refund", label: format.list(methods), about: own.takesDays, end: format.money(amount) },
            ],
          }),
          // As it is now, there is nothing to change.
          form.whole.value.to === "Credit"
            ? Button(h, { label: messages.common.save, isOff: true })
            : fields.submit(messages.common.save),
        );
      },
    }),
  );
};
