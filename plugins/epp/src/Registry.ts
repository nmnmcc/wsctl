/**
 * A registry that speaks EPP, at which the operator is a registrar. The protocol is an open standard (RFC 5730 to 5734), which
 * leaves much to each registry: which objects it has, what it asks for, and what it allows. What it says in its greeting is
 * followed, and what it cannot say there is for the settings.
 */
import { Failure, type Http, Registrar, Setting, Wires } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Equal, Option, pipe, Redacted, Schema, String, Struct } from "effect";
import type { Digest, SecureRandom } from "effect/crypto";

import { authInfo, Forms, forgotten, introduced, newCode, recorded, unknown } from "./contacts.ts";
import {
  addressOf,
  checkedIn,
  find,
  type Found,
  hostAt,
  isBeingDeleted,
  looked,
  missingAmong,
  ours,
  shortened,
} from "./domains.ts";
import { type Element, element, having, type Prefix, rooted, unlessEmpty } from "./Elements.ts";
import { accepting, pricesIn, question } from "./fees.ts";
import { extending, type Told, toldOf } from "./parameters.ts";
import { type Account, conversing, done, isDone, type Session, transferring } from "./Session.ts";

type HostName = Registrar.HostName;

/** Switched on, these ask for what is behind them. Without that nobody can speak to the registry. */
const ofClient = { setting: "hasCertificate", is: true, isDemanded: true } as const;
const ofAuthority = { setting: "hasAuthority", is: true, isDemanded: true } as const;

const Settings = Setting.Struct({
  host: Setting.Host,
  port: Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })),
  user: Setting.Line,
  password: Setting.Secret,
  registrarId: Setting.OptionalLine,
  nameservers: Setting.Choice(["objects", "attributes"]),
  addresses: Setting.Choice(Forms),
  admin: Setting.Flag,
  tech: Setting.Flag,
  billing: Setting.Flag,
  hasCertificate: Setting.Flag,
  certificate: Setting.when(ofClient, Schema.optionalKey(Setting.SecretText)),
  hasAuthority: Setting.Flag,
  authority: Setting.when(ofAuthority, Schema.optionalKey(Setting.SecretText)),
  test: Setting.Flag,
});

const blocksOf = (kind: RegExp, pem: string): ReadonlyArray<string> =>
  Array.filter(
    Array.map(
      Array.fromIterable(String.matchAll(/-----BEGIN ([A-Z ]+)-----[^-]+-----END \1-----/g)(pem)),
      ([block]) => block,
    ),
    (block) => kind.test(block),
  );

/** The certificate with those that lead from it to its authority, and the private key, which stand together in one text. */
const identityIn = (pem: Redacted.Redacted): Option.Option<Http.Identity> => {
  const certificates = blocksOf(/^-----BEGIN CERTIFICATE-/, Redacted.value(pem));
  const keys = blocksOf(/^-----BEGIN [A-Z ]*PRIVATE KEY-/, Redacted.value(pem));
  return Option.map(Array.head(keys), (key) => ({
    certificate: Array.join(certificates, "\n"),
    key: Redacted.make(key),
  }));
};

const accountOf = Effect.fnUntraced(function* (settings: typeof Settings.Type) {
  const { authority, certificate, host, password, port, registrarId, user } = settings;
  const identity = Option.flatMap(Option.fromUndefinedOr(certificate), identityIn);
  if (settings.hasCertificate && Option.isNone(identity)) {
    return yield* Failure.refused("The settings lack a certificate with its private key, both in PEM.");
  }
  if (settings.hasAuthority && authority === undefined) {
    return yield* Failure.refused("The settings lack the certificate of the authority of the registry.");
  }
  return {
    hostname: host,
    port,
    identity: settings.hasCertificate ? Option.getOrNull(identity) : null,
    authority: settings.hasAuthority && authority !== undefined ? Redacted.value(authority) : null,
    user,
    password,
    registrarId: registrarId || user,
  } satisfies Account;
});

/** So many names are asked for at once, as registries take only some. */
const mostNames = 10;

const named = (name: HostName): Element => element("domain:name", name);

/** What is changed of a domain. */
interface Change {
  readonly add?: ReadonlyArray<Element>;
  readonly remove?: ReadonlyArray<Element>;
  readonly change?: ReadonlyArray<Element>;
}

/** Changes a domain. What only an extension changes stands beside it, and if there is nothing to change, nothing is asked. */
const changed = Effect.fnUntraced(function* (
  { ask }: Session,
  name: HostName,
  { add = [], change = [], remove = [] }: Change,
  ...extensions: ReadonlyArray<Element>
) {
  const parts = [
    ...unlessEmpty("domain:add", add),
    ...unlessEmpty("domain:rem", remove),
    ...unlessEmpty("domain:chg", change),
  ];
  if (Array.isReadonlyArrayEmpty([...parts, ...extensions])) return;
  yield* Effect.flatMap(ask(element("update", rooted("domain", "update", named(name), ...parts)), ...extensions), done);
});

const statusNamed = (status: string): Element => having({ s: status }, element("domain:status"));

const contactOf = (type: string, id: string): Element => having({ type }, element("domain:contact", id));

const keyOf = ({ algorithm, digest, digestType, keyTag }: Registrar.SigningKey): Element =>
  element(
    "secDNS:dsData",
    element("secDNS:keyTag", `${keyTag}`),
    element("secDNS:alg", `${algorithm}`),
    element("secDNS:digestType", `${digestType}`),
    element("secDNS:digest", digest),
  );

/** What the report on a restored domain says of it. Nothing of it has changed, as it came back as it was. */
const dataOf = ({ expiresOn, name, nameservers, registrant }: Found): string =>
  Array.join(
    [
      `Domain: ${name}`,
      ...(registrant === undefined ? [] : [`Registrant: ${registrant}`]),
      ...(expiresOn === undefined ? [] : [`Expires: ${expiresOn}`]),
      ...Array.map(nameservers, (server) => `Name server: ${server.name}`),
    ],
    "; ",
  );

/** Refuses what the registry has no objects or no extension for. */
const needs = ({ knows }: Session, prefix: Prefix, without: string) =>
  knows(prefix) ? Effect.void : Failure.refused(without);

const needsContacts = (registry: Session) => needs(registry, "contact", "The registry has no contacts.");

const needsSigning = (registry: Session) =>
  needs(registry, "secDNS", "The registry takes no keys of domains over EPP.");

const needsHosts = (registry: Session) =>
  needs(registry, "host", "The registry has no name servers of their own. Choose so in the settings.");

const addressesOf = (some: ReadonlyArray<string>) => Array.map(some, (address) => addressOf("host:addr", address));

/** Gives a name server that is an object of its own these addresses, or registers it with them. */
const hostPut = Effect.fnUntraced(function* (registry: Session, name: HostName, wanted: ReadonlyArray<string>) {
  yield* needsHosts(registry);
  const present = yield* hostAt(registry, name);
  const server = element("host:name", name);
  if (Option.isNone(present)) {
    const made = rooted("host", "create", server, ...addressesOf(wanted));
    yield* Effect.flatMap(registry.ask(element("create", made)), done);
    return;
  }
  const known: ReadonlyArray<string> = present.value.addresses;
  if (Registrar.haveSame(wanted, known)) return;
  const change = rooted(
    "host",
    "update",
    server,
    ...unlessEmpty("host:add", addressesOf(Array.difference(wanted, known))),
    ...unlessEmpty("host:rem", addressesOf(Array.difference(known, wanted))),
  );
  yield* Effect.flatMap(registry.ask(element("update", change)), done);
});

/** A name server as a part of a domain, with the addresses that the registry keeps with that. */
const attributeOf = (name: HostName, addresses: ReadonlyArray<string> = []): Element =>
  element(
    "domain:hostAttr",
    element("domain:hostName", name),
    ...Array.map(addresses, (address) => addressOf("domain:hostAddr", address)),
  );

/** Gives a name server of a domain these addresses. It is there only as long as the domain leads to it. */
const attributePut = Effect.fnUntraced(function* (
  registry: Session,
  { name, nameservers }: Found,
  host: HostName,
  wanted: ReadonlyArray<string>,
) {
  const present = yield* Option.match(
    Array.findFirst(nameservers, (one) => one.name === host),
    {
      onNone: () =>
        Failure.refused("The registry keeps the addresses of a name server only for a domain that leads to it."),
      onSome: Effect.succeed,
    },
  );
  if (Registrar.haveSame<string>(wanted, present.addresses)) return;
  yield* changed(registry, name, {
    add: [element("domain:ns", attributeOf(host, wanted))],
    remove: [element("domain:ns", attributeOf(host, present.addresses))],
  });
});

const open = Effect.fnUntraced(function* (settings: typeof Settings.Type) {
  const wires = yield* Wires.Wires;
  const services = yield* Effect.context<Digest.Digest | SecureRandom.SecureRandom>();
  const account = yield* accountOf(settings);
  const hasObjects = settings.nameservers === "objects";
  const roles = Array.filter(["admin", "tech", "billing"] as const, (role) => settings[role]);

  /** Has one session do something. */
  const session = <A>(
    work: (session: Session) => Effect.Effect<A, Failure.ModuleError, Digest.Digest | SecureRandom.SecureRandom>,
    told: ReadonlyArray<Told> = [],
  ): Effect.Effect<A, Failure.ModuleError> =>
    Effect.provide(
      conversing(wires, account, Array.dedupe(Array.map(told, ({ extension }) => extension)), work),
      services,
    );

  /** Has the registry know all these people, and answers with their IDs by what they are to the domain. */
  const idsOf = Effect.fnUntraced(function* (
    registry: Session,
    contacts: Registrar.Contacts,
    told: ReadonlyArray<Told>,
  ) {
    const extensions = yield* extending(registry, told, { command: "create", isOfContact: true });
    const introduce = (person: Registrar.Contacts[Registrar.Role], more: ReadonlyArray<Element>) =>
      introduced(registry, account.registrarId, { person, form: settings.addresses, extensions: more });
    const registrant = yield* introduce(contacts.registrant, extensions);
    // Whoever is the same person in another role is the same contact.
    const others = yield* Effect.forEach(roles, (role) =>
      Equal.equals(contacts[role], contacts.registrant)
        ? Effect.succeed({ type: role, id: registrant })
        : Effect.map(introduce(contacts[role], []), (id) => ({ type: role, id })),
    );
    return { registrant, others };
  });

  /** Has the registry know name servers that are to be used. Their addresses are known only where they are below a domain. */
  const provided = Effect.fnUntraced(function* (registry: Session, names: ReadonlyArray<HostName>) {
    if (!hasObjects || Array.isReadonlyArrayEmpty(names)) return;
    yield* needsHosts(registry);
    yield* Effect.forEach(
      yield* missingAmong(registry, names),
      Effect.fnUntraced(function* (name) {
        const made = yield* registry.ask(element("create", rooted("host", "create", element("host:name", name))));
        // Somebody else may need it at the same time.
        if (made.code !== 2302) yield* done(made);
      }),
      { discard: true },
    );
  });

  const serverOf = (name: HostName, addresses?: ReadonlyArray<string>): Element =>
    hasObjects ? element("domain:hostObj", name) : attributeOf(name, addresses);

  /** The name servers below a domain, with their addresses. */
  const hostsBelow = Effect.fnUntraced(function* (registry: Session, domain: Found) {
    if (!hasObjects) {
      return Array.filter(domain.nameservers, ({ addresses }) => Array.isReadonlyArrayNonEmpty(addresses));
    }
    yield* needsHosts(registry);
    return Array.getSomes(yield* Effect.forEach(domain.subordinates, (name) => hostAt(registry, name)));
  });

  return {
    isTest: settings.test,
    check: (names) =>
      session((registry) =>
        Effect.map(
          Effect.forEach(
            Array.chunksOf(names, mostNames),
            Effect.fnUntraced(function* (some) {
              const answer = yield* Effect.flatMap(
                registry.ask(
                  element("check", rooted("domain", "check", ...Array.map(some, named))),
                  ...(registry.knows("fee") ? [question] : []),
                ),
                done,
              );
              const checked = yield* checkedIn(answer, "domain");
              const prices = yield* pricesIn(answer.extension);
              return Array.map(checked, ({ isAvailable, name }): Registrar.Availability => ({
                name,
                isAvailable,
                premium: pipe(
                  Array.findFirst(prices, (price) => price.name === name && price.isPremium),
                  Option.match({
                    onNone: () => null,
                    onSome: ({ costOf }) => ({ register: costOf("create"), renew: costOf("renew") }),
                  }),
                ),
              }));
            }),
          ),
          Array.flatten,
        ),
      ),
    register: Effect.fn("Epp.register")(function* ({ contacts, name, nameservers, parameters, premium, years }) {
      const told = yield* toldOf(parameters);
      return yield* session(
        (registry) =>
          Registrar.orderOnce(
            find(registry, name),
            Effect.gen(function* () {
              const accepted = yield* accepting(registry, name, "create", premium);
              const own = yield* extending(registry, told, { command: "create", isOfContact: false });
              yield* provided(registry, nameservers);
              const people = registry.knows("contact") ? yield* idsOf(registry, contacts, told) : null;
              const answer = yield* Effect.flatMap(
                registry.ask(
                  element(
                    "create",
                    rooted(
                      "domain",
                      "create",
                      named(name),
                      having({ unit: "y" }, element("domain:period", `${years}`)),
                      ...unlessEmpty(
                        "domain:ns",
                        Array.map(nameservers, (server) => serverOf(server)),
                      ),
                      ...(people === null
                        ? []
                        : [
                            element("domain:registrant", people.registrant),
                            ...Array.map(people.others, ({ id, type }) => contactOf(type, id)),
                          ]),
                      authInfo("domain", yield* newCode),
                    ),
                  ),
                  ...accepted,
                  ...own,
                ),
                done,
              );
              return answer.code === 1001 ? ("pending_registration" as const) : ("active" as const);
            }).pipe(Effect.provide(services)),
            // Whether the registry is still busy with one that was ordered before is known by the domain.
          ).pipe(Effect.map(Option.getOrElse(() => "active" as const))),
        told,
      );
    }),
    transfer: Effect.fn("Epp.transfer")(function* ({ authCode, name, parameters, years }) {
      const told = yield* toldOf(parameters);
      yield* session(
        (registry) =>
          Registrar.orderOnce(
            find(registry, name),
            Effect.gen(function* () {
              const own = yield* extending(registry, told, { command: "transfer", isOfContact: false });
              const order = rooted(
                "domain",
                "transfer",
                named(name),
                // Registries give one year, or none. Some do not take the question.
                ...(years > 1 ? [having({ unit: "y" }, element("domain:period", `${years}`))] : []),
                ...(authCode === null ? [] : [authInfo("domain", authCode)]),
              );
              yield* Effect.flatMap(registry.ask(transferring("request", order), ...own), done);
            }),
          ),
        told,
      );
    }),
    renew: Effect.fn("Epp.renew")(function* ({ expiresOn, name, premium, years }) {
      yield* session(
        Effect.fnUntraced(function* (registry) {
          const known = yield* ours(registry, name);
          const isOrdered = Array.contains(known.statuses, "pendingRenew");
          if (isOrdered || Registrar.isRenewed(expiresOn, known.expiresOn ?? null)) return;
          const present = yield* known.expiresOn === undefined
            ? Failure.refused("The registry does not say when the domain expires, and cannot renew it.")
            : Effect.succeed(known.expiresOn);
          const accepted = yield* accepting(registry, name, "renew", premium);
          const order = rooted(
            "domain",
            "renew",
            named(name),
            // The registry refuses a day that it does not have anymore, so nobody pays twice for the same years.
            element("domain:curExpDate", present),
            having({ unit: "y" }, element("domain:period", `${years}`)),
          );
          yield* Effect.flatMap(registry.ask(element("renew", order), ...accepted), done);
        }),
      );
    }),
    find: (name) => session((registry) => find(registry, name)),
    setNameservers: (name, nameservers) =>
      session(
        Effect.fnUntraced(function* (registry) {
          yield* Array.isReadonlyArrayEmpty(nameservers)
            ? Failure.refused("A registry has no name servers for domains. Name those that answer for it.")
            : Effect.void;
          const { nameservers: present } = yield* ours(registry, name);
          const added = Array.filter(nameservers, (wanted) => !Array.some(present, (one) => one.name === wanted));
          const left = Array.filter(present, (one) => !Array.contains(nameservers, one.name));
          yield* provided(registry, added);
          yield* changed(registry, name, {
            add: unlessEmpty(
              "domain:ns",
              Array.map(added, (one) => serverOf(one)),
            ),
            remove: unlessEmpty(
              "domain:ns",
              Array.map(left, (one) => serverOf(one.name, one.addresses)),
            ),
          });
        }),
      ),
    setLock: (name, isWanted) =>
      session(
        Effect.fnUntraced(function* (registry) {
          const known = yield* ours(registry, name);
          const lock = [statusNamed("clientTransferProhibited")];
          const isOwn = Array.contains(known.statuses, "clientTransferProhibited");
          if (isWanted !== isOwn) yield* changed(registry, name, isWanted ? { add: lock } : { remove: lock });
          yield* !isWanted && Array.contains(known.statuses, "serverTransferProhibited")
            ? Failure.refused("The registry has locked the domain itself, and only it can end that.")
            : Effect.void;
        }),
      ),
    authCode: (name) =>
      session(
        Effect.fnUntraced(function* (registry) {
          const { authCode } = yield* ours(registry, name);
          if (authCode !== undefined) return authCode;
          // Many registries keep no more than a digest of it. The code that the domain had is void with that.
          const code = yield* newCode;
          yield* changed(registry, name, { change: [authInfo("domain", code)] });
          return code;
        }),
      ),
    contacts: {
      get: (name) =>
        session(
          Effect.fnUntraced(function* (registry) {
            yield* needsContacts(registry);
            const { contacts, registrant } = yield* ours(registry, name);
            const ids = [...Array.fromNullishOr(registrant), ...Array.map(contacts, Struct.get("id"))];
            const people = yield* Effect.forEach(Array.dedupe(ids), (id) =>
              Effect.map(recorded(registry, id), (person) => [id, person] as const),
            );
            const personOf = (id: string | undefined) =>
              pipe(
                Array.findFirst(people, ([known]) => known === id),
                Option.match({ onNone: () => unknown, onSome: ([, person]) => person }),
              );
            // Whoever is in no role of their own is the registrant there as well.
            const inRole = (role: Registrar.Role) =>
              personOf(
                Array.findFirst(contacts, ({ type }) => type === role).pipe(
                  Option.match({ onNone: () => registrant, onSome: Struct.get("id") }),
                ),
              );
            return {
              registrant: personOf(registrant),
              admin: inRole("admin"),
              tech: inRole("tech"),
              billing: inRole("billing"),
            };
          }),
        ),
      set: Effect.fn("Epp.setContacts")(function* (name, contacts, { parameters }) {
        const told = yield* toldOf(parameters);
        yield* session(
          Effect.fnUntraced(function* (registry) {
            yield* needsContacts(registry);
            const before = yield* ours(registry, name);
            const own = yield* extending(registry, told, { command: "update", isOfContact: false });
            const { others, registrant } = yield* idsOf(registry, contacts, told);
            const isSame = Schema.toEquivalence(Schema.Struct({ type: Schema.String, id: Schema.String }));
            // Somebody in a role that the settings leave out was put there by someone else.
            const known = Array.filter(before.contacts, ({ type }) => Array.some(roles, (role) => role === type));
            const left = Array.differenceWith(isSame)(known, others);
            const added = Array.differenceWith(isSame)(others, known);
            const inOrder = Array.map(({ id, type }: { readonly id: string; readonly type: string }) =>
              contactOf(type, id),
            );
            yield* changed(
              registry,
              name,
              {
                add: inOrder(added),
                remove: inOrder(left),
                change: registrant === before.registrant ? [] : [element("domain:registrant", registrant)],
              },
              ...own,
            );
            const former = [...Array.fromNullishOr(before.registrant), ...Array.map(left, Struct.get("id"))];
            const present = [registrant, ...Array.map(others, Struct.get("id"))];
            yield* forgotten(registry, Array.dedupe(Array.difference(former, present)));
          }),
          told,
        );
      }),
    },
    hosts: {
      list: (name) =>
        session((registry) => Effect.flatMap(ours(registry, name), (domain) => hostsBelow(registry, domain))),
      put: (name, host) =>
        session(
          Effect.fnUntraced(function* (registry) {
            const domain = yield* ours(registry, name);
            const wanted = shortened(host.addresses);
            yield* hasObjects
              ? hostPut(registry, host.name, wanted)
              : attributePut(registry, domain, host.name, wanted);
          }),
        ),
      remove: (name, host) =>
        session(
          Effect.fnUntraced(function* (registry) {
            const { nameservers } = yield* ours(registry, name);
            if (!hasObjects) {
              // It goes with the last domain that leads to it.
              yield* Array.some(nameservers, (one) => one.name === host)
                ? Failure.refused("The domain leads to this name server. Lead it elsewhere first.")
                : Effect.void;
              return;
            }
            yield* needsHosts(registry);
            const answer = yield* registry.ask(element("delete", rooted("host", "delete", element("host:name", host))));
            if (answer.code !== 2303) yield* done(answer);
          }),
        ),
    },
    signing: {
      list: (name) =>
        session((registry) =>
          Effect.andThen(needsSigning(registry), Effect.map(ours(registry, name), Struct.get("keys"))),
        ),
      add: (name, key) =>
        session(
          Effect.fnUntraced(function* (registry) {
            yield* needsSigning(registry);
            const { keys } = yield* ours(registry, name);
            if (Array.contains(keys, key)) return;
            yield* changed(registry, name, {}, rooted("secDNS", "update", element("secDNS:add", keyOf(key))));
          }),
        ),
      remove: (name, key) =>
        session(
          Effect.fnUntraced(function* (registry) {
            yield* needsSigning(registry);
            const { keys } = yield* ours(registry, name);
            if (!Array.contains(keys, key)) return;
            yield* changed(registry, name, {}, rooted("secDNS", "update", element("secDNS:rem", keyOf(key))));
          }),
        ),
    },
    recall: (name) =>
      session(
        Effect.fnUntraced(function* (registry) {
          const answer = yield* registry.ask(transferring("cancel", rooted("domain", "transfer", named(name))));
          if (isDone(answer)) return;
          // It may have been stopped before. One that has come is not stopped anymore.
          const { status } = yield* find(registry, name);
          if (status === "active" || status === "pending_transfer") yield* done(answer);
        }),
      ),
    removal: (name) =>
      session(
        Effect.fnUntraced(function* (registry) {
          const known = yield* looked(registry, name);
          if (Option.isNone(known) || isBeingDeleted(known.value)) return;
          yield* Effect.flatMap(registry.ask(element("delete", rooted("domain", "delete", named(name)))), done);
        }),
      ),
    restore: (name, premium) =>
      session(
        Effect.fnUntraced(function* (registry) {
          const before = yield* ours(registry, name);
          if (!isBeingDeleted(before)) return;
          yield* needs(registry, "rgp", "The registry gives no domain back over EPP.");
          // Since when it was deleted is not known anymore, and nothing is reported that is not true.
          yield* Array.contains(before.phases, "pendingRestore")
            ? Failure.refused(
                "The registry waits for a report on the domain, which wsctl could not send when it asked for it back. Send it in the way that the registry has for that.",
              )
            : Effect.void;
          const accepted = yield* accepting(registry, name, "restore", premium);
          const asked = yield* DateTime.now;
          const request = (...extensions: ReadonlyArray<Element>) =>
            Effect.flatMap(
              registry.ask(
                element("update", rooted("domain", "update", named(name), element("domain:chg"))),
                ...extensions,
              ),
              done,
            );
          yield* request(rooted("rgp", "update", having({ op: "request" }, element("rgp:restore"))), ...accepted);
          const after = yield* ours(registry, name);
          if (!Array.contains(after.phases, "pendingRestore")) return;
          const deleted = yield* before.updatedAt === undefined
            ? Failure.refused(
                "The registry wants a report on the domain, and does not say when it was deleted. Send it in the way that the registry has for that.",
              )
            : Effect.succeed(before.updatedAt);
          yield* request(
            rooted(
              "rgp",
              "update",
              having(
                { op: "report" },
                element(
                  "rgp:restore",
                  element(
                    "rgp:report",
                    element("rgp:preData", dataOf(before)),
                    element("rgp:postData", dataOf(after)),
                    // The last thing that happened to it was that it was deleted.
                    element("rgp:delTime", DateTime.formatIso(deleted)),
                    element("rgp:resTime", DateTime.formatIso(asked)),
                    element("rgp:resReason", "The domain was asked back for whoever it is registered for."),
                    element(
                      "rgp:statement",
                      "The registrar has not restored the domain in order to assume the rights to use or sell it for itself or for any third party.",
                    ),
                    element(
                      "rgp:statement",
                      "The information in this report is true to the best of the registrar's knowledge.",
                    ),
                  ),
                ),
              ),
            ),
          );
        }),
      ),
  } satisfies Registrar.Registrar;
});

export const epp = Registrar.make({
  settings: Settings,
  abilities: [
    "authCode",
    "contacts",
    "hosts",
    "signing",
    "recall",
    "removal",
    "restore",
    "premium",
    "idn",
    "parameters",
  ],
  // The operator is the registrar. Who has to agree to another registrant is for its own rules, and the registry asks nobody.
  onNewRegistrant: { asks: [], lock: null },
  open,
});
