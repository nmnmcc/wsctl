/** What the commands work with that touch an installation, each after a look at what it cannot do without. */
import { Layer } from "effect";

import { Actor, system } from "#server/Actor";
import * as PgDump from "#server/database/PgDump";
import * as Postgres from "#server/database/Postgres";
import * as Antivirus from "#server/modules/Antivirus";
import * as Installed from "#server/plugins/Installed";
import * as Program from "#server/Program";
import * as Requirements from "#server/Requirements";
import { Leaks } from "#server/security/Leaks";
import { OpenId } from "#server/security/OpenId";
import { Passwords } from "#server/security/Passwords";
import * as Ssh from "#server/stores/Ssh";
import { Storage } from "#server/stores/Storage";
import * as Tries from "#server/Tries";

import { outward } from "./Outward.ts";

/** What every one of them works with. Files may lie in stores elsewhere. */
const core = Program.core.pipe(
  Layer.provideMerge(Installed.layer),
  Layer.provideMerge(
    Layer.mergeAll(
      Passwords.layer,
      Leaks.layer,
      OpenId.layer,
      Storage.layer,
      Antivirus.layer,
      Ssh.layer,
      PgDump.layer,
      Postgres.layer,
      Tries.layer,
    ),
  ),
  Layer.provideMerge(outward),
  Layer.provideMerge(Postgres.layerClient),
);

/** What those work with that may store something which has to be read again, by themselves or by whoever serves. */
export const storing = Layer.provideMerge(Layer.effectDiscard(Requirements.sealing), core);

/** For a database that may have no tables yet, or those of the version before. */
export const updating = Requirements.after(Requirements.beforeMigration, core);

/** For one whose tables may be of any version. */
export const returning = Requirements.after(Requirements.withAnyTables, core);

/** For what is done in the name of wsctl itself, as whoever runs the machine need not be one of the staff. */
export const acting = Requirements.after(Requirements.withoutPages, Layer.merge(storing, Layer.succeed(Actor, system)));

/** For a change of the key with which secrets are sealed. */
export const resealing = Requirements.after(Requirements.withAnyKey, Layer.merge(core, Layer.succeed(Actor, system)));
