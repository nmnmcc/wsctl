/** Pages that plugins bring, and sections that they add to the pages of wsctl, with what somebody can do there. */
import { Schema, Struct } from "effect";

import { matters } from "./Matter.ts";
import { Field, ModuleName, ModuleSettings, Words } from "./Modules.ts";
import type { Permission } from "./Permission.ts";
import { cells, PluginReportName } from "./Reports.ts";
import { LinkAddress } from "./Text.ts";
import { TranslatedBody } from "./Translated.ts";
import type { ContactPermission } from "./Vocabulary.ts";

/** The name of the plugin, and what it calls the page or the section. */
export const PluginPageName = PluginReportName;
export type PluginPageName = typeof PluginPageName.Type;

const holders = Struct.pick(matters, ["Customer", "Service", "Domain", "Invoice", "Ticket"]);

/** A record on whose page a section can be. */
export const Holder = Schema.TaggedUnion(holders);
export type Holder = typeof Holder.Type;

export const HolderKind = Schema.Literals(Struct.keys(holders));
export type HolderKind = typeof HolderKind.Type;

/** What somebody has to be allowed to see to get to the page of such a record, on each side. */
export const neededToSee: Readonly<
  Record<HolderKind, { readonly staff: Permission; readonly customer: ContactPermission }>
> = {
  Customer: { staff: "customers", customer: "profile" },
  Service: { staff: "services", customer: "services" },
  Domain: { staff: "services", customer: "domains" },
  Invoice: { staff: "billing", customer: "billing" },
  Ticket: { staff: "support", customer: "support" },
};

/** The parts of the menu of customers in which a page can be. */
export const PageArea = Schema.Literals(["products", "billing", "support", "account"]);
export type PageArea = typeof PageArea.Type;

/** A page that a plugin brings, or a section of a page of wsctl, as whoever may see it finds it. */
export const PluginPage = Schema.Struct({
  name: PluginPageName,
  /** On the pages of which records it is, if it is a section. Null for a page of its own. */
  on: Schema.NullOr(HolderKind),
  /** Where the menu of customers has it. Null for a section, and for a page of the staff. */
  area: Schema.NullOr(PageArea),
  title: Words,
  /** One line for whoever does not know it. */
  about: Words,
});
export type PluginPage = typeof PluginPage.Type;

/** One value on such a page. Some are only in the reports for staff, who alone have words for them. */
export const PageCell = Schema.TaggedUnion(
  Struct.omit(cells, ["Age", "Source", "Expiring", "Movement", "Awaited", "Term", "Origin"]),
);
export type PageCell = typeof PageCell.Type;

/** What a fact or a column of a table holds there. */
export const PageCellKind = Schema.Literals(Struct.keys(Struct.omit(PageCell.cases, ["Nothing"])));
export type PageCellKind = typeof PageCellKind.Type;

/** How something looks that is said before everything else. */
export const NoticeLook = Schema.Literals(["info", "good", "warn", "bad"]);
export type NoticeLook = typeof NoticeLook.Type;

const title = Schema.NullOr(Words);

/** What such a page shows, from top to bottom. */
export const PluginPart = Schema.TaggedUnion({
  /** Some facts, each with what it is called. What is not known is not among them. */
  Facts: { name: Schema.String, title, facts: Schema.Array(Schema.Struct({ label: Words, value: PageCell })) },
  Table: {
    name: Schema.String,
    title,
    /** In the order of the cells of a row. */
    columns: Schema.Array(Schema.Struct({ name: Schema.String, label: Words, kind: PageCellKind })),
    rows: Schema.Array(
      Schema.Struct({
        /** By which its plugin knows it. */
        id: Schema.String,
        cells: Schema.Array(PageCell),
        /** What can be done with it now, among the deeds of the page. */
        deeds: Schema.Array(ModuleName),
      }),
    ),
    /** Whether these are all. The plugin may have more than a page shows. */
    isComplete: Schema.Boolean,
  },
  Notice: { name: Schema.String, look: NoticeLook, text: TranslatedBody },
  /** Plain text with its lines. */
  Text: { name: Schema.String, title, text: TranslatedBody },
});
export type PluginPart = typeof PluginPart.Type;

/** How many rows of a table a page shows at most. */
export const mostPluginRows = 200;

/** Something that can be done on such a page. */
export const PluginDeed = Schema.Struct({
  name: ModuleName,
  label: Words,
  /** What comes of it, for whoever is about to do it. */
  hint: Schema.NullOr(Words),
  /** Whether it cannot be taken back, so that it is asked about once more. */
  isGrave: Schema.Boolean,
  /** What is filled in for it. */
  fields: Schema.Array(Field),
  /** What it answers with: something secret, which is shown once and called like this, or a page to go to. */
  answers: Schema.NullOr(Schema.TaggedUnion({ Secret: { label: Words }, Link: {} })),
});
export type PluginDeed = typeof PluginDeed.Type;

/** Whether somebody has to show that it is them before it is done. */
export const isGuarded = ({ answers, isGrave }: Pick<PluginDeed, "answers" | "isGrave">): boolean =>
  isGrave || answers?._tag === "Secret";

/** What such a page says at the moment. */
export const PluginContent = Schema.Struct({
  parts: Schema.Array(PluginPart),
  /** All that whoever asks may do there, with the rows of a table or with the whole. */
  deeds: Schema.Array(PluginDeed),
  /** What can be done now with the whole. */
  offered: Schema.Array(ModuleName),
});
export type PluginContent = typeof PluginContent.Type;

/** What the address of a page says of a form of a plugin in front of it: the page, the deed, and the row that it is about. */
export const inFrontOf = { plugin: Schema.optionalKey(Schema.String) };

/** What is done on such a page, and with what. */
export const PluginDeedOrder = Schema.Struct({
  /** The row of a table that it is about. Null if it is about the whole. */
  row: Schema.NullOr(Schema.NonEmptyString),
  /** What was filled in. */
  settings: ModuleSettings,
});
export type PluginDeedOrder = typeof PluginDeedOrder.Type;

/** What came of it. A secret is told once, and not kept. A link is the page to go to. */
export const PluginDeedDone = Schema.Struct({
  secret: Schema.NullOr(Schema.Redacted(Schema.String)),
  link: Schema.NullOr(LinkAddress),
});
export type PluginDeedDone = typeof PluginDeedDone.Type;
