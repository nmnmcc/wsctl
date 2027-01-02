/**
 * A telephone exchange, as the plugin of an operator would bring it: pages for staff and for customers, sections on the
 * pages of services, and a command. It keeps nothing, and a test reads in `told` what it was to do.
 */
import { Command, Connector, Deed, Page, Part, Plugin, Section, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Redacted, Ref, Schema } from "effect";

/** What was done, each with who or what it was about. */
export const told = Ref.makeUnsafe<ReadonlyArray<string>>([]);
const tell = (...words: ReadonlyArray<string>) => Ref.update(told, Array.append(Array.join(words, " ")));

export const moods = Ref.makeUnsafe<"broken" | "busy" | "wordy">("wordy");

const { customers, services } = Tables.records;
const nothing = Schema.Struct({});

const exchange = Connector.make({
  settings: Schema.Struct({ key: Setting.Secret }),
  open: ({ key }) => Effect.succeed({ trial: null, ask: (what: string) => tell("asked", what, Redacted.value(key)) }),
  listens: {},
});

const callers = Tables.Database.use(({ read }) =>
  read.select({ id: customers.id, name: customers.name }).from(customers).orderBy(customers.name),
);

/** One call of each customer. Whoever is called Mallory is hushed already. */
const calls = Page.forStaff({
  needs: "support",
  parts: {
    state: Part.notice,
    sum: Part.facts({ calls: "Count", longest: "Text" }),
    calls: Part.table({ caller: "Record", at: "Moment", seconds: "Count" }),
    about: Part.text,
  },
  deeds: {
    divert: Deed.make({
      needs: "support.change",
      asks: Setting.Struct({ to: Setting.Line, always: Setting.Flag }),
      does: ({ adminId, values: { always, to } }) =>
        to === "0"
          ? Deed.decline({ en: "Nobody answers at 0.", de: "Unter 0 meldet sich niemand." })
          : tell("divert", to, always ? "always" : "once", adminId),
    }),
    hush: Deed.ofRow("calls", {
      needs: "support",
      asks: nothing,
      does: ({ row }) =>
        Effect.andThen(
          tell("hush", row),
          Effect.flatMap(Ref.get(moods), (now) => (now === "busy" ? Effect.never : Effect.void)),
        ),
    }),
    forget: Deed.make({
      needs: "support.delete",
      asks: nothing,
      isGrave: true,
      does: () => tell("forget"),
    }),
  },
  read: () =>
    Effect.gen(function* () {
      const all = yield* callers;
      const at = yield* DateTime.now;
      return {
        state: Array.isReadonlyArrayEmpty(all) ? { look: "warn" as const, text: "Nobody has called." } : null,
        sum: { calls: all.length, longest: null },
        calls: Array.map(all, ({ id, name }) => ({
          id,
          caller: { name, about: { _tag: "Customer" as const, id } },
          at,
          seconds: 90,
          ...(name === "Mallory" ? { deeds: [] } : {}),
        })),
        about: "Calls of the last month.\n<b>All</b> of them.",
      };
    }),
});

/** What the exchange itself says, through the connector. */
const lines = Page.forStaff({
  needs: "services",
  by: exchange,
  parts: { state: Part.text },
  read: () =>
    Effect.gen(function* () {
      yield* (yield* exchange.opened).ask("lines");
      return { state: "All lines are free." };
    }),
});

const recent = Page.forCustomers({
  area: "support",
  needs: "support",
  parts: { calls: Part.table({ to: "Text", seconds: "Count" }) },
  deeds: {
    back: Deed.ofRow("calls", {
      needs: "support",
      asks: nothing,
      does: ({ customerId, row }) => tell("back", row, customerId),
    }),
  },
  read: ({ customerId }) =>
    Effect.succeed({ calls: [{ id: `first-${customerId}`, to: "+49 30 1234567", seconds: 12 }] }),
});

const serviceWith = (id: typeof services.$inferSelect.id) =>
  Tables.Database.use(({ read }) =>
    read
      .select({ domain: services.domain, name: customers.name })
      .from(services)
      .innerJoin(customers, eq(customers.id, services.customerId))
      .where(eq(services.id, id)),
  );

/** A service without a domain has no number, and then there is nothing to show. */
const line = Section.forStaff("Service", {
  needs: "support",
  parts: { number: Part.facts({ number: "Text", of: "Text" }) },
  read: ({ id }) =>
    Effect.map(serviceWith(id), ([service]) =>
      service === undefined || service.domain === null
        ? null
        : { number: { number: `sip:${service.domain}`, of: service.name } },
    ),
});

/** Who asks in a ticket can be called back. */
const asker = Section.forStaff("Ticket", {
  needs: "support.change",
  parts: { about: Part.text },
  deeds: {
    ring: Deed.make({ needs: "support.change", asks: nothing, does: ({ id }) => tell("ring", id) }),
  },
  read: () => Effect.succeed({ about: "Nobody has called them yet." }),
});

const ownLine = Section.forCustomers("Service", {
  needs: "services",
  parts: { number: Part.facts({ number: "Text" }) },
  deeds: {
    code: Deed.make({
      needs: "services.access",
      asks: nothing,
      answers: "secret",
      does: ({ id }) => Effect.as(tell("code", id), Redacted.make("the code of the box")),
    }),
    box: Deed.make({
      needs: "services",
      asks: Setting.Struct({ which: Setting.Choice(["here", "there", "nowhere"]) }),
      answers: "link",
      does: ({ values: { which } }) =>
        Effect.succeed({ here: "/services", there: "https://box.example/open", nowhere: "javascript:alert(1)" }[which]),
    }),
  },
  read: ({ id }) =>
    Effect.map(serviceWith(id), ([service]) =>
      service === undefined || service.domain === null ? null : { number: { number: `sip:${service.domain}` } },
    ),
});

const sweep = Command.make({
  asks: Setting.Struct({ days: Setting.Number, kind: Setting.Choice(["all", "missed"]), loud: Setting.Flag }),
  does: ({ days, kind, loud }) =>
    Effect.as(tell("sweep", `${days}`, kind), [`Calls older than ${days} days are gone.`, ...(loud ? ["Ding!"] : [])]),
});

const ring = Command.make({
  asks: nothing,
  by: exchange,
  does: () => Effect.flatMap(exchange.opened, ({ ask }) => Effect.as(ask("ring"), ["It rings."])),
});

/** What an exchange says that is busy, that is broken, and that has more to say than anybody reads. */
const mood = Page.forStaff({
  needs: "settings",
  parts: { lines: Part.table({ line: "Count" }) },
  read: () =>
    Effect.gen(function* () {
      const now = yield* Ref.get(moods);
      if (now === "busy") return yield* Effect.andThen(tell("busy"), Effect.never);
      const all = Array.makeBy(201, (number) => ({ id: `${number}`, line: number }));
      return { lines: now === "broken" ? [{ id: decodeURIComponent("%"), line: 1 }] : all };
    }),
});

export const words = {
  about: "Our telephone exchange.",
  connectors: { exchange: { label: "Exchange", about: "Our exchange", settings: { key: { label: "Key" } } } },
  pages: {
    calls: {
      label: "Calls",
      about: "Who has called",
      parts: {
        sum: { label: "Altogether", columns: { calls: "Calls", longest: "Longest" } },
        calls: { label: "Last calls", columns: { caller: "Caller", at: "When", seconds: "Seconds" } },
        about: { label: "About this page" },
      },
      deeds: {
        divert: {
          label: "Divert",
          hint: "Every call goes there from now on.",
          settings: { to: { label: "Number", hint: "With the code of the country" }, always: { label: "Always" } },
        },
        hush: { label: "Hush" },
        forget: { label: "Forget all calls", hint: "Nobody knows then who has called." },
      },
    },
    lines: { label: "Lines", about: "Which lines are free" },
    mood: { label: "Mood", about: "How it is today", parts: { lines: { columns: { line: "Line" } } } },
    recent: {
      label: "Your calls",
      about: "Whom you have called",
      parts: { calls: { columns: { to: "To", seconds: "Seconds" } } },
      deeds: { back: { label: "Call again" } },
    },
  },
  sections: {
    line: {
      label: "Telephone",
      about: "The number of a service",
      parts: { number: { columns: { number: "Number", of: "Holder" } } },
    },
    asker: {
      label: "Whoever asks",
      about: "Whether somebody has called them",
      deeds: { ring: { label: "Call them" } },
    },
    "own-line": {
      label: "Telephone",
      about: "The number of a service",
      parts: { number: { columns: { number: "Number" } } },
      deeds: {
        code: { label: "Show code", answer: "Code of the box" },
        box: {
          label: "Open box",
          answer: "Box",
          settings: {
            which: { label: "Box", choices: { here: "Here", there: "Elsewhere", nowhere: "Nowhere" } },
          },
        },
      },
    },
  },
  commands: {
    sweep: {
      about: "Forgets calls",
      settings: {
        days: { label: "Days", hint: "How old they are" },
        kind: { label: "Kind", choices: { all: "All", missed: "Missed" } },
        loud: { label: "Ring" },
      },
    },
    ring: { about: "Rings the exchange" },
  },
};

export const phones = Plugin.make({
  name: "our-phones",
  texts: {
    en: words,
    de: {
      pages: {
        calls: {
          label: "Anrufe",
          about: "Wer angerufen hat",
          parts: { calls: { columns: { caller: "Anrufer" } } },
          deeds: { divert: { label: "Umleiten" } },
        },
      },
    },
  },
  provides: {
    connectors: { exchange },
    pages: { calls, lines, mood, recent },
    sections: { asker, line, "own-line": ownLine },
    commands: { sweep, ring },
  },
});
