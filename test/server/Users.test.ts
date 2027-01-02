import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Redacted, Result, Schema, Stream, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import type { AccountOpening, ContactInput, CustomerEdit } from "#domain/Accounts";
import { Refused } from "#domain/Errors";
import type { ContactId, CustomerId, UserId } from "#domain/Ids";
import { Rate } from "#domain/Rate";
import { deviceOf } from "#domain/Sessions";
import { CountryCode, Email } from "#domain/Text";
import type { EntryRequest, UserFilter, UsersInFile } from "#domain/Users";
import * as Accounts from "#server/Accounts";
import { Actor, type ActorKind } from "#server/Actor";
import * as Contacts from "#server/Contacts";
import * as Credentials from "#server/Credentials";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as EntryLinks from "#server/EntryLinks";
import * as Erasure from "#server/Erasure";
import * as Exports from "#server/Exports";
import * as Handovers from "#server/Handovers";
import { inquiry, known, ofAccount, Office, operation } from "#server/Operation";
import * as PhonePins from "#server/PhonePins";
import * as Sessions from "#server/Sessions";
import * as Support from "#server/Support";
import * as Users from "#server/Users";

import { addDepartment, addMember } from "../support/desk.ts";
import { charles, contact, follow as join, invite, password } from "../support/joining.ts";
import { wholeCountry } from "../support/places.ts";
import * as World from "../support/world.ts";

const ip = "198.51.100.7";

const as = (actor: ActorKind) => Effect.provideService(Actor, actor);
const asGuest = as({ _tag: "Guest", ip });
const asUser = (id: UserId, contactId: ContactId | null = null) =>
  as({ _tag: "User", id, contactId, program: null, ip });

/** Why something was refused, or how else it ended. */
const outcome = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.match(effect, {
    onFailure: (error): string => (Schema.is(Refused)(error) ? error.rule : error._tag),
    onSuccess: () => "done",
  });

const signIn = (email: Email) => World.entered("customer", { email, password }).pipe(asGuest);

const follow = (entry: Redacted.Redacted) => operation(EntryLinks.follow(entry)).pipe(asGuest);
const endOf = (entry: Redacted.Redacted) => inquiry(EntryLinks.endOf(entry));

/** What the people are called whom staff find like that. */
const named = (filter: UserFilter) =>
  Effect.map(inquiry(Users.list(filter)), ({ entries }) => Array.map(entries, Struct.get("name")));

/** The lines of a file of people. */
const take = (which: UsersInFile) =>
  inquiry(
    Effect.gen(function* () {
      const { content } = yield* Exports.ofUsers(which, { language: "en", timeZone: null });
      return String.split("\r\n")(String.trimEnd(yield* Stream.mkString(Stream.decodeText(content))));
    }),
  );

/** In which account the holder of a session is, and as what. */
const place = (token: Redacted.Redacted) =>
  Effect.map(
    Sessions.customerOf(token, ""),
    Option.match({ onNone: () => null, onSome: ({ as: who, id, permissions }) => ({ id, as: who._tag, permissions }) }),
  );

const userWith = (email: Email) => Database.use(({ read }) => known(read.query.users.findFirst({ where: { email } })));

const accountsOf = (id: UserId) =>
  Effect.map(
    inquiry(Sessions.memberships(id)),
    Array.map(({ isOwner, name }) => [name, isOwner]),
  );

const remove = (id: UserId) => outcome(operation(Users.remove(id)));

const contactsOf = (id: CustomerId) => inquiry(ofAccount(id)(Contacts.list));

const opening: AccountOpening = {
  name: "Analytical Engines",
  reading: "",
  company: "",
  address: World.registrant.address,
  phone: null,
  taxId: "",
  language: "en",
  timeZone: null,
  marketing: "none",
  currency: World.usd,
};

layer(World.layer, { buildPerTest: true })("People who sign in", (test) => {
  test.effect("choose among their accounts, and get into no other", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer();
      const grace = yield* World.addCustomer("Grace Hopper");
      const { userId } = yield* addMember(ada.id, { email: charles });
      const id = userId;
      const token = yield* operation(Sessions.begin({ _tag: "User", id }, ["password"])).pipe(asUser(id));
      assert.strictEqual((yield* place(token))?.id, ada.id);

      const own = yield* operation(Accounts.open(id, opening)).pipe(asUser(id));
      const choose = (customerId: CustomerId) =>
        outcome(operation(Sessions.choose(id, token, customerId)).pipe(asUser(id)));
      assert.strictEqual(yield* choose(own), "done");
      assert.deepInclude(yield* place(token), { id: own, as: "Owner" });
      assert.strictEqual(yield* choose(grace.id), "NotFound");
      assert.strictEqual((yield* place(token))?.id, own);
      assert.deepStrictEqual(yield* accountsOf(id), [
        ["Ada Lovelace", false],
        ["Analytical Engines", true],
      ]);

      // Whoever has several is asked into which of them they want.
      const next = yield* operation(Sessions.begin({ _tag: "User", id }, ["password"])).pipe(asUser(id));
      assert.isNull(yield* place(next));
      assert.strictEqual(Option.getOrUndefined(yield* Sessions.userOf(next))?.accounts, 2);

      yield* operation(Users.leave(id, ada.id)).pipe(asUser(id));
      assert.strictEqual(yield* choose(ada.id), "NotFound");
      assert.strictEqual(yield* outcome(operation(Users.leave(id, own)).pipe(asUser(id))), "NotFound");
      yield* World.onAccount(own, Erasure.close(Erasure.wished));
      assert.isNull(yield* place(token));
      assert.deepStrictEqual(yield* accountsOf(id), []);
    }),
  );

  test.effect("are listed with what they get into and with what, and found by what staff look after", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer();
      const grace = yield* World.addCustomer("Grace Hopper");
      const { link } = yield* invite(ada.id, { email: charles });
      yield* join(link).pipe(asGuest);
      const { id } = yield* userWith(charles);
      yield* World.onAccount(grace.id, Erasure.close(Erasure.wished));

      const [first] = (yield* inquiry(Users.list({}))).entries;
      assert.isDefined(first);
      assert.strictEqual(first.id, id);
      assert.deepStrictEqual(first.accounts, [{ id: ada.id, name: "Ada Lovelace", company: "", isOwner: false }]);
      assert.strictEqual(first.accountCount, 1);
      assert.deepStrictEqual(first.ways, ["password"]);
      // The page of the account says the same of them, and of its owner, who has not signed in yet.
      const [member] = yield* inquiry(ofAccount(ada.id)(Contacts.list));
      World.isWith(member, { ways: first.ways, signInWith: first.signInWith });
      World.isWith((yield* inquiry(ofAccount(ada.id)(Accounts.staffView))).owner, { ways: [], signInWith: [] });

      assert.deepStrictEqual(yield* named({ state: "unattached" }), ["Grace Hopper"]);
      assert.deepStrictEqual(yield* named({ way: "password" }), ["Charles Babbage"]);
      assert.deepStrictEqual(yield* named({ way: "passkey" }), []);
      assert.deepStrictEqual(yield* named({ twoStep: "on" }), []);
      assert.deepStrictEqual(yield* named({ search: "lovelace", twoStep: "off" }), ["Ada Lovelace"]);

      const wrong = World.entered("customer", { email: charles, password: Redacted.make("another one") });
      yield* Effect.ignore(wrong.pipe(asGuest));
      assert.deepStrictEqual(yield* named({ state: "refused" }), ["Charles Babbage"]);
      const counts = yield* inquiry(Users.counts({}));
      assert.strictEqual(counts.all, 3);
      assert.strictEqual(counts.oneStep, 3);
      assert.strictEqual(counts.unattached, 1);
      assert.strictEqual(counts.refused, 1);
      assert.strictEqual((yield* inquiry(Users.counts({ search: "grace" }))).refused, 0);

      // Whoever gets in after it has only mistyped.
      yield* signIn(charles);
      assert.deepStrictEqual(yield* named({ state: "refused" }), []);
      const today = yield* inquiry(Effect.map(Office, Struct.get("today")));
      assert.deepStrictEqual(yield* named({ from: today, until: today }), ["Charles Babbage"]);
      assert.deepStrictEqual(yield* named({ state: "silent" }), ["Grace Hopper", "Ada Lovelace"]);
      assert.strictEqual((yield* inquiry(Users.counts({}))).silent, 2);
    }),
  );

  test.effect("leave as a file with what they get into, all that match or some of those", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer();
      const grace = yield* World.addCustomer("Grace Hopper");
      const { link } = yield* invite(ada.id, { email: charles });
      yield* join(link).pipe(asGuest);
      const { id } = yield* userWith(charles);
      yield* operation(Accounts.open(id, opening)).pipe(asUser(id));
      yield* World.onAccount(grace.id, Erasure.close(Erasure.wished));
      yield* signIn(charles);

      const [head, ...rows] = yield* take({});
      assert.strictEqual(
        head,
        "Name,Email,Email confirmed,Language,Accounts as the owner,Accounts as a contact,Password,Passkey," +
          "Sign-in services,Two-step sign-in,Registered on,Last sign-in",
      );
      const today = yield* inquiry(Effect.map(Office, Struct.get("today")));
      assert.deepStrictEqual(
        Array.map(rows, (row) => Array.map([0, 3, 4, 5, 6, 9, 11], (at) => String.split(",")(row)[at])),
        [
          ["Ada Lovelace", "English", "Ada Lovelace", "", "No", "No", ""],
          ["Charles Babbage", "Français", "Analytical Engines", "Ada Lovelace", "Yes", "No", today],
          ["Grace Hopper", "English", "", "", "No", "No", ""],
        ],
      );
      assert.strictEqual((yield* take({ state: "silent" })).length, 3);
      // Who was chosen before the list was narrowed down is not in it.
      assert.strictEqual((yield* take({ state: "silent", users: [id] })).length, 1);
      assert.strictEqual((yield* take({ users: [id] })).length, 2);
    }),
  );

  test.effect("pay for an account as a contact, with the taxes of their place", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true });
      yield* operation(
        Writer.use((writer) =>
          writer
            .insert(tables.taxRules)
            .values({ name: { en: "VAT" }, level: 1, rate: Rate.make(20_000), country: wholeCountry("GB") }),
        ),
      );
      const address = { ...World.registrant.address, country: CountryCode.make("GB") };
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id, ownerId } = yield* World.addCustomer();
      const payer = yield* World.onAccount(id, Contacts.add({ ...contact, rights: null }));
      const choose = (contactId: ContactId | null) => World.onAccount(id, Contacts.choosePayer(contactId));
      const edit = (values: Partial<ContactInput>) =>
        World.onAccount(id, Contacts.editAll(payer, { ...contact, rights: null, ...values }));
      const invoiced = Effect.map(
        World.order(id, { products: [World.cartProduct(product)] }),
        ({ invoice }) => invoice,
      );

      assert.strictEqual(yield* outcome(choose(payer)), "payer_without_address");
      yield* edit({ company: "Engines Ltd", taxId: "GB 1", address });
      yield* choose(payer);
      const theirs = yield* invoiced;
      World.isWith(theirs, { total: 1200 });
      World.isWith(theirs.buyer, { name: "Charles Babbage", company: "Engines Ltd", taxId: "GB 1", country: "GB" });
      assert.strictEqual(yield* outcome(edit({ address: null })), "payer_without_address");

      yield* choose(null);
      const own = yield* invoiced;
      World.isWith(own, { total: 1000 });
      World.isWith(own.buyer, { name: "Ada Lovelace" });

      yield* choose(payer);
      yield* World.setRules({ taxes: true, lockedFields: ["name"] });
      const mine = <A, E extends { readonly _tag: string }, R>(change: Effect.Effect<A, E, R>) =>
        outcome(asUser(ownerId)(change));
      assert.strictEqual(yield* mine(choose(null)), "profile_locked");
      assert.strictEqual(yield* mine(edit({ address })), "profile_locked");
      assert.strictEqual(yield* mine(World.onAccount(id, Contacts.remove(payer))), "profile_locked");

      // Without the contact the account pays for itself again.
      yield* World.onAccount(id, Contacts.remove(payer));
      World.isWith((yield* invoiced).buyer, { name: "Ada Lovelace" });
    }),
  );

  test.effect("have their details changed with who pays for them, all of it or nothing", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const other = yield* World.addCustomer("Grace Hopper");
      const { address } = World.registrant;
      const payer = yield* World.onAccount(id, Contacts.add({ ...contact, rights: null, address }));
      const foreign = yield* World.onAccount(other.id, Contacts.add({ ...contact, rights: null, address }));
      const edit = (values: CustomerEdit) => outcome(World.onAccount(id, Contacts.editAccount(values)));
      const now = Effect.map(inquiry(ofAccount(id)(Accounts.staffView)), ({ name, company, payer: paid }) => ({
        name,
        company,
        payerId: paid?.id ?? null,
      }));

      assert.strictEqual(yield* edit({ company: "Engines Ltd", payerId: payer }), "done");
      const whole = { name: "Ada Lovelace", company: "Engines Ltd", payerId: payer };
      assert.deepStrictEqual(yield* now, whole);
      assert.strictEqual(yield* edit({ company: "Looms Ltd", payerId: foreign }), "NotFound");
      assert.deepStrictEqual(yield* now, whole);
      assert.strictEqual(yield* edit({ name: "Ada King" }), "done");
      assert.deepStrictEqual(yield* now, { ...whole, name: "Ada King" });
      assert.strictEqual(yield* edit({ payerId: null }), "done");
      assert.isNull((yield* now).payerId);
    }),
  );

  test.effect("show on the phone who they are, with a PIN that staff can only compare", () =>
    Effect.gen(function* () {
      const { id } = yield* World.ownerOf((yield* World.addCustomer()).id);
      const compare = (heard: string) =>
        Effect.map(operation(PhonePins.compare(id, Redacted.make(heard))), Struct.get("shown"));
      assert.strictEqual(yield* outcome(operation(PhonePins.renew(id))), "phone_pin_off");
      yield* World.setRules({ phonePin: true });
      assert.isTrue(Option.isNone(yield* inquiry(PhonePins.of(id))));
      assert.isNull(yield* compare(""));

      yield* operation(PhonePins.renew(id));
      const pin = Redacted.value(yield* Effect.fromOption(yield* inquiry(PhonePins.of(id))));
      assert.match(pin, /^\d{6}$/);
      assert.strictEqual(yield* compare(`${String.slice(0, 3)(pin)} ${String.slice(3)(pin)}`), "pin");
      assert.isNull(yield* compare(String.slice(1)(pin)));
      yield* World.setRules({ phonePin: false });
      assert.isNull(yield* compare(pin), "one from before counts for nothing while there are none");
      yield* World.setRules({ phonePin: true });
      yield* Effect.ignore(compare(pin));
      // Not even the right one is confirmed any more, so that nobody finds it by trying.
      assert.strictEqual(yield* outcome(compare(pin)), "TooMany");
    }),
  );

  test.effect("show the same with a code from a mail, once and within ten minutes, even if there are no PINs", () =>
    Effect.gen(function* () {
      const { id } = yield* World.ownerOf((yield* World.addCustomer()).id);
      const { id: another } = yield* World.ownerOf((yield* World.addCustomer("Mary Shelley")).id);
      const compare = (heard: Redacted.Redacted, whose = id) =>
        Effect.map(operation(PhonePins.compare(whose, heard)), Struct.get("shown"));
      const send = operation(PhonePins.sendCode(id));

      yield* send;
      const first = yield* World.lastCode;
      assert.isNull(yield* compare(first, another), "it is good for whom it was sent alone");
      yield* send;
      const code = yield* World.lastCode;
      assert.isNull(yield* compare(first), "the next one takes its place");
      assert.strictEqual(yield* compare(code), "code");
      assert.isNull(yield* compare(code), "nobody says it a second time");

      yield* send;
      yield* TestClock.adjust("11 minutes");
      assert.isNull(yield* compare(yield* World.lastCode));

      const { read } = yield* Database;
      const log = yield* read.query.activities.findMany({ where: { userId: id }, orderBy: { id: "asc" } });
      const said = Array.filterMap(log, ({ activity }) =>
        activity._tag === "PhoneCodeSent" ||
        activity._tag === "PhoneCodeCompared" ||
        activity._tag === "PhonePinCompared"
          ? Result.succeed(activity)
          : Result.failVoid,
      );
      assert.deepStrictEqual(said, [
        { _tag: "PhoneCodeSent" },
        { _tag: "PhoneCodeSent" },
        { _tag: "PhoneCodeCompared", isRight: false },
        { _tag: "PhoneCodeCompared", isRight: true },
        { _tag: "PhoneCodeCompared", isRight: false },
        { _tag: "PhoneCodeSent" },
        { _tag: "PhoneCodeCompared", isRight: false },
      ]);
      yield* Effect.ignore(Effect.replicateEffect(send, 5));
      assert.strictEqual(yield* outcome(send), "TooMany");
    }),
  );

  test.effect("come in with a link that a program asked for, once and soon", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const make = (values: EntryRequest = {}) => World.onAccount(id, EntryLinks.make(values));
      assert.strictEqual(yield* outcome(make()), "entry_links_off");
      yield* World.setRules({ entryLinks: true });

      const { url } = yield* make({ to: "/invoices?status=unpaid" });
      const link = new URL(Redacted.value(url));
      assert.strictEqual(link.searchParams.get("next"), "/invoices?status=unpaid");
      const token = Redacted.make(String.replace(/^.*\//, "")(link.pathname));
      assert.isNull(yield* endOf(token));
      const session = yield* follow(token);
      assert.deepInclude(yield* place(session), { id, as: "Owner" });
      assert.strictEqual(yield* outcome(follow(token)), "link_expired");
      assert.deepStrictEqual(yield* endOf(token), { at: yield* DateTime.now, usedWith: deviceOf("") });

      const late = yield* make();
      yield* TestClock.adjust("6 minutes");
      const secretOf = (made: typeof late) =>
        Redacted.make(String.replace(/^.*\/|\?.*$/g, "")(Redacted.value(made.url)));
      assert.strictEqual(yield* outcome(follow(secretOf(late))), "link_expired");
      assert.deepStrictEqual(yield* endOf(secretOf(late)), { at: late.expiresAt, usedWith: null });
      // It tells nothing of a link that there never was.
      assert.isNull(yield* endOf(Redacted.make("another")));

      // Nobody comes in who is not in the account, and no link leads to another site or to nowhere.
      const stranger = yield* World.ownerOf((yield* World.addCustomer("Grace Hopper")).id);
      const unfound = (values: EntryRequest) => Effect.flip(make(values));
      // Whoever has asked learns which of the two it is, as the customer is there.
      World.isWith(yield* unfound({ userId: stranger.id }), { _tag: "NotFound", part: "userId" });
      World.isWith(yield* unfound({ to: "//evil.example/invoices" }), { _tag: "NotFound", part: "to" });
      World.isWith(yield* unfound({ to: "/nothing-here" }), { _tag: "NotFound", part: "to" });

      const last = yield* make();
      yield* World.onAccount(id, EntryLinks.allow(false));
      assert.strictEqual(yield* outcome(follow(secretOf(last))), "entry_links_refused");
      assert.strictEqual(yield* outcome(make()), "entry_links_refused");
    }),
  );

  test.effect("give others no more than they have themselves", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const manager = yield* addMember(customerId, { rights: World.rightsTo("contacts", "services.change") });
      const owner = yield* World.onAccount(customerId, Contacts.add(contact));
      const managing = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
        outcome(World.onAccount(customerId, effect).pipe(asUser(manager.userId, manager.id)));
      const adding = (email: string, rights: ContactInput["rights"], copies: ContactInput["copies"] = []) =>
        managing(Contacts.add({ ...contact, email: Email.make(email), rights, copies }));
      assert.strictEqual(yield* adding("one@example.org", World.rightsTo("services"), ["product"]), "done");
      assert.strictEqual(yield* adding("two@example.org", World.rightsTo("billing")), "permission_not_yours");
      assert.strictEqual(yield* adding("two@example.org", null, ["invoice"]), "copies_not_yours");

      // Whoever gets copies cannot be given another address either, to which they would go then.
      const copied = yield* World.onAccount(
        customerId,
        Contacts.add({ ...contact, email: Email.make("copies@example.org"), rights: null }),
      );
      assert.strictEqual(
        yield* managing(Contacts.editAll(copied, { ...contact, rights: null, copies: [] })),
        "copies_not_yours",
      );
      const reader = yield* addMember(customerId, {
        email: Email.make("reader@example.org"),
        rights: World.rightsTo("contacts", "mails"),
      });
      assert.strictEqual(
        yield* outcome(World.onAccount(customerId, Contacts.remove(copied)).pipe(asUser(reader.userId, reader.id))),
        "done",
      );
      assert.strictEqual(yield* managing(Contacts.remove(owner)), "permission_not_yours");
      assert.strictEqual(
        yield* managing(Contacts.editAll(owner, { ...contact, rights: null })),
        "permission_not_yours",
      );
    }),
  );

  test.effect("hand an account over to a contact, and stay in it as one", () =>
    Effect.gen(function* () {
      const { email, id: customerId, ownerId } = yield* World.addCustomer();
      const desk = yield* addDepartment("Desk");
      const { id: heirId, userId: heir } = yield* addMember(customerId, {
        email: charles,
        rights: World.rightsTo("support"),
      });
      const question = {
        subject: "No mail",
        message: "Nothing arrives.",
        priority: "medium",
        serviceId: null,
        answers: {},
      } as const;
      const asking = World.onAccount(customerId, Support.open({ ...question, departmentId: desk }, []));
      const ofOwner = yield* asking.pipe(asUser(ownerId));
      const ofHeir = yield* asking.pipe(asUser(heir, heirId));

      const { id: copyOnly } = yield* invite(customerId, { email: Email.make("joan@example.org") });
      const handOver = (id: ContactId) => outcome(World.onAccount(customerId, Handovers.giveNow(id)));
      assert.strictEqual(yield* handOver(copyOnly), "contact_not_member");
      assert.strictEqual(yield* handOver(heirId), "done");

      const { read } = yield* Database;
      const account = yield* known(read.query.customers.findFirst({ where: { id: customerId } }));
      assert.deepInclude(account, { ownerId: heir, email: charles });
      const former = yield* known(read.query.contacts.findFirst({ where: { customerId, userId: ownerId } }));
      assert.strictEqual(former.email, email);
      const asker = (id: typeof ofOwner.id) =>
        Effect.map(known(read.query.tickets.findFirst({ where: { id } })), (ticket) => ticket.contactId);
      assert.strictEqual(yield* asker(ofOwner.id), former.id);
      assert.isNull(yield* asker(ofHeir.id));

      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("OwnerChanged"), 2);
      const token = yield* operation(Sessions.begin({ _tag: "User", id: ownerId }, ["password"])).pipe(asUser(ownerId));
      assert.strictEqual((yield* place(token))?.as, "Contact");
    }),
  );

  test.effect("own what staff open for their address", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer();
      const values = { ...opening, name: "Ada’s other firm", email: ada.email };
      // Whoever makes it has to know that, as Ada reads all that is meant for the new customer.
      World.isWith(yield* Effect.flip(operation(Accounts.create(values))), {
        rule: "address_known",
        unless: "isKnown",
      });
      const id = yield* operation(Accounts.create({ ...values, isKnown: true }));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("Invitation"), 0);
      assert.strictEqual(yield* World.mailsOf("Welcome"), 1);
      const { read } = yield* Database;
      assert.strictEqual((yield* known(read.query.customers.findFirst({ where: { id } }))).ownerId, ada.ownerId);

      // Somebody new has to choose a password first.
      const next = Email.make("mary@example.org");
      yield* operation(Accounts.create({ ...values, name: "Mary Somerville", email: next }));
      const link = yield* World.lastLink;
      yield* World.resetPassword(link, password).pipe(asGuest);
      assert.isNotNull(yield* place(yield* signIn(next)));

      // Staff can also leave that for later, whoever it is.
      const later = Email.make("emmy@example.org");
      yield* operation(Accounts.create({ ...values, name: "Emmy Noether", email: later, isTold: false }));
      yield* operation(Accounts.create({ ...values, name: "A third firm", isKnown: true, isTold: false }));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("Invitation"), 1);
      assert.strictEqual(yield* World.mailsOf("Welcome"), 1);
    }),
  );

  test.effect("move to another address together with what is sent to it, and nothing else", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer();
      const bills = Email.make("bills@example.org");
      yield* operation(Accounts.create({ ...opening, name: "Firm", email: ada.email, isKnown: true }));
      yield* World.onAccount(ada.id, Accounts.moveTo(bills));
      const grace = yield* World.addCustomer("Grace Hopper");
      const member = yield* addMember(grace.id, { email: charles });
      yield* operation(Credentials.moveUser(ada.ownerId, Email.make("ada@example.net")));
      yield* operation(Credentials.moveUser(member.userId, Email.make("charles@example.net")));
      const { read } = yield* Database;
      const addresses = yield* read.query.customers.findMany({
        where: { ownerId: ada.ownerId },
        orderBy: { name: "asc" },
        columns: { email: true },
      });
      assert.deepStrictEqual(addresses, [{ email: bills }, { email: Email.make("ada@example.net") }]);
      assert.strictEqual((yield* contactsOf(grace.id))[0]?.email, "charles@example.net");
      assert.strictEqual(
        yield* outcome(operation(Credentials.moveUser(member.userId, grace.email))),
        "users_email_taken",
      );
    }),
  );

  test.effect("are forgotten only when no account needs them", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer();
      const member = yield* addMember(ada.id, {});
      assert.strictEqual(yield* remove(ada.ownerId), "in_use");
      assert.strictEqual(yield* remove(member.userId), "in_use");
      yield* World.onAccount(ada.id, Contacts.remove(member.id));
      const token = yield* operation(Sessions.begin({ _tag: "User", id: member.userId }, ["password"]));
      assert.strictEqual(yield* remove(member.userId), "done");
      assert.isTrue(Option.isNone(yield* Sessions.userOf(token)));

      const late = yield* addMember(ada.id, { email: charles });
      yield* World.onAccount(ada.id, Contacts.remove(late.id));
      yield* operation(Users.removeIdle);
      assert.strictEqual((yield* userWith(charles)).id, late.userId);
      yield* TestClock.adjust("91 days");
      yield* operation(Users.removeIdle);
      const { read } = yield* Database;
      assert.isUndefined(yield* read.query.users.findFirst({ where: { email: charles } }));
      assert.isDefined(yield* read.query.users.findFirst({ where: { id: ada.ownerId } }));
    }),
  );

  test.effect("forget themselves once they are in no account", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer();
      const { id, link } = yield* invite(ada.id);
      yield* join(link).pipe(asGuest);
      const { id: userId } = yield* userWith(charles);
      const go = outcome(operation(Users.remove(userId)).pipe(asUser(userId)));
      assert.notStrictEqual(yield* go, "done");
      yield* World.onAccount(ada.id, Contacts.remove(id));
      assert.strictEqual(yield* go, "done");
      const { read } = yield* Database;
      assert.strictEqual(yield* read.$count(tables.users, eq(tables.users.id, userId)), 0);
    }),
  );

  test.effect("are listed for staff with how they sign in and where they get in", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer();
      const { link } = yield* invite(ada.id);
      yield* join(link).pipe(asGuest);
      const found = yield* inquiry(Users.list({ search: "BABB" }));
      const [entry] = found.entries;
      assert(entry !== undefined);
      World.isWith(entry, { email: charles, isTwoStep: false, isVerified: true });
      const seen = yield* inquiry(Users.view(entry.id));
      World.isWith(seen, { hasPhonePin: false, passkeys: [], totpSince: null });
      assert.isNotNull(seen.passwordSince);
      const [account, ...others] = seen.accounts;
      assert(account !== undefined);
      assert.isEmpty(others);
      World.isWith(account, { id: ada.id, name: "Ada Lovelace", isOwner: false, rights: World.rightsTo("billing") });
      const joinedAt = account.lastEnteredAt;
      assert.isNotNull(joinedAt);

      // The owner comes in later, which is no news of the contact.
      yield* TestClock.adjust("2 days");
      const owner = yield* World.ownerOf(ada.id);
      yield* operation(Sessions.begin({ _tag: "User", id: owner.id }, ["password"]));
      const [own] = (yield* inquiry(Users.view(owner.id))).accounts;
      assert(own !== undefined);
      World.isWith(own, { isOwner: true, rights: null });
      assert.notDeepEqual(own.lastEnteredAt, joinedAt);
      assert.deepStrictEqual((yield* inquiry(Users.view(entry.id))).accounts[0]?.lastEnteredAt, joinedAt);
      yield* operation(
        Users.edit(entry.id, { name: "C. Babbage", language: "en", email: Email.make("c@example.org") }),
      );
      World.isWith(yield* inquiry(Users.view(entry.id)), { name: "C. Babbage", isVerified: false });
    }),
  );
});
