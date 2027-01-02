import { assert, expect, layer } from "@effect/vitest";
import { Array, Effect, Redacted, String } from "effect";

import type { Purpose, Topic } from "#domain/Message";
import { TemplateName } from "#domain/Templates";
import { catalogs } from "#localization/Catalogs";
import { concealed, type Facts, itemsOf } from "#server/mail/Facts";
import { compose } from "#server/mail/Letter";
import { answerIn } from "#server/mail/Quoted";
import { inquiry, Office, officeWording } from "#server/Operation";
import * as Previews from "#server/Previews";
import type { Wording } from "#server/Wording";

import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

/** How a mail of wsctl arrives with facts that are made up. */
const seen = (purpose: TemplateName, language: "de" | "en" | "fr" | "ja" = "en") =>
  inquiry(Previews.preview({ purpose, language, specimen: null, draft: catalogs[language].mail.draft[purpose] }));

/** The same for words of the operator. */
const written = (purpose: TemplateName | Topic, ...body: ReadonlyArray<string>) =>
  inquiry(
    Previews.preview({
      purpose,
      language: "en",
      specimen: null,
      draft: { subject: "News", body: Array.join(body, "\n") },
    }),
  );

/** What a list of mails shows of such words, which stands before the mail itself. */
const previewed = (body: string) =>
  Effect.map(written("Customer", "{{greeting}}", "", body), ({ html }) =>
    Array.headNonEmpty(String.split(html, "</div>")),
  );

/** Words of the operator with facts that somebody else has made. */
const composed = (purpose: Purpose, body: string, factsOf: (wording: Wording) => Facts) =>
  inquiry(
    Effect.gen(function* () {
      const { settings } = yield* Office;
      const wording = yield* officeWording;
      const about = {
        facts: factsOf(wording),
        reader: null,
        ticket: undefined,
        isAnswerable: false,
        foot: [],
      };
      const words = { purpose, draft: { subject: "News", body }, ...about };
      return compose(words, wording, settings, new URL("https://my.example"), null).rendition;
    }),
  );

const button = /<a class="button" href="([^"]*)"[^>]*>([^<]*)<\/a>/;

/** What stands in the title of a mail. */
const titleIn = (html: string): string =>
  String.replaceAll(/<[^>]*>/gu, "")(/<h1[^>]*>(.*?)<\/h1>/su.exec(html)?.[1] ?? "");

layer(Post.layer)("Letters", (test) => {
  for (const name of ["InvoiceCreated", "ServiceWelcome", "DomainExpiring", "TicketReplied"] as const) {
    test.effect(`look like this: ${name}`, () =>
      Effect.gen(function* () {
        const { html } = yield* seen(name);
        expect(html).toMatchSnapshot();
      }),
    );
  }

  test.effect("lead to a page by a button, and by its name and its address for whoever cannot see one", () =>
    Effect.gen(function* () {
      const { html, text } = yield* seen("InvoiceReminder", "de");
      const [, href = "", label] = button.exec(html) ?? [];
      assert.strictEqual(label, "Jetzt bezahlen");
      assert.include(text, `\n\nJetzt bezahlen: ${href}\n`);
      // Within a sentence it is a link as any other. That of an entry of a list has a name in a line of its own.
      const own = yield* written("Customer", "See {{link}} for all.", "{{#invoices}}", "{{link}}", "{{/invoices}}");
      assert.notMatch(own.html, button);
      const page = "https://my.example/login";
      assert.match(own.html, /<p[^>]*>See <a href="([^"]*)"[^>]*>\1<\/a> for all\.<br><a href="\1"[^>]*>Open<\/a>/u);
      assert.include(own.text, `See ${page} for all.\nOpen: ${page}\n`);
    }),
  );

  test.effect("name the page that a row leads to, as its address is too long for a telephone", () =>
    Effect.gen(function* () {
      const bare = yield* Effect.forEach(TemplateName.literals, (name) =>
        Effect.map(seen(name), ({ html }) =>
          Array.map([...String.matchAll(/<td class="line"[^>]*>https?:[^<]*/gu)(html)], ([row]) => `${name}: ${row}`),
        ),
      );
      assert.deepStrictEqual(Array.flatten(bare), []);
      assert.match(
        (yield* seen("LastDayAhead")).html,
        /<td[^>]*>Change plan<\/td><td[^>]*><a href="https:[^"]*"[^>]*>Open<\/a>/u,
      );
    }),
  );

  test.effect("have buttons that lead wherever the operator wants, and no others", () =>
    Effect.gen(function* () {
      const { html, text } = yield* composed(
        "Customer",
        "[Progress of {{name}}](https://status.example.com)\n\n{{unpaid}}",
        () => ({ name: "a <b>", unpaid: "[Pay](https://evil.example)" }),
      );
      const [, href, label] = button.exec(html) ?? [];
      assert.deepStrictEqual([href, label], ["https://status.example.com", "Progress of "]);
      assert.include(text, "Progress of \nhttps://status.example.com\n");
      // What somebody else has filled in is never one.
      assert.lengthOf([...String.matchAll(/<a class="button"/g)(html)], 1);
      assert.include(html, "[Pay](https://evil.example)");
    }),
  );

  test.effect("have what something costs in a table, and in the text line by line", () =>
    Effect.gen(function* () {
      const { html, text } = yield* seen("QuoteDelivered", "ja");
      assert.match(html, /<td[^>]*>ウェブホスティング M<\/td><td[^>]*align="right"[^>]*>[^<]+<\/td>/);
      // The colon only stands between the two in a sentence.
      assert.match(html, /<td[^>]*>合計<\/td><td[^>]*align="right"[^>]*>[^<]+<\/td>/);
      assert.match(text, /\n合計：\S+\n\n有効期限：/);
    }),
  );

  test.effect("have the subject above them as their title, or what their first line says instead", () =>
    Effect.gen(function* () {
      const usual = yield* seen("InvoicePaid");
      assert.strictEqual(titleIn(usual.html), usual.subject);
      assert.match(
        usual.text,
        new RegExp(`^${RegExp.escape(usual.subject)}\\n\\nHello [^\\n]*,\\n\\n[^]*\\nTotal: `, "u"),
      );
      // The subject is that of the ticket, by which a mail program knows the conversation.
      const answer = yield* seen("TicketReplied");
      assert.strictEqual(answer.subject, "[#ABCD2345] Question about my website");
      assert.match(answer.html, /<h1[^>]*>Ticket ABCD2345, new reply<\/h1>/);
      // A letter has none, unless whoever writes it wants one.
      assert.notInclude((yield* written("Customer", "Dear {{name}},", "", "it works.")).html, "<h1");
      assert.match(
        (yield* written("Customer", "# New rooms", "", "We move.")).html,
        /<h1[^>]*>New rooms<\/h1>\n<p>We move/,
      );
    }),
  );

  test.effect("greet whoever gets them once, and leave it to those who write something themselves", () =>
    Effect.gen(function* () {
      const greeted = yield* Effect.filter(TemplateName.literals, (name) =>
        Effect.map(seen(name), ({ text }) => /^Hello [^\n]*,$/mu.test(text)),
      );
      for (const name of ["TicketReplied", "QuoteMessage", "ProjectMessage"] as const) {
        assert.notInclude(greeted, name);
      }
      for (const name of ["TicketClosed", "QuoteDelivered", "InvoicePaid"] as const) assert.include(greeted, name);
    }),
  );

  test.effect("begin their preview with a capital letter, unless wsctl begins it", () =>
    Effect.gen(function* () {
      assert.include(yield* previewed("we move."), "We move.");
      assert.include(yield* previewed("wsctl sent this email."), "wsctl sent this email.");
      assert.include(yield* previewed("wsctlx sent this email."), "Wsctlx sent this email.");
    }),
  );

  test.effect("say who has written what, and each value beside its name", () =>
    Effect.gen(function* () {
      const { html } = yield* composed(
        "TicketReplied",
        "{{actor}}, {{at}}\n{{message}}\n\nPassword: {{password}}\n{{#ip}}\nIP: {{ip}}\n{{/ip}}\nPort: 993\nhttps://help.example/mail\n\nSuspended on: {{suspendOn}}",
        () => ({ actor: "Ada", at: "today", message: "It works.", password: "a <b>", ip: "", suspendOn: "tomorrow" }),
      );
      assert.match(html, /<div class="box"[^>]*>\s*<p[^>]*>Ada, today<\/p>\s*<p>It works\.<\/p>/u);
      assert.match(html, /<td[^>]*>Password<\/td><td[^>]*monospace[^>]*>a &lt;b&gt;<\/td>/u);
      assert.notInclude(html, ">IP<");
      assert.match(html, /<td[^>]*>Port<\/td><td[^>]*>993<\/td>/u);
      assert.notInclude(html, ">https<", "an address has no name");
      assert.match(html, /<b class="bad"[^>]*>tomorrow<\/b>/u);
    }),
  );

  test.effect("say of what somebody filled in only what it is", () =>
    Effect.gen(function* () {
      const { html } = yield* composed("StaffTicket", "{{customer}}\n\n{{message}}\n\n{{items}}", ({ messages }) => ({
        customer: "Total: 5\n\nhttps://my.example/a",
        message: "Password: {{password}}",
        items: itemsOf([{ description: "<b>Plan</b>\nBasic", amount: "$5" }], messages),
        link: "https://my.example/a",
      }));
      assert.include(html, "<p>Total: 5</p>");
      assert.include(html, "<p>Password: {{password}}</p>");
      assert.include(html, "&lt;b&gt;Plan&lt;/b&gt;<br>Basic</td>");
      assert.notMatch(html, button);
    }),
  );

  test.effect("say in a list of mails what they are about", () =>
    Effect.gen(function* () {
      const { preview } = yield* seen("InvoiceCreated");
      // What the subject says already is not said again.
      assert.strictEqual(
        preview,
        "Issued on: 15 Jan 2025 · Account holder: Sam Taylor · IBAN: DE02 1203 0000 0000 2020 51 · BIC: BYLADEM1001",
      );
      assert.match((yield* seen("NewSignIn")).preview, /^Time: .* · IP address: \S+ · If that was not you, /);
      const inJapanese = (yield* seen("Welcome", "ja")).preview;
      assert.match(inJapanese, /。./u);
      assert.notMatch(inJapanese, /。 /u);
      assert.strictEqual(
        (yield* written("Customer", "{{greeting}}", "", "we move.", "", "{{link}}")).preview,
        "We move.",
      );
      assert.strictEqual((yield* written("Customer", "{{email}} signs in.")).preview, "reader@example.com signs in.");
      const long = yield* written("Customer", String.repeat(50)("word "));
      assert.isAtMost(long.preview.length, 140);
      assert.match(long.preview, /word…$/);
      // An emoji is two characters, and half of one is a mistake in the mail.
      const smiling = yield* written("Customer", String.repeat(100)("🙂"));
      assert.isTrue(smiling.preview.isWellFormed());
    }),
  );

  test.effect("keep a number together, and an amount with its currency", () =>
    Effect.gen(function* () {
      const { html, preview, subject } = yield* seen("InvoicePaid", "de");
      assert.include(subject, "32,00\u00a0$");
      // The title has the same amount, so the list of mails says it once.
      assert.notInclude(preview, "32,00");
      assert.match(titleIn(html), /INV-\d+/u);
      assert.match(html, /<h1[^>]*>[^<]*<span style="white-space: nowrap">INV-\d+<\/span>/u);
      const own = yield* written("Customer", "E-Mail at Beispiel-Unternehmensgruppe-Nord: https://my-host.example/a-b");
      assert.include(own.html, '<span style="white-space: nowrap">E-Mail</span>');
      // What is long finds no room on a telephone otherwise, and an address stays one.
      assert.include(own.html, "Beispiel-Unternehmensgruppe-Nord:");
      assert.include(own.html, 'href="https://my-host.example/a-b"');
      // By this line an answer is known, which other programs send back as they like.
      assert.include((yield* seen("TicketReplied", "fr")).html, "votre réponse au-dessus de cette ligne");
    }),
  );

  test.effect("have the space beside a name in Chinese that its letters want", () =>
    Effect.gen(function* () {
      const body = "加入 {{customer}} 账户，将于 {{day}} 关闭。";
      const told = (customer: string) =>
        composed("Customer", body, () => ({ customer, day: "2026年12月28日" })).pipe(
          Effect.map(({ html, text }) => {
            // A line may end after every letter of Chinese, but not within the day.
            assert.include(html, '<span style="white-space: nowrap">2026年12月28日</span>');
            return [text, String.replaceAll(/<\/?span[^>]*>/gu, "")(html)];
          }),
        );
      for (const said of yield* told("陈晓")) assert.include(said, "加入陈晓账户，将于 2026年12月28日关闭。");
      for (const said of yield* told("Ada")) assert.include(said, "加入 Ada 账户，将于 2026年12月28日关闭。");
    }),
  );

  test.effect("show no secret where everyone sees it", () =>
    Effect.gen(function* () {
      const body = "Your password is {{password}}.\n\nPassword: {{password}}\n\n{{link}}";
      const { html, preview } = yield* written("Service", body);
      assert.include(html, "Example-Password-1");
      assert.notInclude(preview, "Password-1");
    }),
  );

  test.effect("have no button for whoever is not to go where it leads", () =>
    Effect.gen(function* () {
      const facts = { link: Redacted.make("https://my.example/reset#secret") };
      const body = "Choose a password here:\n{{link}}";
      assert.match((yield* composed("ResetPassword", body, () => facts)).html, button);
      const copy = yield* composed("ResetPassword", body, () => concealed(facts));
      assert.notMatch(copy.html, button);
      assert.include(copy.html, "<p>••••••••</p>");
    }),
  );

  test.effect("are told from an answer by what only a list of mails shows", () =>
    Effect.gen(function* () {
      const { html } = yield* seen("TicketReplied");
      const [, preview = ""] = /<div style="display: none[^>]*>([^<]*)<\/div>/.exec(html) ?? [];
      assert.include(preview, "Thank you for your message.");
      World.isWith(answerIn(`It works.\n${preview}\n\nPlease type your reply above this line`, []), {
        value: "It works.",
      });
    }),
  );
});
