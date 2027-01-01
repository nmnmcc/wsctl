import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { OwnLanguage } from "#domain/Language";
import { type MailText, putTogether, takenApart, withoutButtons } from "#domain/MailText";
import { TemplateName } from "#domain/Templates";
import { catalogs } from "#localization/Catalogs";

const values = (...all: ReadonlyArray<readonly [name: string, value: string, needs?: string]>) => ({
  _tag: "Values" as const,
  values: Array.map(all, ([name, value, needs = null]) => ({ name, value, needs })),
});
const text = (written: string) => ({ _tag: "Text" as const, text: written });
const link = { _tag: "Link" as const };
const button = (label: string, address: string) => ({ _tag: "Button" as const, label, address });

describe("The text of a mail", () => {
  it("is the same after it was taken apart and put together, for each mail of wsctl in every language", () => {
    for (const language of OwnLanguage.literals)
      for (const name of TemplateName.literals) {
        const { body } = catalogs[language].mail.draft[name];
        assert.strictEqual(putTogether(takenApart(body), language), body, `${language} ${name}`);
      }
  });

  it("has buttons with addresses of the operator, and leaves out one that is not finished", () => {
    const written = "It goes on.\n\n[Progress](https://status.example.com/a?b=1)";
    const parts = {
      title: "",
      sections: [text("It goes on."), button("Progress", "https://status.example.com/a?b=1")],
    };
    assert.deepStrictEqual(takenApart(written), parts);
    assert.strictEqual(putTogether(parts, "en"), written);
    const unfinished = [button("Progress", ""), button("", "https://status.example.com"), button("A", "example.com")];
    assert.strictEqual(putTogether({ title: "", sections: unfinished }, "en"), "");
    assert.strictEqual(withoutButtons(written), "It goes on.\n\nProgress\nhttps://status.example.com/a?b=1");
    // Within a sentence it is a text like any other.
    assert.strictEqual(withoutButtons("See [it](https://a.example) now."), "See [it](https://a.example) now.");
  });

  it("has its values by their names, and what is around them as it is", () => {
    const written = [
      "# Invoice {{invoice}}\r\n",
      "Dear {{name}},\n",
      "Due date: {{dueOn}}",
      "{{#reason}}",
      "Reason: {{reason}}",
      "{{/reason}}",
      "{{#domain}}Domain: {{domain}}{{/domain}}",
      "Renewal: {{renewsOn}}{{#price}} · {{price}}{{/price}}",
      "SSH: ssh {{username}}@{{server}}\n\n",
      "{{link}}\n",
      "{{signature}}",
    ];
    const parts: MailText = {
      title: "Invoice {{invoice}}",
      sections: [
        text("Dear {{name}},"),
        values(
          ["Due date", "{{dueOn}}"],
          ["Reason", "{{reason}}", "reason"],
          ["Domain", "{{domain}}", "domain"],
          ["Renewal", "{{renewsOn}}{{#price}} · {{price}}{{/price}}"],
          ["SSH", "ssh {{username}}@{{server}}"],
        ),
        link,
        text("{{signature}}"),
      ],
    };
    assert.deepStrictEqual(takenApart(Array.join(written, "\n")), parts);
    assert.deepStrictEqual(takenApart(putTogether(parts, "fr")), parts);
    assert.include(putTogether(parts, "ja"), "\n{{#reason}}\nReason：{{reason}}\n{{/reason}}\n");
  });

  it("takes nothing for a value that is one only at first sight", () => {
    for (const written of [
      "Please note: the service ends on {{endsOn}}.",
      "It is over. The reason: {{reason}}",
      "https://help.example/{{ticket}}",
      "{{invoice}}: {{balance}}",
      "Total: 12",
      "{{#invoices}}\nInvoice: {{invoice}}\n{{/invoices}}",
      "{{#domain}}\nDomain: {{domain}}\n\nExpiry: {{expiresOn}}\n{{/domain}}",
    ])
      assert.deepStrictEqual(takenApart(written), { title: "", sections: [text(written)] });
  });

  it("leaves out what is not filled in yet, and asks for the variable that a value names", () => {
    const sections = [
      values(["Due date", "{{dueOn}}"], ["Reason", ""], ["", ""], ["Paid", "{{paidOn}}", "dueOn"]),
      text("\n "),
    ];
    assert.strictEqual(
      putTogether({ title: " ", sections }, "en"),
      "Due date: {{dueOn}}\n{{#paidOn}}\nPaid: {{paidOn}}\n{{/paidOn}}",
    );
  });
});
