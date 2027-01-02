/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Setting {
  readonly label: string;
  readonly hint: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  clientId,
  clientSecret,
  environment,
  environments,
  refreshToken,
}: {
  readonly about: string;
  readonly environment: Setting;
  readonly environments: Readonly<Record<"production" | "test", string>>;
  readonly clientId: Setting;
  readonly clientSecret: Setting;
  readonly refreshToken: Setting;
}) => ({
  about,
  invoiceSystems: {
    efactura: {
      label: "RO e-Factura",
      about,
      settings: {
        environment: { ...environment, choices: environments },
        cif: { label: "CIF", hint: "RO12345674" },
        clientId,
        clientSecret,
        refreshToken,
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "The national invoice system of Romania, which seals each invoice and hands it to the buyer",
    environment: { label: "Environment", hint: "Only invoices in production count in law" },
    environments: { production: "Production", test: "Test" },
    clientId: { label: "Client ID", hint: "Of the application registered at anaf.ro" },
    clientSecret: { label: "Client secret", hint: "Of the same application" },
    refreshToken: { label: "Refresh token", hint: "From signing in with the qualified certificate, once a year" },
  }),
  "zh-Hans": words({
    about: "罗马尼亚的国家账单系统，由它为每张账单加盖电子印章并送交买方",
    environment: { label: "环境", hint: "只有正式环境中的账单具有法律效力" },
    environments: { production: "正式环境", test: "测试环境" },
    clientId: { label: "客户端 ID", hint: "来自在 anaf.ro 注册的应用" },
    clientSecret: { label: "客户端密钥", hint: "来自同一应用" },
    refreshToken: { label: "刷新令牌", hint: "每年用合格证书登录一次后取得" },
  }),
  "zh-Hant": words({
    about: "羅馬尼亞的國家帳單系統，由它為每張帳單加蓋電子印章並送交買方",
    environment: { label: "環境", hint: "只有正式環境中的帳單具有法律效力" },
    environments: { production: "正式環境", test: "測試環境" },
    clientId: { label: "用戶端 ID", hint: "來自在 anaf.ro 註冊的應用程式" },
    clientSecret: { label: "用戶端密鑰", hint: "來自同一應用程式" },
    refreshToken: { label: "重新整理權杖", hint: "每年以合格憑證登入一次後取得" },
  }),
  ja: words({
    about: "ルーマニアの国の請求書システム。請求書ごとに電子印を付し、買い手に届けます",
    environment: { label: "環境", hint: "法的な効力があるのは本番環境の請求書だけです" },
    environments: { production: "本番環境", test: "テスト環境" },
    clientId: { label: "クライアント ID", hint: "anaf.ro に登録したアプリケーションのもの" },
    clientSecret: { label: "クライアントシークレット", hint: "同じアプリケーションのもの" },
    refreshToken: { label: "リフレッシュトークン", hint: "年に一度、適格証明書でログインして取得します" },
  }),
  de: words({
    about: "Das nationale Rechnungssystem Rumäniens, das jede Rechnung siegelt und dem Käufer übergibt",
    environment: { label: "Umgebung", hint: "Nur Rechnungen in der Produktion gelten rechtlich" },
    environments: { production: "Produktion", test: "Test" },
    clientId: { label: "Client-ID", hint: "Der Anwendung, die bei anaf.ro registriert ist" },
    clientSecret: { label: "Client-Secret", hint: "Derselben Anwendung" },
    refreshToken: {
      label: "Refresh-Token",
      hint: "Aus der Anmeldung mit dem qualifizierten Zertifikat, einmal im Jahr",
    },
  }),
  fr: words({
    about: "Le système national de facturation de la Roumanie, qui scelle chaque facture et la remet à l’acheteur",
    environment: { label: "Environnement", hint: "Seules les factures en production ont une valeur juridique" },
    environments: { production: "Production", test: "Test" },
    clientId: { label: "Identifiant client", hint: "De l’application enregistrée sur anaf.ro" },
    clientSecret: { label: "Secret client", hint: "De la même application" },
    refreshToken: {
      label: "Jeton d’actualisation",
      hint: "Obtenu en se connectant avec le certificat qualifié, une fois par an",
    },
  }),
  "pt-BR": words({
    about: "O sistema nacional de faturamento da Romênia, que sela cada fatura e a entrega ao comprador",
    environment: { label: "Ambiente", hint: "Só as faturas em produção têm valor legal" },
    environments: { production: "Produção", test: "Teste" },
    clientId: { label: "ID do cliente", hint: "Do aplicativo registrado em anaf.ro" },
    clientSecret: { label: "Segredo do cliente", hint: "Do mesmo aplicativo" },
    refreshToken: {
      label: "Token de atualização",
      hint: "Obtido ao entrar com o certificado qualificado, uma vez por ano",
    },
  }),
});
