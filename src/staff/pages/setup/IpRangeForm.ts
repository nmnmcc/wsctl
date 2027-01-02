/** The form for a range of IP addresses, whether it is new or changed. */
import { Array } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import { IpRangeId } from "#domain/Ids";
import { IpRangeInput } from "#domain/IpRanges";
import type { ServerView } from "#domain/Servers";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";

const group = "setup";

export class ListRangedServers extends UiHttpApi.QueryService<ListRangedServers>()("staff/ListRangedServers", {
  ...queries,
  group,
  endpoint: "servers",
}) {}
export class AddIpRange extends UiHttpApi.CommandService<AddIpRange>()("staff/AddIpRange", {
  ...commands,
  group,
  endpoint: "addIpRange",
}) {}
export class EditIpRange extends UiHttpApi.CommandService<EditIpRange>()("staff/EditIpRange", {
  ...commands,
  group,
  endpoint: "editIpRange",
}) {}

export const AddForm = Form.make("AddIpRangeForm", {
  input: IpRangeInput,
  command: AddIpRange,
  args: (payload) => ({ payload }),
});
export const EditForm = Form.about("EditIpRangeForm", IpRangeId, {
  input: IpRangeInput,
  command: EditIpRange,
  args: (payload, id) => ({ params: { id }, payload }),
});

export const filled = Form.filled(IpRangeInput);

export const RangeInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  { setup }: StaffTexts,
  form: Fields.Parts<typeof IpRangeInput.Encoded>,
  servers: ReadonlyArray<ServerView>,
  back: string,
) => {
  const own = setup.ipRanges;
  const fields = Fields.of(h, words, form);
  return fields.form(
    fields.text(fields.cell("name"), { label: setup.name }),
    fields.text(fields.cell("network"), { label: own.network, hint: own.networkHint }),
    fields.text(fields.cell("gateway"), { label: own.gateway }),
    fields.optionalText(fields.cell("first"), { label: own.first, hint: own.endsHint }),
    fields.optionalText(fields.cell("last"), { label: own.last, hint: own.endsHint }),
    fields.lines(fields.cell("kept"), { label: own.kept, hint: own.keptHint }),
    Array.isReadonlyArrayNonEmpty(servers) &&
      fields.checks(fields.cell("servers"), {
        label: own.servers,
        options: Array.map(servers, ({ id, name }) => ({ value: id, label: name })),
      }),
    fields.finish(words.messages.common.save, back),
  );
};
