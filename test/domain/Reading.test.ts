/** The command that reads another system, as a page shows it to be copied. */
import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { ModuleName, type Words } from "#domain/Modules";
import { type SystemView, readingCommand, readingExtras } from "#domain/Reading";

const field = (
  name: string,
  input: SystemView["fields"][number]["input"],
  label: string,
  { hint = null, isRequired = true }: { readonly hint?: string | null; readonly isRequired?: boolean } = {},
): SystemView["fields"][number] => ({
  name,
  input,
  label: { en: label },
  hint: hint === null ? null : { en: hint },
  choices: {},
  isRequired,
  occasion: null,
});

const system = {
  name: ModuleName.make("other"),
  fields: [
    field("address", { _tag: "Address" }, "Address", { hint: "https://billing.example.com" }),
    field("identifier", { _tag: "Text", lines: false }, "Owner's identifier"),
    field("secret", { _tag: "Secret", lines: false }, "Secret"),
    field("accessKey", { _tag: "Secret", lines: false }, "Access key", { isRequired: false }),
    field("company", { _tag: "Text", lines: false }, "Company", { isRequired: false }),
  ],
} satisfies Pick<SystemView, "fields" | "name">;

const english = ({ en = "" }: Words) => en;

describe("The command that reads another system", () => {
  it("has all that is needed, and the secrets only in the environment", () => {
    assert.strictEqual(
      readingCommand(system, english),
      Array.join(
        [
          "export WSCTL_IMPORT_SECRET='Secret'",
          "wsctl import from other moving --with address=https://billing.example.com --with identifier='Owner'\\''s identifier'",
        ],
        "\n",
      ),
    );
  });

  it("names beside it what can be given as well", () => {
    assert.deepStrictEqual(
      Array.map(readingExtras(system), ({ way }) => way),
      ["WSCTL_IMPORT_ACCESS_KEY", "--with company=…"],
    );
  });
});
