/** Commissions that rise with what an affiliate has brought. */
import { Decider, Domain, Money, Plugin, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { stepOf, texts } from "./texts.ts";

const { referrals, services } = Tables.records;

export const steps = Decider.make({
  settings: Schema.Struct({ steps: Setting.Percentages, renewals: Setting.Flag }),
  open: (settings) => Effect.succeed(settings),
  decides: {
    Commission: Effect.fnUntraced(function* ({ affiliate, brought, isAddon, isRenewal, paid }, settings) {
      // Domains and what is added to a service earn what wsctl says of them.
      if (brought._tag === "Domain" || isAddon || (isRenewal && !settings.renewals)) return null;
      const { read } = yield* Tables.Database;
      // The one that is paid for counts as well, and is still to be set up when it is paid for the first time.
      const others = yield* read
        .select({ id: services.id })
        .from(referrals)
        .innerJoin(services, eq(services.id, referrals.serviceId))
        .where(
          and(
            eq(referrals.affiliateId, affiliate),
            ne(services.id, brought.id),
            isNull(services.parentId),
            inArray(services.status, Domain.LiveServiceStatus.literals),
          ),
        );
      const step = Setting.percentageAt(settings.steps, others.length + 1);
      return step && { earned: Money.Rate.of(paid, step.rate), reason: stepOf(step) };
    }),
  },
});

export default Plugin.make({
  name: "affiliate-steps",
  manual: "https://nmnmcc.github.io/wsctl/docs/billing/#rules-of-your-own",
  texts,
  provides: { deciders: { "affiliate-steps": steps } },
});
