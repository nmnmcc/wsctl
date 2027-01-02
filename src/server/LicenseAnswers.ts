/**
 * What the program of a license is told when it asks whether it may run. Whoever has a key can ask, as it is in the
 * program, and learns no more than what the program has to know. The answer is signed, so that nobody can make one up who
 * stands between the program and wsctl, or says to be wsctl.
 */
import { sql } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Predicate, Redacted, Struct } from "effect";
import { Jwt } from "effect/jose";

import { ClockTime, momentAt } from "#domain/ClockTime";
import {
  LicenseAnswer,
  type LicensePlace,
  type LicenseQuestion,
  type LicenseState,
  type LicenseTerms,
  placeName,
} from "#domain/Licenses";
import { companyCountry } from "#domain/Settings";
import { isRunningService } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Limits from "./Limits.ts";
import { known, ofAccount, Office } from "./Operation.ts";
import * as Provisioning from "./Provisioning.ts";
import { itemName } from "./Reference.ts";
import * as Services from "./Services.ts";
import * as SigningKeys from "./SigningKeys.ts";
import { licenseChecksPage } from "./Site.ts";
import { wordingFor } from "./Wording.ts";

const { licensePlaces, licenses, licenseUses } = tables;

/** A program asks once a day or so. Whoever asks all the time has not kept the answer. */
const byKey: Limits.Limit = { limit: 60, window: "1 hour" };
/** Many programs can be at one address. */
const byVisitor: Limits.Limit = { limit: 1000, window: "1 hour" };

/** Whoever may not run hears soon when they may, such as once the license was released or the debt is paid. */
const briefly = Duration.hours(1);

const midnight = ClockTime.make("00:00");

/** Whether a program runs where its license belongs, by what the product goes by. */
const isAt = ({ binds }: LicenseTerms, bound: LicensePlace, here: LicensePlace): boolean =>
  Array.every(binds, (mark) => bound[mark] === here[mark]);

/** Whether the license of a service belongs to a place. The first one that asks gets it. */
const belongsTo = Effect.fnUntraced(function* (
  serviceId: (typeof licenses.$inferSelect)["serviceId"],
  terms: LicenseTerms | null,
  here: LicensePlace,
) {
  if (terms === null || Array.isReadonlyArrayEmpty(terms.binds)) return true;
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { now } = yield* Office;
  const bound = yield* read.query.licensePlaces.findFirst({ where: { serviceId, releasedAt: { isNull: true } } });
  if (bound !== undefined) return isAt(terms, bound, here);
  yield* writer.insert(licensePlaces).values({ serviceId, ...here, boundAt: now });
  return true;
});

const note = Effect.fnUntraced(function* (use: Omit<typeof licenseUses.$inferInsert, "day" | "lastAt">) {
  const writer = yield* Writer;
  const { now, today } = yield* Office;
  const { answer, day, serviceId, address, directory, domain, version } = licenseUses;
  yield* writer
    .insert(licenseUses)
    .values({ ...use, day: today, lastAt: now })
    .onConflictDoUpdate({
      target: [serviceId, day, domain, address, directory, version, answer],
      set: { count: sql`${licenseUses.count} + 1`, lastAt: now },
    });
});

/** What a program learns of a license that there is. */
const learn = Effect.fnUntraced(function* (service: Services.Service, terms: LicenseTerms | null, state: LicenseState) {
  const { read } = yield* Database;
  const { now, settings } = yield* Office;
  const { customer, product } = yield* Effect.all({
    customer: read.query.customers.findFirst({
      columns: { address: true, company: true, language: true, name: true },
      where: { id: service.customerId },
    }),
    product: Services.productOf(service),
  });
  const { translate } = yield* wordingFor(
    {
      language: customer?.language ?? settings.language,
      region: customer?.address?.country ?? companyCountry(settings),
      timeZone: null,
    },
    settings,
  );
  const addons = yield* read.query.services.findMany({
    where: { parentId: service.id },
    with: { product: { columns: { id: true, name: true } } },
    orderBy: { id: "asc" },
  });
  const soon = DateTime.addDuration(now, briefly);
  const trusted = state === "active" ? DateTime.addDuration(now, Duration.days(terms?.trustedDays ?? 1)) : soon;
  const last = state === "active" ? yield* ofAccount(service.customerId)(Services.lastDayOf(service)) : null;
  // Nobody can trust an answer for longer than the service is known to be there.
  const end =
    last === null ? trusted : DateTime.min(trusted, DateTime.toUtc(momentAt(last, midnight, settings.timeZone)));
  return {
    until: DateTime.max(end, soon),
    product: Predicate.isNullish(product)
      ? null
      : { id: product.id, name: translate(itemName({ ...service, product })) },
    customer: customer === undefined ? "" : customer.company || customer.name,
    paidUntil: service.nextDue,
    quantity: service.quantity,
    // What is not to run is told nothing of what it could do.
    features: state === "active" ? yield* Provisioning.settingsOf(service) : {},
    addons:
      state === "active"
        ? Array.flatMap(addons, ({ product: addon, quantity, status }) =>
            isRunningService(status) && Predicate.isNotNullish(addon)
              ? [{ id: addon.id, name: translate(addon.name), quantity }]
              : [],
          )
        : [],
  };
});

const stranger = {
  product: null,
  customer: "",
  paidUntil: null,
  quantity: 0,
  features: {},
  addons: [],
};

/** What holds for a key that is asked from a place, which is written down. */
const look = Effect.fnUntraced(function* ({ directory, domain, key, version }: LicenseQuestion, address: string) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  // Two programs that ask for the first time at once do not both get it.
  const [license] = yield* writer
    .select()
    .from(licenses)
    .where(sql`upper(${licenses.key}) = upper(${key})`)
    .for("update");
  if (license === undefined) {
    return { ...stranger, until: DateTime.addDuration(now, briefly), state: "unknown" } as const;
  }
  const { serviceId } = license;
  const here = { domain: placeName(domain), address, directory };
  const service = yield* known(writer.query.services.findFirst({ where: { id: serviceId } }));
  const terms = (yield* Services.productOf(service))?.license ?? null;
  const state: LicenseState = isRunningService(service.status)
    ? (yield* belongsTo(serviceId, terms, here))
      ? "active"
      : "elsewhere"
    : service.status === "suspended"
      ? "suspended"
      : "ended";
  yield* note({ serviceId, ...here, version, answer: state });
  return { ...(yield* learn(service, terms, state)), state };
});

/** Answers a program that asks from an address whether it may run. */
export const answer = Effect.fn("LicenseAnswers.answer")(function* (question: LicenseQuestion, ip: string) {
  yield* Limits.allow(["licenses", Limits.visitorOf(ip)], byVisitor);
  yield* Limits.allow(["license", question.key], byKey);
  const signing = yield* SigningKeys.signingLicenses;
  const { now } = yield* Office;
  const { until, ...found } = yield* look(question, ip);
  const answered: LicenseAnswer = {
    iss: (yield* licenseChecksPage).origin,
    iat: Math.floor(now.epochMilliseconds / 1000),
    exp: Math.floor(until.epochMilliseconds / 1000),
    // All of the question that decides the answer, so that nobody gives the program the answer to another one.
    ...Struct.pick(question, ["nonce", "key", "domain", "directory"]),
    ...found,
  };
  const token = yield* Effect.orDie(Jwt.sign(LicenseAnswer, answered, signing));
  return { token: Redacted.value(token) };
});

/** What whoever writes the program builds into it. Nothing before the first product makes licenses. */
export const licensing = Effect.gen(function* () {
  const publicKey = yield* SigningKeys.publicLicenseKey;
  return publicKey === null ? null : { url: (yield* licenseChecksPage).href, publicKey };
}).pipe(Effect.withSpan("LicenseAnswers.licensing"));
