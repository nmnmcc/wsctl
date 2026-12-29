/** Why something failed is still the same once it was written down and read again. */
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { HttpApiClientError, HttpApiError } from "effect/http-api";

import { Failure } from "#components/Failure";
import { TooLarge, Unavailable, WrongMediaType } from "#domain/api/Protocol";
import { NotFound, Refused } from "#domain/Errors";

const failures: ReadonlyArray<Failure> = [
  new Refused({ rule: "ticket_changed" }),
  new NotFound(),
  new HttpApiError.BadRequestProblem({}),
  new TooLarge({}),
  new WrongMediaType({}),
  new HttpApiError.InternalServerErrorProblem({ instance: "4f2a1b3c" }),
  new Unavailable({}),
  new HttpApiClientError.HttpApiClientError({ kind: "TransportError" }),
];

describe("A failure", () => {
  it.effect.each(failures)("that is written down is read as the same: $_tag", (failure) =>
    Effect.gen(function* () {
      const written = yield* Schema.encodeEffect(Schema.toCodecJson(Failure))(failure);
      const read = yield* Schema.decodeEffect(Schema.toCodecJson(Failure))(written);
      assert.strictEqual(read._tag, failure._tag);
      assert.deepStrictEqual(read, failure);
    }),
  );
});
