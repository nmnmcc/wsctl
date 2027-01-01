/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Setting {
  readonly label: string;
  readonly hint: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  environments,
  environment,
  token,
  persons,
  oss,
}: {
  readonly about: string;
  readonly environment: Setting;
  readonly environments: Readonly<Record<"production" | "demo" | "test", string>>;
  readonly token: Setting;
  readonly persons: Setting;
  readonly oss: Setting;
}) => ({
  about,
  invoiceSystems: {
    ksef: {
      label: "KSeF",
      about,
      settings: {
        environment: { ...environment, choices: environments },
        nip: { label: "NIP", hint: "1234563218" },
        token,
        persons,
        oss,
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "The national invoice system of Poland, which gives each invoice its number",
    environment: { label: "Environment", hint: "Only invoices in production count in law" },
    environments: { production: "Production", demo: "Demo", test: "Test" },
    token: { label: "KSeF token", hint: "With the permission to issue invoices" },
    persons: { label: "Invoices to private individuals", hint: "The law leaves it to the seller" },
    oss: { label: "VAT of other member states through the OSS", hint: "For buyers without a VAT number" },
  }),
  "zh-Hans": words({
    about: "波兰的国家账单系统，由它为每张账单分配编号",
    environment: { label: "环境", hint: "只有正式环境中的账单具有法律效力" },
    environments: { production: "正式环境", demo: "演示环境", test: "测试环境" },
    token: { label: "KSeF 令牌", hint: "需要开具账单的权限" },
    persons: { label: "上报开给个人的账单", hint: "法律允许卖方自行决定" },
    oss: { label: "通过 OSS 申报其他成员国的增值税", hint: "适用于没有增值税号的买方" },
  }),
  "zh-Hant": words({
    about: "波蘭的國家帳單系統，由它為每張帳單指派編號",
    environment: { label: "環境", hint: "只有正式環境中的帳單具有法律效力" },
    environments: { production: "正式環境", demo: "展示環境", test: "測試環境" },
    token: { label: "KSeF 權杖", hint: "需要開立帳單的權限" },
    persons: { label: "申報開給個人的帳單", hint: "法律允許賣方自行決定" },
    oss: { label: "透過 OSS 申報其他成員國的增值稅", hint: "適用於沒有增值稅號的買方" },
  }),
  ja: words({
    about: "ポーランドの国の請求書システム。請求書ごとに番号を付与します",
    environment: { label: "環境", hint: "法的な効力があるのは本番環境の請求書だけです" },
    environments: { production: "本番環境", demo: "デモ環境", test: "テスト環境" },
    token: { label: "KSeF トークン", hint: "請求書を発行する権限が必要です" },
    persons: { label: "個人宛ての請求書も登録", hint: "法律上、売り手が選べます" },
    oss: { label: "他の加盟国の VAT を OSS で申告", hint: "VAT 番号のない買い手が対象です" },
  }),
  de: words({
    about: "Das nationale Rechnungssystem Polens, das jeder Rechnung ihre Nummer gibt",
    environment: { label: "Umgebung", hint: "Nur Rechnungen in der Produktion gelten rechtlich" },
    environments: { production: "Produktion", demo: "Demo", test: "Test" },
    token: { label: "KSeF-Token", hint: "Mit der Berechtigung, Rechnungen auszustellen" },
    persons: { label: "Rechnungen an Privatpersonen", hint: "Das Gesetz stellt es dem Verkäufer frei" },
    oss: {
      label: "Umsatzsteuer anderer Mitgliedstaaten über den OSS",
      hint: "Für Käufer ohne USt-IdNr.",
    },
  }),
  fr: words({
    about: "Le système national de facturation de la Pologne, qui donne son numéro à chaque facture",
    environment: { label: "Environnement", hint: "Seules les factures en production ont une valeur juridique" },
    environments: { production: "Production", demo: "Démonstration", test: "Test" },
    token: { label: "Jeton KSeF", hint: "Avec l’autorisation d’émettre des factures" },
    persons: { label: "Factures aux particuliers", hint: "La loi laisse le choix au vendeur" },
    oss: {
      label: "TVA des autres États membres par le guichet unique (OSS)",
      hint: "Pour les acheteurs sans numéro de TVA",
    },
  }),
  "pt-BR": words({
    about: "O sistema nacional de faturamento da Polônia, que dá a cada fatura o seu número",
    environment: { label: "Ambiente", hint: "Só as faturas em produção têm valor legal" },
    environments: { production: "Produção", demo: "Demonstração", test: "Teste" },
    token: { label: "Token do KSeF", hint: "Com permissão para emitir faturas" },
    persons: { label: "Faturas para pessoas físicas", hint: "A lei deixa a escolha ao vendedor" },
    oss: { label: "IVA de outros Estados-membros pelo OSS", hint: "Para compradores sem número de IVA" },
  }),
});
