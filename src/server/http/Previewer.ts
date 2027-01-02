/** Whether whoever asks may see how pages will be: staff who may see what makes them, from where staff can be. */
import { Effect, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { staffCookie } from "#domain/api/Access";
import { grants, type Permission } from "#domain/Permission";

import * as Sessions from "../Sessions.ts";
import { address } from "./Whence.ts";

export const mayPreview = Effect.fnUntraced(function* (needs: Permission) {
  const token = yield* HttpApiBuilder.securityDecode(staffCookie);
  return Option.exists(yield* Sessions.staffIn(token, yield* address), ({ permissions }) => grants(permissions, needs));
});
