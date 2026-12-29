/** The public SSH keys that get into the account of a service, beside its password. */
import { Schema } from "effect";

import { expects } from "./Problem.ts";
import { SshKey } from "./SshKey.ts";

/**
 * What a key is called at a panel, which writes that behind the key in a file that programs read. Some panels tell keys
 * apart by nothing else, so it is written the same way everywhere.
 */
export const KeyName = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[A-Za-z\d][A-Za-z\d._@+-]*(?: [A-Za-z\d._@+-]+)*$/, expects("key_name")),
);

export const SiteKey = Schema.Struct({
  /** By what it is taken away. Nothing for one that the panel cannot take away without others. */
  id: Schema.NullOr(Schema.String),
  /** It may be empty. */
  name: Schema.String,
  /** What it is made with, such as `ED25519`. Nothing if the panel does not tell. */
  type: Schema.NullOr(Schema.String),
  /** What `ssh-keygen -l` shows of it. */
  fingerprint: Schema.String,
  /** Nothing if the panel does not tell. */
  addedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type SiteKey = typeof SiteKey.Type;

/** Nothing where the plan lets nobody in by SSH, so that a key would be of no use. */
export const SiteKeys = Schema.Struct({ keys: Schema.NullOr(Schema.Array(SiteKey)) });
export type SiteKeys = typeof SiteKeys.Type;

export const NewSiteKey = Schema.Struct({ name: KeyName, key: SshKey });
export type NewSiteKey = typeof NewSiteKey.Type;
