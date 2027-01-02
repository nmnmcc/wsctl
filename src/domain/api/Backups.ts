/** Copies of everything, made once a day or more often. They hold all that wsctl keeps, so only who may do everything gets to them. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import {
  BackupPlan,
  BackupRun,
  BackupView,
  CopyName,
  CopyView,
  Recipient,
  SealChallenge,
  SealProof,
  Target,
} from "../Backups.ts";
import { NotFound, Refused } from "../Errors.ts";
import { BackupRunId } from "../Ids.ts";
import { inParts, Page } from "../Page.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";

const error = [Refused, NotFound];

export class BackupsApi extends HttpApiGroup.make("backups")
  .add(
    /**
     * Where the backups go, how many days they are kept, the key with which wsctl signs in to an SFTP server, and when the
     * last one was made and the next one will be.
     */
    HttpApiEndpoint.get("backups", "/backups", { success: BackupView, error }),
    /**
     * Says when wsctl backs itself up, and where the copies go. A place for them is only saved once wsctl has written,
     * read, listed and removed a file there.
     */
    HttpApiEndpoint.put("planBackups", "/backups", { payload: BackupPlan, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /** Writes, reads, lists and removes a file in a place, without saving that backups go there. */
    HttpApiEndpoint.post("tryBackupPlace", "/backups/trial", { payload: Target, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /** Makes a new key with which wsctl signs in to an SFTP server, and answers the line that the server has to know. */
    HttpApiEndpoint.post("makeBackupKey", "/backups/key", { success: Schema.String, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /**
     * Seals a short text for a public key of `age`. Whoever has the private key opens it, such as with
     * `age --decrypt --identity backup-key.txt`, and has backups sealed for that key with the answer, within a day.
     */
    HttpApiEndpoint.post("challengeSeal", "/backups/seal/challenge", {
      payload: Schema.Struct({ recipient: Recipient }),
      success: SealChallenge,
      error,
    })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /**
     * Has each backup from now on sealed for a public key, once the answer to a challenge shows that somebody has the private
     * one, which wsctl never learns. There is no other way to have them sealed, as nobody could be sure to open them. For the
     * key that is in use already, it says that somebody still has it.
     */
    HttpApiEndpoint.put("sealBackups", "/backups/seal", { payload: SealProof, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /** Leaves backups unsealed from now on. Those that are there still need the private key. */
    HttpApiEndpoint.delete("unsealBackups", "/backups/seal", { error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /**
     * How the backups were made, the latest first: each step with how long it took, and what stood against it where none
     * came of it. It is kept for as long as the backups are.
     */
    HttpApiEndpoint.get("backupRuns", "/backups/runs", {
      query: inParts(BackupRunId),
      success: Page(BackupRun),
      error,
    }),
    /** The copies that lie where they go, the newest first. */
    HttpApiEndpoint.get("copies", "/backups/copies", { success: Schema.Array(CopyView), error }),
    /** Has a copy made now, besides the one of each day. */
    HttpApiEndpoint.post("makeCopy", "/backups/copies", { error }).annotate(NeedsOfStaff, "all"),
    /** A copy as a tar archive, which is sealed with `age` if its name ends with `.age`. Each download is in the activity log. */
    HttpApiEndpoint.get("copy", "/backups/copies/:name", {
      params: { name: CopyName },
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/octet-stream" }),
      error,
    }).middleware(Confirmed),
    /**
     * Makes a backup that lies nowhere else, such as before an update: a tar archive like the others, which is sealed with
     * `age` if they are. The answer begins once the database was exported. Each download is in the activity log.
     */
    HttpApiEndpoint.get("takeBackup", "/backups/download", {
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/octet-stream" }),
      error,
    })
      .annotate(TakesAway, "itself")
      .middleware(Confirmed),
    /**
     * Lets wsctl work by itself again after a backup was restored. Until then it sends no mails, charges nobody, and sets
     * nothing up or switches it off. What waited when the backup was made is done then, so a mail may go out a second time.
     */
    HttpApiEndpoint.post("resume", "/backups/resumption", { error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
  )
  .annotate(AreaOfStaff, "all")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
