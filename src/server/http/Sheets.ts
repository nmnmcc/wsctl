/** Files for a spreadsheet, as whoever has asked for one gets it. */
import type { Stream } from "effect";
import { HttpServerResponse } from "effect/http";

import { dispositionOf } from "../Attachments.ts";

export const send = <E>({
  content,
  name,
  type,
}: {
  readonly content: Stream.Stream<Uint8Array, E>;
  readonly name: string;
  readonly type: string;
}) =>
  HttpServerResponse.stream(content, {
    contentType: type,
    headers: {
      "cache-control": "private, no-store",
      "content-disposition": dispositionOf(name),
      "x-content-type-options": "nosniff",
    },
  });
