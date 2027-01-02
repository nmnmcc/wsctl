/** What stands around every page. */
export const frame = {
  /** What happened to something that the customer has. */
  history: "History",
  areas: {
    products: "My products",
    billing: "Billing",
    support: "Support",
    account: "Account",
  },
  terms: "Terms of service",
  /** Of the account, whose language is another one than that of the pages. */
  mailsIn: (language: string) => `Emails and documents: ${language}`,
  switchAccount: "Switch account",
  privacy: "Privacy policy",
  /** What somebody accepts, with the names of both as links where they lead to them. */
  accept: <A>(terms: A, privacy: A | null): ReadonlyArray<A | string> =>
    privacy === null ? ["Accept ", terms] : ["Accept ", terms, " and ", privacy],
  privacyChoices: "Privacy choices",
  closedToOthers: "Closed for customers, open for staff",
  /** In the store, for a member who gets to one website only. */
  cannotOrder: (account: string): string => `No permission to order for the account ${account}`,
  closeIssue: (issue: string): string => `Close the notice: ${issue}`,
  unverified: "Email address not confirmed",
  sendAgain: "Send link again",
  sent: "Link sent",
  /** What stands above every page while staff see the account as its customer does. */
  errand: {
    title: "Staff access",
    readOnly: "Read-only",
    mayChange: "Can edit",
    left: (time: string) => `${time} left`,
    allow: "Allow editing",
    end: "End",
  },
};
