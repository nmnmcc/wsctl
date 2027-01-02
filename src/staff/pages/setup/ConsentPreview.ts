/** What visitors would be asked about the scripts of other makers by what a form says, beside that form. */
import { Array, Option, Predicate, Schema, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { ConsentQuestion } from "#components/ConsentQuestion";
import { scrolled } from "#components/Show";
import type { Wording } from "#components/Words";
import { countingScript, type OtherScript, OwnScript, ownScriptAs, running } from "#domain/Others";
import { Settings, type SettingsForm } from "#domain/Settings";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

type Values = typeof SettingsForm.Encoded;

const { statistics: Counting } = Settings.fields;
const readCounting = Schema.decodeOption(Counting);
const readScript = Schema.decodeOption(OwnScript);

/** Those about which somebody could be asked already. As long as something of one is no value, that one is left out. */
const askingIn = ({ ownScripts, statistics, statisticsAsks, statisticsOrders }: Values): ReadonlyArray<OtherScript> => {
  const counting = Option.filter(readCounting(statistics), Predicate.isNotNull);
  return Array.filter(
    [
      ...Array.map(Option.toArray(counting), (one) =>
        countingScript(one, { asks: statisticsAsks, orders: statisticsOrders }),
      ),
      ...Array.map(running(Array.getSomes(Array.map(ownScripts, (script) => readScript(script)))), ownScriptAs),
    ],
    ({ asks }) => asks,
  );
};

export const ConsentPreview = <M>(h: Html.H<M>, words: Wording, { settings, setup }: StaffTexts, values: Values) => {
  const { common, others: own } = words.messages;
  const asking = askingIn(values);
  return h.aside
    .class("card stack stays")
    .attrs(scrolled(setup.settings.others.window))
    .children(
      h.h2(setup.settings.others.window),
      ...(Array.isReadonlyArrayNonEmpty(asking)
        ? [
            h.div
              .class("stack")
              .attr("inert", "")
              .children(
                h.h3(own.title),
                ConsentQuestion(h, words, asking),
                Array.isReadonlyArrayNonEmpty(Struct.keys(values.privacyPage)) &&
                  h.p(h.a.children(settings.setting.privacyPage.label)),
                h.div.class("row").children(Button(h, { label: own.allow }), Button(h, { label: own.decline })),
              ),
          ]
        : [h.p.class("faint").children(common.nothing)]),
    );
};
