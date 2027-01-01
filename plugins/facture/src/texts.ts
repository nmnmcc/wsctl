/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** What the notes may be like. They stand on the invoice, so they are in French for everybody. */
const examples = {
  penalties: "Pénalités de retard au taux de … % par an",
  recovery: "Indemnité forfaitaire de 40 € pour frais de recouvrement",
  discount: "Pas d’escompte pour paiement anticipé",
};

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  ...told
}: Readonly<
  Record<
    | "about"
    | "address"
    | "addressHint"
    | "clientId"
    | "clientSecret"
    | "debits"
    | "discount"
    | "flows"
    | "franchise"
    | "organization"
    | "organizationHint"
    | "payments"
    | "penalties"
    | "recovery"
    | "reported"
    | "reportedHint"
    | "tokens"
    | "tokensHint"
    | "vat",
    string
  >
>) => ({
  about,
  invoiceSystems: {
    facture: {
      label: "Plateforme agréée (XP Z12-013)",
      about,
      settings: {
        flows: { label: told.flows, hint: "https://api.flow.example.com/flow-service" },
        tokens: { label: told.tokens, hint: told.tokensHint },
        clientId: { label: told.clientId },
        clientSecret: { label: told.clientSecret },
        organization: { label: told.organization, hint: told.organizationHint },
        address: { label: told.address, hint: told.addressHint },
        vat: {
          label: told.vat,
          choices: { payments: told.payments, debits: told.debits, franchise: told.franchise },
        },
        penalties: { label: `${told.penalties} (PMD)`, hint: examples.penalties },
        recovery: { label: `${told.recovery} (PMT)`, hint: examples.recovery },
        discount: { label: `${told.discount} (AAB)`, hint: examples.discount },
        reported: { label: told.reported, hint: told.reportedHint },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Sends the invoices of a company in France through its approved platform (plateforme agréée)",
    flows: "Address of the Flow Service",
    tokens: "Address for tokens (OAuth 2.0)",
    tokensHint: "Named by the platform",
    clientId: "Client ID",
    clientSecret: "Client secret",
    organization: "Organisation ID",
    organizationHint: "Only if the platform wants one",
    address: "Address of the company in the directory",
    addressHint: "Empty: its SIREN",
    vat: "VAT on services",
    payments: "Due when a payment arrives",
    debits: "Due when it is invoiced, by option (TVA sur les débits)",
    franchise: "Not charged (franchise en base)",
    penalties: "Note on late payment",
    recovery: "Note on the costs of recovery",
    discount: "Note on early payment",
    reported: "Send invoices to private individuals and abroad as well",
    reportedHint: "Only if the platform makes the reports (e-reporting) of them",
  }),
  "zh-Hans": words({
    about: "将法国公司的账单经由其经批准的平台（plateforme agréée）发送",
    flows: "Flow Service 的地址",
    tokens: "获取令牌的地址（OAuth 2.0）",
    tokensHint: "由平台提供",
    clientId: "客户端 ID",
    clientSecret: "客户端密钥",
    organization: "组织 ID",
    organizationHint: "仅在平台要求时填写",
    address: "公司在名录中的地址",
    addressHint: "留空：使用公司的 SIREN",
    vat: "服务的增值税",
    payments: "收到付款时应缴",
    debits: "开具账单时应缴，须选择适用（TVA sur les débits）",
    franchise: "不收取（franchise en base）",
    penalties: "关于逾期付款的说明",
    recovery: "关于催收费用的说明",
    discount: "关于提前付款的说明",
    reported: "同时发送开给个人和境外买方的账单",
    reportedHint: "仅在平台据此代为申报（e-reporting）时启用",
  }),
  "zh-Hant": words({
    about: "將法國公司的帳單經由其經核准的平台（plateforme agréée）傳送",
    flows: "Flow Service 的地址",
    tokens: "取得權杖的地址（OAuth 2.0）",
    tokensHint: "由平台提供",
    clientId: "用戶端 ID",
    clientSecret: "用戶端密鑰",
    organization: "組織 ID",
    organizationHint: "僅在平台要求時填寫",
    address: "公司在名錄中的地址",
    addressHint: "留空：使用公司的 SIREN",
    vat: "服務的增值稅",
    payments: "收到付款時應繳",
    debits: "開立帳單時應繳，須選擇適用（TVA sur les débits）",
    franchise: "不收取（franchise en base）",
    penalties: "關於逾期付款的說明",
    recovery: "關於催收費用的說明",
    discount: "關於提前付款的說明",
    reported: "同時傳送開給個人和境外買方的帳單",
    reportedHint: "僅在平台據此代為申報（e-reporting）時啟用",
  }),
  ja: words({
    about: "フランスの会社の請求書を、契約している認定プラットフォーム（plateforme agréée）を通じて送信",
    flows: "Flow Service のアドレス",
    tokens: "トークンを取得するアドレス（OAuth 2.0）",
    tokensHint: "プラットフォームから案内されます",
    clientId: "クライアント ID",
    clientSecret: "クライアントシークレット",
    organization: "組織 ID",
    organizationHint: "プラットフォームが求める場合だけ必要です",
    address: "ディレクトリでの会社のアドレス",
    addressHint: "空欄：会社の SIREN",
    vat: "サービスの VAT",
    payments: "入金時に納税義務が発生",
    debits: "請求時に納税義務が発生する選択制（TVA sur les débits）",
    franchise: "課税なし（franchise en base）",
    penalties: "支払い遅延についての記載",
    recovery: "回収費用についての記載",
    discount: "早期支払いについての記載",
    reported: "個人宛てと国外宛ての請求書も送信",
    reportedHint: "プラットフォームがそれらの報告（e-reporting）を作成する場合だけ有効にします",
  }),
  de: words({
    about:
      "Sendet die Rechnungen eines Unternehmens in Frankreich über dessen zugelassene Plattform (plateforme agréée)",
    flows: "Adresse des Flow Service",
    tokens: "Adresse für Token (OAuth 2.0)",
    tokensHint: "Von der Plattform genannt",
    clientId: "Client-ID",
    clientSecret: "Client-Secret",
    organization: "Organisations-ID",
    organizationHint: "Nur wenn die Plattform eine verlangt",
    address: "Adresse des Unternehmens im Verzeichnis",
    addressHint: "Leer: seine SIREN",
    vat: "Umsatzsteuer auf Dienstleistungen",
    payments: "Fällig, wenn eine Zahlung eingeht",
    debits: "Fällig, wenn sie berechnet wird, auf Antrag (TVA sur les débits)",
    franchise: "Wird nicht berechnet (franchise en base)",
    penalties: "Hinweis zu verspäteter Zahlung",
    recovery: "Hinweis zu Beitreibungskosten",
    discount: "Hinweis zu vorzeitiger Zahlung",
    reported: "Auch Rechnungen an Privatpersonen und ins Ausland senden",
    reportedHint: "Nur wenn die Plattform daraus die Meldungen (E-Reporting) erstellt",
  }),
  fr: words({
    about: "Transmet les factures d’une société en France par sa plateforme agréée (PA)",
    flows: "Adresse du Flow Service",
    tokens: "Adresse pour les jetons (OAuth 2.0)",
    tokensHint: "Indiquée par la plateforme",
    clientId: "Identifiant client",
    clientSecret: "Secret client",
    organization: "Identifiant de l’organisation",
    organizationHint: "Seulement si la plateforme en demande un",
    address: "Adresse de la société dans l’annuaire",
    addressHint: "Vide : son SIREN",
    vat: "TVA sur les prestations de services",
    payments: "Exigible à l’encaissement",
    debits: "Exigible d’après les débits, sur option",
    franchise: "Non facturée, franchise en base",
    penalties: "Mention sur les pénalités de retard",
    recovery: "Mention sur les frais de recouvrement",
    discount: "Mention sur l’escompte",
    reported: "Transmettre aussi les factures aux particuliers et à l’étranger",
    reportedHint: "Seulement si la plateforme en établit l’e-reporting",
  }),
  "pt-BR": words({
    about: "Envia as faturas de uma empresa na França pela plataforma aprovada dela (plateforme agréée)",
    flows: "Endereço do Flow Service",
    tokens: "Endereço para tokens (OAuth 2.0)",
    tokensHint: "Informado pela plataforma",
    clientId: "ID do cliente da API",
    clientSecret: "Segredo do cliente da API",
    organization: "ID da organização",
    organizationHint: "Somente se a plataforma pedir",
    address: "Endereço da empresa no diretório",
    addressHint: "Vazio: o SIREN da empresa",
    vat: "IVA sobre serviços",
    payments: "Devido quando um pagamento é recebido",
    debits: "Devido quando é faturado, por opção (TVA sur les débits)",
    franchise: "Não cobrado (franchise en base)",
    penalties: "Observação sobre atraso no pagamento",
    recovery: "Observação sobre custos de cobrança",
    discount: "Observação sobre pagamento antecipado",
    reported: "Enviar também as faturas para pessoas físicas e para o exterior",
    reportedHint: "Somente se a plataforma fizer os relatórios (e-reporting) delas",
  }),
});
