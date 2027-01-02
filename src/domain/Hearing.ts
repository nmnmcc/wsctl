/** What the logs say where a plugin or a connector of one was told of an event, as words that pages can read again. */
import { Option, Schema } from "effect";

import { EventName } from "./Hooks.ts";
import { ModuleName } from "./Modules.ts";

/** What was done, in the log of calls. So it tells a plugin from a connector of its name. */
export const deeds = { plugin: "hear", connector: "tell" } as const;

/** All that the log of calls has of a plugin itself, and not of a module of it, with what each begins with there. */
export const ownDeeds = { hear: deeds.plugin, show: "show", do: "do", run: "run", report: "report" } as const;

const Deed = Schema.TemplateLiteralParser([Schema.Literals([deeds.plugin, deeds.connector]), " ", EventName]);

/** Of what somebody was told with a call, if that was what it did. */
export const heardWith = (action: string): Option.Option<EventName> =>
  Option.map(Schema.decodeUnknownOption(Deed)(action), ([, , event]) => event);

const Hearing = Schema.TemplateLiteralParser([ModuleName, " ", EventName]);

/** What a job of telling somebody of an event is about: whom, and of what. */
export const hearing = (listener: ModuleName, event: string) => `${listener} ${event}`;

/** The same, read again. */
export const heardIn = (subject: string): Option.Option<{ readonly listener: ModuleName; readonly event: EventName }> =>
  Option.map(Schema.decodeUnknownOption(Hearing)(subject), ([listener, , event]) => ({ listener, event }));
