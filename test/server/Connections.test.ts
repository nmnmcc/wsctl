import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Redacted, Ref, Schema } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import { type Connection, ConnectionView, daysShown } from "#domain/Connections";
import { Finding } from "#domain/Health";
import { Destination, unconditional } from "#domain/Hooks";
import type { MailAccountInput } from "#domain/MailAccounts";
import { type Merchant, ModuleName, type ModuleSettings } from "#domain/Modules";
import { Email } from "#domain/Text";
import * as Connections from "#server/Connections";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Health from "#server/Health";
import * as Hooks from "#server/hooks/Hooks";
import * as MailAccounts from "#server/MailAccounts";
import * as Modules from "#server/Modules";
import { inquiry, Office, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import * as SetupState from "#server/SetupState";
import * as Systems from "#server/Systems";

import { addAdmin, asAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const list = inquiry(Connections.list);

const nameOf = ({ what }: ConnectionView): string =>
  what._tag === "Module" ? what.name : what._tag === "Mail" ? what.address : what.name;

/** Every connection with its state, in the order of the list. */
const states = Effect.map(
  list,
  Array.map((one) => [nameOf(one), one.state]),
);
const of = (name: string) =>
  Effect.flatMap(list, (all) => Effect.fromOption(Array.findFirst(all, (one) => nameOf(one) === name)));
/** How often it worked and how often not on each of the last days, with today at the end. */
const lately = (name: string, days: number) =>
  Effect.map(of(name), (one) => Array.map(Array.takeRight(one.days, days), ({ failed, worked }) => [worked, failed]));

const registrar: Connection = { _tag: "Module", kind: "registrar", name: "namesilo" };
const fail = (isSo: boolean) =>
  World.Outside.use(({ trouble }) => Ref.set(trouble, isSo ? World.unreachable : undefined));

const addHook = operation(
  Hooks.add({
    name: "Accounting",
    enabled: true,
    events: ["InvoicePaid"],
    conditions: unconditional,
    withContact: false,
    language: "en",
    destination: Destination.make({ _tag: "Program", url: "https://program.example/events" }),
  }),
);
const saveTransfer = (enabled: boolean) =>
  Payments.saveGateway({ name: "banktransfer", enabled, settings: World.bankAccount });
const address = Email.make("desk@example.com");
const sendGrid: MailAccountInput = {
  address,
  service: { _tag: "SendGrid" },
  departmentId: null,
  sends: true,
  secretEndsOn: null,
  readEvery: 2,
  dkimSelector: null,
  secret: Redacted.make("key"),
};
const addMails = MailAccounts.add(sendGrid);

/** The log has the time of the database, which knows nothing of the days of a test. So these calls say theirs. */
const calling = (module: string, response: string) =>
  operation(
    Effect.gen(function* () {
      const { now: createdAt } = yield* Office;
      const writer = yield* Writer;
      const call = { module, action: "charge", request: "", response, failed: response !== "" };
      yield* writer.insert(tables.moduleLogs).values({ ...Modules.nothing, ...call, createdAt });
    }),
  );

/** Has Stripe say whose the account is, or nothing of that. */
const as = (merchant: Merchant | null) => World.stripeWith({ merchant: Effect.succeed(merchant) });

const isOn = (name: ModuleName) =>
  Effect.map(inquiry(Connections.account("gateway", name)), ({ account }) => account.enabled);

layer(World.layer, { buildPerTest: true })("The connections", (test) => {
  test.effect("are broken if nobody answers, and not if the answer is no", () =>
    Effect.gen(function* () {
      const all = yield* list;
      yield* Schema.decodeEffect(Schema.toType(Schema.Array(ConnectionView)), { onExcessProperty: "error" })(all);
      assert.deepStrictEqual(yield* states, [
        ["stripe", "good"],
        ["namesilo", "good"],
        ["resellerclub", "good"],
      ]);
      const stripe = yield* of("stripe");
      assert.lengthOf(stripe.days, daysShown.inList);
      assert.strictEqual(stripe.days.at(-1)?.day, World.begin);

      yield* World.setDay("2025-01-16");
      yield* calling("stripe", "Refused: The card was declined.");
      assert.deepStrictEqual(yield* lately("stripe", 1), [[1, 0]]);
      World.isWith(yield* of("stripe"), { state: "good", trouble: null, succeededAt: stripe.succeededAt });

      yield* calling("resellerclub", "");
      yield* World.setDay("2025-01-17");
      yield* calling("resellerclub", "Unreachable: No answer.");
      World.isWith((yield* list)[0], { state: "failing", trouble: "Unreachable: No answer." });
      assert.deepStrictEqual((yield* states)[0], ["resellerclub", "failing"]);
      assert.deepStrictEqual(yield* lately("resellerclub", 2), [
        [1, 0],
        [0, 1],
      ]);
      yield* World.setDay("2025-01-18");
      yield* calling("resellerclub", "");
      World.isWith(yield* of("resellerclub"), { state: "good", trouble: null });
    }),
  );

  test.effect("can be tested, whether they are on or off, and the list tells what that has shown", () =>
    Effect.gen(function* () {
      const reseller: Connection = { ...registrar, name: "resellerclub" };
      yield* World.setDay("2025-01-16");
      yield* fail(true);
      World.isWith(yield* Connections.test(reseller), { _tag: "Fails" });
      const { standing } = yield* inquiry(Connections.account("registrar", ModuleName.make("resellerclub"))).pipe(
        asAdmin(yield* addAdmin("Dora")),
      );
      World.isWith(standing?.test?.steps[0], { step: "access", trouble: standing?.test?.trouble ?? null });
      assert.deepStrictEqual((yield* states)[0], ["resellerclub", "failing"]);
      yield* World.setDay("2025-01-17");
      yield* fail(false);
      assert.deepStrictEqual(yield* Connections.test(reseller), { _tag: "Works" });
      World.isWith(yield* of("resellerclub"), { state: "good", trouble: null });
      // What is left there was asked as well, and the log has that at the time of the database. The test has its own day.
      assert.deepStrictEqual(yield* lately("resellerclub", 2), [
        [0, 1],
        [1, 0],
      ]);

      // Nothing can be asked about payments by bank transfer, so nothing is said to work.
      const transfer: Connection = { _tag: "Module", kind: "gateway", name: "banktransfer" };
      World.isWith(yield* Effect.flip(Connections.test(transfer)), { _tag: "NotFound" });
      yield* saveTransfer(true);
      World.isWith(yield* of("banktransfer"), { state: "on", succeededAt: null });
      assert.notInclude(
        Array.map(yield* inquiry(Systems.list), ({ what }) => (what._tag === "Module" ? what.name : what._tag)),
        "banktransfer",
      );
      yield* saveTransfer(false);
      assert.deepStrictEqual(yield* Connections.test(transfer), { _tag: "Untried" });
      World.isWith(yield* of("banktransfer"), { state: "off", succeededAt: null });
    }),
  );

  test.effect("work again once other settings are saved, for these are tested", () =>
    Effect.gen(function* () {
      yield* World.setDay("2025-01-16");
      yield* fail(true);
      yield* Connections.test(registrar);
      const save = Modules.save("registrar", {
        name: "namesilo",
        enabled: true,
        settings: { apiKey: Redacted.make("other"), sandbox: false },
      });
      World.isWith(yield* Effect.flip(save), { _tag: "ModuleError" });
      yield* World.setDay("2025-01-17");
      assert.strictEqual((yield* of("namesilo")).state, "failing");
      yield* fail(false);
      yield* save;
      assert.strictEqual((yield* of("namesilo")).state, "good");
    }),
  );

  test.effect("are tested every day, without a mail or a message to anybody", () =>
    Effect.gen(function* () {
      yield* addHook;
      const mail = yield* addMails;
      yield* Payments.saveGateway({ name: "stripe", enabled: false, settings: {} });
      yield* World.setDay("2025-01-16");
      yield* World.Outside.use(({ letters }) => Ref.set(letters, []));
      yield* fail(true);
      // Two registrars and the mail account, for the payment provider is off.
      assert.strictEqual(yield* Connections.testAll, 3);
      assert.deepStrictEqual(yield* states, [
        ["namesilo", "failing"],
        ["resellerclub", "failing"],
        [address, "failing"],
        ["stripe", "off"],
        ["Accounting", "unused"],
      ]);
      const seen = yield* inquiry(SetupState.view).pipe(asAdmin(yield* addAdmin("Ada")));
      assert.strictEqual(seen.broken, 3, "the menu says the same as the list");

      yield* World.setDay("2025-01-17");
      yield* fail(false);
      yield* World.dailyWork;
      assert.isEmpty(Array.filter(yield* states, ([, state]) => state === "failing"));
      assert.deepStrictEqual(yield* lately(address, 2), [
        [0, 1],
        [1, 0],
      ]);
      assert.isEmpty(yield* World.Outside.use(({ letters }) => Ref.get(letters)));

      // The one who asks for a single one gets a mail from it.
      const tested = yield* Connections.test({ _tag: "Mail", id: mail }).pipe(asAdmin(yield* addAdmin("Ben")));
      assert.deepStrictEqual(tested, { _tag: "Works" });
      assert.lengthOf(yield* World.Outside.use(({ letters }) => Ref.get(letters)), 1);
      const steps = Effect.map(inquiry(Connections.mail(mail)), ({ standing }) =>
        Array.map(standing.test?.steps ?? [], ({ step, trouble }) => [step, trouble === null]),
      );
      assert.deepStrictEqual(yield* steps, [
        ["send", true],
        ["mail", true],
      ]);
      // What comes after the step that did not work is not tried any more.
      yield* World.setDay("2025-01-18");
      yield* fail(true);
      yield* Connections.test({ _tag: "Mail", id: mail }).pipe(asAdmin(yield* addAdmin("Cleo")));
      assert.deepStrictEqual(yield* steps, [["send", false]]);
    }),
  );

  test.effect("say two weeks before that a secret of theirs ends, until they have another one", () =>
    Effect.gen(function* () {
      const id = yield* addMails;
      const { secret, ...account } = { ...sendGrid, secretEndsOn: CalendarDate.make("2025-02-01") };
      yield* MailAccounts.edit(id, account);
      World.isWith(yield* of(address), { state: "good", secretEndsOn: "2025-02-01" });
      const told = Effect.map(inquiry(Health.state), ({ findings }) =>
        Array.filter(findings, Finding.guards.SecretEnding),
      );
      assert.isEmpty(yield* told);

      yield* World.setDay("2025-01-18");
      assert.strictEqual((yield* of(address)).state, "ending");
      const finding = Finding.cases.SecretEnding.make({
        connection: { _tag: "Mail", id },
        name: address,
        endsOn: account.secretEndsOn,
        hasEnded: false,
      });
      assert.deepStrictEqual(yield* told, [finding]);
      yield* World.setDay("2025-02-02");
      assert.deepStrictEqual(yield* told, [{ ...finding, hasEnded: true }]);
      const { secrets } = yield* inquiry(Connections.mail(id));
      World.isWith(secrets[0], { name: "secret", endsOn: "2025-02-01" });

      yield* MailAccounts.edit(id, { ...account, secret, secretEndsOn: null, readEvery: 2, dkimSelector: null });
      assert.strictEqual((yield* of(address)).state, "good");
      assert.isEmpty(yield* told);
    }),
  );

  test.effect("know the end of a secret that is replaced alone", () =>
    Effect.gen(function* () {
      yield* World.setDay("2025-01-16");
      yield* Modules.replaceSecret("registrar", ModuleName.make("namesilo"), "apiKey", {
        value: Redacted.make("another"),
        former: "now",
        endsOn: CalendarDate.make("2025-01-20"),
      });
      World.isWith(yield* of("namesilo"), { state: "ending", secretEndsOn: "2025-01-20" });
    }),
  );

  test.effect("stay with one account at a payment provider when a secret is replaced", () =>
    Effect.gen(function* () {
      const name = ModuleName.make("stripe");
      const [hosting, studio] = [
        { id: "acct_1", name: "Aoi Hosting" },
        { id: "acct_2", name: "Aoi Studio" },
      ];
      const restrictedKey = Redacted.make("rk_another");
      const replace = Modules.replaceSecret("gateway", name, "restrictedKey", {
        value: restrictedKey,
        former: "now",
        endsOn: null,
      });
      const merchant = Effect.map(inquiry(Connections.account("gateway", name)), ({ account }) => account.merchant);
      // As long as nobody has said whose it is, any is taken.
      assert.isNull(yield* merchant);
      yield* replace.pipe(as(hosting));
      assert.strictEqual(yield* merchant, "Aoi Hosting");
      const refusal = { _tag: "Refused", rule: "merchant_differs", detail: "Aoi Studio" };
      World.isWith(yield* Effect.flip(replace.pipe(as(studio))), refusal);
      // A key that may not see it says nothing against it, and what was known stays so.
      yield* replace.pipe(as(null));
      World.isWith(yield* Effect.flip(replace.pipe(as(studio))), refusal);

      // Whoever changes all of the settings means it.
      const settings = { restrictedKey, webhookSecret: Redacted.make("whsec"), keepMethods: true, publishableKey: "" };
      yield* Payments.saveGateway({ name, enabled: true, settings }).pipe(as(studio));
      assert.strictEqual(yield* merchant, "Aoi Studio");
      yield* Connections.test({ _tag: "Module", kind: "gateway", name }).pipe(as(studio));
      const { standing } = yield* inquiry(Connections.account("gateway", name));
      assert.deepStrictEqual(
        Array.map(standing?.test?.steps ?? [], ({ said, step }) => [step, said]),
        [
          ["access", null],
          ["account", { _tag: "Text", text: "Aoi Studio" }],
        ],
      );
      // One that is not in use is not asked, so that nobody knows whose another key is.
      yield* Payments.saveGateway({ name, enabled: false, settings });
      assert.strictEqual(yield* merchant, "Aoi Studio");
      const other = { ...settings, restrictedKey: Redacted.make("rk_third") };
      yield* Payments.saveGateway({ name, enabled: false, settings: other });
      assert.isNull(yield* merchant);
    }),
  );

  test.effect("can be tested as somebody has just filled them in, and nothing of that is stored", () =>
    Effect.gen(function* () {
      const name = ModuleName.make("stripe");
      const merchant = { id: "acct_1", name: "Aoi Hosting" };
      const attempt = (values: ModuleSettings) => Connections.attempt("gateway", name, values).pipe(as(merchant));
      const settings = {
        restrictedKey: Redacted.make("rk_another"),
        webhookSecret: Redacted.make("whsec"),
        keepMethods: true,
      };
      const before = yield* inquiry(Connections.account("gateway", name));
      const { steps, trial } = yield* attempt({ ...settings, publishableKey: "" });
      assert.deepStrictEqual(trial, { _tag: "Works" });
      assert.deepStrictEqual(
        Array.map(steps, ({ said, step }) => [step, said]),
        [
          ["access", null],
          ["account", { _tag: "Text", text: "Aoi Hosting" }],
        ],
      );
      assert.deepStrictEqual(yield* inquiry(Connections.account("gateway", name)), before);
      // What the form leaves out of the secrets is what is stored.
      World.isWith((yield* attempt({ keepMethods: true, publishableKey: "" })).trial, { _tag: "Works" });

      yield* fail(true);
      const reseller = Connections.attempt("registrar", ModuleName.make("resellerclub"), {});
      World.isWith((yield* reseller).trial, { _tag: "Fails" });
      yield* fail(false);
      World.isWith(yield* Effect.flip(Connections.attempt("registrar", ModuleName.make("nobody"), {})), {
        _tag: "NotFound",
      });
    }),
  );

  test.effect("of several payment providers are saved together, and what is wrong with one says where", () =>
    Effect.gen(function* () {
      const [bank, mollie] = [ModuleName.make("banktransfer"), ModuleName.make("mollie")];
      const save = Payments.saveGateways({
        [bank]: { enabled: true, settings: World.bankAccount },
        [mollie]: { enabled: true, settings: { keepMethods: false } },
      });
      World.isWith(yield* Effect.flip(save), {
        _tag: "Refused",
        rule: "module_settings_incomplete",
        part: "mollie.settings.apiKey",
      });
      assert.isTrue(yield* isOn(bank));
      assert.isFalse(yield* isOn(mollie));
    }),
  );

  test.effect("are hooks as well, which are known by what they send", () =>
    Effect.gen(function* () {
      const { id } = yield* addHook;
      World.isWith(yield* of("Accounting"), { state: "unused", succeededAt: null });
      assert.deepStrictEqual(yield* Connections.test({ _tag: "Hook", id }), { _tag: "Sent" });
      yield* World.work;
      const accounting = yield* of("Accounting");
      assert.deepStrictEqual(accounting.what, { _tag: "Hook", id, name: "Accounting", channel: "Program" });
      assert.strictEqual(accounting.state, "good");
      assert.isNotNull(accounting.succeededAt);
      yield* operation(
        Effect.flatMap(Office, ({ now: createdAt }) =>
          Writer.use((writer) => writer.update(tables.hookDeliveries).set({ createdAt })),
        ),
      );
      assert.deepStrictEqual(yield* lately("Accounting", 1), [[1, 0]]);
      // A day on which it took three tries was none without failures, whatever comes of the next one.
      const at = yield* DateTime.now;
      const failed = { at, took: 5, status: 500, answer: "Fault" };
      yield* operation(
        Writer.use((writer) =>
          writer.update(tables.hookDeliveries).set({ status: "waiting", attempts: [failed, failed, failed] }),
        ),
      );
      assert.deepStrictEqual(yield* lately("Accounting", 1), [[0, 3]]);
    }),
  );
});
