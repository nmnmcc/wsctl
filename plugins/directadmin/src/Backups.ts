/**
 * The backups that the user of an account has made at DirectAdmin. They are files in a folder of their home directory, from
 * where they are handed out. DirectAdmin has no schedule for them.
 */
import type { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Schema, String } from "effect";

const folder = "/backups";

const Files = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      type: Schema.String,
      sizeBytes: Schema.Finite,
      modifyTime: Schema.DateTimeUtcFromString,
    }),
  ),
});

/** The connection as the user of an account. */
export interface Reading {
  /** What the newer interface answers at a path, or something else if there is nothing. */
  readonly askOr: <S extends Schema.Constraint>(
    path: string,
    schema: S,
    missing: S["Type"],
  ) => Effect.Effect<S["Type"], Failure.ModuleError, S["DecodingServices"]>;
  readonly open: (path: string) => Effect.Effect<Panel.Archive["content"], Failure.ModuleError>;
}

/** The archives in the folder. DirectAdmin packs them in several ways. */
const isArchive = (name: string): boolean => /\.(tar|tar\.gz|tgz|tar\.zst)$/.test(name);

export const backupsOf = (as: (account: Panel.Held) => Reading): Panel.PanelBackups => {
  const all = (account: Panel.Held) =>
    Effect.map(
      as(account).askOr(`/api/filemanager/list?path=${encodeURIComponent(folder)}&limit=0`, Files, { files: [] }),
      ({ files }) => Array.filter(files, ({ name, type }) => type !== "dir" && isArchive(name)),
    );
  return {
    all: (account) =>
      Effect.map(all(account), (files) => ({
        backups: Array.map(files, ({ modifyTime, name, sizeBytes }) => ({
          id: name,
          madeAt: modifyTime,
          // Its name says nothing of what is in it.
          parts: [],
          megabytes: sizeBytes / 1024 / 1024,
        })),
        most: null,
      })),
    download: (account, id) =>
      Effect.map(as(account).open(`${folder}/${String.replace(/^.*\//, "")(id)}`), (content) => ({
        name: id,
        content,
      })),
  };
};
