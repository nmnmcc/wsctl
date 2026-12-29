/** What takes the space of an account at DirectAdmin: each kind, each database, and the folders of the website. */
import type { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Schema } from "effect";

import type { Reading } from "./Backups.ts";

/** In bytes. */
const Usage = Schema.Struct({
  dbQuotaBytes: Schema.Finite,
  emailQuotaBytes: Schema.Finite,
  otherQuotaBytes: Schema.Finite,
});
const Databases = Schema.Array(Schema.Struct({ database: Schema.String, sizeBytes: Schema.Finite }));
const Entries = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({ name: Schema.String, type: Schema.String, modifyTime: Schema.DateTimeUtcFromString }),
  ),
});
const Weight = Schema.Struct({ sizeBytes: Schema.Finite, filesTotal: Schema.Int });
const nothing: typeof Weight.Type = { sizeBytes: 0, filesTotal: 0 };

const megabytesOf = (bytes: number): number => bytes / 1024 / 1024;

/** DirectAdmin adds each folder up when it is asked for it, so no more than so many are. */
const most = 40;

const at = (command: string, path: string) => `/api/filemanager/${command}?path=${encodeURIComponent(path)}`;

export const spaceOf =
  (as: (account: Panel.Held) => Reading) =>
  (account: Panel.Held): Effect.Effect<Panel.SpaceUse, Failure.ModuleError> =>
    Effect.gen(function* () {
      const { askOr } = as(account);
      const site = `/domains/${account.domain}/public_html`;
      const [used, databases, { files }] = yield* Effect.all(
        [
          askOr(`/api/users/${encodeURIComponent(account.username)}/usage`, Schema.NullOr(Usage), null),
          askOr("/api/db-show/databases", Databases, []),
          askOr(`${at("list", site)}&limit=0`, Entries, { files: [] }),
        ],
        { concurrency: "unbounded" },
      );
      const folders = Array.take(
        Array.filter(files, ({ type }) => type === "dir"),
        most,
      );
      const weighed = yield* Effect.forEach(
        folders,
        ({ modifyTime, name }) =>
          Effect.map(askOr(at("disk-usage", `${site}/${name}`), Weight, nothing), ({ filesTotal, sizeBytes }) => ({
            path: `/${name}`,
            megabytes: megabytesOf(sizeBytes),
            files: filesTotal,
            changedAt: modifyTime,
          })),
        { concurrency: 4 },
      );
      return {
        files: used === null ? null : megabytesOf(used.otherQuotaBytes),
        databases: used === null ? null : megabytesOf(used.dbQuotaBytes),
        mail: used === null ? null : megabytesOf(used.emailQuotaBytes),
        eachDatabase: Array.map(databases, ({ database, sizeBytes }) => ({
          name: database,
          megabytes: megabytesOf(sizeBytes),
        })),
        folders: weighed,
      };
    });
