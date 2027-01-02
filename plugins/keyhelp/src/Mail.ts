/**
 * The mail of a client of KeyHelp. Everything that has an address is an account there, also what only forwards, which keeps
 * nothing of what it forwards and has a password that nobody knows.
 */
import { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Record, Redacted, Schema, String } from "effect";

import { at, type Connection, megabytesOf } from "./Connection.ts";

const Account = Schema.Struct({
  email: Schema.String,
  size: Schema.Finite,
  max_size: Schema.Finite,
  catch_all: Schema.Boolean,
  store_forwarded_emails: Schema.Boolean,
  forwardings: Schema.Array(Schema.String),
});
type Account = typeof Account.Type;

const onlyForwards = ({ forwardings, store_forwarded_emails }: Account): boolean =>
  Array.isReadonlyArrayNonEmpty(forwardings) && !store_forwarded_emails;

const quotaOf = (megabytes: number | null) => (megabytes === null ? -1 : megabytes * 1024 ** 2);

const pathOf = (address: string) => at`/emails/name/${address}`;

const targetsOf = (accounts: ReadonlyArray<Account>) =>
  Record.fromEntries(Array.map(accounts, ({ email, forwardings }) => [Panel.mailboxIn(email), forwardings] as const));

export const mailOf = ({ add, change, clientOf, held, remove, withRoom }: Connection): Panel.PanelMail => {
  const accountsOf = ({ domain, username }: Panel.Mailed) =>
    Effect.map(
      held(username, "emails", Account),
      Array.filter(({ email }) => String.endsWith(`@${domain}`)(email)),
    );
  const accountAt = (account: Panel.Mailed, address: string) =>
    Effect.map(
      accountsOf(account),
      Array.findFirst(({ email }) => email === address),
    );

  /** Makes an address that only forwards. KeyHelp gives it a password, which nobody gets to know. */
  const addForwarder = Effect.fn("KeyHelp.addForwarder")(function* (
    { username }: Panel.Mailed,
    address: string,
    forwardings: ReadonlyArray<string>,
  ) {
    const { id } = yield* withRoom(username, "email_accounts");
    yield* add("/emails", { id_user: id, email: address, forwardings, store_forwarded_emails: false });
  });

  return {
    mailboxes: (account) =>
      Effect.map(accountsOf(account), (all) =>
        Array.map(
          Array.filter(all, (one) => !onlyForwards(one)),
          ({ email, max_size, size }) => ({
            address: email,
            usedMegabytes: size / 1024 ** 2,
            quotaMegabytes: megabytesOf(max_size),
            suspended: false,
          }),
        ),
      ),
    forwards: (account) => Effect.map(accountsOf(account), (all) => Panel.forwardsIn(targetsOf(all))),
    unmatched: (account) =>
      Effect.map(accountsOf(account), (all) =>
        Option.match(
          Array.findFirst(all, ({ catch_all }) => catch_all),
          {
            onNone: (): Panel.Unmatched => ({ _tag: "Refused" }),
            onSome: ({ email }): Panel.Unmatched => ({ _tag: "Kept", mailbox: email }),
          },
        ),
      ),
    addMailbox: Effect.fn("KeyHelp.addMailbox")(function* (account, { name, password, quotaMegabytes }) {
      const address = `${name}@${account.domain}`;
      const values = {
        password: Redacted.value(password),
        max_size: quotaOf(quotaMegabytes),
        store_forwarded_emails: true,
      };
      const there = Option.filter(yield* accountAt(account, address), onlyForwards);
      // An address that only forwards becomes a mailbox, and goes on to forward.
      if (Option.isSome(there)) return yield* change(pathOf(address), values);
      const { id } = yield* withRoom(account.username, "email_accounts");
      return yield* add("/emails", { id_user: id, email: address, ...values });
    }),
    editMailbox: (_account, address, { password, quotaMegabytes }) =>
      change(pathOf(address), {
        max_size: quotaOf(quotaMegabytes),
        ...(password !== null && { password: Redacted.value(password) }),
      }),
    removeMailbox: Effect.fn("KeyHelp.removeMailbox")(function* (account, address) {
      const targets = Option.match(yield* accountAt(account, address), {
        onNone: () => [],
        onSome: ({ forwardings }) => forwardings,
      });
      yield* remove(pathOf(address));
      // What was forwarded besides still is.
      if (Array.isReadonlyArrayNonEmpty(targets)) yield* addForwarder(account, address, targets);
    }),
    changeForwards: Effect.fn("KeyHelp.changeForwards")(function* (account, edit) {
      const all = yield* accountsOf(account);
      yield* Effect.forEach(
        Panel.retargeted(targetsOf(all), edit),
        Effect.fnUntraced(function* ({ added, after, mailbox }) {
          const address = `${mailbox}@${account.domain}`;
          const there = Array.findFirst(all, ({ email }) => email === address);
          if (Array.isReadonlyArrayNonEmpty(added))
            yield* withRoom(account.username, "email_forwardings", added.length);
          if (Option.isNone(there))
            return Array.isReadonlyArrayNonEmpty(added) ? yield* addForwarder(account, address, added) : undefined;
          // An address that went nowhere any more would keep whatever comes, where nobody looks.
          return yield* Array.isReadonlyArrayEmpty(after) && onlyForwards(there.value)
            ? remove(pathOf(address))
            : change(pathOf(address), { forwardings: after });
        }),
        { discard: true },
      );
    }),
    // KeyHelp takes only one of the addresses for the rest.
    fates: ["Refused", "Kept"],
    setUnmatched: Effect.fn("KeyHelp.setUnmatched")(function* (account, unmatched) {
      if (unmatched._tag === "Discarded") return yield* Failure.unsupported("KeyHelp discards no mail.");
      const wanted = unmatched._tag === "Kept" ? unmatched.mailbox : null;
      const { permissions } = yield* clientOf(account.username);
      if (wanted !== null && !permissions.email_catchall)
        return yield* Failure.refused("The hosting plan does not allow to keep all other mail.");
      const former = Array.filter(yield* accountsOf(account), ({ catch_all, email }) => catch_all && email !== wanted);
      yield* Effect.forEach(former, ({ email }) => change(pathOf(email), { catch_all: false }), { discard: true });
      return wanted === null ? undefined : yield* change(pathOf(wanted), { catch_all: true });
    }),
  };
};
