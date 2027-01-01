import { Effect, FileSystem, Stream } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import { tried } from "../documents/Trial.ts";
import * as Front from "../Front.ts";
import * as Look from "../Look.ts";
import * as LookPackages from "../LookPackages.ts";
import { inquiry, operation } from "../Operation.ts";
import * as OwnWords from "../OwnWords.ts";
import * as Sitemap from "../Sitemap.ts";
import * as Themes from "../Themes.ts";
import * as Sheets from "./Sheets.ts";

export const LookLive = HttpApiBuilder.group(Api, "look", (handlers) =>
  handlers.handleAll({
    sendFile: ({ params, payload }) =>
      Effect.flatMap(FileSystem.FileSystem, ({ stream }) =>
        Look.take(params.kind, { name: payload.file[0].name, content: Stream.orDie(stream(payload.file[0].path)) }),
      ),
    themes: () => inquiry(Themes.list),
    exportLook: () =>
      Effect.map(LookPackages.written, (text) =>
        Sheets.send({ name: "look.json", type: "application/json", content: Stream.encodeText(Stream.succeed(text)) }),
      ),
    importLook: ({ payload }) =>
      Effect.flatMap(FileSystem.FileSystem, ({ readFileString }) =>
        Effect.flatMap(Effect.orDie(readFileString(payload.file[0].path)), LookPackages.take),
      ),
    startContents: () => inquiry(Front.contents),
    listedPages: () => inquiry(Effect.map(Sitemap.places, (all) => ({ pages: all.length }))),
    tryDocument: ({ payload }) => tried(payload),
    texts: ({ query }) => inquiry(OwnWords.list(query)),
    saveText: ({ payload }) => operation(OwnWords.save(payload)),
  }),
);
