import type { StaffTexts } from "../../en/staff/index.ts";

export const decisions: StaffTexts["decisions"] = {
  who: "決定するプラグイン",
  what: "決定",
  plugins: "プラグイン",
  nobody: "プラグインなし",
  off: "オフ",
  lately: "過去30日間",
  made: "最近の決定",
  by: "プラグインによる決定",
  plugin: "プラグイン",
  about: "対象",
  decided: "決定内容",
  empty: "プラグインによる決定はまだありません",
  instead: (usual) => `${usual} から変更`,
  withSetup: (price, setup) => `${price}、初期費用 ${setup}`,
  withRenewal: (first, renewal) => `${first}、更新は毎回 ${renewal}`,
  until: (day) => `${day} まで猶予`,
  points: {
    Product: "商品の価格",
    Domain: "ドメインの価格",
    Change: "プラン変更の価格",
    Cart: "注文の合計",
    Commission: "アフィリエイトの報酬",
    LateFee: "延滞料",
    Suspension: "サービスの停止",
  },
};
