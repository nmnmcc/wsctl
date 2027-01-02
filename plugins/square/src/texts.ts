/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  gateways: { square: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "Square",
    about: "Cards and other payment methods, renewals from the saved card",
    pay: "Pay by card",
    settings: {
      sandbox: { label: "Test environment", hint: "connect.squareupsandbox.com" },
      accessToken: { label: "Access token", hint: "Developer Console › Credentials" },
      currency: { label: "Currency", hint: "Of the location at Square" },
      locationId: { label: "Location ID", hint: "Empty: the main location" },
      keepMethods: { label: "Keep payment methods for renewals" },
      signatureKey: { label: "Webhook signature key" },
    },
  }),
  "zh-Hans": words({
    label: "Square",
    about: "银行卡及其他付款方式，续费从已保存的卡扣款",
    pay: "使用银行卡付款",
    settings: {
      sandbox: { label: "测试环境" },
      accessToken: { label: "访问令牌" },
      currency: { label: "货币", hint: "Square 营业地点的货币" },
      locationId: { label: "营业地点 ID", hint: "留空：主要营业地点" },
      keepMethods: { label: "保存付款方式用于续费" },
      signatureKey: { label: "Webhook 签名密钥" },
    },
  }),
  "zh-Hant": words({
    label: "Square",
    about: "銀行卡及其他付款方式，續費從已儲存的卡扣款",
    pay: "使用卡片付款",
    settings: {
      sandbox: { label: "測試環境" },
      accessToken: { label: "存取權杖" },
      currency: { label: "貨幣", hint: "Square 營業地點的貨幣" },
      locationId: { label: "營業地點 ID", hint: "留空：主要營業地點" },
      keepMethods: { label: "儲存付款方式以供續費" },
      signatureKey: { label: "Webhook 簽署密鑰" },
    },
  }),
  ja: words({
    label: "Square",
    about: "カードなどの支払い方法、更新は保存済みのカードから",
    pay: "カードで支払う",
    settings: {
      sandbox: { label: "テスト環境" },
      accessToken: { label: "アクセストークン" },
      currency: { label: "通貨", hint: "Square の店舗の通貨" },
      locationId: { label: "店舗 ID", hint: "空欄：メインの店舗" },
      keepMethods: { label: "更新用にお支払い方法を保存する" },
      signatureKey: { label: "Webhook の署名キー" },
    },
  }),
  de: words({
    label: "Square",
    about: "Karten und weitere Zahlungsmittel, Verlängerungen über die gespeicherte Karte",
    pay: "Per Karte bezahlen",
    settings: {
      sandbox: { label: "Testumgebung" },
      accessToken: { label: "Zugriffstoken" },
      currency: { label: "Währung", hint: "Die des Standorts bei Square" },
      locationId: { label: "Standort-ID", hint: "Leer: der Hauptstandort" },
      keepMethods: { label: "Zahlungsmittel für Verlängerungen hinterlegen" },
      signatureKey: { label: "Signaturschlüssel des Webhooks" },
    },
  }),
  fr: words({
    label: "Square",
    about: "Cartes et autres moyens de paiement, renouvellements sur la carte enregistrée",
    pay: "Payer par carte",
    settings: {
      sandbox: { label: "Environnement de test" },
      accessToken: { label: "Jeton d’accès" },
      currency: { label: "Devise", hint: "Celle du point de vente Square" },
      locationId: { label: "Identifiant du point de vente", hint: "Vide : le point de vente principal" },
      keepMethods: { label: "Enregistrer les moyens de paiement pour les renouvellements" },
      signatureKey: { label: "Clé de signature du webhook" },
    },
  }),
  "pt-BR": words({
    label: "Square",
    about: "Cartões e outras formas de pagamento, renovações no cartão salvo",
    pay: "Pagar com cartão",
    settings: {
      sandbox: { label: "Ambiente de testes" },
      accessToken: { label: "Token de acesso" },
      currency: { label: "Moeda", hint: "A do local na Square" },
      locationId: { label: "ID do local", hint: "Vazio: o local principal" },
      keepMethods: { label: "Salvar formas de pagamento para renovações" },
      signatureKey: { label: "Chave de assinatura do webhook" },
    },
  }),
});
