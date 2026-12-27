/**
 * The mail of a user of HestiaCP. Everything that has an address is an account
 * there, also what only forwards, which has a flag for that and a password
 * that nobody knows. Where mail goes on to is one text of the account, with
 * commas between the targets.
 */
import { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Predicate, Record, Redacted, Schema, String } from "effect";

const Megabytes = Schema.FiniteFromString;

const Account = Schema.Struct({
  FWD: Schema.String,
  FWD_ONLY: Schema.String,
  QUOTA: Schema.Union([Schema.Literal("unlimited"), Megabytes]),
  U_DISK: Megabytes,
  SUSPENDED: Schema.String,
});
type Account = typeof Account.Type;

/** The accounts of a domain by their names. A domain without any has an empty list. */
const Accounts = Schema.Union([Schema.Record(Schema.String, Account), Schema.Tuple([])]);

/** What HestiaCP tells of a domain, by its name. */
const Domains = Schema.Record(Schema.String, Schema.Struct({ CATCHALL: Schema.String }));

/** The commands of HestiaCP, as the driver runs them. */
export interface Commands {
  readonly read: <S extends Schema.Constraint>(
    schema: S,
    command: string,
    ...values: ReadonlyArray<string>
  ) => Effect.Effect<S["Type"], Failure.ModuleError, S["DecodingServices"]>;
  readonly run: (command: string, ...values: ReadonlyArray<string>) => Effect.Effect<string, Failure.ModuleError>;
}

/** HestiaCP reads a password that begins with /tmp/ from that file. */
export const passwordIn = (password: Redacted.Redacted): Effect.Effect<string, Failure.ModuleError> => {
  const text = Redacted.value(password);
  return String.startsWith("/tmp/")(text)
    ? Failure.refused("HestiaCP takes a password that begins with /tmp/ for the name of a file.")
    : Effect.succeed(text);
};

const onlyForwards = ({ FWD_ONLY }: Account): boolean => FWD_ONLY === "yes";

const targetsIn = ({ FWD }: Account): ReadonlyArray<string> =>
  Array.filter(Array.map(String.split(",")(FWD), String.trim), String.isNonEmpty);

const restIn = (value: string): Panel.Unmatched | null => {
  if (value === "") return { _tag: "Refused" };
  return String.includes("@")(value) ? { _tag: "Kept", mailbox: value } : null;
};

export const mailOf = (
  { read, run }: Commands,
  /** A new password that nobody gets to know. */
  secret: Effect.Effect<string>,
): Panel.PanelMail => {
  const accountsOf = ({ domain, username }: Panel.Mailed) =>
    Effect.map(read(Accounts, "v-list-mail-accounts", username, domain, "json"), (all) =>
      Predicate.isIterable(all) ? {} : all,
    );
  const restOf = ({ domain, username }: Panel.Mailed) =>
    Effect.flatMap(read(Domains, "v-list-mail-domain", username, domain, "json"), (all) =>
      Option.match(Record.get(all, domain), {
        onNone: () => Failure.unreachable("The answer makes no sense."),
        onSome: ({ CATCHALL }) => Effect.succeed(CATCHALL),
      }),
    );

  const forward = ({ domain, username }: Panel.Mailed, name: string, targets: ReadonlyArray<string>) =>
    Effect.forEach(targets, (target) => run("v-add-mail-account-forward", username, domain, name, target), {
      discard: true,
    });

  /** Makes an address that only forwards. */
  const addForwarder = Effect.fn("HestiaCP.addForwarder")(function* (
    account: Panel.Mailed,
    name: string,
    targets: ReadonlyArray<string>,
  ) {
    const { domain, username } = account;
    yield* run("v-add-mail-account", username, domain, name, yield* secret);
    // Without its targets it would be a mailbox that nobody can open.
    yield* Effect.andThen(
      forward(account, name, targets),
      run("v-add-mail-account-fwd-only", username, domain, name),
    ).pipe(Effect.tapError(() => Effect.ignore(run("v-delete-mail-account", username, domain, name))));
  });

  const setQuota = ({ domain, username }: Panel.Mailed, name: string, megabytes: number | null) =>
    run("v-change-mail-account-quota", username, domain, name, megabytes === null ? "unlimited" : `${megabytes}`);

  return {
    mailboxes: (account) =>
      Effect.map(accountsOf(account), (all) =>
        Array.flatMap(Record.toEntries(all), ([name, one]) =>
          onlyForwards(one)
            ? []
            : [
                {
                  address: `${name}@${account.domain}`,
                  usedMegabytes: one.U_DISK,
                  quotaMegabytes: one.QUOTA === "unlimited" ? null : one.QUOTA,
                  suspended: one.SUSPENDED === "yes",
                },
              ],
        ),
      ),
    forwards: (account) => Effect.map(accountsOf(account), (all) => Panel.forwardsIn(Record.map(all, targetsIn))),
    unmatched: (account) => Effect.map(restOf(account), restIn),
    addMailbox: Effect.fn("HestiaCP.addMailbox")(function* (account, { name, password, quotaMegabytes }) {
      const { domain, username } = account;
      const text = yield* passwordIn(password);
      const there = Option.filter(Record.get(yield* accountsOf(account), name), onlyForwards);
      if (Option.isNone(there)) {
        // One that is there already is refused, as nobody shall lose the mail in it.
        const quota = quotaMegabytes === null ? [] : [`${quotaMegabytes}`];
        yield* run("v-add-mail-account", username, domain, name, text, ...quota);
        return;
      }
      // An address that only forwards becomes a mailbox, and goes on to forward.
      yield* run("v-change-mail-account-password", username, domain, name, text);
      yield* setQuota(account, name, quotaMegabytes);
      yield* run("v-delete-mail-account-fwd-only", username, domain, name);
    }),
    editMailbox: Effect.fn("HestiaCP.editMailbox")(function* (account, address, { password, quotaMegabytes }) {
      const { domain, username } = account;
      const name = Panel.mailboxIn(address);
      const text = password === null ? null : yield* passwordIn(password);
      yield* setQuota(account, name, quotaMegabytes);
      if (text !== null) yield* run("v-change-mail-account-password", username, domain, name, text);
    }),
    removeMailbox: Effect.fn("HestiaCP.removeMailbox")(function* (account, address) {
      const { domain, username } = account;
      const name = Panel.mailboxIn(address);
      const targets = Option.match(Record.get(yield* accountsOf(account), name), {
        onNone: () => [],
        onSome: targetsIn,
      });
      yield* run("v-delete-mail-account", username, domain, name);
      // What was forwarded besides still is.
      if (Array.isReadonlyArrayNonEmpty(targets)) yield* addForwarder(account, name, targets);
    }),
    changeForwards: Effect.fn("HestiaCP.changeForwards")(function* (account, change) {
      const { domain, username } = account;
      const all = yield* accountsOf(account);
      yield* Effect.forEach(
        Panel.retargeted(Record.map(all, targetsIn), change),
        Effect.fnUntraced(function* ({ added, after, mailbox, removed }) {
          const there = Record.get(all, mailbox);
          if (Option.isNone(there)) {
            if (Array.isReadonlyArrayNonEmpty(added)) yield* addForwarder(account, mailbox, added);
            return;
          }
          // An address that went nowhere any more would keep whatever comes, where nobody looks.
          if (Array.isReadonlyArrayEmpty(after) && onlyForwards(there.value) && there.value.U_DISK === 0) {
            yield* run("v-delete-mail-account", username, domain, mailbox);
            return;
          }
          yield* forward(account, mailbox, added);
          yield* Effect.forEach(
            removed,
            (target) => run("v-delete-mail-account-forward", username, domain, mailbox, target),
            { discard: true },
          );
        }),
        { discard: true },
      );
    }),
    // HestiaCP takes only an address for the rest.
    fates: ["Refused", "Kept"],
    setUnmatched: Effect.fn("HestiaCP.setUnmatched")(function* (account, unmatched) {
      const { domain, username } = account;
      if (unmatched._tag === "Discarded") return yield* Failure.unsupported("HestiaCP discards no mail.");
      const now = yield* restOf(account);
      if (unmatched._tag === "Refused") {
        if (now !== "") yield* run("v-delete-mail-domain-catchall", username, domain);
        return undefined;
      }
      const command = now === "" ? "v-add-mail-domain-catchall" : "v-change-mail-domain-catchall";
      return yield* Effect.asVoid(run(command, username, domain, unmatched.mailbox));
    }),
  };
};
