/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** Every company asks for the same, as all of them are one system. */
const words = <Module extends { readonly about: string }>(module: Module, any: string) => ({
  about: module.about,
  registrars: {
    resellerclub: { label: "ResellerClub", ...module },
    netearthone: { label: "NetEarthOne", ...module },
    resellbiz: { label: "Resell.biz", ...module },
    resellercamp: { label: "ResellerCamp", ...module },
    stargate: { label: "Stargate", ...module },
    logicboxes: { label: "LogicBoxes", ...module, about: any },
  },
});

export const texts = Plugin.texts({
  en: words(
    {
      about: "Reseller account, API key",
      settings: {
        resellerId: { label: "Reseller ID" },
        customerId: {
          label: "Customer ID",
          hint: "For all domains",
        },
        sandbox: { label: "Test environment", hint: "test.httpapi.com" },
        apiKey: {
          label: "API key",
          hint: "Settings › API",
        },
      },
    },
    "Any other reseller of LogicBoxes",
  ),
  "zh-Hans": words(
    {
      about: "经销商账户、API 密钥",
      settings: {
        resellerId: { label: "代理商 ID" },
        customerId: { label: "客户 ID", hint: "用于所有域名" },
        sandbox: { label: "测试环境" },
        apiKey: {
          label: "API 密钥",
        },
      },
    },
    "其他使用 LogicBoxes 的经销商",
  ),
  "zh-Hant": words(
    {
      about: "經銷商帳戶、API 金鑰",
      settings: {
        resellerId: { label: "經銷商 ID" },
        customerId: { label: "客戶 ID", hint: "用於所有網域" },
        sandbox: { label: "測試環境" },
        apiKey: {
          label: "API 金鑰",
        },
      },
    },
    "其他使用 LogicBoxes 的經銷商",
  ),
  ja: words(
    {
      about: "リセラーアカウント、API キー",
      settings: {
        resellerId: { label: "リセラー ID" },
        customerId: { label: "顧客 ID", hint: "すべてのドメイン用" },
        sandbox: { label: "テスト環境" },
        apiKey: {
          label: "API キー",
        },
      },
    },
    "LogicBoxes を使うその他のリセラー",
  ),
  de: words(
    {
      about: "Reseller-Konto, API-Schlüssel",
      settings: {
        resellerId: { label: "Reseller-ID" },
        customerId: {
          label: "Kundennummer",
          hint: "Für alle Domains",
        },
        sandbox: { label: "Testumgebung" },
        apiKey: {
          label: "API-Schlüssel",
        },
      },
    },
    "Jeder andere Reseller von LogicBoxes",
  ),
  fr: words(
    {
      about: "Compte de revendeur, clé d’API",
      settings: {
        resellerId: { label: "Numéro de revendeur" },
        customerId: {
          label: "Numéro de client",
          hint: "Pour tous les domaines",
        },
        sandbox: {
          label: "Environnement de test",
        },
        apiKey: {
          label: "Clé d’API",
        },
      },
    },
    "Tout autre revendeur de LogicBoxes",
  ),
  "pt-BR": words(
    {
      about: "Conta de revendedor, chave de API",
      settings: {
        resellerId: { label: "ID de revenda" },
        customerId: {
          label: "ID do cliente",
          hint: "Para todos os domínios",
        },
        sandbox: { label: "Ambiente de testes" },
        apiKey: {
          label: "Chave de API",
        },
      },
    },
    "Qualquer outro revendedor da LogicBoxes",
  ),
});
