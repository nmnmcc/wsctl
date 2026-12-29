/** The SSH keys that customers give their websites, which the panel keeps. */
import { Array, Effect, Predicate } from "effect";

import type { Activity } from "#domain/Activity";
import { NotFound } from "#domain/Errors";
import type { NewSiteKey, SiteKey, SiteKeys } from "#domain/SiteKeys";
import { unnamed } from "#domain/SshKey";

import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { logged } from "./Modules.ts";
import type { AccountKey } from "./modules/Panel.ts";
import { auditAccount, operation, withAccount } from "./Operation.ts";
import { about, type Errand, heldOf, running, type Subject } from "./Provisioning.ts";
import * as Services from "./Services.ts";
import * as SshKeys from "./SshKeys.ts";

/** The keys of a service that runs. One that is suspended lets nobody in. */
const keysOf = Effect.fnUntraced(function* (subject: Subject, errand: Errand) {
  const { module, panel, serverId, service } = yield* running(subject, errand);
  if (panel.keys === undefined) return yield* refuse("module_unavailable");
  const held = heldOf(service);
  const concern = about(subject.customerId, subject.id, serverId);
  return {
    held,
    keeping: (action: string) => logged(module, action, held.username, concern),
    keys: panel.keys,
    service,
  };
});

const described = ({ addedAt, id, name, said }: AccountKey) =>
  Effect.map(
    "key" in said ? SshKeys.described(said.key) : Effect.succeed(said),
    (read) => ({ id, name, addedAt, ...read }) satisfies SiteKey,
  );

const listed = Effect.fnUntraced(function* ({ held, keeping, keys }: Effect.Success<ReturnType<typeof keysOf>>) {
  const all = yield* keys.all(held).pipe(keeping("sshKeys"));
  // The same line can stand in the file of the account more than once.
  return all === null ? null : Array.dedupe(yield* Effect.forEach(all, described));
});

/** The keys of a service, as its panel tells. */
export const view = Effect.fn("SiteKeys.view")(function* (subject: Subject) {
  return { keys: yield* listed(yield* keysOf(subject, "look")) } satisfies SiteKeys;
});

const note = (
  { customerId }: Subject,
  service: Services.Service,
  _tag: "SshKeyAdded" | "SshKeyRemoved",
  { fingerprint, name }: Pick<SiteKey, "fingerprint" | "name">,
) =>
  operation(
    withAccount(customerId)(
      Effect.flatMap(Services.reference(service), (reference) =>
        auditAccount({ _tag, ...reference, name, fingerprint } satisfies Activity),
      ),
    ),
  );

/** Each is another way in. */
const often: Limits.Limit = { limit: 20, window: "1 day" };

/** Lets a key into the account of a service. Each has a name of its own, as some panels tell them apart by that. */
export const add = Effect.fn("SiteKeys.add")(function* (subject: Subject, wanted: NewSiteKey) {
  const place = yield* keysOf(subject, "change");
  yield* Limits.allow(["ssh key", subject.id], often);
  const known = yield* listed(place);
  if (known === null) return yield* refuse("ssh_not_offered");
  const { fingerprint } = yield* SshKeys.described(wanted.key);
  if (Array.some(known, (key) => key.fingerprint === fingerprint)) return yield* refuse("ssh_key_known");
  if (Array.some(known, ({ name }) => name === wanted.name)) return yield* refuse("ssh_key_name_taken");
  yield* place.keys.add(place.held, { name: wanted.name, key: unnamed(wanted.key) }).pipe(place.keeping("addSshKey"));
  return yield* note(subject, place.service, "SshKeyAdded", { name: wanted.name, fingerprint });
});

/** Takes one of the keys away that the panel lists for this very account. */
export const remove = Effect.fn("SiteKeys.remove")(function* (subject: Subject, id: string) {
  const place = yield* keysOf(subject, "change");
  const known = yield* listed(place);
  const found = Array.findFirst(known ?? [], (key) => Predicate.isNotNull(key.id) && key.id === id);
  const key = yield* Effect.fromOption(found, () => new NotFound());
  yield* place.keys.remove(place.held, id).pipe(place.keeping("removeSshKey"));
  return yield* note(subject, place.service, "SshKeyRemoved", key);
});
