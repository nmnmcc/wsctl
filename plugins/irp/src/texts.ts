/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { paths } from "./Irp.ts";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  invoiceSystems: { irp: module },
});

const { invoice, signIn } = paths;
const gstin = { label: "GSTIN", hint: "29ABCDE1234F1Z5" };
const sandbox = "https://einv1api.gstsandbox.nic.in";

export const texts = Plugin.texts({
  en: words({
    label: "Invoice Registration Portal (IRP)",
    about: "E-invoices of India, each with its IRN and the signed QR code",
    settings: {
      address: {
        label: "Portal address",
        hint: `API endpoint of the portal or of a GSP; test environment of NIC: ${sandbox}`,
      },
      signInPath: { label: "Path for authentication", hint: `If empty: ${signIn}` },
      invoicePath: { label: "Path for invoices", hint: `If empty: ${invoice}` },
      gstin,
      user: { label: "API username", hint: "Created on the portal for this GSTIN" },
      password: { label: "API password" },
      clientId: { label: "Client ID", hint: "From the portal or the GSP" },
      clientSecret: { label: "Client secret" },
      publicKey: { label: "Public key of the portal", hint: "In PEM; the test environment has a different one" },
      headers: { label: "Additional headers", hint: "Only if a GSP requires them; one per line, as “Name: value”" },
      isLarge: {
        label: "Annual turnover of ₹10 crore or more",
        hint: "Documents must then be registered within 30 days",
      },
    },
  }),
  "zh-Hans": words({
    label: "账单登记门户 (IRP)",
    about: "印度的电子账单，每张都带有 IRN 和经签名的二维码",
    settings: {
      address: { label: "门户地址", hint: `门户或 GSP 的 API 地址；NIC 的测试环境：${sandbox}` },
      signInPath: { label: "身份验证路径", hint: `留空则为 ${signIn}` },
      invoicePath: { label: "账单路径", hint: `留空则为 ${invoice}` },
      gstin,
      user: { label: "API 用户名", hint: "在门户上为此 GSTIN 创建" },
      password: { label: "API 密码" },
      clientId: { label: "客户端 ID", hint: "由门户或 GSP 提供" },
      clientSecret: { label: "客户端密钥" },
      publicKey: { label: "门户的公钥", hint: "PEM 格式；测试环境使用另一个公钥" },
      headers: { label: "附加请求头", hint: "仅在 GSP 要求时填写；每行一个，格式为“名称: 值”" },
      isLarge: { label: "年营业额达到 1 亿卢比", hint: "此时单据必须在 30 天内登记" },
    },
  }),
  "zh-Hant": words({
    label: "帳單登記入口網站 (IRP)",
    about: "印度的電子帳單，每張都附有 IRN 和經簽章的 QR 碼",
    settings: {
      address: { label: "入口網站位址", hint: `入口網站或 GSP 的 API 位址；NIC 的測試環境：${sandbox}` },
      signInPath: { label: "身分驗證路徑", hint: `留空則為 ${signIn}` },
      invoicePath: { label: "帳單路徑", hint: `留空則為 ${invoice}` },
      gstin,
      user: { label: "API 使用者名稱", hint: "在入口網站上為此 GSTIN 建立" },
      password: { label: "API 密碼" },
      clientId: { label: "用戶端 ID", hint: "由入口網站或 GSP 提供" },
      clientSecret: { label: "用戶端密鑰" },
      publicKey: { label: "入口網站的公鑰", hint: "PEM 格式；測試環境使用另一個公鑰" },
      headers: { label: "額外標頭", hint: "僅在 GSP 要求時填寫；每行一個，格式為「名稱: 值」" },
      isLarge: { label: "年營業額達 1 億盧比", hint: "此時單據必須在 30 天內登記" },
    },
  }),
  ja: words({
    label: "請求書登録ポータル (IRP)",
    about: "インドの電子請求書。1 通ごとに IRN と署名付きの QR コードが付きます",
    settings: {
      address: {
        label: "ポータルのアドレス",
        hint: `ポータルまたは GSP の API のアドレス。NIC のテスト環境は ${sandbox}`,
      },
      signInPath: { label: "認証のパス", hint: `空欄の場合は ${signIn}` },
      invoicePath: { label: "請求書のパス", hint: `空欄の場合は ${invoice}` },
      gstin,
      user: { label: "API のユーザー名", hint: "この GSTIN 用にポータルで作成します" },
      password: { label: "API のパスワード" },
      clientId: { label: "クライアント ID", hint: "ポータルまたは GSP から発行されます" },
      clientSecret: { label: "クライアントシークレット" },
      publicKey: { label: "ポータルの公開鍵", hint: "PEM 形式。テスト環境の鍵は異なります" },
      headers: { label: "追加のヘッダー", hint: "GSP が求める場合のみ。1 行に 1 つ、「名前: 値」の形式で入力します" },
      isLarge: { label: "年間売上高が 1 億ルピー以上", hint: "この場合、30 日以内の登録が必要です" },
    },
  }),
  de: words({
    label: "Rechnungsportal (IRP)",
    about: "E-Rechnungen für Indien, jede mit ihrer IRN und dem signierten QR-Code",
    settings: {
      address: {
        label: "Adresse des Portals",
        hint: `API-Endpunkt des Portals oder eines GSP; Testumgebung des NIC: ${sandbox}`,
      },
      signInPath: { label: "Pfad für die Anmeldung", hint: `Wenn leer: ${signIn}` },
      invoicePath: { label: "Pfad für Rechnungen", hint: `Wenn leer: ${invoice}` },
      gstin,
      user: { label: "API-Benutzername", hint: "Im Portal für diese GSTIN angelegt" },
      password: { label: "API-Passwort" },
      clientId: { label: "Client-ID", hint: "Vom Portal oder vom GSP" },
      clientSecret: { label: "Client-Secret" },
      publicKey: { label: "Öffentlicher Schlüssel des Portals", hint: "In PEM; die Testumgebung hat einen anderen" },
      headers: { label: "Zusätzliche Header", hint: "Nur wenn ein GSP sie verlangt; je Zeile einer, als „Name: Wert“" },
      isLarge: {
        label: "Jahresumsatz ab 100 Millionen Rupien",
        hint: "Belege müssen dann innerhalb von 30 Tagen registriert werden",
      },
    },
  }),
  fr: words({
    label: "Portail d’enregistrement des factures (IRP)",
    about: "Les factures électroniques de l’Inde, chacune avec son IRN et le code QR signé",
    settings: {
      address: {
        label: "Adresse du portail",
        hint: `Point d’accès à l’API du portail ou d’un GSP ; environnement de test du NIC : ${sandbox}`,
      },
      signInPath: { label: "Chemin d’authentification", hint: `Si vide : ${signIn}` },
      invoicePath: { label: "Chemin des factures", hint: `Si vide : ${invoice}` },
      gstin,
      user: { label: "Nom d’utilisateur de l’API", hint: "Créé sur le portail pour ce GSTIN" },
      password: { label: "Mot de passe de l’API" },
      clientId: { label: "Identifiant client", hint: "Fourni par le portail ou le GSP" },
      clientSecret: { label: "Secret client" },
      publicKey: { label: "Clé publique du portail", hint: "Au format PEM ; l’environnement de test en a une autre" },
      headers: {
        label: "En-têtes supplémentaires",
        hint: "Seulement si un GSP les exige ; un par ligne, sous la forme « Nom: valeur »",
      },
      isLarge: {
        label: "Chiffre d’affaires annuel d’au moins 100 millions de roupies",
        hint: "Les documents doivent alors être enregistrés dans les 30 jours",
      },
    },
  }),
  "pt-BR": words({
    label: "Portal de registro de faturas (IRP)",
    about: "Faturas eletrônicas da Índia, cada uma com o seu IRN e o QR Code assinado",
    settings: {
      address: {
        label: "Endereço do portal",
        hint: `Endpoint da API do portal ou de um GSP; ambiente de testes do NIC: ${sandbox}`,
      },
      signInPath: { label: "Caminho da autenticação", hint: `Se vazio: ${signIn}` },
      invoicePath: { label: "Caminho das faturas", hint: `Se vazio: ${invoice}` },
      gstin,
      user: { label: "Nome de usuário da API", hint: "Criado no portal para este GSTIN" },
      password: { label: "Senha da API" },
      clientId: { label: "ID do cliente da API", hint: "Fornecido pelo portal ou pelo GSP" },
      clientSecret: { label: "Segredo do cliente da API" },
      publicKey: { label: "Chave pública do portal", hint: "Em PEM; o ambiente de testes tem outra" },
      headers: {
        label: "Cabeçalhos adicionais",
        hint: "Só se um GSP os exigir; um por linha, no formato “Nome: valor”",
      },
      isLarge: {
        label: "Faturamento anual de 100 milhões de rupias ou mais",
        hint: "Os documentos precisam então ser registrados em até 30 dias",
      },
    },
  }),
});
