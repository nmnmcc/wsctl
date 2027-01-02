/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  /** What hCaptcha wants to be said where its widget is not seen. */
  readonly notice: string;
  readonly siteKey: string;
  readonly secret: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, notice, secret, siteKey }: Said) => ({
  about,
  captchas: {
    hcaptcha: {
      label: "hCaptcha",
      about,
      notice,
      settings: { siteKey: { label: siteKey }, secret: { label: secret } },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Shows images only if in doubt",
    notice:
      "This site is protected by hCaptcha and its [Privacy Policy](https://www.hcaptcha.com/privacy) and [Terms of Service](https://www.hcaptcha.com/terms) apply.",
    siteKey: "Site key",
    secret: "Secret key",
  }),
  "zh-Hans": words({
    about: "仅在存疑时显示图片",
    notice:
      "本网站受 hCaptcha 保护，并适用其[隐私政策](https://www.hcaptcha.com/privacy)和[服务条款](https://www.hcaptcha.com/terms)。",
    siteKey: "站点密钥",
    secret: "私密密钥",
  }),
  "zh-Hant": words({
    about: "僅在存疑時顯示圖片",
    notice:
      "本網站受 hCaptcha 保護，並適用其[隱私權政策](https://www.hcaptcha.com/privacy)與[服務條款](https://www.hcaptcha.com/terms)。",
    siteKey: "網站金鑰",
    secret: "私密金鑰",
  }),
  ja: words({
    about: "疑わしい場合のみ画像を表示",
    notice:
      "このサイトは hCaptcha によって保護されており、hCaptcha の[プライバシーポリシー](https://www.hcaptcha.com/privacy)と[利用規約](https://www.hcaptcha.com/terms)が適用されます。",
    siteKey: "サイトキー",
    secret: "シークレットキー",
  }),
  de: words({
    about: "Zeigt nur im Zweifel Bilder",
    notice:
      "Diese Website ist durch hCaptcha geschützt. Es gelten die [Datenschutzerklärung](https://www.hcaptcha.com/privacy) und die [Geschäftsbedingungen](https://www.hcaptcha.com/terms) von hCaptcha.",
    siteKey: "Websiteschlüssel",
    secret: "Geheimer Schlüssel",
  }),
  fr: words({
    about: "N’affiche des images qu’en cas de doute",
    notice:
      "Ce site est protégé par hCaptcha, dont la [politique de confidentialité](https://www.hcaptcha.com/privacy) et les [conditions générales](https://www.hcaptcha.com/terms) s’appliquent.",
    siteKey: "Clé de site",
    secret: "Clé secrète",
  }),
  "pt-BR": words({
    about: "Mostra imagens apenas em caso de dúvida",
    notice:
      "Este site é protegido pelo hCaptcha, e a [Política de Privacidade](https://www.hcaptcha.com/privacy) e os [Termos de Serviço](https://www.hcaptcha.com/terms) dele se aplicam.",
    siteKey: "Chave do site",
    secret: "Chave secreta",
  }),
});
