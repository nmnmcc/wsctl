export const support = {
  tickets: {
    number: "Number",
    subject: "Subject",
    department: "Department",
    state: "Status",
    lastReply: "Last message",
    /** How good the help was. */
    rating: "Rating",
    empty: "No tickets",
    search: "Number, subject or text",
  },
  question: {
    department: "Department",
    service: "Service",
    noService: "None",
    subject: "Subject",
    message: "Message",
    priority: "Priority",
    /** Until when staff mean to answer. */
    answerBy: "Reply by",
    /** What customers write who want to go elsewhere with a domain. They can change it. */
    leaving: (domain: string) => ({
      subject: `Transfer code for ${domain}`,
      message: `Domain: ${domain}\nNeeded: transfer code (auth code), domain unlocked\nReason: move to another provider`,
    }),
    send: "Send",
    nobody: "No department accepts messages",
  },
  /** Of tickets that somebody has opened without an account. */
  lost: {
    title: "Ticket without an account",
    /** What leads there for whoever is about to write a new one. */
    earlier: "Open an earlier ticket",
    number: "Ticket number",
    send: "Send link",
    sent: "Sent, if there are such tickets; valid for 24 hours",
  },
  /** Paid work that staff have proposed in a ticket. */
  fee: {
    title: "Paid work",
    accept: "Accept paid work",
    decline: "Decline",
    work: "Work",
    details: "Scope",
    billing: "Billing",
    fixed: "Fixed amount",
    byHours: "By hours worked",
    hours: (hours: string, rate: string): string => `${hours} h × ${rate}`,
    dueOn: "Done by",
    /** Before the most that it can cost. */
    limit: "At most",
    project: (name: string): string => `New project “${name}”`,
    declineQuestion: (description: string): string => `Decline “${description}”`,
    declineConsequence: "Final",
  },
  ticket: {
    sent: "Sent",
    /** Before how long ago staff should have answered. */
    overdue: "Overdue by",
    closesOn: "Closes on",
    /** Before how long it took. */
    firstReply: "First reply after",
    opened: "Opened",
    closedOn: "Closed",
    you: "Customer",
    reply: "Reply",
    close: "Close ticket",
    reopen: "Reopen ticket",
    copies: {
      title: "Copies to",
      nobody: "Nobody",
      addresses: "Email addresses",
      address: "Email address",
      add: "Add address",
      /** How many there are, of as many as there can be. */
      count: (chosen: string, most: string): string => `${chosen} of ${most}`,
      /** How somebody came to get copies. */
      from: "From",
      sources: { contact: "Contact", mail: "Cc of an email", customer: "Account", staff: "Staff" },
    },
    details: "Details",
    kept: "From another department",
    /** What whoever asked says of one answer. */
    useful: "Helpful",
    useless: "Not helpful",
    /** What they say of the help as a whole. */
    comment: "Comment",
    /** What became of the ticket. */
    steps: {
      opened: "Opened",
      moved: (department: string): string => `Moved to ${department}`,
      assigned: (name: string): string => `Assigned to ${name}`,
      merged: (numbers: string): string => `Merged with ${numbers}`,
      /** It and another one are two again. */
      separated: (number: string): string => `Separated from ${number}`,
      split: (number: string): string => `Messages moved to ${number}`,
      closed: "Closed",
      reopened: "Reopened",
    },
  },
};
