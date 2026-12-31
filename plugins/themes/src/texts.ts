/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

export const texts = Plugin.texts({
  en: {
    about: "Two looks for the pages for customers and the emails",
    themes: {
      paper: { label: "Paper", about: "Warm grounds and a typeface with serifs" },
      harbour: { label: "Harbour", about: "Blue greys and round corners" },
    },
  },
  de: {
    about: "Zwei Designs für die Seiten für die Kundschaft und die E-Mails",
    themes: {
      paper: { label: "Papier", about: "Warme Hintergründe und eine Schrift mit Serifen" },
      harbour: { label: "Hafen", about: "Blaugraue Töne und runde Ecken" },
    },
  },
  fr: {
    about: "Deux thèmes pour les pages des clients et les e-mails",
    themes: {
      paper: { label: "Papier", about: "Des fonds chauds et une police à empattements" },
      harbour: { label: "Port", about: "Des gris bleutés et des angles arrondis" },
    },
  },
  "pt-BR": {
    about: "Dois temas para as páginas dos clientes e os e-mails",
    themes: {
      paper: { label: "Papel", about: "Fundos quentes e uma fonte com serifa" },
      harbour: { label: "Porto", about: "Cinzas azulados e cantos arredondados" },
    },
  },
  ja: {
    about: "顧客向けページとメールのための 2 つのテーマ",
    themes: {
      paper: { label: "ペーパー", about: "暖かみのある背景とセリフ体の書体" },
      harbour: { label: "ハーバー", about: "青みがかったグレーと丸い角" },
    },
  },
  "zh-Hans": {
    about: "用于客户页面和邮件的两款外观主题",
    themes: {
      paper: { label: "纸张", about: "暖色背景和衬线字体" },
      harbour: { label: "港湾", about: "蓝灰色调和圆角" },
    },
  },
  "zh-Hant": {
    about: "用於客戶頁面和郵件的兩款佈景主題",
    themes: {
      paper: { label: "紙張", about: "暖色背景和襯線字型" },
      harbour: { label: "港灣", about: "藍灰色調和圓角" },
    },
  },
});
