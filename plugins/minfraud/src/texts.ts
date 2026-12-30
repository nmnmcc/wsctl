/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly accountId: string;
  readonly licenseKey: string;
  readonly service: string;
  readonly serviceHint: string;
  readonly limit: string;
  readonly limitHint: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, accountId, licenseKey, limit, limitHint, service, serviceHint }: Said) => ({
  about,
  assessors: {
    minfraud: {
      label: "MaxMind minFraud",
      about,
      settings: {
        accountId: { label: accountId },
        licenseKey: { label: licenseKey, hint: "Account → Manage License Keys" },
        service: {
          label: service,
          hint: serviceHint,
          choices: { score: "Score", insights: "Insights", factors: "Factors" },
        },
        limit: { label: limit, hint: limitHint },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "How likely an order is a fraud, by MaxMind",
    accountId: "Account ID",
    licenseKey: "License key",
    service: "Service",
    serviceHint: "Reasons come with Factors",
    limit: "Suspicious from",
    limitHint: "Score from 1 to 99, such as 20; custom rules at MaxMind come first",
  }),
  "zh-Hans": words({
    about: "由 MaxMind 评估订单的欺诈风险",
    accountId: "账户 ID",
    licenseKey: "许可证密钥",
    service: "服务",
    serviceHint: "Factors 会给出原因",
    limit: "可疑分数线",
    limitHint: "1 至 99 分，例如 20；MaxMind 上的自定义规则优先",
  }),
  "zh-Hant": words({
    about: "由 MaxMind 評估訂單的詐騙風險",
    accountId: "帳戶 ID",
    licenseKey: "授權金鑰",
    service: "服務",
    serviceHint: "Factors 會提供原因",
    limit: "可疑分數線",
    limitHint: "1 至 99 分，例如 20；MaxMind 上的自訂規則優先",
  }),
  ja: words({
    about: "MaxMind による注文の不正リスク判定",
    accountId: "アカウント ID",
    licenseKey: "ライセンスキー",
    service: "サービス",
    serviceHint: "理由が示されるのは Factors",
    limit: "疑いありとする点数",
    limitHint: "1～99 点（例：20）。MaxMind のカスタムルールが優先",
  }),
  de: words({
    about: "Betrugsrisiko von Bestellungen, bewertet von MaxMind",
    accountId: "Konto-ID",
    licenseKey: "Lizenzschlüssel",
    service: "Dienst",
    serviceHint: "Gründe nennt Factors",
    limit: "Auffällig ab",
    limitHint: "Wert von 1 bis 99, etwa 20; eigene Regeln bei MaxMind gehen vor",
  }),
  fr: words({
    about: "Risque de fraude des commandes, évalué par MaxMind",
    accountId: "Identifiant du compte",
    licenseKey: "Clé de licence",
    service: "Service",
    serviceHint: "Factors donne les raisons",
    limit: "Suspecte à partir de",
    limitHint: "Score de 1 à 99, par exemple 20 ; vos règles chez MaxMind priment",
  }),
  "pt-BR": words({
    about: "Risco de fraude dos pedidos, avaliado pela MaxMind",
    accountId: "ID da conta",
    licenseKey: "Chave de licença",
    service: "Serviço",
    serviceHint: "Factors informa os motivos",
    limit: "Suspeito a partir de",
    limitHint: "Pontuação de 1 a 99, por exemplo 20; regras próprias na MaxMind têm prioridade",
  }),
});
