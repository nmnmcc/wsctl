/**
 * What a page of a plugin, or a section that it adds to a page of wsctl, is
 * made of. wsctl draws it as it draws its own pages, so a plugin says what
 * there is and never how it looks.
 *
 * @since 0.1.0
 */
import type { NoticeLook, PageCellKind } from "#domain/PluginPages";
import type { Translated } from "#domain/Translated";

import type { Row } from "./Report.ts";

export { NoticeLook, PageCellKind } from "#domain/PluginPages";

/**
 * What is in each place of some facts or of a table, by its name.
 *
 * @since 0.1.0
 */
export type Columns = Readonly<Record<string, PageCellKind>>;

/**
 * Some facts, each with what it is called.
 *
 * @since 0.1.0
 */
export interface Facts<C extends Columns = Columns> {
  readonly _tag: "Facts";
  readonly columns: C;
}

/**
 * Rows under the names of their columns.
 *
 * @since 0.1.0
 */
export interface Table<C extends Columns = Columns> {
  readonly _tag: "Table";
  readonly columns: C;
}

/**
 * One or two sentences that stand out, such as that something does not work.
 *
 * @since 0.1.0
 */
export interface Notice {
  readonly _tag: "Notice";
}

/**
 * Plain text, whose lines are kept.
 *
 * @since 0.1.0
 */
export interface Text {
  readonly _tag: "Text";
}

/**
 * Any part of a page.
 *
 * @since 0.1.0
 */
export type Part = Facts | Table | Notice | Text;

/**
 * Some facts, each with the kind of its value: `{ plan: "Text", ends: "Day" }`.
 * One that is null is left out.
 *
 * @since 0.1.0
 */
export const facts = <const C extends Columns>(columns: C): Facts<C> => ({ _tag: "Facts", columns });

/**
 * A table, with the kind of value in each column. Each row also says its `id`,
 * by which a deed is told which one it is about. So no column has the name
 * `id`, nor `deeds`.
 *
 * @since 0.1.0
 */
export const table = <const C extends Columns>(columns: C): Table<C> => ({ _tag: "Table", columns });

/**
 * Sentences that stand out, if there is something to say.
 *
 * @since 0.1.0
 */
export const notice: Notice = { _tag: "Notice" };

/**
 * Plain text. Nothing in it is taken for markup.
 *
 * @since 0.1.0
 */
export const text: Text = { _tag: "Text" };

/**
 * A row of a table. Without `deeds`, everything can be done with it that can
 * be done with a row of its table, and with them only that.
 *
 * @since 0.1.0
 */
export type Line<C extends Columns> = Row<C> & { readonly id: string; readonly deeds?: ReadonlyArray<string> };

/**
 * What is said in a part. Words are in the language of whoever reads them, or
 * in every language that the plugin has, as `Plugin.translated` gives them.
 *
 * @since 0.1.0
 */
export type Said<P extends Part> =
  P extends Facts<infer C>
    ? Row<C>
    : P extends Table<infer C>
      ? ReadonlyArray<Line<C>>
      : P extends Notice
        ? { readonly look: NoticeLook; readonly text: string | Translated }
        : string | Translated;

/**
 * What a page shows at the moment: each of its parts, or null for one that is
 * not there now. Without `deeds`, everything can be done that can be done with
 * the whole of it, and with them only that.
 *
 * @since 0.1.0
 */
export type Shown<Parts extends Readonly<Record<string, Part>>> = {
  readonly [Name in keyof Parts]: Said<Parts[Name]> | null;
} & { readonly deeds?: ReadonlyArray<string> };
