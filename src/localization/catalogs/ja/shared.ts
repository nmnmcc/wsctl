/** What the pages for customers and those for staff have in common. */
import { closely } from "../../Closely.ts";
import type { SharedMessages } from "../../Messages.ts";
import { common } from "./common.ts";
import { document } from "./document.ts";
import { entrance } from "./entrance.ts";
import { metering } from "./metering.ts";
import { activity, credit, device, invoice, objection, records, suspension } from "./records.ts";
import { registry } from "./registry.ts";
import { denial, rule } from "./rules.ts";
import { statement } from "./statement.ts";
import { vocabulary } from "./vocabulary.ts";

export const shared: SharedMessages = closely({
  activity,
  others: {
    title: "外部サービス",
    provider: "提供元",
    data: "データ",
    learnt: {
      visits: "Cookie と閲覧ページ",
      orders: "支払い済みの注文（氏名なし）",
      person: "氏名とメールアドレス",
    },
    allow: "許可する",
    decline: "拒否する",
  },
  siteClosing: {
    title: "メンテナンス",
    unopened: "公開準備中",
    start: "開始",
    end: "終了",
    planned: (when) => `メンテナンス：${when}`,
    from: (moment) => `${moment} からメンテナンス`,
  },
  common,
  credit,
  denial,
  device,
  document,
  entrance,
  invoice,
  license: {
    title: "ライセンス",
    key: "ライセンスキー",
    place: "使用場所",
    unused: "未使用",
    anywhere: "制限なし",
    since: "開始",
    checkedAt: "最終確認",
    movesLeft: "今年の残り解除回数",
    release: "解除",
    released: "ライセンスを解除しました",
    releaseQuestion: "ライセンスを解除",
    releaseConsequence: "次にソフトウェアが確認した場所がこのライセンスの使用場所になります",
    mark: { domain: "ドメイン", address: "IP アドレス", directory: "フォルダー" },
  },
  machine: {
    title: "マシン",
    on: "稼働中",
    off: "停止中",
    processors: "プロセッサ",
    memory: "メモリ",
    disk: "ディスク",
    system: "システム",
    reinstallQuestion: (name) => `${name} を再インストール`,
    reinstallConsequence: "ディスク上のデータはすべて削除されます。アドレスは変わりません",
    sshKey: "SSH 鍵",
    network: "ネットワーク",
    allowed: "許可",
    blocked: "遮断",
    nothingToChoose: "選択できる項目がありません",
  },
  metering,
  network: {
    availability: "90 日間の稼働率",
    fine: "障害なし",
    on: (state, days) => `${state}：${days}`,
  },
  objection,
  records,
  registry,
  rights: {
    role: "役割",
    permissions: "権限",
    scope: "範囲",
    whole: "すべて",
    until: "アクセス期限",
    untilDay: (day) => `${day} まで`,
    needsSecondStep: "2 段階認証を必須にする",
    twoStep: "2 段階認証",
    on: "オン",
    off: "オフ",
    owner: "所有者",
    inArea: (area, permissions) => `${area}：${permissions}`,
  },
  rule,
  statement,
  suspension,
  terms: {
    title: "利用規約",
    version: (day) => `版（${day}）`,
    elsewhere: "外部サイト",
    accepted: (moment) => `同意日時：${moment}`,
  },
  vocabulary,
});
