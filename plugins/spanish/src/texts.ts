/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

export const texts = Plugin.texts({
  en: {
    about: "Spanish for customers, on the pages and in emails and documents",
    languages: {
      es: { label: "Spanish", about: "Spanish as it is understood in every country, addressing people as “usted”" },
    },
  },
  de: {
    about: "Spanisch für die Kundschaft, auf den Seiten und in E-Mails und Dokumenten",
    languages: {
      es: { label: "Spanisch", about: "Spanisch, wie es in jedem Land verstanden wird, mit der Anrede „usted“" },
    },
  },
  fr: {
    about: "L’espagnol pour les clients, sur les pages et dans les e-mails et les documents",
    languages: {
      es: { label: "Espagnol", about: "Un espagnol compris dans tous les pays, avec vouvoiement (usted)" },
    },
  },
  "pt-BR": {
    about: "Espanhol para os clientes, nas páginas e em e-mails e documentos",
    languages: {
      es: { label: "Espanhol", about: "Espanhol compreendido em todos os países, com o tratamento “usted”" },
    },
  },
  ja: {
    about: "顧客向けのページ、メール、書類をスペイン語に対応",
    languages: { es: { label: "スペイン語", about: "どの国でも通じるスペイン語（敬称は usted）" } },
  },
  "zh-Hans": {
    about: "面向客户的西班牙语页面、邮件和文档",
    languages: { es: { label: "西班牙语", about: "各国通用的西班牙语，以 usted 称呼对方" } },
  },
  "zh-Hant": {
    about: "面向客戶的西班牙語頁面、郵件和文件",
    languages: { es: { label: "西班牙語", about: "各國通用的西班牙語，以 usted 稱呼對方" } },
  },
});
