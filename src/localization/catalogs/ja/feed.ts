import type { Messages } from "../../Messages.ts";

export const feed: Messages["feed"] = {
  news: (company) => `${company} からのお知らせ`,
  network: (company) => `${company} のネットワーク状況`,
  maintenance: (company) => `${company} のメンテナンス`,
  calendar: (company) => `${company} のカレンダー`,
  due: (what, name) => `${what}：${name}`,
  issue: (title, status) => `${title}（${status}）`,
  versions: (file) => `新しいバージョン：${file}`,
  version: (file, number) => `${file} ${number}`,
  outage: (parts) => `${parts} が利用できません`,
  begins: (moment) => `開始：${moment}`,
};
