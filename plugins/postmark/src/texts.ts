/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

interface Said {
  readonly about: string;
  readonly from: string;
  readonly fromHint: string;
  readonly token: string;
  readonly stream: string;
  readonly streamHint: string;
  readonly bulkStream: string;
  readonly bulkStreamHint: string;
}

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = ({ about, bulkStream, bulkStreamHint, from, fromHint, stream, streamHint, token }: Said) => ({
  about,
  relays: {
    postmark: {
      label: "Postmark",
      about,
      settings: {
        from: { label: from, hint: fromHint },
        token: { label: token, hint: "Servers → API Tokens" },
        stream: { label: stream, hint: streamHint },
        bulkStream: { label: bulkStream, hint: bulkStreamHint },
      },
    },
  },
});

export const texts = Plugin.texts({
  en: words({
    about: "Emails delivered over HTTPS",
    from: "Sender address",
    fromHint: "With a domain verified at Postmark",
    token: "Server token",
    stream: "Message stream",
    streamHint: "Empty: outbound",
    bulkStream: "Message stream for newsletters",
    bulkStreamHint: "For emails with an unsubscribe link; empty: the same stream",
  }),
  "zh-Hans": words({
    about: "通过 HTTPS 发送邮件",
    from: "发件地址",
    fromHint: "其域名须已在 Postmark 验证",
    token: "服务器令牌",
    stream: "消息流",
    streamHint: "留空：outbound",
    bulkStream: "营销邮件的消息流",
    bulkStreamHint: "用于带退订链接的邮件；留空：使用同一消息流",
  }),
  "zh-Hant": words({
    about: "透過 HTTPS 寄送郵件",
    from: "寄件地址",
    fromHint: "其網域須已在 Postmark 驗證",
    token: "伺服器權杖",
    stream: "訊息串流",
    streamHint: "留空：outbound",
    bulkStream: "行銷郵件的訊息串流",
    bulkStreamHint: "用於附取消訂閱連結的郵件；留空：使用同一訊息串流",
  }),
  ja: words({
    about: "HTTPS によるメール配信",
    from: "差出人アドレス",
    fromHint: "Postmark で認証済みのドメイン",
    token: "サーバートークン",
    stream: "メッセージストリーム",
    streamHint: "空欄：outbound",
    bulkStream: "ニュースレター用のメッセージストリーム",
    bulkStreamHint: "配信停止リンク付きのメール用。空欄：同じストリーム",
  }),
  de: words({
    about: "E-Mail-Versand über HTTPS",
    from: "Absenderadresse",
    fromHint: "Mit einer bei Postmark bestätigten Domain",
    token: "Server-Token",
    stream: "Message Stream",
    streamHint: "Leer: outbound",
    bulkStream: "Message Stream für Newsletter",
    bulkStreamHint: "Für E-Mails mit Abmeldelink; leer: derselbe",
  }),
  fr: words({
    about: "Envoi des e-mails par HTTPS",
    from: "Adresse d’expédition",
    fromHint: "Avec un domaine vérifié chez Postmark",
    token: "Jeton du serveur",
    stream: "Flux de messages",
    streamHint: "Vide : outbound",
    bulkStream: "Flux de messages pour les newsletters",
    bulkStreamHint: "Pour les e-mails avec lien de désinscription ; vide : le même flux",
  }),
  "pt-BR": words({
    about: "Envio de e-mails por HTTPS",
    from: "Endereço do remetente",
    fromHint: "Com um domínio verificado no Postmark",
    token: "Token do servidor",
    stream: "Fluxo de mensagens",
    streamHint: "Vazio: outbound",
    bulkStream: "Fluxo de mensagens para newsletters",
    bulkStreamHint: "Para e-mails com link de descadastro; vazio: o mesmo fluxo",
  }),
});
