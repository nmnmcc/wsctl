/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({
  about,
  ...told
}: Readonly<
  Record<
    | "about"
    | "address"
    | "addressHint"
    | "cash"
    | "fiscalCode"
    | "fiscalCodeHint"
    | "flat"
    | "imapHost"
    | "minimal"
    | "oneStopShop"
    | "oneStopShopHint"
    | "ordinary"
    | "other"
    | "password"
    | "rea"
    | "reaHint"
    | "regime"
    | "sdiAddress"
    | "sdiAddressHint"
    | "smtpHost"
    | "username"
    | "usernameHint",
    string
  >
>) => ({
  about,
  invoiceSystems: {
    sdi: {
      label: "Sistema di Interscambio (SdI)",
      about,
      settings: {
        fiscalCode: { label: told.fiscalCode, hint: told.fiscalCodeHint },
        regime: {
          label: told.regime,
          choices: {
            RF01: `${told.ordinary} (RF01)`,
            RF02: `${told.minimal} (RF02)`,
            RF17: `${told.cash} (RF17)`,
            RF18: `${told.other} (RF18)`,
            RF19: `${told.flat} (RF19)`,
          },
        },
        oneStopShop: { label: told.oneStopShop, hint: told.oneStopShopHint },
        rea: { label: told.rea, hint: told.reaHint },
        sdiAddress: { label: told.sdiAddress, hint: told.sdiAddressHint },
        address: { label: told.address, hint: told.addressHint },
        username: { label: told.username, hint: told.usernameHint },
        password: { label: told.password },
        smtpHost: { label: told.smtpHost, hint: "smtps.pec.aruba.it" },
        imapHost: { label: told.imapHost, hint: "imaps.pec.aruba.it" },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about:
      "Sends every invoice of a company in Italy through the exchange system of the tax authority, by certified email (PEC)",
    fiscalCode: "Codice fiscale of the company",
    fiscalCodeHint: "11 digits, or the 16 letters and digits of a sole trader",
    regime: "Tax scheme (regime fiscale)",
    ordinary: "Ordinary",
    minimal: "Contribuenti minimi",
    cash: "Cash VAT, IVA per cassa",
    other: "Other",
    flat: "Flat rate, regime forfettario",
    oneStopShop: "VAT of other EU countries through the one-stop shop (OSS)",
    oneStopShopHint: "For private customers there, who are charged the VAT of their country",
    rea: "Number in the register of companies (REA)",
    reaHint: "Such as MI-1234567. Empty: not registered",
    sdiAddress: "PEC address of SdI",
    sdiAddressHint: "At first sdi01@pec.fatturapa.it, then the one that SdI names in its first answer",
    address: "PEC address of the company",
    addressHint: "The receipts of SdI arrive there",
    username: "Username",
    usernameHint: "Empty: the PEC address",
    password: "Password",
    smtpHost: "SMTP server",
    imapHost: "IMAP server",
  }),
  "zh-Hans": words({
    about: "通过认证邮件（PEC），将意大利公司的每张发票经由税务机关的交换系统发送",
    fiscalCode: "公司的税号（codice fiscale）",
    fiscalCodeHint: "11 位数字；个体经营者为 16 位字母和数字",
    regime: "税制（regime fiscale）",
    ordinary: "普通税制",
    minimal: "Contribuenti minimi",
    cash: "收付实现制增值税，IVA per cassa",
    other: "其他",
    flat: "定率税制，regime forfettario",
    oneStopShop: "通过一站式申报（OSS）缴纳其他欧盟国家的增值税",
    oneStopShopHint: "适用于当地的个人客户，按其所在国税率收税",
    rea: "企业登记号（REA）",
    reaHint: "例如 MI-1234567。留空：未登记",
    sdiAddress: "SdI 的 PEC 地址",
    sdiAddressHint: "首次使用 sdi01@pec.fatturapa.it，之后改用 SdI 在首次回复中指定的地址",
    address: "公司的 PEC 地址",
    addressHint: "SdI 的回执发送到此地址",
    username: "用户名",
    usernameHint: "留空：PEC 地址",
    password: "密码",
    smtpHost: "SMTP 服务器",
    imapHost: "IMAP 服务器",
  }),
  "zh-Hant": words({
    about: "透過認證郵件（PEC），將義大利公司的每張發票經由稅務機關的交換系統傳送",
    fiscalCode: "公司的稅號（codice fiscale）",
    fiscalCodeHint: "11 位數字；個人經營者為 16 位英文字母和數字",
    regime: "稅制（regime fiscale）",
    ordinary: "一般稅制",
    minimal: "Contribuenti minimi",
    cash: "收付實現制增值稅，IVA per cassa",
    other: "其他",
    flat: "定率稅制，regime forfettario",
    oneStopShop: "透過一站式申報（OSS）繳納其他歐盟國家的增值稅",
    oneStopShopHint: "適用於當地的個人客戶，依其所在國稅率收稅",
    rea: "企業登記號碼（REA）",
    reaHint: "例如 MI-1234567。留空：未登記",
    sdiAddress: "SdI 的 PEC 地址",
    sdiAddressHint: "首次使用 sdi01@pec.fatturapa.it，之後改用 SdI 在首次回覆中指定的地址",
    address: "公司的 PEC 地址",
    addressHint: "SdI 的回條會寄到此地址",
    username: "使用者名稱",
    usernameHint: "留空：PEC 地址",
    password: "密碼",
    smtpHost: "SMTP 伺服器",
    imapHost: "IMAP 伺服器",
  }),
  ja: words({
    about: "イタリアの会社のすべての請求書を、認証メール（PEC）で税務当局の交換システムに送信",
    fiscalCode: "会社の納税者番号（codice fiscale）",
    fiscalCodeHint: "11 桁の数字。個人事業主は 16 桁の英数字です",
    regime: "課税制度（regime fiscale）",
    ordinary: "通常",
    minimal: "Contribuenti minimi",
    cash: "現金主義の付加価値税、IVA per cassa",
    other: "その他",
    flat: "定率課税、regime forfettario",
    oneStopShop: "他の EU 加盟国の付加価値税を OSS で申告",
    oneStopShopHint: "その国の税率で課税する、加盟国の個人のお客様が対象です",
    rea: "企業登記番号（REA）",
    reaHint: "例：MI-1234567。空欄：登記なし",
    sdiAddress: "SdI の PEC アドレス",
    sdiAddressHint: "最初は sdi01@pec.fatturapa.it、その後は SdI が最初の返信で指定するアドレスです",
    address: "会社の PEC アドレス",
    addressHint: "SdI の受領通知が届くアドレスです",
    username: "ユーザー名",
    usernameHint: "空欄：PEC アドレス",
    password: "パスワード",
    smtpHost: "SMTP サーバー",
    imapHost: "IMAP サーバー",
  }),
  de: words({
    about:
      "Sendet jede Rechnung eines Unternehmens in Italien per zertifizierter E-Mail (PEC) durch das Austauschsystem der Steuerbehörde",
    fiscalCode: "Codice fiscale des Unternehmens",
    fiscalCodeHint: "11 Ziffern, bei Einzelunternehmen 16 Buchstaben und Ziffern",
    regime: "Steuerregelung (regime fiscale)",
    ordinary: "Allgemein",
    minimal: "Contribuenti minimi",
    cash: "Istversteuerung, IVA per cassa",
    other: "Andere",
    flat: "Pauschal, regime forfettario",
    oneStopShop: "Umsatzsteuer anderer EU-Länder über die einzige Anlaufstelle (OSS)",
    oneStopShopHint: "Für Privatkunden dort, denen die Steuer ihres Landes berechnet wird",
    rea: "Nummer im Unternehmensregister (REA)",
    reaHint: "Etwa MI-1234567. Leer: nicht eingetragen",
    sdiAddress: "PEC-Adresse des SdI",
    sdiAddressHint: "Zuerst sdi01@pec.fatturapa.it, danach die Adresse, die das SdI in seiner ersten Antwort nennt",
    address: "PEC-Adresse des Unternehmens",
    addressHint: "Dort kommen die Quittungen des SdI an",
    username: "Benutzername",
    usernameHint: "Leer: die PEC-Adresse",
    password: "Passwort",
    smtpHost: "SMTP-Server",
    imapHost: "IMAP-Server",
  }),
  fr: words({
    about:
      "Transmet chaque facture d’une société en Italie par le système d’échange de l’administration fiscale, par courrier électronique certifié (PEC)",
    fiscalCode: "Codice fiscale de la société",
    fiscalCodeHint: "11 chiffres, ou les 16 lettres et chiffres d’un entrepreneur individuel",
    regime: "Régime fiscal (regime fiscale)",
    ordinary: "Ordinaire",
    minimal: "Contribuenti minimi",
    cash: "TVA sur les encaissements, IVA per cassa",
    other: "Autre",
    flat: "Forfaitaire, regime forfettario",
    oneStopShop: "TVA des autres pays de l’UE par le guichet unique (OSS)",
    oneStopShopHint: "Pour les particuliers de ces pays, à qui la TVA de leur pays est facturée",
    rea: "Numéro au registre des entreprises (REA)",
    reaHint: "Par exemple MI-1234567. Vide : société non inscrite",
    sdiAddress: "Adresse PEC du SdI",
    sdiAddressHint: "D’abord sdi01@pec.fatturapa.it, puis celle que le SdI indique dans sa première réponse",
    address: "Adresse PEC de la société",
    addressHint: "Les accusés de réception du SdI y arrivent",
    username: "Nom d’utilisateur",
    usernameHint: "Vide : l’adresse PEC",
    password: "Mot de passe",
    smtpHost: "Serveur SMTP",
    imapHost: "Serveur IMAP",
  }),
  "pt-BR": words({
    about:
      "Envia cada fatura de uma empresa na Itália pelo sistema de intercâmbio da autoridade fiscal, por e-mail certificado (PEC)",
    fiscalCode: "Codice fiscale da empresa",
    fiscalCodeHint: "11 dígitos, ou as 16 letras e números de um empresário individual",
    regime: "Regime tributário (regime fiscale)",
    ordinary: "Comum",
    minimal: "Contribuenti minimi",
    cash: "IVA pelo regime de caixa, IVA per cassa",
    other: "Outro",
    flat: "Alíquota fixa, regime forfettario",
    oneStopShop: "IVA de outros países da UE pelo balcão único (OSS)",
    oneStopShopHint: "Para clientes pessoas físicas nesses países, que pagam o IVA de seu país",
    rea: "Número no registro de empresas (REA)",
    reaHint: "Por exemplo, MI-1234567. Vazio: empresa não registrada",
    sdiAddress: "Endereço PEC do SdI",
    sdiAddressHint: "No início sdi01@pec.fatturapa.it, depois o que o SdI indicar na primeira resposta",
    address: "Endereço PEC da empresa",
    addressHint: "Os recibos do SdI chegam nele",
    username: "Nome de usuário",
    usernameHint: "Vazio: o endereço PEC",
    password: "Senha",
    smtpHost: "Servidor SMTP",
    imapHost: "Servidor IMAP",
  }),
});
