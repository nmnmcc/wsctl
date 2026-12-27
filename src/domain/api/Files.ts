/** How files come with what someone writes, and how they are handed out. */
import { Context, Schema } from "effect";
import { Multipart } from "effect/http";
import { HttpApiMiddleware, HttpApiSchema } from "effect/http-api";

import type { Actor } from "../Actor.ts";
import { TooMany } from "../Errors.ts";
import { besideFiles, type FilePurpose } from "../Files.ts";

/** Limits how much a request can bring to what the operator accepts, and how often anyone but staff brings something. */
export class UploadLimit extends HttpApiMiddleware.Service<UploadLimit, { requires: Actor }>()(
  "wsctl/api/UploadLimit",
  {
    error: TooMany,
  },
) {}

/** What the files of an endpoint are for, which decides what is accepted. They come with messages if it does not say. */
export const FilesFor = Context.Reference<FilePurpose>("wsctl/api/FilesFor", { defaultValue: () => "messages" });

/**
 * What may come with files: a form with two fields, of which `input` is JSON, and `files` is there once for each file. Whoever has
 * none sends the same as JSON, `{ "input": … }`.
 */
export const withFiles = <S extends Schema.Constraint>(input: S) =>
  [
    Schema.Struct({ input }),
    Schema.Struct({
      input: besideFiles(input),
      files: Schema.optionalKey(Multipart.FilesSchema),
    }).pipe(HttpApiSchema.asMultipart()),
  ] as const;

/** A form with nothing but files. */
export const OnlyFiles = Schema.Struct({ files: Multipart.FilesSchema }).pipe(HttpApiSchema.asMultipart());

/** A file that a browser saves and does not show. */
export const Download = HttpApiSchema.StreamUint8Array({ contentType: "application/octet-stream" });

/** A calendar, as calendar programs read it. */
export const Calendar = Schema.String.pipe(HttpApiSchema.asText({ contentType: "text/calendar; charset=utf-8" }));
