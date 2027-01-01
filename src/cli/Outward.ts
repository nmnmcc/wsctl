/** The ways to other systems, each of which looks at where it leads. */
import * as NodeDns from "@effect/platform-node/NodeDns";
import { Layer } from "effect";

import * as Correspondence from "#server/mail/Correspondence";
import * as Undici from "#server/modules/Undici";
import * as Wiring from "#server/modules/Wiring";
import { Reach } from "#server/security/Reach";

export const outward = Layer.mergeAll(
  Undici.layer,
  Wiring.layer,
  Layer.provide(Correspondence.layer, NodeDns.layer),
).pipe(Layer.provideMerge(Layer.provide(Reach.layer, NodeDns.layer)));
