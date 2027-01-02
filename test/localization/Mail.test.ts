import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Record, Schema, String, Struct } from "effect";

import { OwnLanguage } from "#domain/Language";
import { titled } from "#domain/MailText";
import { ExpiryMessage, kinds, Purpose } from "#domain/Message";
import { countable, facts, keyed, lists, numbers, TemplateName, type Variable, variablesOf } from "#domain/Templates";
import { catalogs } from "#localization/Catalogs";
import { setup } from "#localization/catalogs/en/staff/setup";
import { written } from "#localization/Letters";
import { check, fill } from "#server/mail/Template";
import { load } from "#staff/Texts";

import { messagesIn } from "../support/languages.ts";

const all = Array.flatMap(messagesIn, ([language, messages]) =>
  Array.map(TemplateName.literals, (name) => ({
    language,
    messages,
    name,
    draft: messages.mail.draft[name],
    at: `${language} ${name}`,
  })),
);

/** Facts that can be found again in a text. */
const marks = Record.map(setup.mails.short, (_, variable) => `<${variable}>`);

/** The same where there is one of what can be several, or more. */
const inNumber = (told: typeof marks, number: (typeof numbers)[number]) => ({
  ...told,
  [number]: Struct.pick(told, countable),
});

/** What a message knows that only words of the operator say. */
const forOperators: Partial<Record<TemplateName, ReadonlyArray<Variable>>> = {
  ChargeAhead: ["description"],
  InvoiceOverdue: ["notice"],
  PayMethodEnding: ["description"],
  ServiceWelcome: ["password"],
};

/** What a message may lack. */
const optional = (name: TemplateName): ReadonlyArray<Variable> => {
  if (name === "StaffFailure") return ["subject"];
  if (name === "InvoiceOverdue") return ["suspendOn"];
  if (name === "SuspensionMoved") return ["day"];
  if (name === "QuoteAccepted") return ["deposit", "rest", "restOn"];
  if (name === "StaffEvent") return ["details", "link"];
  if (name === "OrderConfirmation" || name === "QuoteDelivered" || kinds[name] === "support") return ["link"];
  if (Schema.is(ExpiryMessage)(name)) return ["link"];
  if (kinds[name] === "domain") return ["expiresOn"];
  return kinds[name] === "product"
    ? ["domain", "ip", "nameservers", "password", "resumesOn", "server", "username"]
    : [];
};

describe("The templates of mails", () => {
  it.effect("refer to nothing but what their message has", () =>
    Effect.forEach(all, ({ draft, name }) => check(draft, variablesOf(name)), { discard: true }),
  );

  it("tell every fact in every language, unless it is only there for words of the operator", () => {
    for (const [{ at, draft, name }, number] of Array.cartesian(all, numbers)) {
      const text = fill(`${draft.subject}\n${draft.body}`, inNumber(marks, number));
      // A list says what a fact says as well, in the words of the operator, who also has custom fields.
      const said = Array.filter(
        facts[name],
        (fact) =>
          !(fact in lists) && !Array.contains<Variable>(keyed, fact) && !Array.contains(forOperators[name] ?? [], fact),
      );
      for (const fact of said) assert.include(text, marks[fact], at);
      assert.notInclude(text, "{{", at);
      // Whoever is a customer is greeted, if not by whoever writes. Staff want to see at once what it is about.
      const [begins] = String.split("\n\n")(String.trim(titled(draft.body).body));
      assert.strictEqual(begins === "{{greeting}}", kinds[name] !== "staff" && !Array.contains(written, name), at);
      assert.notInclude(text, marks.signature, at);
    }
  });

  it("name what each mail is about in its subject", () => {
    for (const { at, draft, name } of all) {
      const has = (fact: Variable) => Array.contains<Variable>(facts[name], fact);
      const needed = Array.filter(["invoice", "order", "quote", "domain", "names"] as const, (variable) => {
        // The invoice for a domain or a service is only among the values, as is the domain of a service for other names.
        if (variable === "invoice" && (has("domain") || has("product"))) return false;
        return has(variable) && !(variable === "domain" && has("names"));
      });
      for (const variable of needed) assert.include(fill(draft.subject, marks), marks[variable], at);
    }
  });

  it("speak of a payment that is due only where there is something to pay", () => {
    for (const { at, draft, messages, name } of all) {
      const isAboutMoney = Array.some(["balance", "deposit", "total"] as const, (fact) =>
        Array.contains<Variable>(facts[name], fact),
      );
      if (!isAboutMoney) assert.notInclude(draft.body, messages.document.dueOn, at);
    }
  });

  it("say nothing of what is not there", () => {
    for (const { at, draft, name } of all) {
      // From where somebody came is not known everywhere.
      const lacking = [...optional(name), "origin"];
      const left = Record.map(marks, (mark, variable) => (Array.contains(lacking, variable) ? "" : mark));
      const text = fill(`${draft.subject}\n${draft.body}`, inNumber(left, "several"));
      // A label without what it is for, or the traces of a sentence that was left out.
      assert.notMatch(text, /[:：]( *\n\s*(?![\s<])|\s*(<signature>|$))/, at);
      assert.notMatch(text, / {2}|\( *\)|（）| [.,;](\s|$)/, at);
    }
  });

  it("are not left in English", () => {
    for (const { at, draft, language, name } of all) {
      const { body, subject } = catalogs.en.mail.draft[name];
      if (language === "en") continue;
      // A mail may have nothing but variables, and some words are the same in two languages, but not all of a mail.
      const said = `${subject}\n${body}`;
      if (/\p{L}/u.test(String.replaceAll(/{{[#^/]?\w+}}/g, "")(said)))
        assert.notStrictEqual(`${draft.subject}\n${draft.body}`, said, at);
    }
  });

  it("say how long a link or a code that lets someone in works", () => {
    const passing = [
      "AccountCode",
      "AccountInvitation",
      "Invitation",
      "PhoneCode",
      "ResetPassword",
      "SignInCode",
      "StaffInvitation",
    ] as const;
    for (const { at, draft, name } of all) {
      if (Array.contains<TemplateName>([...passing, "ServicePassword", "VerifyEmail"], name))
        assert.include(draft.body, "{{until}}", at);
    }
  });

  it.effect("have a name of its own for every message, and for all that a mail can say", () =>
    Effect.forEach(
      OwnLanguage.literals,
      (language) =>
        Effect.gen(function* () {
          const { title } = catalogs[language].mail;
          const messages = Struct.keys(title);
          assert.strictEqual(
            Array.dedupe(Array.map(messages, (name) => title[name])).length,
            messages.length,
            language,
          );
          const { texts } = yield* Effect.promise(load[language]);
          for (const purpose of Purpose.literals) {
            const names = Array.map(variablesOf(purpose), (variable) => texts.setup.mails.short[variable]);
            const twice = Array.filter(names, (name) => Array.countBy(names, (other) => other === name) > 1);
            assert.deepStrictEqual(twice, [], `${language} ${purpose}`);
          }
        }),
      { discard: true },
    ),
  );
});
