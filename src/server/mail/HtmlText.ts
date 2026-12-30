/** The text of an HTML document, with its lines, its lists and where its links lead. */
import { Array, Data, Effect } from "effect";
import { Base64 } from "effect/encoding";
import PostalMime from "postal-mime";

class Unreadable extends Data.TaggedError("Unreadable") {}

/**
 * The parser of messages writes it wherever a message has plain text besides, so that the document is put into such one.
 * What it cannot read says nothing.
 */
export const textOf = (html: string): Effect.Effect<string> =>
  Effect.tryPromise({
    catch: () => new Unreadable(),
    try: () =>
      PostalMime.parse(
        Array.join(
          [
            "Content-Type: multipart/mixed; boundary=_",
            "",
            "--_",
            "Content-Type: text/plain",
            "",
            "",
            "--_",
            "Content-Type: text/html; charset=utf-8",
            "Content-Transfer-Encoding: base64",
            "",
            Base64.encode(html),
            "--_--",
            "",
          ],
          "\r\n",
        ),
      ),
  }).pipe(
    Effect.map(({ text = "" }) => text),
    Effect.orElseSucceed(() => ""),
  );
