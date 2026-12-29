import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Duration, Effect, Option, Redacted, Ref } from "effect";
import { TestClock } from "effect/testing";

import type { ProviderInput, Return, StaffTerms } from "#domain/Identities";
import type { AdminId, RoleId } from "#domain/Ids";
import type { Permission } from "#domain/Permission";
import type { Person } from "#domain/Person";
import { Email, Slug } from "#domain/Text";
import { Actor, inPerson } from "#server/Actor";
import { Database } from "#server/database/Database";
import * as Departures from "#server/Departures";
import * as Entrance from "#server/Entrance";
import * as Identities from "#server/Identities";
import { inquiry, known, operation } from "#server/Operation";
import * as SecondSteps from "#server/SecondSteps";
import * as Totp from "#server/security/Totp";
import * as Sessions from "#server/Sessions";
import * as SignInServices from "#server/SignInServices";
import * as Staff from "#server/Staff";

import {
  clientId,
  configure,
  fromHere,
  here,
  issuer,
  microsoft,
  outcome,
  refusal,
  service,
  slug,
  type Visitor,
} from "../support/identities.ts";
import * as World from "../support/world.ts";

const ada = Email.make("ada@example.com");
const grace = Email.make("grace@example.com");
const password = Redacted.make("correct horse battery staple");
const nobody = { tickets: null, todos: null, projects: null, waiting: null };

type Colleague = Extract<Person, { readonly _tag: "Admin" }>;

/** The first administrator, who has a password. */
const boss = World.installed({ name: "Ada", email: ada, password });
const as = (id: AdminId) => Effect.provideService(Actor, inPerson(id, here));

const role = (name: string, permissions: ReadonlyArray<Permission>) =>
  operation(Staff.addRole({ name, permissions, leavesOut: [] }));

/** Sets up the service of the company. */
const forStaff = (terms: Partial<StaffTerms> = {}, values: Partial<ProviderInput> = {}) =>
  configure("oidc", {
    staff: { claim: "groups", rules: [], demanded: false, ...terms },
    ...values,
  });

/** What an operator says once more who changes something about it. */
const edited = (terms: Partial<StaffTerms>) =>
  ({
    kind: "oidc",
    name: "Example",
    slug,
    issuer: new URL(issuer),
    clientId,
    registers: true,
    secretEndsOn: null,
    staff: { claim: "groups", rules: [], demanded: false, ...terms },
  }) as const;

const enter = (at: Slug) => Identities.setOut("staff", at, "/admin/tickets");

const arrive = (
  { back, note, slug: at }: { readonly note: string | null; readonly back: Return; readonly slug: Slug },
  signedIn: Identities.Here | null = null,
) => Identities.arrive(note, "staff", at, back, signedIn).pipe(fromHere);

const accountOf = (email: Email) =>
  Database.use(({ read }) => known(read.query.admins.findFirst({ where: { email }, with: { role: true } })));

/** Signs somebody in with their password, and answers with what they are signed in. */
const signedIn = (email: Email) =>
  Effect.gen(function* () {
    const token = yield* World.entered("staff", { email, password });
    const person: Colleague = { _tag: "Admin", id: (yield* accountOf(email)).id };
    return { person, token };
  });

const sessionOf = (token: Redacted.Redacted) =>
  Effect.map(Sessions.staffOf(token, here), (found) => Option.getOrThrow(found));
const isIn = (token: Redacted.Redacted) => Effect.map(Sessions.staffOf(token, here), Option.isSome);

/** Has a colleague show a second step from now on. Answers what makes the codes. */
const withAuthenticator = Effect.fnUntraced(function* (person: Person) {
  const { secret } = yield* inquiry(SecondSteps.proposeTotp(person));
  yield* operation(SecondSteps.enableTotp(person, { secret, code: Redacted.make(yield* Totp.code(secret)) }));
  // Each code works once.
  yield* TestClock.adjust(Duration.seconds(30));
  return { code: Effect.map(Totp.code(secret), (digits) => Redacted.make(digits)) };
});

/** Has the first administrator be the one who gets in without the service. */
const withEmergency = Effect.fnUntraced(function* (person: Colleague) {
  const shown = yield* withAuthenticator(person);
  yield* operation(Staff.chooseEmergency(person.id, true)).pipe(as(person.id));
  return shown;
});

/** Invites a colleague, who chooses a password. */
const joined = Effect.fnUntraced(function* (email: Email, roleId: RoleId) {
  yield* World.invite(email, roleId);
  yield* Entrance.join({ token: yield* World.lastLink, name: email, language: "en", key: { password } }).pipe(fromHere);
  return yield* signedIn(email);
});

const at = (visitor: Partial<Visitor> = {}): Visitor => ({ sub: "7", name: "Grace Hopper", email: grace, ...visitor });

layer(World.layer, { buildPerTest: true })("The staff with the service of their company", (test) => {
  test.effect("get an account with the role of their group, and the one of the day each time that they come", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      return yield* Effect.gen(function* () {
        yield* boss;
        const support = yield* role("Desk", ["support"]);
        const billing = yield* role("Books", ["billing"]);
        const rules = [
          { group: "accounting", roleId: billing },
          { group: "everybody", roleId: support },
        ];
        yield* forStaff({ rules });
        const came = Effect.fnUntraced(function* (groups: ReadonlyArray<string>) {
          const { answer, passed } = yield* arrive(yield* visit(at({ groups }), { by: enter }));
          assert.deepStrictEqual(answer, { _tag: "Entered", next: "/admin/tickets" });
          assert(passed !== null);
          return yield* sessionOf(passed.token);
        });
        World.isWith(yield* came(["everybody"]), { email: grace, name: "Grace Hopper", permissions: ["support"] });
        assert.strictEqual((yield* accountOf(grace)).roleId, support);

        // The first rule that fits is the one, whichever group the service names first.
        World.isWith(yield* came(["everybody", "accounting"]), { permissions: ["billing"] });
        // A colleague gives her another role here, until she comes from there the next time.
        const { id } = yield* accountOf(grace);
        const anew = { name: "Grace Hopper", email: grace, language: "en", timeZone: null, notices: {} } as const;
        yield* operation(Staff.edit(id, { ...anew, roleId: support, departments: [] }));
        World.isWith(yield* came(["everybody", "accounting"]), { permissions: ["billing"] });
        assert.isNull((yield* accountOf(grace)).passwordHash);
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("get no further in none of the groups, and are signed out everywhere then", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      const comes = (visitor: Partial<Visitor>) =>
        Effect.flatMap(visit(at(visitor), { by: enter }), (away) => arrive(away));
      return yield* Effect.gen(function* () {
        yield* boss;
        const roleId = yield* role("Desk", ["support"]);
        yield* forStaff({ rules: [{ group: "everybody", roleId }] });
        assert.strictEqual(yield* outcome(comes({ groups: ["visitors"] })), "no_role_there");
        assert.isUndefined(yield* Database.use(({ read }) => read.query.admins.findFirst({ where: { email: grace } })));

        const { passed } = yield* comes({ groups: ["everybody"] });
        assert(passed !== null);
        // Without the groups nobody knows whether she works there, so that nothing changes.
        assert.strictEqual(yield* outcome(comes({})), "elsewhere_failed");
        assert.isTrue(yield* isIn(passed.token));

        assert.strictEqual(yield* outcome(comes({ groups: [] })), "no_role_there");
        assert.isFalse(yield* isIn(passed.token));
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("connect the account that they have already, which its address alone does not do", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      return yield* Effect.gen(function* () {
        yield* boss;
        const roleId = yield* role("Desk", ["support"]);
        const billing = yield* role("Books", ["billing"]);
        yield* forStaff({ rules: [{ group: "accounting", roleId: billing }] });
        const hers = yield* joined(grace, roleId);
        const visitor = at({ groups: ["accounting"] });
        const unknown = yield* arrive(yield* visit(visitor, { by: enter }));
        assert.deepStrictEqual(unknown.answer, { _tag: "Unknown", next: "/admin/tickets", registers: false });
        assert.isNull(unknown.begun);
        assert.strictEqual((yield* accountOf(grace)).roleId, roleId);
        // She has shown who she is there, and here.
        yield* operation(Identities.join(hers, unknown.note)).pipe(as(hers.person.id));
        assert.strictEqual((yield* accountOf(grace)).roleId, billing);
        assert.strictEqual(yield* outcome(arrive(yield* visit(visitor, { by: enter }))), "Entered");

        // It is of no use on the side of the customers.
        const customers = yield* visit(visitor, { by: enter });
        assert.strictEqual(
          yield* refusal(Identities.arrive(customers.note, "customer", slug, customers.back, null).pipe(fromHere)),
          "sign_in_expired",
        );
        assert.strictEqual(yield* refusal(visit(visitor)), "not_found");
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("get no further without the service while it is demanded, but for an emergency account", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      return yield* Effect.gen(function* () {
        const root = yield* boss;
        const roleId = yield* role("Desk", ["support"]);
        const hers = yield* joined(grace, roleId);
        yield* forStaff({}, { slug: Slug.make("other"), name: "Other" });
        const id = yield* forStaff();
        const demand = Identities.editProvider(id, edited({ demanded: true }));
        // Nobody would get in on the day on which the service is out of order.
        assert.strictEqual(yield* refusal(demand), "admins_emergency_account");
        const choosing = operation(Staff.chooseEmergency(root.id, true)).pipe(as(root.id));
        assert.strictEqual(yield* refusal(choosing), "emergency_unfit");
        const { code } = yield* withEmergency(root);
        assert.strictEqual(yield* refusal(operation(Staff.chooseEmergency(hers.person.id, true))), "emergency_unfit");
        World.isWith(yield* sessionOf(hers.token), { needsService: false });
        yield* demand;
        assert.deepStrictEqual(
          Array.map(yield* inquiry(Identities.offeredToStaff), ({ demanded, name }) => [name, demanded]),
          [
            ["Example", true],
            ["Other", false],
          ],
        );

        // Whoever is in already goes there now as well, and another service does not do.
        World.isWith(yield* sessionOf(hers.token), { needsService: true });
        // Until then they are nobody of the staff wherever no less than that is asked.
        assert.isTrue(Option.isNone(yield* Sessions.staffIn(hers.token, here)));
        const other = Slug.make("other");
        const connecting = (to: Slug) => Identities.setOutToConnect(hers.person, to, "/admin");
        const elsewhere = yield* visit(at(), { by: connecting, to: other });
        assert.strictEqual(yield* outcome(arrive(elsewhere, hers)), "Entered");
        World.isWith(yield* sessionOf(hers.token), { needsService: true });
        const away = yield* visit(at(), { by: connecting });
        assert.strictEqual(yield* outcome(arrive(away, hers)), "Entered");
        World.isWith(yield* sessionOf(hers.token), { needsService: false });
        // The password alone leads no further than to the service.
        World.isWith(yield* sessionOf((yield* signedIn(grace)).token), { needsService: true });

        // The emergency account is in with its two steps, and all who manage the staff hear of it.
        const begun = yield* Entrance.signIn("staff", { email: ada, password }).pipe(fromHere);
        assert.strictEqual(begun.answer._tag, "SecondStep");
        const token = yield* Entrance.showSecondStep("staff", begun.token, { code: yield* code }).pipe(fromHere);
        World.isWith(yield* sessionOf(token), { needsService: false, needsSecondStep: false });
        yield* World.work;
        assert.strictEqual(yield* World.mailsOf("StaffEmergencySignIn"), 1);

        // It stays, with what it needs to get in, for as long as nobody gets in without the service otherwise.
        const last = "admins_emergency_account";
        assert.strictEqual(yield* refusal(operation(Staff.chooseEmergency(root.id, false))), last);
        assert.strictEqual(yield* refusal(operation(SecondSteps.disableTotp(root))), last);
        yield* operation(SignInServices.withdraw(id, { tells: false }));
        World.isWith(yield* sessionOf((yield* signedIn(grace)).token), { needsService: false });
        yield* operation(Staff.chooseEmergency(root.id, false));
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("show a second step here as well, if they have one or all of the staff need one", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      return yield* Effect.gen(function* () {
        yield* boss;
        yield* World.setRules({ staffSecondStep: true });
        yield* forStaff();
        const hers = yield* joined(grace, yield* role("Desk", ["support"]));
        const away = yield* visit(at(), { by: (to) => Identities.setOutToConnect(hers.person, to, "/admin") });
        yield* arrive(away, hers);
        const comes = Effect.flatMap(visit(at(), { by: enter }), (back) => arrive(back));
        const { passed: first } = yield* comes;
        assert(first !== null);
        World.isWith(yield* sessionOf(first.token), { needsSecondStep: true });

        const { code } = yield* withAuthenticator(hers.person);
        yield* World.setRules({ staffSecondStep: false });
        const { answer, passed } = yield* comes;
        assert.deepStrictEqual(answer, { _tag: "SecondStep", next: "/admin/tickets" });
        assert(passed !== null);
        const token = yield* Entrance.showSecondStep("staff", passed.token, { code: yield* code }).pipe(fromHere);
        World.isWith(yield* sessionOf(token), { needsSecondStep: false });
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("come in only from where the staff may, and only as long as their account is open", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      return yield* Effect.gen(function* () {
        const root = yield* boss;
        yield* forStaff();
        const hers = yield* joined(grace, yield* role("Desk", ["support"]));
        yield* arrive(yield* visit(at(), { by: (to) => Identities.setOutToConnect(hers.person, to, "/admin") }), hers);
        const away = yield* visit(at(), { by: enter });
        yield* World.setRules({ staffNetworks: ["192.0.2.0/24"] });
        assert.strictEqual(yield* outcome(arrive(away)), "sign_in_elsewhere");
        yield* World.setRules({ staffNetworks: [] });
        yield* operation(Departures.leave(hers.person.id, { at: null, heirs: nobody, removesKeys: false })).pipe(
          as(root.id),
        );
        assert.strictEqual(yield* outcome(arrive(yield* visit(at(), { by: enter }))), "account_closed");
        // What was set out for among the customers is of no use among the staff, by whatever address it comes back.
        const { back, note } = yield* visit(at(), { by: enter });
        const asCustomer = Identities.arrive(note, "customer", slug, back, null).pipe(fromHere);
        assert.strictEqual(yield* outcome(asCustomer), "sign_in_expired");
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("have no service that anybody can have a directory at", () =>
    Effect.gen(function* () {
      const { asking } = yield* service;
      const staff = { claim: "groups", rules: [], demanded: false };
      return yield* Effect.gen(function* () {
        yield* boss;
        const everybody = { issuer: new URL(`${microsoft}/common/v2.0`), staff };
        assert.strictEqual(yield* refusal(configure("microsoft", everybody)), "Refused");
        assert.strictEqual(yield* refusal(configure("oidc", everybody)), "Refused");
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("accept an invitation with the account that they have there, once", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      return yield* Effect.gen(function* () {
        yield* boss;
        yield* forStaff();
        yield* World.invite(grace, yield* role("Desk", ["support"]));
        const token = yield* World.lastLink;
        const joining = (to: Slug) => Identities.setOutToJoin(to, { token, name: "Grace H.", language: "de" });
        const first = yield* visit(at({ email: "g.hopper@example.com" }), { by: joining });
        const second = yield* visit(at({ sub: "8" }), { by: joining });
        const { answer, passed } = yield* arrive(first);
        assert.strictEqual(answer._tag, "Entered");
        assert(passed !== null);
        World.isWith(yield* sessionOf(passed.token), { name: "Grace H.", email: grace, language: "de" });
        assert.strictEqual(yield* outcome(arrive(second)), "link_expired");
        assert.strictEqual(yield* refusal(visit(at(), { by: joining })), "link_expired");
        assert.strictEqual(yield* outcome(arrive(yield* visit(at(), { by: enter }))), "Entered");
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("show there again that it is them, with the account that is theirs", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      return yield* Effect.gen(function* () {
        yield* boss;
        const roleId = yield* role("Desk", ["support"]);
        yield* forStaff({ rules: [{ group: "everybody", roleId }] });
        const groups = ["everybody"];
        const { passed } = yield* arrive(yield* visit(at({ groups }), { by: enter }));
        assert(passed !== null);
        const { token } = passed;
        const person: Colleague = { _tag: "Admin", id: (yield* accountOf(grace)).id };
        const hers = { person, token };
        yield* TestClock.adjust("20 minutes");
        const isConfirmed = Sessions.isConfirmed(token);
        assert.isFalse(yield* isConfirmed);
        const confirming = (to: Slug) => Identities.setOutToConfirm(person, to);

        const away = yield* visit(at({ groups }), { by: confirming });
        // The service is told that it has to ask her, and not only to look whether she is signed in there.
        assert.strictEqual(away.parameters.get("prompt"), "login");
        assert.strictEqual(away.parameters.get("max_age"), "0");
        const another = yield* visit(at({ sub: "8", groups }), { by: confirming });
        assert.strictEqual(yield* outcome(arrive(another, hers)), "elsewhere_other");
        const now = Math.floor((yield* DateTime.now).epochMilliseconds / 1000);
        const old = yield* visit(at({ groups, forged: { auth_time: now - 3600 } }), { by: confirming });
        assert.strictEqual(yield* outcome(arrive(old, hers)), "elsewhere_failed");
        // Nobody confirms who is not in this browser.
        assert.strictEqual(yield* outcome(arrive(away, null)), "sign_in_expired");
        assert.isFalse(yield* isConfirmed);

        const anew = yield* visit(at({ groups, forged: { auth_time: now } }), { by: confirming });
        assert.strictEqual(yield* outcome(arrive(anew, hers)), "Confirmed");
        assert.isTrue(yield* isConfirmed);
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("have it set up only by whoever manages them, and who may do all that its roles may", () =>
    Effect.gen(function* () {
      const { asking } = yield* service;
      return yield* Effect.gen(function* () {
        const root = yield* boss;
        const all = (yield* accountOf(ada)).roleId;
        const setter = yield* joined(grace, yield* role("Setup", ["settings.change"]));
        const manager = yield* joined(
          Email.make("ida@example.com"),
          yield* role("People", ["settings.change", "admins.change"]),
        );
        const by = <A, E, R>(person: Colleague, effect: Effect.Effect<A, E, R>) => refusal(effect.pipe(as(person.id)));
        assert.strictEqual(yield* by(setter.person, forStaff()), "permission_not_yours");
        // Whoever may only do some things would let themselves do everything.
        const rules = [{ group: "everybody", roleId: all }];
        assert.strictEqual(yield* by(manager.person, forStaff({ rules })), "permission_not_yours");
        assert.isEmpty(yield* inquiry(Identities.providers));

        const id = yield* forStaff({ rules }).pipe(as(root.id));
        const { staff: _, ...others } = edited({});
        const refused = [
          yield* by(setter.person, Identities.editProvider(id, edited({}))),
          yield* by(setter.person, Identities.editProvider(id, { ...others, staff: null })),
          yield* by(setter.person, operation(SignInServices.withdraw(id, { tells: false }))),
          yield* by(setter.person, operation(Identities.removeProvider(id))),
        ];
        assert.deepStrictEqual(refused, Array.replicate("permission_not_yours", refused.length));
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );

  test.effect("hear how they get in without it, once it is not offered any more and they have nothing else", () =>
    Effect.gen(function* () {
      const { asking, visit } = yield* service;
      return yield* Effect.gen(function* () {
        yield* boss;
        const roleId = yield* role("Desk", ["support"]);
        const id = yield* forStaff({ rules: [{ group: "everybody", roleId }] });
        const groups = ["everybody"];
        yield* arrive(yield* visit(at({ groups }), { by: enter }));
        const ida = Email.make("ida@example.com");
        const hers = yield* joined(ida, roleId);
        const connecting = (to: Slug) => Identities.setOutToConnect(hers.person, to, "/admin");
        yield* arrive(yield* visit(at({ sub: "8", email: ida, groups }), { by: connecting }), hers);

        const colleagues = yield* inquiry(SignInServices.colleagues(id));
        assert.deepStrictEqual(
          Array.map(colleagues, ({ account, others, role: name }) => [account?.email ?? null, others, name]),
          [
            [null, ["password"], (yield* accountOf(ada)).role.name],
            [grace, [], "Desk"],
            [ida, ["password"], "Desk"],
          ],
        );
        assert.strictEqual(yield* inquiry(SignInServices.alone(id, "staff")), 1);

        const { mails } = yield* World.Outside;
        yield* World.work;
        yield* Ref.set(mails, []);
        yield* operation(SignInServices.withdraw(id, { tells: true }));
        yield* World.work;
        assert.deepStrictEqual(
          Array.map(yield* Ref.get(mails), ({ _tag }) => _tag),
          ["StaffInvitation"],
        );
        yield* Entrance.join({
          token: yield* World.lastLink,
          name: "Grace Hopper",
          language: "en",
          key: { password },
        }).pipe(fromHere);
        assert.isTrue(yield* isIn((yield* signedIn(grace)).token));
      }).pipe(asking);
    }).pipe(Effect.scoped),
  );
});
