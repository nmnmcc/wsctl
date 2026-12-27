/** The texts of the pages about the projects of the customer. */
export const projects = {
  title: "Project",
  state: "Status",
  progress: "Progress",
  empty: "No projects",
  noFiles: "No files",
  all: "All",
  open: "In progress",
  done: "Done",
  fee: "Fee",
  upload: "Upload",
  source: "Source",
  confirm: "Confirm",
  giveBack: "Return",
  note: "Note",
  reply: "Message",
  /** What an hour costs. */
  /** An amount and the hours that it is for. */
  forTime: (price: string, hours: string) => `${price}, ${hours}`,
  /** What there is so far, and the most that there may be. */
  ofLimit: (sofar: string, limit: string | null) => (limit === null ? sofar : `${sofar} / ${limit}`),
  ticket: (number: string) => `Ticket ${number}`,
  /** What a press on the button does. */
  settled: "Task done",
  handedBack: "Returned to the support team",
  mail: "Email",
};
