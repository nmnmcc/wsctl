/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  panels: { solusvm2: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "SolusVM 2",
    about: "Virtual machines",
    access: { key: { label: "API token" } },
    settings: {
      projectId: {
        label: "Project ID",
        hint: "For all machines",
      },
      planId: { label: "Plan ID" },
      locationId: { label: "Location ID" },
      osId: { label: "Operating system ID" },
      snapshots: { label: "Snapshots", hint: "How many a customer may have; the plan has to allow them" },
    },
    deeds: {
      rescue: {
        label: "Start the rescue system",
        hint: "The machine restarts into a system for repairs, with the same password of root, and stays there until it starts from its disk.",
      },
      disk: { label: "Start from its disk", hint: "The machine restarts and runs as usual again." },
    },
    kept: { id: { label: "Server in SolusVM", hint: "Its ID" } },
  }),
  "zh-Hans": words({
    label: "SolusVM 2",
    about: "虚拟机",
    access: { key: { label: "API 令牌" } },
    settings: {
      projectId: { label: "项目 ID", hint: "用于所有虚拟机" },
      planId: { label: "套餐 ID" },
      locationId: { label: "位置 ID" },
      osId: { label: "操作系统 ID" },
      snapshots: { label: "快照数", hint: "客户最多可保留的数量；套餐须允许快照" },
    },
    deeds: {
      rescue: { label: "启动救援系统", hint: "机器将重启进入用于修复的系统，root 密码不变，直到从磁盘启动为止。" },
      disk: { label: "从磁盘启动", hint: "机器将重启并恢复正常运行。" },
    },
    kept: { id: { label: "SolusVM 中的服务器", hint: "其 ID" } },
  }),
  "zh-Hant": words({
    label: "SolusVM 2",
    about: "虛擬機器",
    access: { key: { label: "API 權杖" } },
    settings: {
      projectId: { label: "專案 ID", hint: "用於所有虛擬機器" },
      planId: { label: "方案 ID" },
      locationId: { label: "位置 ID" },
      osId: { label: "作業系統 ID" },
      snapshots: { label: "快照數", hint: "客戶最多可保留的數量；方案須允許快照" },
    },
    deeds: {
      rescue: {
        label: "啟動救援系統",
        hint: "機器將重新啟動並進入用於修復的系統，root 密碼不變，直到從磁碟啟動為止。",
      },
      disk: { label: "從磁碟啟動", hint: "機器將重新啟動並恢復正常運作。" },
    },
    kept: { id: { label: "SolusVM 中的伺服器", hint: "其 ID" } },
  }),
  ja: words({
    label: "SolusVM 2",
    about: "仮想マシン",
    access: { key: { label: "API トークン" } },
    settings: {
      projectId: {
        label: "プロジェクト ID",
        hint: "すべてのマシン用",
      },
      planId: { label: "プラン ID" },
      locationId: { label: "ロケーション ID" },
      osId: { label: "OS の ID" },
      snapshots: { label: "スナップショット数", hint: "顧客が保持できる数。プランでの許可も必要です" },
    },
    deeds: {
      rescue: {
        label: "レスキューシステムを起動",
        hint: "マシンは修復用のシステムで再起動します。root のパスワードは変わりません。ディスクから起動するまでそのままです。",
      },
      disk: { label: "ディスクから起動", hint: "マシンは再起動し、通常の状態に戻ります。" },
    },
    kept: { id: { label: "SolusVM のサーバー", hint: "その ID" } },
  }),
  de: words({
    label: "SolusVM 2",
    about: "Virtuelle Maschinen",
    access: { key: { label: "API-Token" } },
    settings: {
      projectId: {
        label: "Projekt-ID",
        hint: "Für alle Maschinen",
      },
      planId: { label: "Plan-ID" },
      locationId: { label: "Standort-ID" },
      osId: {
        label: "Betriebssystem-ID",
      },
      snapshots: { label: "Snapshots", hint: "Höchstzahl je Kundenkonto; der Plan muss sie erlauben" },
    },
    deeds: {
      rescue: {
        label: "Rettungssystem starten",
        hint: "Die Maschine startet neu in ein System für Reparaturen, mit demselben Passwort von root, und bleibt dort, bis sie von ihrer Festplatte startet.",
      },
      disk: { label: "Von der Festplatte starten", hint: "Die Maschine startet neu und läuft wieder wie gewohnt." },
    },
    kept: { id: { label: "Server in SolusVM", hint: "Seine ID" } },
  }),
  fr: words({
    label: "SolusVM 2",
    about: "Machines virtuelles",
    access: { key: { label: "Jeton d’API" } },
    settings: {
      projectId: {
        label: "Identifiant du projet",
        hint: "Pour toutes les machines",
      },
      planId: { label: "Identifiant du plan" },
      locationId: { label: "Identifiant de l’emplacement" },
      osId: {
        label: "Identifiant du système d’exploitation",
      },
      snapshots: { label: "Instantanés", hint: "Nombre maximal par compte client ; le plan doit les autoriser" },
    },
    deeds: {
      rescue: {
        label: "Démarrer le système de secours",
        hint: "La machine redémarre sur un système de réparation, avec le même mot de passe de root, et y reste jusqu’à ce qu’elle démarre depuis son disque.",
      },
      disk: { label: "Démarrer depuis son disque", hint: "La machine redémarre et fonctionne de nouveau normalement." },
    },
    kept: { id: { label: "Serveur dans SolusVM", hint: "Son identifiant" } },
  }),
  "pt-BR": words({
    label: "SolusVM 2",
    about: "Máquinas virtuais",
    access: { key: { label: "Token de API" } },
    settings: {
      projectId: {
        label: "ID do projeto",
        hint: "Para todas as máquinas",
      },
      planId: { label: "ID do plano" },
      locationId: { label: "ID da localização" },
      osId: {
        label: "ID do sistema operacional",
      },
      snapshots: { label: "Snapshots", hint: "Quantos um cliente pode ter; o plano precisa permiti-los" },
    },
    deeds: {
      rescue: {
        label: "Iniciar o sistema de resgate",
        hint: "A máquina reinicia em um sistema para reparos, com a mesma senha do root, e permanece nele até iniciar pelo próprio disco.",
      },
      disk: { label: "Iniciar pelo disco", hint: "A máquina reinicia e volta a funcionar normalmente." },
    },
    kept: { id: { label: "Servidor no SolusVM", hint: "O ID dele" } },
  }),
});
