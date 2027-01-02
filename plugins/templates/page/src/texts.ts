/** What the plugin says. English is enough, and every other language of wsctl may be added beside it. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

const give = { label: "Give points", settings: { points: { label: "Points" } } };
const sum = { columns: { points: "Points" } };

export const texts = Plugin.texts({
  en: {
    about: "Points for paid invoices",
    pages: {
      ranking: {
        label: "Points",
        about: "Customers with points",
        parts: {
          sum: { columns: { customers: "Customers" } },
          ranking: { label: "Most points", columns: { customer: "Customer", points: "Points" } },
        },
        deeds: { give },
      },
      own: { label: "Points", about: "One for each paid invoice", parts: { sum } },
    },
    sections: { held: { label: "Points", about: "One for each paid invoice", parts: { sum }, deeds: { give } } },
    commands: {
      "catch-up": {
        about: "Gives points for invoices paid before the plugin was there",
        settings: { points: { label: "Points for each" } },
      },
    },
  },
});
