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
    hcaptcha: { label: "hCaptcha", about, settings: { siteKey: { label: siteKey }, secret: { label: secret } } },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Shows images only if in doubt",
    siteKey: "Site key",
    secret: "Secret key",
  }),
  "zh-Hans": words({
    about: "仅在存疑时显示图片",
    siteKey: "站点密钥",
    secret: "私密密钥",
  }),
  "zh-Hant": words({
    about: "僅在存疑時顯示圖片",
    siteKey: "網站金鑰",
    secret: "私密金鑰",
  }),
  ja: words({
    about: "疑わしい場合のみ画像を表示",
    siteKey: "サイトキー",
    secret: "シークレットキー",
  }),
  de: words({
    about: "Zeigt nur im Zweifel Bilder",
    siteKey: "Websiteschlüssel",
    secret: "Geheimer Schlüssel",
  }),
  fr: words({
    about: "N’affiche des images qu’en cas de doute",
    siteKey: "Clé de site",
    secret: "Clé secrète",
  }),
  "pt-BR": words({
    about: "Mostra imagens apenas em caso de dúvida",
    siteKey: "Chave do site",
    secret: "Chave secreta",
  }),
});
