/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly apiKey: string;
  readonly rules: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, apiKey, rules }: Said) => ({
  about,
  assessors: {
    fraudlabspro: { label: "FraudLabs Pro", about, settings: { apiKey: { label: apiKey, hint: rules } } },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Fraud check of orders by the rules that are set at FraudLabs Pro",
    apiKey: "API key",
    rules: "The rules at FraudLabs Pro decide which orders wait",
  }),
  "zh-Hans": words({
    about: "按 FraudLabs Pro 上的自有规则检查订单欺诈",
    apiKey: "API 密钥",
    rules: "哪些订单需要等待，由 FraudLabs Pro 上的规则决定",
  }),
  "zh-Hant": words({
    about: "依 FraudLabs Pro 上的自訂規則檢查訂單詐騙",
    apiKey: "API 金鑰",
    rules: "哪些訂單需要等待，由 FraudLabs Pro 上的規則決定",
  }),
  ja: words({
    about: "FraudLabs Pro の自社ルールによる注文の不正チェック",
    apiKey: "API キー",
    rules: "保留する注文は FraudLabs Pro 側のルールで決定",
  }),
  de: words({
    about: "Betrugsprüfung von Bestellungen nach eigenen Regeln bei FraudLabs Pro",
    apiKey: "API-Schlüssel",
    rules: "Welche Bestellungen warten, entscheiden die Regeln bei FraudLabs Pro",
  }),
  fr: words({
    about: "Contrôle antifraude des commandes selon vos règles chez FraudLabs Pro",
    apiKey: "Clé d’API",
    rules: "Les règles chez FraudLabs Pro décident quelles commandes attendent",
  }),
  "pt-BR": words({
    about: "Verificação antifraude dos pedidos por regras próprias no FraudLabs Pro",
    apiKey: "Chave de API",
    rules: "As regras no FraudLabs Pro decidem quais pedidos aguardam",
  }),
});
