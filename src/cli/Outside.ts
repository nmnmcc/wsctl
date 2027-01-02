/** What speaks to other systems for whoever serves, and for the commands that do a part of that work. */
import * as NodeDns from "@effect/platform-node/NodeDns";
import { Layer, Logger } from "effect";

import { Actor, system } from "#server/Actor";
import * as Thread from "#server/documents/Thread";
import * as Ground from "#server/Ground";
import * as Imap from "#server/mail/Imap";
import * as Smtp from "#server/mail/Smtp";
import * as Drivers from "#server/modules/Drivers";
import * as Internet from "#server/modules/Internet";
import { PluginReleases } from "#server/PluginReleases";
import * as Program from "#server/Program";
import { Releases } from "#server/Releases";
import * as Requirements from "#server/Requirements";

import { storing } from "./Equipping.ts";

/** It prints documents, and fetches and sends mails. */
export const outside = Layer.mergeAll(Program.mails, Drivers.layer, Ground.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Imap.layer,
      Smtp.outgoing,
      Thread.layer,
      Layer.provideMerge(Internet.layer, NodeDns.layer),
      Releases.layer,
      PluginReleases.layer,
    ),
  ),
  Layer.provideMerge(storing),
);

/** For a command that does such work itself. The answer is all that stands in its output, so that programs can read it. */
export const working = Requirements.after(
  Requirements.withoutPages,
  Layer.merge(outside, Layer.succeed(Actor, system)).pipe(Layer.provideMerge(Layer.succeed(Logger.LogToStderr, true))),
);
