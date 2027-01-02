# @nmnmcc/wsctl-turnstile

Has [Turnstile](https://www.cloudflare.com/application-services/products/turnstile/) of Cloudflare find out whether whoever
signs in, orders or writes is a person. Most people see nothing of it. If it is in doubt, a window opens in which they
click once.

## Settings

- **Site key** and **Secret key**: of the widget, from the dashboard of Cloudflare under "Turnstile".

## At Cloudflare

1. Open an account. The domain of wsctl does not have to be at Cloudflare.
2. Add a widget with the domain of wsctl and the mode "Managed". If you choose "Invisible" instead, Cloudflare wants your
   privacy policy to refer to its [Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/).
