/** Writes a mail into a file that mail programs open. What does so for an installation needs Node, which no browser has. */
import { Array, String } from "effect";
import { Base64 } from "effect/encoding";

import { linesOf, type Past } from "#server/mail/Head";

type Part = ReadonlyArray<string>;

/** Neither the lines of a part nor its content can be one of these. */
const borders = { alternative: "=_alternative", mixed: "=_mixed" } as const;

const joined = (kind: keyof typeof borders, parts: ReadonlyArray<Part>): Part => [
  `Content-Type: multipart/${kind}; boundary="${borders[kind]}"`,
  "",
  ...Array.flatMap(parts, (part) => [`--${borders[kind]}`, ...part, ""]),
  `--${borders[kind]}--`,
];

const part = (type: string, content: Uint8Array | string, more: Part = []): Part => [
  `Content-Type: ${type}`,
  "Content-Transfer-Encoding: base64",
  ...more,
  "",
  ...String.match(/.{1,76}/gu)(Base64.encode(content)).pipe(Array.fromOption, Array.flatten),
];

export const fileOf = (past: Past): Uint8Array => {
  const { enclosures, html, text } = past.letter;
  const lines = [
    ...linesOf(past),
    "MIME-Version: 1.0",
    ...joined("mixed", [
      joined("alternative", [part("text/plain; charset=utf-8", text), part("text/html; charset=utf-8", html)]),
      ...Array.map(enclosures, ({ content, name, type }) =>
        part(type, content, [`Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(name)}`]),
      ),
    ]),
    "",
  ];
  return new TextEncoder().encode(Array.join(lines, "\r\n"));
};
