/** What the plugin says, in every language of wsctl. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

/** The plugin brings one module, so what it says of itself is what it says of that. */
const words = <Module extends { readonly about: string }>(module: Module) => ({
  about: module.about,
  panels: { tcadmin: module },
});

export const texts = Plugin.texts({
  en: words({
    label: "TCAdmin 3",
    about: "Game servers",
    access: { key: { label: "API key" } },
    settings: {
      gameId: { label: "Game ID" },
      slots: { label: "Slots" },
      datacenterId: { label: "Data centre ID" },
      serverId: { label: "Server ID", hint: "Instead of the data centre" },
      variables: { label: "Variables", hint: 'JSON, such as {"RconPassword": "…"}' },
    },
  }),
  "zh-Hans": words({
    label: "TCAdmin 3",
    about: "游戏服务器",
    access: { key: { label: "API 密钥" } },
    settings: {
      gameId: { label: "游戏 ID" },
      slots: { label: "玩家位数" },
      datacenterId: { label: "数据中心 ID" },
      serverId: { label: "服务器 ID", hint: "代替数据中心" },
      variables: { label: "变量", hint: 'JSON，例如 {"RconPassword": "…"}' },
    },
  }),
  "zh-Hant": words({
    label: "TCAdmin 3",
    about: "遊戲伺服器",
    access: { key: { label: "API 金鑰" } },
    settings: {
      gameId: { label: "遊戲 ID" },
      slots: { label: "玩家位數" },
      datacenterId: { label: "資料中心 ID" },
      serverId: { label: "伺服器 ID", hint: "代替資料中心" },
      variables: { label: "變數", hint: 'JSON，例如 {"RconPassword": "…"}' },
    },
  }),
  ja: words({
    label: "TCAdmin 3",
    about: "ゲームサーバー",
    access: { key: { label: "API キー" } },
    settings: {
      gameId: { label: "ゲーム ID" },
      slots: { label: "スロット数" },
      datacenterId: { label: "データセンター ID" },
      serverId: { label: "サーバー ID", hint: "データセンターの代わり" },
      variables: { label: "変数", hint: 'JSON。例: {"RconPassword": "…"}' },
    },
  }),
  de: words({
    label: "TCAdmin 3",
    about: "Spieleserver",
    access: { key: { label: "API-Schlüssel" } },
    settings: {
      gameId: { label: "ID des Spiels" },
      slots: { label: "Plätze" },
      datacenterId: { label: "ID des Rechenzentrums" },
      serverId: { label: "ID des Servers", hint: "Statt des Rechenzentrums" },
      variables: { label: "Variablen", hint: 'JSON, etwa {"RconPassword": "…"}' },
    },
  }),
  fr: words({
    label: "TCAdmin 3",
    about: "Serveurs de jeux",
    access: { key: { label: "Clé d’API" } },
    settings: {
      gameId: { label: "ID du jeu" },
      slots: { label: "Places" },
      datacenterId: { label: "ID du centre de données" },
      serverId: { label: "ID du serveur", hint: "Au lieu du centre de données" },
      variables: { label: "Variables", hint: 'JSON, par exemple {"RconPassword": "…"}' },
    },
  }),
  "pt-BR": words({
    label: "TCAdmin 3",
    about: "Servidores de jogos",
    access: { key: { label: "Chave de API" } },
    settings: {
      gameId: { label: "ID do jogo" },
      slots: { label: "Vagas" },
      datacenterId: { label: "ID do data center" },
      serverId: { label: "ID do servidor", hint: "Em vez do data center" },
      variables: { label: "Variáveis", hint: 'JSON, como {"RconPassword": "…"}' },
    },
  }),
});
