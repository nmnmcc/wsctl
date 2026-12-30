/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly siteKey: string;
  readonly secret: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, secret, siteKey }: Said) => ({
  about,
  captchas: {
    turnstile: {
      label: "Cloudflare Turnstile",
      about,
      settings: { siteKey: { label: siteKey }, secret: { label: secret } },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Asks for a click only if in doubt",
    siteKey: "Site key",
    secret: "Secret key",
  }),
  "zh-Hans": words({
    about: "仅在存疑时要求点击",
    siteKey: "站点密钥",
    secret: "私密密钥",
  }),
  "zh-Hant": words({
    about: "僅在存疑時要求點按",
    siteKey: "網站金鑰",
    secret: "私密金鑰",
  }),
  ja: words({
    about: "疑わしい場合のみクリックを要求",
    siteKey: "サイトキー",
    secret: "シークレットキー",
  }),
  de: words({
    about: "Verlangt nur im Zweifel einen Klick",
    siteKey: "Websiteschlüssel",
    secret: "Geheimer Schlüssel",
  }),
  fr: words({
    about: "Ne demande un clic qu’en cas de doute",
    siteKey: "Clé de site",
    secret: "Clé secrète",
  }),
  "pt-BR": words({
    about: "Pede um clique apenas em caso de dúvida",
    siteKey: "Chave do site",
    secret: "Chave secreta",
  }),
});
