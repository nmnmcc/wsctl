/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  gateways: { razorpay: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "Razorpay",
    about: "Cards, UPI and net banking in India, renewals by mandate",
    pay: "Pay online",
    settings: {
      keepMethods: {
        label: "Keep payment methods for renewals",
        hint: "Cards and UPI, up to ₹15,000 for each renewal",
      },
      international: { label: "International payments are activated", hint: "Otherwise payments are in INR only" },
      businessName: { label: "Name on the payment page" },
      keyId: { label: "Key ID", hint: "Account & Settings › API Keys, rzp_…" },
      keySecret: { label: "Key secret" },
      webhookSecret: { label: "Webhook secret", hint: "The one that you enter for the webhook at Razorpay" },
    },
  }),
  "zh-Hans": words({
    label: "Razorpay",
    about: "印度的银行卡、UPI 和网上银行付款，续费凭授权扣款",
    pay: "在线支付",
    settings: {
      keepMethods: { label: "保存付款方式用于续费", hint: "银行卡和 UPI，每次续费最高 ₹15,000" },
      international: { label: "已开通国际付款", hint: "未开通时仅以 INR 收款" },
      businessName: { label: "付款页面上显示的名称" },
      keyId: { label: "Key ID", hint: "Account & Settings › API Keys，rzp_…" },
      keySecret: { label: "Key secret" },
      webhookSecret: { label: "Webhook 密钥", hint: "您在 Razorpay 为该 Webhook 填写的密钥" },
    },
  }),
  "zh-Hant": words({
    label: "Razorpay",
    about: "印度的銀行卡、UPI 和網路銀行付款，續費憑授權扣款",
    pay: "線上付款",
    settings: {
      keepMethods: { label: "儲存付款方式以供續費", hint: "銀行卡和 UPI，每次續費最高 ₹15,000" },
      international: { label: "已開通國際付款", hint: "未開通時僅以 INR 收款" },
      businessName: { label: "付款頁面上顯示的名稱" },
      keyId: { label: "Key ID", hint: "Account & Settings › API Keys，rzp_…" },
      keySecret: { label: "Key secret" },
      webhookSecret: { label: "Webhook 密鑰", hint: "您在 Razorpay 為該 Webhook 填寫的密鑰" },
    },
  }),
  ja: words({
    label: "Razorpay",
    about: "インドのカード、UPI、ネットバンキング、更新は承認済みの引き落としで",
    pay: "オンラインで支払う",
    settings: {
      keepMethods: { label: "更新用にお支払い方法を保存する", hint: "カードと UPI、更新 1 回につき ₹15,000 まで" },
      international: { label: "海外からの支払いを有効化済み", hint: "有効でない場合は INR のみ" },
      businessName: { label: "支払いページに表示する名称" },
      keyId: { label: "Key ID", hint: "Account & Settings › API Keys、rzp_…" },
      keySecret: { label: "Key secret" },
      webhookSecret: { label: "Webhook のシークレット", hint: "Razorpay で Webhook に設定したもの" },
    },
  }),
  de: words({
    label: "Razorpay",
    about: "Karten, UPI und Netbanking in Indien, Verlängerungen per Mandat",
    pay: "Online bezahlen",
    settings: {
      keepMethods: {
        label: "Zahlungsmittel für Verlängerungen hinterlegen",
        hint: "Karten und UPI, bis ₹15.000 je Verlängerung",
      },
      international: { label: "Internationale Zahlungen sind freigeschaltet", hint: "Sonst nur Zahlungen in INR" },
      businessName: { label: "Name auf der Zahlungsseite" },
      keyId: { label: "Key ID", hint: "Account & Settings › API Keys, rzp_…" },
      keySecret: { label: "Key secret" },
      webhookSecret: { label: "Secret des Webhooks", hint: "Wie bei Razorpay für den Webhook eingegeben" },
    },
  }),
  fr: words({
    label: "Razorpay",
    about: "Cartes, UPI et banque en ligne en Inde, renouvellements par mandat",
    pay: "Payer en ligne",
    settings: {
      keepMethods: {
        label: "Enregistrer les moyens de paiement pour les renouvellements",
        hint: "Cartes et UPI, jusqu’à 15 000 ₹ par renouvellement",
      },
      international: { label: "Les paiements internationaux sont activés", hint: "Sinon, paiements en INR uniquement" },
      businessName: { label: "Nom affiché sur la page de paiement" },
      keyId: { label: "Key ID", hint: "Account & Settings › API Keys, rzp_…" },
      keySecret: { label: "Key secret" },
      webhookSecret: { label: "Secret du webhook", hint: "Celui que vous saisissez pour le webhook chez Razorpay" },
    },
  }),
  "pt-BR": words({
    label: "Razorpay",
    about: "Cartões, UPI e internet banking na Índia, renovações por autorização",
    pay: "Pagar online",
    settings: {
      keepMethods: {
        label: "Salvar formas de pagamento para renovações",
        hint: "Cartões e UPI, até ₹ 15.000 por renovação",
      },
      international: { label: "Pagamentos internacionais ativados", hint: "Caso contrário, apenas em INR" },
      businessName: { label: "Nome na página de pagamento" },
      keyId: { label: "Key ID", hint: "Account & Settings › API Keys, rzp_…" },
      keySecret: { label: "Key secret" },
      webhookSecret: { label: "Segredo do webhook", hint: "O que você informa para o webhook na Razorpay" },
    },
  }),
});
