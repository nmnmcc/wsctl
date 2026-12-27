/** What the plugin says. English is enough, and every other language of wsctl may be added beside it. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** What wsctl calls the plugin and its connector. The settings are kept by the name, so it never changes. */
export const name = "acme";

export const texts = Plugin.texts({
  en: {
    about: "Paid invoices for Acme",
    connectors: {
      [name]: {
        label: "Acme",
        about: "Learns of each paid invoice",
        settings: {
          address: { label: "Address", hint: "Such as https://acme.example.com" },
          apiKey: { label: "API key", hint: "Account › API keys" },
        },
      },
    },
  },
});
