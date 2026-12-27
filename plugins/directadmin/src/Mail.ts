/**
 * The mail of a user of DirectAdmin. Its commands work on the domains of
 * whoever asks, so wsctl asks as the user, which whoever manages them may do.
 * What an address forwards to is one text, with commas between the targets.
 */
import { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Predicate, Record, Redacted, Schema, String } from "effect";
import type { UrlParams } from "effect/http";

/** What the mail is asked for and changed with, as the user of an account. */
export interface Acting {
  readonly read: <S extends Schema.Constraint>(
    command: string,
    urlParams: UrlParams.Input,
    schema: S,
  ) => Effect.Effect<S["Type"], Failure.ModuleError, S["DecodingServices"]>;
  readonly run: (command: string, parameters: UrlParams.Input) => Effect.Effect<void, Failure.ModuleError>;
}

const commands = {
  mailboxes: "CMD_API_POP",
  forwards: "CMD_API_EMAIL_FORWARDERS",
  rest: "CMD_API_EMAIL_CATCH_ALL",
} as const;

/** A text for each name before the @. */
const Named = Schema.Record(Schema.String, Schema.String);

/** Sizes are in megabytes. What is used is left out where DirectAdmin does not count it. */
const Pop = Schema.fromURLSearchParams(
  Schema.Struct({
    quota: Schema.FiniteFromString,
    usage: Schema.optionalKey(Schema.FiniteFromString),
    suspended: Schema.optionalKey(Schema.String),
  }),
);
const readPop = Schema.decodeEffect(Pop);

const Rest = Schema.Struct({ value: Schema.String });

const nonsense = Failure.unreachable("The answer makes no sense.");

const targetsIn = (text: string): ReadonlyArray<string> =>
  Array.filter(Array.map(String.split(",")(text), String.trim), String.isNonEmpty);

const restIn = (value: string): Panel.Unmatched | null => {
  if (value === ":fail:") return { _tag: "Refused" };
  if (value === ":blackhole:") return { _tag: "Discarded" };
  // The name of the user of the system stands for a mailbox that is none of those that are listed.
  return String.includes("@")(value) ? { _tag: "Kept", mailbox: value } : null;
};

const passwords = (password: Redacted.Redacted) => {
  const passwd = Redacted.value(password);
  return { passwd, passwd2: passwd };
};

export const mailOf = (as: (account: Panel.Held) => Acting): Panel.PanelMail => {
  const targetsOf = (account: Panel.Mailed) =>
    Effect.map(as(account).read(commands.forwards, { domain: account.domain }, Named), (all) =>
      Record.map(all, targetsIn),
    );
  return {
    mailboxes: Effect.fn("DirectAdmin.mailboxes")(function* (account) {
      const { domain } = account;
      const all = yield* as(account).read(commands.mailboxes, { action: "full_list", domain }, Named);
      return yield* Effect.forEach(Record.toEntries(all), ([name, text]) =>
        readPop(new URLSearchParams(text)).pipe(
          Effect.catch(() => nonsense),
          Effect.map(({ quota, suspended, usage }) => ({
            address: `${name}@${domain}`,
            usedMegabytes: usage ?? null,
            quotaMegabytes: quota === 0 ? null : quota,
            suspended: suspended === "yes",
          })),
        ),
      );
    }),
    forwards: (account) => Effect.map(targetsOf(account), Panel.forwardsIn),
    unmatched: (account) =>
      Effect.map(as(account).read(commands.rest, { domain: account.domain }, Rest), ({ value }) => restIn(value)),
    addMailbox: (account, { name, password, quotaMegabytes }) =>
      as(account).run(commands.mailboxes, {
        action: "create",
        domain: account.domain,
        user: name,
        ...passwords(password),
        // DirectAdmin wants to be told, and takes 0 for no limit.
        quota: `${quotaMegabytes ?? 0}`,
      }),
    editMailbox: (account, address, { password, quotaMegabytes }) =>
      as(account).run(commands.mailboxes, {
        action: "modify",
        domain: account.domain,
        user: Panel.mailboxIn(address),
        ...(Predicate.isNull(password) ? {} : passwords(password)),
        // Without a unit it would be bytes.
        quota: quotaMegabytes === null ? "0" : `${quotaMegabytes}MB`,
      }),
    removeMailbox: (account, address) =>
      as(account).run(commands.mailboxes, {
        action: "delete",
        domain: account.domain,
        user: Panel.mailboxIn(address),
      }),
    changeForwards: Effect.fn("DirectAdmin.changeForwards")(function* (account, change) {
      const { domain } = account;
      const { run } = as(account);
      yield* Effect.forEach(
        Panel.retargeted(yield* targetsOf(account), change),
        ({ after, before, mailbox }) => {
          if (Array.isReadonlyArrayEmpty(after)) {
            return Array.isReadonlyArrayEmpty(before)
              ? Effect.void
              : run(commands.forwards, { action: "delete", domain, select0: mailbox });
          }
          const action = Array.isReadonlyArrayEmpty(before) ? "create" : "modify";
          return run(commands.forwards, { action, domain, user: mailbox, email: Array.join(after, ",") });
        },
        { discard: true },
      );
    }),
    fates: ["Refused", "Discarded", "Kept"],
    setUnmatched: (account, unmatched) =>
      as(account).run(commands.rest, {
        domain: account.domain,
        update: "Update",
        ...Panel.Unmatched.match(unmatched, {
          Refused: () => ({ catch: ":fail:" }),
          Discarded: () => ({ catch: ":blackhole:" }),
          Kept: ({ mailbox }) => ({ catch: "address", value: mailbox }),
        }),
      }),
  };
};
