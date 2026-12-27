/**
 * The mail of a virtual server of Virtualmin. A mailbox is a user of the
 * server with an address, and what only forwards is an alias. An alias of
 * everything gets the rest. A user can forward as well, and keeps a copy of
 * what comes, unless somebody has switched that off in Virtualmin.
 */
import { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Record, Redacted, Schema, String } from "effect";

/** Virtualmin writes what it lists as a name with values, of which each can have several. */
export interface Entry {
  readonly name: string;
  readonly values: Readonly<Record<string, ReadonlyArray<string>>>;
}
type Parameters = Readonly<Record<string, string | ReadonlyArray<string>>>;

/** The programs of Virtualmin, as the driver runs them. */
export interface Programs {
  readonly listed: (
    program: string,
    parameters: Parameters,
  ) => Effect.Effect<ReadonlyArray<Entry>, Failure.ModuleError>;
  readonly run: (program: string, parameters: Parameters) => Effect.Effect<unknown, Failure.ModuleError>;
}

/** The name of the alias that gets everything for which there is nobody. */
const everything = "*";

export const valueOf = ({ values }: Entry, name: string): string | undefined => values[name]?.[0];

const readNumber = Schema.decodeOption(Schema.FiniteFromString);
const megabytesIn = (bytes: string | undefined): number | null =>
  bytes === undefined ? null : Option.getOrNull(Option.map(readNumber(bytes), (count) => count / 2 ** 20));

/** Virtualmin counts in blocks of a kilobyte. */
const blocksOf = (megabytes: number): string => `${megabytes * 1024}`;

const mailboxOf = (user: Entry, address: string): Panel.Mailbox => {
  const quota = megabytesIn(valueOf(user, "home_byte_quota"));
  return {
    address,
    usedMegabytes: megabytesIn(valueOf(user, "home_byte_quota_used")),
    // Nothing is no limit.
    quotaMegabytes: quota === 0 ? null : quota,
    suspended: valueOf(user, "disabled") === "Yes",
  };
};

/** The aliases of a domain by what stands before the @, which is nothing for that of everything. */
const aliasesIn = (all: ReadonlyArray<Entry>): Panel.Targets =>
  Record.fromEntries(Array.map(all, ({ name, values }) => [Panel.mailboxIn(name), values["to"] ?? []] as const));

const restIn = (targets: ReadonlyArray<string>): Panel.Unmatched | null => {
  const [target, ...others] = targets;
  if (target === undefined) return { _tag: "Refused" };
  // It can also bounce with a text, or go to a program.
  return String.includes("@")(target) && !/[\s|/"]/.test(target) && Array.isReadonlyArrayEmpty(others)
    ? { _tag: "Kept", mailbox: target }
    : null;
};

export const mailOf = (
  { listed, run }: Programs,
  /** Fails for a server that is not the account's. */
  existing: (account: Panel.Held) => Effect.Effect<unknown, Failure.ModuleError>,
): Panel.PanelMail => {
  /** The users of a server that have an address, with that. */
  const usersOf = (domain: string) =>
    Effect.map(
      listed("list-users", { domain }),
      Array.flatMap((user) => {
        const address = valueOf(user, "email_address");
        return address === undefined ? [] : [{ address, user }];
      }),
    );
  /** What Virtualmin calls the user of an address, which staff can have changed. */
  const userAt = (domain: string, address: string) =>
    Effect.flatMap(usersOf(domain), (users) =>
      Option.match(
        Array.findFirst(users, (one) => one.address === address),
        {
          onNone: () => Failure.refused("Virtualmin has no such mailbox."),
          onSome: ({ user }) => Effect.succeed(user.name),
        },
      ),
    );
  const aliasesOf = (domain: string) => Effect.map(listed("list-aliases", { domain }), aliasesIn);

  /** Has an alias lead elsewhere. Virtualmin changes none, so it is made anew. */
  const redirect = Effect.fn("Virtualmin.redirect")(function* (
    domain: string,
    from: string,
    before: ReadonlyArray<string>,
    after: ReadonlyArray<string>,
  ) {
    const make = (to: ReadonlyArray<string>) => run("create-alias", { domain, from, to });
    if (Array.isReadonlyArrayNonEmpty(before)) yield* run("delete-alias", { domain, from });
    if (Array.isReadonlyArrayEmpty(after)) return;
    // Whatever is wrong with the new targets, the old ones stay.
    yield* make(after).pipe(
      Effect.tapError(() => (Array.isReadonlyArrayEmpty(before) ? Effect.void : Effect.ignore(make(before)))),
    );
  });

  return {
    mailboxes: Effect.fn("Virtualmin.mailboxes")(function* (account) {
      yield* existing(account);
      return Array.map(yield* usersOf(account.domain), ({ address, user }) => mailboxOf(user, address));
    }),
    forwards: Effect.fn("Virtualmin.forwards")(function* (account) {
      yield* existing(account);
      const [users, aliases] = yield* Effect.all([usersOf(account.domain), aliasesOf(account.domain)], {
        concurrency: "unbounded",
      });
      return [
        ...Array.flatMap(users, ({ address, user }) =>
          Panel.forwardsIn({ [Panel.mailboxIn(address)]: user.values["forward_mail_to"] ?? [] }),
        ),
        ...Panel.forwardsIn(aliases),
      ];
    }),
    unmatched: Effect.fn("Virtualmin.unmatched")(function* (account) {
      yield* existing(account);
      return restIn((yield* aliasesOf(account.domain))[""] ?? []);
    }),
    addMailbox: Effect.fn("Virtualmin.addMailbox")(function* (account, { name, password, quotaMegabytes }) {
      yield* existing(account);
      yield* run("create-user", {
        domain: account.domain,
        user: name,
        pass: Redacted.value(password),
        ...(quotaMegabytes === null ? {} : { quota: blocksOf(quotaMegabytes) }),
      });
    }),
    editMailbox: Effect.fn("Virtualmin.editMailbox")(function* (account, address, { password, quotaMegabytes }) {
      yield* existing(account);
      yield* run("modify-user", {
        domain: account.domain,
        user: yield* userAt(account.domain, address),
        ...(password === null ? {} : { pass: Redacted.value(password) }),
        quota: quotaMegabytes === null ? "UNLIMITED" : blocksOf(quotaMegabytes),
      });
    }),
    removeMailbox: Effect.fn("Virtualmin.removeMailbox")(function* (account, address) {
      yield* existing(account);
      yield* run("delete-user", { domain: account.domain, user: yield* userAt(account.domain, address) });
    }),
    changeForwards: Effect.fn("Virtualmin.changeForwards")(function* (account, change) {
      const { domain } = account;
      yield* existing(account);
      const [users, aliases] = yield* Effect.all([usersOf(domain), aliasesOf(domain)], { concurrency: "unbounded" });
      const userOf = (mailbox: string) => Array.findFirst(users, ({ address }) => address === `${mailbox}@${domain}`);
      const ofUsers: Panel.Targets = Record.fromEntries(
        Array.map(
          users,
          ({ address, user }) => [Panel.mailboxIn(address), user.values["forward_mail_to"] ?? []] as const,
        ),
      );
      yield* Effect.forEach(
        Panel.retargeted({ ...aliases, ...ofUsers }, change),
        ({ added, after, before, mailbox, removed }) => {
          const one = userOf(mailbox);
          return Option.isNone(one)
            ? redirect(domain, mailbox, before, after)
            : run("modify-user", {
                domain,
                user: one.value.user.name,
                ...(Array.isReadonlyArrayEmpty(added) ? {} : { "add-forward": added }),
                ...(Array.isReadonlyArrayEmpty(removed) ? {} : { "del-forward": removed }),
              });
        },
        { discard: true },
      );
    }),
    // What discards mail there, Virtualmin documents nowhere.
    fates: ["Refused", "Kept"],
    setUnmatched: Effect.fn("Virtualmin.setUnmatched")(function* (account, unmatched) {
      if (unmatched._tag === "Discarded") return yield* Failure.unsupported("Virtualmin is not told to discard mail.");
      const { domain } = account;
      yield* existing(account);
      const before = (yield* aliasesOf(domain))[""] ?? [];
      return yield* redirect(domain, everything, before, unmatched._tag === "Refused" ? [] : [unmatched.mailbox]);
    }),
  };
};
