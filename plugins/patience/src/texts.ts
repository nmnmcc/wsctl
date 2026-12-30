/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly regular: readonly [label: string, about: string, paid: string, days: string, reason: string];
  readonly weekend: readonly [
    label: string,
    about: string,
    setting: string,
    saturday: string,
    friday: string,
    reason: string,
  ];
}

const words = ({ about, regular, weekend }: Said) => ({
  about,
  deciders: {
    "regular-customers": {
      label: regular[0],
      about: regular[1],
      settings: { paid: { label: regular[2] }, days: { label: regular[3] } },
    },
    weekends: {
      label: weekend[0],
      about: weekend[1],
      settings: { weekend: { label: weekend[2], options: { saturday: weekend[3], friday: weekend[4] } } },
    },
  },
  regular: regular[4],
  weekend: weekend[5],
});

export const texts = Plugin.texts({
  en: words({
    about: "Late fees and suspensions that wait for regular customers and over weekends",
    regular: [
      "Regular customers",
      "More time for customers who have paid some invoices",
      "Invoices paid",
      "Days after the due date",
      "More time for a regular customer",
    ],
    weekend: [
      "Weekends",
      "No late fees and no suspensions on a weekend",
      "Weekend",
      "Saturday and Sunday",
      "Friday and Saturday",
      "Not on a weekend",
    ],
  }),
  de: words({
    about: "Mahngebühren und Sperrungen, die bei Stammkundschaft und an Wochenenden warten",
    regular: [
      "Stammkundschaft",
      "Mehr Zeit nach einigen bezahlten Rechnungen",
      "Bezahlte Rechnungen",
      "Tage nach der Fälligkeit",
      "Mehr Zeit für Stammkundschaft",
    ],
    weekend: [
      "Wochenenden",
      "Keine Mahngebühren und keine Sperrungen am Wochenende",
      "Wochenende",
      "Samstag und Sonntag",
      "Freitag und Samstag",
      "Nicht am Wochenende",
    ],
  }),
  fr: words({
    about: "Des frais de retard et des suspensions qui attendent pour les clients fidèles et le week-end",
    regular: [
      "Clients fidèles",
      "Un délai plus long après quelques factures payées",
      "Factures payées",
      "Jours après l’échéance",
      "Délai plus long pour un client fidèle",
    ],
    weekend: [
      "Week-ends",
      "Ni frais de retard ni suspension le week-end",
      "Week-end",
      "Samedi et dimanche",
      "Vendredi et samedi",
      "Pas le week-end",
    ],
  }),
  "pt-BR": words({
    about: "Multas por atraso e suspensões que esperam para clientes regulares e nos fins de semana",
    regular: [
      "Clientes regulares",
      "Mais prazo para clientes que já pagaram algumas faturas",
      "Faturas pagas",
      "Dias após o vencimento",
      "Mais prazo para um cliente regular",
    ],
    weekend: [
      "Fins de semana",
      "Sem multas por atraso e sem suspensões no fim de semana",
      "Fim de semana",
      "Sábado e domingo",
      "Sexta-feira e sábado",
      "Não no fim de semana",
    ],
  }),
  ja: words({
    about: "常連のお客様と週末の延滞料・停止の猶予",
    regular: [
      "常連のお客様",
      "請求書の支払い実績がある場合の猶予",
      "支払い済みの請求書",
      "支払期限後の日数",
      "常連のお客様への猶予",
    ],
    weekend: [
      "週末",
      "週末は延滞料の請求と停止なし",
      "週末の曜日",
      "土曜日と日曜日",
      "金曜日と土曜日",
      "週末のため翌営業日まで猶予",
    ],
  }),
  "zh-Hans": words({
    about: "对老客户以及在周末暂缓逾期费用和暂停服务",
    regular: ["老客户", "已支付多张账单的客户可获得更多时间", "已支付账单数", "到期后天数", "给予老客户的宽限"],
    weekend: ["周末", "周末不收取逾期费用，也不暂停服务", "周末", "星期六和星期日", "星期五和星期六", "周末暂缓"],
  }),
  "zh-Hant": words({
    about: "對老客戶以及在週末暫緩逾期費用和暫停服務",
    regular: ["老客戶", "已支付多張帳單的客戶可獲得更多時間", "已支付帳單數", "到期後天數", "給予老客戶的寬限"],
    weekend: ["週末", "週末不收取逾期費用，也不暫停服務", "週末", "星期六和星期日", "星期五和星期六", "週末暫緩"],
  }),
});

export const because = (
  pick: (words: { readonly regular?: string; readonly weekend?: string }) => string | undefined,
) => Plugin.translated(texts, pick);
