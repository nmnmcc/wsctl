import type { CustomerTexts } from "../../en/customer/index.ts";

export const frame: CustomerTexts["frame"] = {
  history: "履歴",
  areas: {
    products: "ご契約一覧",
    billing: "請求",
    support: "サポート",
    account: "アカウント",
  },
  terms: "利用規約",
  mailsIn: (language) => `メールと書類：${language}`,
  switchAccount: "アカウントの切り替え",
  privacy: "プライバシーポリシー",
  accept: <A>(terms: A, privacy: A | null): ReadonlyArray<A | string> =>
    privacy === null ? [terms, "に同意します"] : [terms, "と", privacy, "に同意します"],
  privacyChoices: "プライバシー設定",
  closedToOthers: "スタッフのみに表示",
  cannotOrder: (account) => `アカウント「${account}」で注文する権限がありません`,
  closeIssue: (issue: string): string => `お知らせを閉じる：${issue}`,
  unverified: "メールアドレスは未確認です",
  sendAgain: "リンクを再送信",
  sent: "リンクを送信しました",
  /** What stands above every page while staff see the account as its customer does. */
  errand: {
    title: "スタッフのアクセス",
    readOnly: "閲覧のみ",
    mayChange: "変更可",
    left: (time: string) => `残り ${time}`,
    allow: "変更を許可",
    end: "終了",
  },
};
