/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  panels: { hetzner: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "Hetzner Cloud",
    about: "Cloud servers",
    access: { key: { label: "API token" } },
    settings: {
      serverType: { label: "Server type", hint: "Such as cpx22" },
      image: { label: "Image", hint: "Such as ubuntu-24.04" },
      location: { label: "Location", hint: "Such as nbg1" },
      snapshots: { label: "Snapshots", hint: "How many a customer may have; Hetzner bills them" },
    },
    deeds: {
      rescue: {
        label: "Start the rescue system",
        hint: "The machine restarts into a system for repairs. After its next restart it runs as usual again.",
        secret: "Password of root in the rescue system",
      },
      "insert-disc": {
        label: "Insert a disc",
        hint: "The machine starts from it at its next restart.",
        choice: "Image",
      },
      "eject-disc": { label: "Eject the disc" },
    },
    kept: { id: { label: "Server at Hetzner", hint: "Its ID in the project" } },
  }),
  "zh-Hans": words({
    label: "Hetzner Cloud",
    about: "云服务器",
    access: { key: { label: "API 令牌" } },
    settings: {
      serverType: { label: "服务器类型", hint: "例如 cpx22" },
      image: { label: "镜像", hint: "例如 ubuntu-24.04" },
      location: { label: "位置", hint: "例如 nbg1" },
      snapshots: { label: "快照数", hint: "客户最多可保留的数量；Hetzner 会收费" },
    },
    deeds: {
      rescue: {
        label: "启动救援系统",
        hint: "机器将重启进入用于修复的系统。再次重启后恢复正常运行。",
        secret: "救援系统的 root 密码",
      },
      "insert-disc": { label: "插入光盘", hint: "机器下次重启时将从该光盘启动。", choice: "镜像" },
      "eject-disc": { label: "弹出光盘" },
    },
    kept: { id: { label: "Hetzner 服务器", hint: "其在项目中的 ID" } },
  }),
  "zh-Hant": words({
    label: "Hetzner Cloud",
    about: "雲端伺服器",
    access: { key: { label: "API 權杖" } },
    settings: {
      serverType: { label: "伺服器類型", hint: "例如 cpx22" },
      image: { label: "映像檔", hint: "例如 ubuntu-24.04" },
      location: { label: "位置", hint: "例如 nbg1" },
      snapshots: { label: "快照數", hint: "客戶最多可保留的數量；Hetzner 會收費" },
    },
    deeds: {
      rescue: {
        label: "啟動救援系統",
        hint: "機器將重新啟動並進入用於修復的系統。再次重新啟動後恢復正常運作。",
        secret: "救援系統的 root 密碼",
      },
      "insert-disc": { label: "插入光碟", hint: "機器下次重新啟動時將從該光碟啟動。", choice: "映像檔" },
      "eject-disc": { label: "退出光碟" },
    },
    kept: { id: { label: "Hetzner 伺服器", hint: "其在專案中的 ID" } },
  }),
  ja: words({
    label: "Hetzner Cloud",
    about: "クラウドサーバー",
    access: { key: { label: "API トークン" } },
    settings: {
      serverType: {
        label: "サーバータイプ",
        hint: "例：cpx22",
      },
      image: { label: "イメージ", hint: "例：ubuntu-24.04" },
      location: { label: "ロケーション", hint: "例：nbg1" },
      snapshots: { label: "スナップショット数", hint: "顧客が保持できる数。Hetzner の料金がかかります" },
    },
    deeds: {
      rescue: {
        label: "レスキューシステムを起動",
        hint: "マシンは修復用のシステムで再起動します。その次の再起動で通常の状態に戻ります。",
        secret: "レスキューシステムの root のパスワード",
      },
      "insert-disc": {
        label: "ディスクを挿入",
        hint: "次回の再起動時にこのディスクから起動します。",
        choice: "イメージ",
      },
      "eject-disc": { label: "ディスクを取り出す" },
    },
    kept: { id: { label: "Hetzner のサーバー", hint: "プロジェクト内の ID" } },
  }),
  de: words({
    label: "Hetzner Cloud",
    about: "Cloudserver",
    access: { key: { label: "API-Token" } },
    settings: {
      serverType: {
        label: "Servertyp",
        hint: "Zum Beispiel cpx22",
      },
      image: {
        label: "Image",
        hint: "Zum Beispiel ubuntu-24.04",
      },
      location: { label: "Standort", hint: "Zum Beispiel nbg1" },
      snapshots: { label: "Snapshots", hint: "Höchstzahl je Kundenkonto; Hetzner berechnet sie" },
    },
    deeds: {
      rescue: {
        label: "Rettungssystem starten",
        hint: "Die Maschine startet neu in ein System für Reparaturen. Nach dem nächsten Neustart läuft sie wieder wie gewohnt.",
        secret: "Passwort von root im Rettungssystem",
      },
      "insert-disc": {
        label: "Disc einlegen",
        hint: "Beim nächsten Neustart startet die Maschine davon.",
        choice: "Abbild",
      },
      "eject-disc": { label: "Disc auswerfen" },
    },
    kept: { id: { label: "Server bei Hetzner", hint: "Seine ID im Projekt" } },
  }),
  fr: words({
    label: "Hetzner Cloud",
    about: "Serveurs cloud",
    access: { key: { label: "Jeton d’API" } },
    settings: {
      serverType: {
        label: "Type de serveur",
        hint: "Par exemple cpx22",
      },
      image: {
        label: "Image",
        hint: "Par exemple ubuntu-24.04",
      },
      location: { label: "Emplacement", hint: "Par exemple nbg1" },
      snapshots: { label: "Instantanés", hint: "Nombre maximal par compte client ; Hetzner les facture" },
    },
    deeds: {
      rescue: {
        label: "Démarrer le système de secours",
        hint: "La machine redémarre sur un système de réparation. Au redémarrage suivant, elle fonctionne de nouveau normalement.",
        secret: "Mot de passe de root dans le système de secours",
      },
      "insert-disc": {
        label: "Insérer un disque",
        hint: "La machine démarrera dessus à son prochain redémarrage.",
        choice: "Image",
      },
      "eject-disc": { label: "Éjecter le disque" },
    },
    kept: { id: { label: "Serveur chez Hetzner", hint: "Son identifiant dans le projet" } },
  }),
  "pt-BR": words({
    label: "Hetzner Cloud",
    about: "Servidores em nuvem",
    access: { key: { label: "Token de API" } },
    settings: {
      serverType: {
        label: "Tipo de servidor",
        hint: "Por exemplo cpx22",
      },
      image: {
        label: "Imagem",
        hint: "Por exemplo ubuntu-24.04",
      },
      location: { label: "Localização", hint: "Por exemplo nbg1" },
      snapshots: { label: "Snapshots", hint: "Quantos um cliente pode ter; a Hetzner cobra por eles" },
    },
    deeds: {
      rescue: {
        label: "Iniciar o sistema de resgate",
        hint: "A máquina reinicia em um sistema para reparos. Após a próxima reinicialização, ela volta a funcionar normalmente.",
        secret: "Senha do root no sistema de resgate",
      },
      "insert-disc": {
        label: "Inserir disco",
        hint: "A máquina inicia a partir dele na próxima reinicialização.",
        choice: "Imagem",
      },
      "eject-disc": { label: "Ejetar disco" },
    },
    kept: { id: { label: "Servidor na Hetzner", hint: "O ID dele no projeto" } },
  }),
});
