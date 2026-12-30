# @nmnmcc/wsctl-patience

Late fees and suspensions come on the days that the settings of wsctl say. The plugin lets them wait, by two rules that are switched on by themselves:

- **Regular customers** have more time once they have paid some invoices.
- **Weekends** are quiet: what would come on one waits for the day after it.

What waits is on the page of the invoice or the service, and in the log, with its reason.

## Settings

- **Invoices paid**, of regular customers: how many of their invoices have to be paid before they have more time.
- **Days after the due date**, of regular customers: the earliest day of a late fee or a suspension, counted from the day on which it was due. If the
  settings of wsctl are later than that anyway, nothing changes.
- **Weekend**: Saturday and Sunday, or Friday and Saturday.
