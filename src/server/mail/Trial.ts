/** Mails that administrators send to themselves, to see whether they arrive and how they look. The log does not have them. */
import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";

import { NotFound } from "#domain/Errors";
import { MailId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import { companyCountry } from "#domain/Settings";
import type { Rendition } from "#domain/Templates";
import type { Email } from "#domain/Text";

import { Actor, adminId } from "../Actor.ts";
import { Database } from "../database/Database.ts";
import { asked, Office } from "../Operation.ts";
import { Site } from "../Site.ts";
import * as Themes from "../Themes.ts";
import { wordingFor } from "../Wording.ts";
import { compose } from "./Letter.ts";
import { type Letter, Mailer, type Route } from "./Mailer.ts";

/** The administrator who asks for it. */
export const whoAsks = Effect.gen(function* () {
  const { read } = yield* Database;
  const id = yield* Effect.mapError(Effect.fromOption(adminId(yield* Actor)), () => new NotFound());
  return yield* asked(read.query.admins.findFirst({ where: { id } }));
});
type Admin = Effect.Success<typeof whoAsks>;

/** An administrator as a letter names whoever it is to. */
export const addressed = ({ email, name }: Pick<Admin, "email" | "name">): Letter["to"] => ({ address: email, name });

/** Whoever gets one, and from where it comes, if that is not the usual address. */
interface Trial {
  /** Its ID, for whoever waits for it. */
  readonly id?: MailId;
  readonly to: Letter["to"];
  readonly from?: Email;
  readonly language: Language;
  readonly rendition: Rendition;
}

/** By which one of them can be told from all other mails. */
export const newId = SecureRandom.SecureRandom.use((random) => Effect.map(random.uuidV7(), (id) => MailId.make(id)));

export const sendTrial = Effect.fn("Trial.send")(function* (
  route: Route | null,
  { from, id: known, language, rendition, to }: Trial,
) {
  const { settings } = yield* Office;
  const mailer = yield* Mailer;
  const id = known ?? (yield* newId);
  yield* mailer.send(route, {
    ...rendition,
    id,
    // Some services give each mail an ID of their own, and leave this one as it is.
    references: [id],
    from: { name: settings.companyName, address: from ?? null },
    to,
    copies: [],
    recipient: to.address,
    replyTo: null,
    language,
    unsubscribe: null,
    enclosures: [],
  });
});

/** What a mail says that only tells which way it came. */
const sayingOf = Effect.fnUntraced(function* (
  way: string,
  { language, name, timeZone }: Pick<Admin, "language" | "timeZone"> & { readonly name: string | null },
) {
  const { settings } = yield* Office;
  const { url } = yield* Site;
  const wording = yield* wordingFor({ language, region: companyCountry(settings), timeZone }, settings);
  const { rendition } = compose(
    {
      purpose: "Customer",
      draft: wording.messages.mail.trial,
      facts: { way },
      reader: name,
      ticket: undefined,
      isAnswerable: false,
      foot: [],
    },
    wording,
    settings,
    url,
    yield* Themes.groundsOf(settings),
  );
  return rendition;
});

/** Sends a mail that says which way it came to whoever asks. */
export const tryWay = Effect.fn("Trial.tryWay")(function* (route: Route | null, way: string) {
  const admin = yield* whoAsks;
  const rendition = yield* sayingOf(way, admin);
  yield* sendTrial(route, { to: addressed(admin), language: admin.language, rendition });
});

/** Sends one from an address to another, where nobody may be who reads it. */
export const tryAddress = Effect.fn("Trial.tryAddress")(function* (
  route: Route | null,
  { from, id, to }: { readonly id: MailId; readonly from: Email; readonly to: Email },
) {
  const { language } = (yield* Office).settings;
  const rendition = yield* sayingOf(from, { language, name: null, timeZone: null });
  yield* sendTrial(route, { id, to: { address: to, name: null }, from, language, rendition });
});
