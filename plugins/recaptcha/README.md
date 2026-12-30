# @nmnmcc/wsctl-recaptcha

Has [reCAPTCHA](https://developers.google.com/recaptcha) of Google find out whether whoever signs in, orders or writes is a
person. A window opens with a box that they tick. If Google is in doubt, it shows pictures beside it.

## Settings

- **Site key** and **Secret key**: of a key of the type "Challenge (v2)" with the box "I'm not a robot". Keys of version 3,
  which give a score and ask nobody, do not work here.

## At Google

1. Create a key at https://www.google.com/recaptcha/admin with the domain of wsctl.
2. Say in your privacy policy that Google learns of the addresses and browsers of the people who are asked.

The browser and wsctl ask `recaptcha.net`, an address of Google that works also where `google.com` cannot be reached.
