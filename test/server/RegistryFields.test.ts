import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Predicate, Record, Redacted, Ref, Schema, Struct } from "effect";

import { type Answers, FieldKey } from "#domain/CustomFields";
import { Refused } from "#domain/Errors";
import type { CustomerId } from "#domain/Ids";
import { Questions, SoundQuestions } from "#domain/Questions";
import { onlyRegistrant } from "#domain/Registrant";
import { type OwnField, questionsWith } from "#domain/RegistryFields";
import { Assortment } from "#domain/Selling";
import { CartQuote } from "#domain/Store";
import { Email, Extension, HostName } from "#domain/Text";
import { Registrars } from "#plugin/Testing";
import * as Domains from "#server/Domains";
import * as Extensions from "#server/Extensions";
import * as Management from "#server/Management";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as Selling from "#server/Selling";
import * as Store from "#server/Store";

import * as World from "../support/world.ts";

const { valuesOf } = Registrars;
const exact = { onExcessProperty: "error" } as const;
const american = HostName.make("example.us");
const australian = HostName.make("example.com.au");

/** Two registries that ask something, and only the first of them takes a change of it. */
const furnish = operation(
  Effect.gen(function* () {
    yield* World.addExtension(".us", { registrar: "namesilo" });
    yield* World.addExtension(".com.au", { registrar: "resellerclub" });
  }),
);

type Filled = Readonly<Record<string, boolean | string>>;

/** Answers as a page sends them. */
const answersOf = (filled: Filled): Answers =>
  Record.map(filled, (value) => (Predicate.isString(value) ? Redacted.make(value) : value));

const cartOf = (name: HostName, filled: Filled) => ({
  products: [],
  domains: [World.cartDomain(name, { answers: answersOf(filled) })],
  renewals: [],
  renewedServices: [],
  renewedNames: [],
  promotion: null,
});

const order = (id: CustomerId, name: HostName, filled: Filled) => World.order(id, cartOf(name, filled));

/** Orders a domain and has it registered. */
const registered = Effect.fnUntraced(function* (name: HostName, filled: Filled) {
  yield* furnish;
  const { id } = yield* World.addCustomer();
  const { invoice } = yield* order(id, name, filled);
  yield* World.pay(invoice, "domain");
  yield* World.work;
  return yield* World.onlyDomain;
});

/** What refuses something, and of which field. */
const refusalOf = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.match(effect, {
    onSuccess: () => "done",
    onFailure: (error) =>
      Schema.is(Refused)(error)
        ? `${error.rule} ${error.detail} ${error.part}`
        : Predicate.isTagged(error, "NotFound")
          ? "NotFound"
          : "another error",
  });

const calls = World.Outside.use((outside) => Ref.get(outside.calls));

const nonprofit = { us_nexus: "C21", us_purpose: "P2" };
const business = {
  au_id_type: "ABN",
  au_id: "51824753556",
  au_registrant_name: "Ada Lovelace",
  au_policy_reason: "1",
  au_warranty: true,
};
const foreign = { us_nexus: "C31", us_purpose: "P1" };

layer(World.layer, { buildPerTest: true })("What a registry asks", (test) => {
  test.effect("has to be answered when a domain is ordered, as the form has it", () =>
    Effect.gen(function* () {
      yield* furnish;
      const { id } = yield* World.addCustomer();
      const { domains } = yield* inquiry(Store.quote(cartOf(american, {}), { language: "en", customerId: id }));
      const asked = Array.flatMap(domains, Struct.get("fields"));
      const isTaken = (filled: Filled) => Option.isSome(Schema.decodeOption(Questions)(questionsWith(asked, filled)));

      assert.isFalse(isTaken({}));
      assert.strictEqual(
        yield* refusalOf(order(id, american, { us_purpose: "P1" })),
        "field_answer us_nexus domains.0.answers.us_nexus",
      );
      assert.isFalse(isTaken({ us_nexus: "C99", us_purpose: "P1" }));
      assert.strictEqual(
        yield* refusalOf(order(id, american, { us_nexus: "C99", us_purpose: "P1" })),
        "field_answer us_nexus domains.0.answers.us_nexus",
      );
      assert.isTrue(isTaken(nonprofit));
      assert.strictEqual(yield* refusalOf(order(id, american, nonprofit)), "done");
    }),
  );

  test.effect("can depend on another answer", () =>
    Effect.gen(function* () {
      yield* operation(World.addExtension(".us", { registrar: "namecheap" }));
      const { id } = yield* World.addCustomer();
      assert.strictEqual(
        yield* refusalOf(order(id, american, foreign)),
        "field_answer us_nexus_country domains.0.answers.us_nexus_country",
      );
      assert.strictEqual(yield* refusalOf(order(id, american, { ...foreign, us_nexus_country: "DE" })), "done");
      assert.strictEqual(yield* refusalOf(order(id, HostName.make("another.us"), nonprofit)), "done");
    }),
  );

  test.effect("is nothing for most extensions, and nobody can answer what is not asked", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plain = HostName.make("example.com");
      assert.strictEqual(
        yield* refusalOf(order(id, plain, nonprofit)),
        "field_unknown us_nexus domains.0.answers.us_nexus",
      );
      assert.strictEqual(yield* refusalOf(order(id, plain, {})), "done");
    }),
  );

  test.effect("is told in the language of the customer, and to staff in all of them", () =>
    Effect.gen(function* () {
      yield* furnish;
      const { id } = yield* World.addCustomer("Ada Lovelace", { language: "de" });
      const quote = yield* inquiry(Store.quote(cartOf(american, {}), { language: "de", customerId: id }));
      yield* Schema.decodeEffect(Schema.toType(CartQuote), exact)(quote);
      const names = Array.flatMap(quote.domains, ({ fields }) => Array.map(fields, ({ name }) => Struct.keys(name)));
      assert.deepStrictEqual(names, [["de"], ["de"]]);

      const assortment = yield* inquiry(ofAccount(id)(Selling.assortment));
      yield* Schema.decodeEffect(Schema.toType(Assortment), exact)(assortment);
      const asked = Array.map(assortment.extensions, ({ extension, fields }) => [
        extension,
        Array.map(fields, ({ name }) => Struct.keys(name).length),
      ]);
      assert.sameDeepMembers(asked, [
        [".com", []],
        [".us", [7, 7]],
        [".com.au", Array.replicate(7, 7)],
      ]);
    }),
  );

  test.effect("is kept with the domain, told to its registry, and seen by its customer alone", () =>
    Effect.gen(function* () {
      const domain = yield* registered(american, nonprofit);
      assert.deepStrictEqual(domain.registryValues, valuesOf(nonprofit));
      assert.deepStrictEqual((yield* World.knownAt(american)).fields, valuesOf(nonprofit));

      const { registryFields } = yield* inquiry(ofAccount(domain.customerId)(Domains.view(domain.id)));
      assert.deepStrictEqual(
        Array.map(registryFields, ({ key, value }) => `${key} ${value}`),
        ["us_nexus C21", "us_purpose P2"],
      );
      const other = yield* World.addCustomer("Grace Hopper");
      assert.strictEqual(yield* refusalOf(inquiry(ofAccount(other.id)(Domains.view(domain.id)))), "NotFound");
      const stolen = { customerId: other.id, id: domain.id };
      const answers = answersOf({ us_purpose: "P1" });
      assert.strictEqual(yield* refusalOf(Management.answerRegistry(stolen, answers)), "NotFound");
      assert.deepStrictEqual((yield* World.domainNow(domain.id)).registryValues, valuesOf(nonprofit));
    }),
  );

  test.effect("goes with a transfer as well", () =>
    Effect.gen(function* () {
      yield* furnish;
      const { id } = yield* World.addCustomer();
      const arriving = World.cartDomain(american, {
        kind: "transfer",
        authCode: "code",
        answers: answersOf(nonprofit),
      });
      const { invoice } = yield* World.order(id, { domains: [arriving] });
      yield* World.pay(invoice, "domain");
      yield* World.work;
      assert.deepStrictEqual((yield* World.knownAt(american)).fields, valuesOf(nonprofit));
    }),
  );

  test.effect("is changed by staff, and the registry is told with the contacts that it has", () =>
    Effect.gen(function* () {
      const domain = yield* registered(american, nonprofit);
      const contacts = onlyRegistrant({ ...World.registrant, email: Email.make("new@example.com") });
      yield* Management.setContacts(domain, contacts);
      yield* Management.answerRegistry(domain, answersOf({ us_purpose: "P1" }));
      const now = valuesOf({ us_nexus: "C21", us_purpose: "P1" });
      const known = yield* World.knownAt(american);
      assert.deepStrictEqual(known.fields, now);
      assert.strictEqual(known.contacts.registrant.email, "new@example.com");
      assert.deepStrictEqual((yield* World.domainNow(domain.id)).registryValues, now);

      const before = yield* calls;
      yield* Management.answerRegistry(domain, answersOf({ us_purpose: "P1" }));
      assert.deepStrictEqual(yield* calls, before);
      const wrong = Management.answerRegistry(domain, answersOf({ us_nexus: "" }));
      assert.strictEqual(yield* refusalOf(wrong), "field_answer us_nexus answers.us_nexus");
    }),
  );

  test.effect("is only noted where the registry takes no change", () =>
    Effect.gen(function* () {
      const domain = yield* registered(australian, business);
      const before = yield* calls;
      yield* Management.answerRegistry(domain, answersOf({ au_policy_reason: "2" }));
      assert.deepStrictEqual(yield* calls, before);
      assert.deepStrictEqual((yield* World.knownAt(australian)).fields, valuesOf(business));
      const { registryValues } = yield* World.domainNow(domain.id);
      assert.deepStrictEqual(registryValues, valuesOf({ ...business, au_policy_reason: "2" }));
    }),
  );

  test.effect("can be changed before the domain is registered, which then goes by it", () =>
    Effect.gen(function* () {
      yield* furnish;
      const { id } = yield* World.addCustomer();
      const { invoice } = yield* order(id, american, nonprofit);
      const domain = yield* World.onlyDomain;
      yield* Management.answerRegistry(domain, answersOf({ us_purpose: "P3" }));
      assert.deepStrictEqual(yield* calls, []);
      yield* World.pay(invoice, "domain");
      yield* World.work;
      assert.deepStrictEqual((yield* World.knownAt(american)).fields, valuesOf({ us_nexus: "C21", us_purpose: "P3" }));
    }),
  );
});

/** Something that an operator asks for an extension of their own accord. */
const own = (key: string, more: Partial<OwnField> = {}): OwnField => ({
  key: FieldKey.make(key),
  name: { en: key },
  description: {},
  shape: { _tag: "Line", most: 20, pattern: "[A-Z]{2}[0-9]+" },
  required: "never",
  isChangeable: true,
  parameter: null,
  ...more,
});

const us = Extension.make(".us");
const ask = (...questions: ReadonlyArray<OwnField>) => operation(Extensions.ask(us, { questions }));

layer(World.layer, { buildPerTest: true })("What an operator asks", (test) => {
  test.effect("comes after what the registrar does, and is told to it by the names of its API", () =>
    Effect.gen(function* () {
      yield* furnish;
      const ticked = { _tag: "Tick", yes: "Y", no: "N" } as const;
      yield* ask(
        own("permit", { required: "always", parameter: "permit-number" }),
        own("is_local", { shape: ticked, parameter: "local" }),
        own("is_known", { shape: { ...ticked, no: null }, parameter: "known" }),
        own("how", {}),
      );
      const { id } = yield* World.addCustomer();
      const { domains } = yield* inquiry(Store.quote(cartOf(american, {}), { language: "en", customerId: id }));
      assert.deepStrictEqual(
        Array.map(
          Array.flatMap(domains, ({ fields }) => fields),
          Struct.get("key"),
        ),
        ["us_nexus", "us_purpose", "permit", "is_local", "is_known", "how"],
      );

      assert.strictEqual(
        yield* refusalOf(order(id, american, nonprofit)),
        "field_answer permit domains.0.answers.permit",
      );
      assert.strictEqual(
        yield* refusalOf(order(id, american, { ...nonprofit, permit: "12" })),
        "field_answer permit domains.0.answers.permit",
      );
      const filled = { ...nonprofit, permit: "DE12", is_local: false, is_known: false, how: "XX1" };
      const { invoice } = yield* order(id, american, filled);
      yield* World.pay(invoice, "domain");
      yield* World.work;
      const { parameters } = yield* World.knownAt(american);
      assert.deepStrictEqual(parameters, { "permit-number": "DE12", local: "N" });
      assert.deepStrictEqual((yield* World.onlyDomain).registryValues, valuesOf(filled));
    }),
  );

  test.effect("tells the registrar of a change, if it takes one", () =>
    Effect.gen(function* () {
      yield* furnish;
      yield* ask(own("permit", { parameter: "permit" }), own("way", { parameter: "way", isChangeable: false }));
      const { id } = yield* World.addCustomer();
      const { invoice } = yield* order(id, american, { ...nonprofit, permit: "DE12", way: "XX1" });
      yield* World.pay(invoice, "domain");
      yield* World.work;
      const domain = yield* World.onlyDomain;

      yield* Management.answerRegistry(domain, answersOf({ permit: "DE13" }));
      assert.deepStrictEqual((yield* World.knownAt(american)).parameters, { permit: "DE13", way: "XX1" });
      const before = yield* calls;
      yield* Management.answerRegistry(domain, answersOf({ way: "XX2" }));
      assert.deepStrictEqual(yield* calls, before);
      assert.deepStrictEqual(
        (yield* World.domainNow(domain.id)).registryValues,
        valuesOf({ ...nonprofit, permit: "DE13", way: "XX2" }),
      );
    }),
  );

  test.effect("takes the place of what the registrar asks under the same key", () =>
    Effect.gen(function* () {
      yield* furnish;
      yield* ask(
        own("us_purpose", {
          name: { en: "What is it for?" },
          shape: { _tag: "Choice", choices: [{ value: "P5", text: { en: "Government" } }] },
        }),
      );
      const { id } = yield* World.addCustomer();
      const { domains } = yield* inquiry(Store.quote(cartOf(american, {}), { language: "en", customerId: id }));
      assert.deepStrictEqual(
        Array.map(
          Array.flatMap(domains, ({ fields }) => fields),
          ({ key, name }) => `${key}: ${name.en}`,
        ),
        ["us_nexus: Connection to the United States", "us_purpose: What is it for?"],
      );
      assert.strictEqual(
        yield* refusalOf(order(id, american, { us_nexus: "C21", us_purpose: "P1" })),
        "field_answer us_purpose domains.0.answers.us_purpose",
      );
      const { asked, questions } = yield* inquiry(Extensions.questionsOf(us));
      assert.deepStrictEqual(
        [Array.map(asked, Struct.get("key")), Array.map(questions, Struct.get("key"))],
        [["us_nexus", "us_purpose"], ["us_purpose"]],
      );
    }),
  );

  test.effect("is asked where staff register domains as well, who read the answer", () =>
    Effect.gen(function* () {
      yield* operation(World.addExtension(".us", { registrar: null }));
      yield* ask(own("permit", { required: "always", parameter: "permit" }));
      const { id } = yield* World.addCustomer();
      assert.strictEqual(yield* refusalOf(order(id, american, {})), "field_answer permit domains.0.answers.permit");
      yield* order(id, american, { permit: "DE12" });
      const domain = yield* World.onlyDomain;
      const { registryFields } = yield* inquiry(ofAccount(id)(Domains.view(domain.id)));
      assert.deepStrictEqual(
        Array.map(registryFields, ({ key, value }) => `${key} ${value}`),
        ["permit DE12"],
      );
    }),
  );

  test.effect("stays with a domain once it is not asked any more", () =>
    Effect.gen(function* () {
      yield* furnish;
      yield* ask(own("permit", { parameter: "permit" }));
      const { id } = yield* World.addCustomer();
      yield* order(id, american, { ...nonprofit, permit: "DE12" });
      yield* ask();
      const domain = yield* World.onlyDomain;
      assert.deepStrictEqual(domain.registryValues, valuesOf({ ...nonprofit, permit: "DE12" }));
      const { registryFields } = yield* inquiry(ofAccount(id)(Domains.view(domain.id)));
      assert.deepStrictEqual(Array.map(registryFields, Struct.get("key")), ["us_nexus", "us_purpose"]);
    }),
  );

  test.effect("has a pattern that can be read, and each question a key of its own", () =>
    Effect.gen(function* () {
      yield* furnish;
      const unreadable = own("permit", { shape: { _tag: "Line", most: 20, pattern: "(" } });
      assert.strictEqual(
        yield* refusalOf(ask(own("how"), unreadable)),
        "field_pattern_unreadable undefined questions.1.shape.pattern",
      );
      assert.deepStrictEqual((yield* inquiry(Extensions.questionsOf(us))).questions, []);

      const isTaken = Schema.is(SoundQuestions);
      assert.isTrue(isTaken({ questions: [own("how"), own("permit")] }));
      assert.isFalse(isTaken({ questions: [own("how"), unreadable] }));
      assert.isFalse(isTaken({ questions: [own("how"), own("how")] }));
      assert.isFalse(isTaken({ questions: [own("how", { parameter: "a b" })] }));
      assert.strictEqual(
        yield* refusalOf(operation(Extensions.ask(Extension.make(".example"), { questions: [] }))),
        "NotFound",
      );
    }),
  );
});
