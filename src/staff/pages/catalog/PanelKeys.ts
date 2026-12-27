/** What can be said to panels by name, as the options of a product and an add-on say it. */
import { Array, Option, pipe } from "effect";

import type { Wording } from "#components/Words";
import { addonPrefix, isLimit, type PanelName, type PanelView } from "#domain/Modules";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

/** Those that some panels take, or all that are in use as long as none is named. Each has one name for every panel. */
export const panelKeys = (
  { format, translate }: Wording,
  { modules }: StaffTexts,
  panels: ReadonlyArray<PanelView>,
  chosen: ReadonlyArray<PanelName>,
  /** How many add-on plans can be given at once, as each needs a name of its own. */
  addons: number,
): ReadonlyArray<{ readonly value: string; readonly label: string }> =>
  pipe(
    panels,
    Array.filter(({ enabled, name }) =>
      Array.isReadonlyArrayNonEmpty(chosen) ? Array.contains(chosen, name) : enabled,
    ),
    Array.flatMap(({ fields: settings, options: taken }) =>
      Array.map(taken, (name) => ({
        name,
        // Two panels may have a setting of one name. The first of them says what it is.
        label: Option.map(
          Array.findFirst(settings, (setting) => setting.name === name),
          ({ label }) => translate(label),
        ),
      })),
    ),
    Array.dedupeWith((one, other) => one.name === other.name),
    Array.flatMap(({ label, name }) =>
      name === addonPrefix
        ? Array.makeBy(addons, (index) => ({
            value: `${addonPrefix}${index + 1}`,
            label: `${modules.addons} ${format.number(index + 1)}`,
          }))
        : [{ value: name, label: isLimit(name) ? modules.limit[name] : Option.getOrElse(label, () => name) }],
    ),
  );
