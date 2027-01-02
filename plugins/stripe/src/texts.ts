/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** What the plugin says of itself is what it says of the payments, for which most have it. */
const words = <
  Module extends { readonly about: string; readonly settings: { readonly restrictedKey: { readonly label: string } } },
>(
  module: Module,
  taxes: string,
) => ({
  about: module.about,
  gateways: { stripe: module },
  taxServices: {
    "stripe-tax": { label: "Stripe Tax", about: taxes, settings: { restrictedKey: module.settings.restrictedKey } },
  },
});

export const texts = Plugin.texts({
  en: words(
    {
      label: "Stripe",
      about: "Cards and other payment methods, renewals from the saved card",
      pay: "Pay by card or bank account",
      settings: {
        keepMethods: {
          label: "Keep payment methods for renewals",
        },
        publishableKey: {
          label: "Publishable key",
          hint: "pk_…",
        },
        restrictedKey: {
          label: "Restricted key",
          hint: "Developers › API keys, rk_…",
        },
        webhookSecret: {
          label: "Webhook signing secret",
          hint: "whsec_…",
        },
      },
    },
    "Sales taxes in the United States by exact address, and a report of every sale",
  ),
  "zh-Hans": words(
    {
      label: "Stripe",
      about: "银行卡及其他付款方式，续费从已保存的卡扣款",
      pay: "使用银行卡或银行账户付款",
      settings: {
        keepMethods: {
          label: "保存付款方式用于续费",
        },
        publishableKey: {
          label: "可发布密钥",
        },
        restrictedKey: { label: "受限密钥" },
        webhookSecret: {
          label: "Webhook 签名密钥",
        },
      },
    },
    "按具体地址计算美国销售税，并上报每笔销售",
  ),
  "zh-Hant": words(
    {
      label: "Stripe",
      about: "銀行卡及其他付款方式，續費從已儲存的卡扣款",
      pay: "使用卡片或銀行帳戶付款",
      settings: {
        keepMethods: {
          label: "儲存付款方式以供續費",
        },
        publishableKey: {
          label: "可發布金鑰",
        },
        restrictedKey: { label: "受限制金鑰" },
        webhookSecret: {
          label: "Webhook 簽署密鑰",
        },
      },
    },
    "按詳細地址計算美國銷售稅，並回報每筆銷售",
  ),
  ja: words(
    {
      label: "Stripe",
      about: "カードなどの支払い方法、更新は保存済みのカードから",
      pay: "カードまたは銀行口座で支払う",
      settings: {
        keepMethods: {
          label: "更新用にお支払い方法を保存する",
        },
        publishableKey: {
          label: "公開可能キー",
        },
        restrictedKey: {
          label: "制限付きキー",
        },
        webhookSecret: {
          label: "Webhook の署名シークレット",
        },
      },
    },
    "アメリカの売上税を住所ごとに計算し、すべての売上を報告",
  ),
  de: words(
    {
      label: "Stripe",
      about: "Karten und weitere Zahlungsmittel, Verlängerungen über die gespeicherte Karte",
      pay: "Mit Karte oder Bankkonto bezahlen",
      settings: {
        keepMethods: {
          label: "Zahlungsmittel für Verlängerungen hinterlegen",
        },
        publishableKey: {
          label: "Veröffentlichbarer Schlüssel",
        },
        restrictedKey: {
          label: "Eingeschränkter Schlüssel",
        },
        webhookSecret: {
          label: "Signaturschlüssel des Webhooks",
        },
      },
    },
    "Umsatzsteuern in den USA nach genauer Adresse, mit Meldung jedes Verkaufs",
  ),
  fr: words(
    {
      label: "Stripe",
      about: "Cartes et autres moyens de paiement, renouvellements sur la carte enregistrée",
      pay: "Payer par carte ou compte bancaire",
      settings: {
        keepMethods: {
          label: "Enregistrer les moyens de paiement pour les renouvellements",
        },
        publishableKey: {
          label: "Clé publiable",
        },
        restrictedKey: {
          label: "Clé limitée",
        },
        webhookSecret: {
          label: "Clé de signature du webhook",
        },
      },
    },
    "Taxes de vente aux États-Unis selon l’adresse exacte, avec déclaration de chaque vente",
  ),
  "pt-BR": words(
    {
      label: "Stripe",
      about: "Cartões e outras formas de pagamento, renovações no cartão salvo",
      pay: "Pagar com cartão ou conta bancária",
      settings: {
        keepMethods: {
          label: "Salvar formas de pagamento para renovações",
        },
        publishableKey: {
          label: "Chave publicável",
        },
        restrictedKey: {
          label: "Chave restrita",
        },
        webhookSecret: {
          label: "Chave de assinatura do webhook",
        },
      },
    },
    "Impostos sobre vendas nos Estados Unidos por endereço exato, com registro de cada venda",
  ),
});
