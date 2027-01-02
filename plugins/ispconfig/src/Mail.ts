/**
 * The mail of a client of ISPConfig. A mailbox has the addresses that get a copy of all that comes, and an address without one
 * can lead on to others. What is for nobody goes to the address of a record of its own.
 */
import { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Number, Option, Predicate, Record, Redacted, Schema, String } from "effect";

import { type Client, Figure, megabytes, requireRoom, type Session, type Within } from "./Connection.ts";

/** A mailbox, with the space that it may take and that it takes, both in bytes. 0 is no limit. */
const Mailbox = Schema.Struct({
  mailuser_id: Figure,
  email: Schema.String,
  cc: Schema.String,
  postfix: Schema.String,
  quota_raw: Figure,
  used_raw: Figure,
});

/** Where an address leads on to, with commas between the targets. */
const Forwarding = Schema.Struct({
  forwarding_id: Figure,
  source: Schema.String,
  destination: Schema.String,
  type: Schema.String,
});

const MailDomains = Schema.Array(Schema.Struct({ sys_groupid: Figure, server_id: Figure }));

const targetsIn = (list: string): ReadonlyArray<string> =>
  Array.filter(Array.map(String.split(list, /[,\n]/), String.trim), String.isNonEmpty);

const listed = (targets: ReadonlyArray<string>): string => Array.join(targets, ",");

/** The client of a service and all the mail of its domain, if the mail domain is that client's. */
const mailIn = Effect.fn("ISPConfig.mailIn")(function* (
  { ask, clientOf, groupOf }: Session,
  { domain, username }: Panel.Mailed,
) {
  const client = yield* clientOf(username);
  const { client_id } = client;
  const group = yield* groupOf(client);
  const own = Array.findFirst(
    yield* ask("mail_domain_get_by_domain", { domain }, MailDomains),
    ({ sys_groupid }) => sys_groupid === group,
  );
  if (Option.isNone(own)) return yield* Failure.refused("The client has no mail for the domain of the service.");
  const all = yield* ask("mailquota_get_by_user", { client_id }, Schema.Array(Mailbox));
  const forwardings = yield* ask(
    "mail_forward_get",
    { primary_id: { source: `%@${domain}` } },
    Schema.Array(Forwarding),
  );
  const ofType = (wanted: string) => Array.filter(forwardings, ({ type }) => type === wanted);
  return {
    client,
    serverId: own.value.server_id,
    all,
    mailboxes: Array.filter(all, ({ email }) => String.endsWith(`@${domain}`)(email)),
    forwards: ofType("forward"),
    rest: Array.head(ofType("catchall")),
  };
});
type Mail = Effect.Success<ReturnType<typeof mailIn>>;

const targetsOf = ({ forwards, mailboxes }: Mail): Panel.Targets =>
  Record.fromEntries([
    ...Array.map(forwards, ({ destination, source }) => [Panel.mailboxIn(source), targetsIn(destination)] as const),
    ...Array.map(mailboxes, ({ cc, email }) => [Panel.mailboxIn(email), targetsIn(cc)] as const),
  ]);

/** Fails where the mailboxes of a client would have more space together than its template allows. */
const requireSpace = ({ limit_mailquota: most }: Client, others: ReadonlyArray<number>, wanted: number | null) => {
  const left = Math.max(Math.floor(most - megabytes(Number.sumAll(others))), 0);
  return most === -1 || (wanted !== null && wanted <= left)
    ? Effect.void
    : Failure.refused(`The client template leaves ${left} MB for this mailbox.`);
};

const quotaOf = (wanted: number | null) => (wanted === null ? 0 : wanted * 1024 ** 2);

export const mailOf = (within: Within): Panel.PanelMail => {
  const addForward = Effect.fn("ISPConfig.addForward")(function* (
    { order }: Session,
    { client, forwards, serverId }: Mail,
    source: string,
    targets: ReadonlyArray<string>,
  ) {
    yield* requireRoom(client.limit_mailforward, forwards.length);
    yield* order("mail_forward_add", {
      client_id: client.client_id,
      params: { server_id: serverId, source, destination: listed(targets), type: "forward", active: "y" },
    });
  });

  return {
    mailboxes: (account) =>
      within((session) =>
        Effect.map(mailIn(session, account), ({ mailboxes }) =>
          Array.map(mailboxes, ({ email, postfix, quota_raw, used_raw }) => ({
            address: email,
            usedMegabytes: megabytes(used_raw),
            quotaMegabytes: quota_raw > 0 ? megabytes(quota_raw) : null,
            suspended: postfix === "n",
          })),
        ),
      ),
    forwards: (account) =>
      within((session) => Effect.map(mailIn(session, account), (mail) => Panel.forwardsIn(targetsOf(mail)))),
    unmatched: (account) =>
      within((session) =>
        Effect.map(mailIn(session, account), ({ mailboxes, rest }): Panel.Unmatched | null => {
          if (Option.isNone(rest)) return { _tag: "Refused" };
          const { destination } = rest.value;
          return Array.some(mailboxes, ({ email }) => email === destination)
            ? { _tag: "Kept", mailbox: destination }
            : null;
        }),
      ),
    addMailbox: (account, { name, password, quotaMegabytes }) =>
      within(
        Effect.fnUntraced(function* (session) {
          const mail = yield* mailIn(session, account);
          const { all, client, forwards, serverId } = mail;
          const email = `${name}@${account.domain}`;
          yield* requireRoom(client.limit_mailbox, all.length);
          yield* requireSpace(
            client,
            Array.map(all, ({ quota_raw }) => quota_raw),
            quotaMegabytes,
          );
          const forward = Array.findFirst(forwards, ({ source }) => source === email);
          yield* session.order("mail_user_add", {
            client_id: client.client_id,
            params: {
              server_id: serverId,
              email,
              login: email,
              password: Redacted.value(password),
              name,
              quota: quotaOf(quotaMegabytes),
              // An address that only led on becomes a mailbox, and still leads on.
              cc: Option.match(forward, {
                onNone: () => "",
                onSome: ({ destination }) => listed(targetsIn(destination)),
              }),
              postfix: "y",
            },
          });
          if (Option.isSome(forward))
            yield* session.order("mail_forward_delete", { primary_id: forward.value.forwarding_id });
        }),
      ),
    editMailbox: (account, address, { password, quotaMegabytes }) =>
      within(
        Effect.fnUntraced(function* (session) {
          const { all, client, mailboxes } = yield* mailIn(session, account);
          const mailbox = Array.findFirst(mailboxes, ({ email }) => email === address);
          if (Option.isNone(mailbox)) return yield* Failure.refused("The mailbox does not exist any more.");
          const { mailuser_id } = mailbox.value;
          yield* requireSpace(
            client,
            Array.map(
              Array.filter(all, (one) => one.mailuser_id !== mailuser_id),
              ({ quota_raw }) => quota_raw,
            ),
            quotaMegabytes,
          );
          return yield* session.order("mail_user_update", {
            client_id: 0,
            primary_id: mailuser_id,
            params: {
              quota: quotaOf(quotaMegabytes),
              ...(password !== null && { password: Redacted.value(password) }),
            },
          });
        }),
      ),
    removeMailbox: (account, address) =>
      within(
        Effect.fnUntraced(function* (session) {
          const mail = yield* mailIn(session, account);
          const mailbox = Array.findFirst(mail.mailboxes, ({ email }) => email === address);
          if (Option.isNone(mailbox)) return;
          const { cc, mailuser_id } = mailbox.value;
          yield* session.order("mail_user_delete", { primary_id: mailuser_id });
          const targets = targetsIn(cc);
          // What was forwarded besides still is.
          if (Array.isReadonlyArrayNonEmpty(targets)) yield* addForward(session, mail, address, targets);
        }),
      ),
    changeForwards: (account, change) =>
      within(
        Effect.fnUntraced(function* (session) {
          const mail = yield* mailIn(session, account);
          yield* Effect.forEach(
            Panel.retargeted(targetsOf(mail), change),
            ({ after, mailbox }) => {
              const address = `${mailbox}@${account.domain}`;
              const box = Array.findFirst(mail.mailboxes, ({ email }) => email === address);
              if (Option.isSome(box))
                return session.order("mail_user_update", {
                  client_id: 0,
                  primary_id: box.value.mailuser_id,
                  params: { cc: listed(after) },
                });
              const forward = Array.findFirst(mail.forwards, ({ source }) => source === address);
              if (Option.isNone(forward))
                return Array.isReadonlyArrayNonEmpty(after) ? addForward(session, mail, address, after) : Effect.void;
              const primary_id = forward.value.forwarding_id;
              return Array.isReadonlyArrayEmpty(after)
                ? session.order("mail_forward_delete", { primary_id })
                : session.order("mail_forward_update", {
                    client_id: 0,
                    primary_id,
                    params: { destination: listed(after) },
                  });
            },
            { discard: true },
          );
        }),
      ),
    fates: ["Refused", "Kept"],
    setUnmatched: (account, unmatched) =>
      within(
        Effect.fnUntraced(function* (session) {
          if (unmatched._tag === "Discarded") return yield* Failure.unsupported("ISPConfig discards no mail.");
          const { client, rest, serverId } = yield* mailIn(session, account);
          const primary_id = Option.getOrNull(Option.map(rest, ({ forwarding_id }) => forwarding_id));
          if (unmatched._tag === "Refused")
            return primary_id === null ? undefined : yield* session.order("mail_catchall_delete", { primary_id });
          const destination = unmatched.mailbox;
          if (Predicate.isNotNull(primary_id))
            return yield* session.order("mail_catchall_update", { client_id: 0, primary_id, params: { destination } });
          if (client.limit_mailcatchall === 0)
            return yield* Failure.refused("The client template does not allow to keep all other mail.");
          return yield* session.order("mail_catchall_add", {
            client_id: client.client_id,
            params: {
              server_id: serverId,
              source: `@${account.domain}`,
              destination,
              type: "catchall",
              active: "y",
            },
          });
        }),
      ),
  };
};
