# @nmnmcc/wsctl-volume-discounts

Whoever takes more pays less for each. The plugin brings three rules, and each of them is switched on by itself:

- **Products by number** counts how many of a product are in the cart, with what each service has of whatever is counted, such as seats.
- **Domains by number** counts the domains of a cart together with those that the customer has already.
- **Large orders** takes a percentage off everything that is ordered at once.

## Settings

- **Steps**: in each line a number and the percentage that comes off from that number on. `5 3` and below it `10 7.5` takes 3% off from
  five on, and 7.5% from ten on. For large orders, the number is the sum of the order in whole units of the currency.
- **Also for renewals**, of the domains: whether the lower price stays. Otherwise a domain costs what it does without the plugin from its first
  renewal on.
- **Currency**, of large orders: the steps count for carts in this currency alone. All others cost what they do without the plugin.

What a setup costs is not reduced. Promotions and the discounts of customer groups come off the lower price.
