import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";
import type { CopyName } from "#domain/Backups";

import type { Content } from "../Archive.ts";
import { dispositionOf } from "../Attachments.ts";
import * as Backups from "../Backups.ts";
import { inquiry } from "../Operation.ts";
import * as Restorations from "../Restorations.ts";
import { explained } from "./Elsewhere.ts";

/** A backup for whoever keeps it. */
const archive = ({ content, name }: { readonly name: CopyName; readonly content: Content }) =>
  HttpServerResponse.stream(content, {
    contentType: "application/octet-stream",
    headers: {
      "cache-control": "private, no-store",
      "content-disposition": dispositionOf(name),
      "x-content-type-options": "nosniff",
    },
  });

export const BackupsLive = HttpApiBuilder.group(Api, "backups", (handlers) =>
  handlers.handleAll({
    backups: () => inquiry(Backups.view),
    planBackups: ({ payload }) => explained(Backups.save(payload)),
    tryBackupPlace: ({ payload }) => explained(Backups.attempt(payload)),
    backupRuns: ({ query }) => inquiry(Backups.runs(query)),
    makeBackupKey: () => explained(Backups.makeKey()),
    challengeSeal: ({ payload }) => Backups.challenge(payload),
    sealBackups: ({ payload }) => Backups.seal(payload),
    unsealBackups: () => Backups.unseal,
    copies: () => explained(inquiry(Backups.copies)),
    makeCopy: () => Backups.order,
    resume: () => Restorations.resume,
    copy: ({ params: { name } }) => Effect.map(explained(Backups.copy(name)), (content) => archive({ name, content })),
    takeBackup: () => Effect.map(explained(Backups.taken), archive),
  }),
);
