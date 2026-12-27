/** A server that takes files by SFTP: how staff enter it, and the line by which it knows wsctl. */
import type { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { SftpTarget } from "#domain/Backups";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

type Written = typeof SftpTarget.Encoded;

/** With what somebody begins who has none yet. */
export const blankServer: Written = { _tag: "Sftp", host: "", port: 22, user: "", directory: "", hostKey: "" };

export const SftpInputs = <M, Whole extends object>(
  h: Html.H<M>,
  { setup: { backups: own } }: StaffTexts,
  fields: Fields.Fields<M, Whole>,
  server: Form.Cell<Written, Whole>,
) => {
  const at = <K extends keyof Written>(key: K) => Form.at(server, key);
  return [
    h.div
      .class("form-pairs")
      .children(
        h.div
          .class("stack")
          .children(
            fields.text(at("host"), { label: own.host }),
            fields.integer(at("port"), { label: own.port }),
            fields.text(at("user"), { label: own.user, autocomplete: "off" }),
            fields.text(at("directory"), { label: own.directory, hint: own.directoryHint }),
          ),
      ),
    fields.text(at("hostKey"), { label: own.hostKey, hint: own.hostKeyHint }),
  ] as const;
};
