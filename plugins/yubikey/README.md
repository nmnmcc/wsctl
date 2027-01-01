# @nmnmcc/wsctl-yubikey

Lets people show a [YubiKey](https://www.yubico.com/products/yubikey-5-overview/) as the second step of signing in: a touch types a
code into the page, which YubiCloud of Yubico knows. The key needs neither a driver nor a browser that knows security keys. If
yours does, a passkey on the same key is safer, as it works on the right website alone. wsctl knows passkeys without a plugin.

## Settings

- **For**: who can set up a key.
- **Client ID** and **Secret key**: of your access to YubiCloud.

wsctl keeps the number of each key, which are the first 12 characters of its codes, and no code.

## At Yubico

1. Open [the page for API keys](https://upgrade.yubico.com/getapikey/), enter an email address and touch a YubiKey.
2. Enter in wsctl the client ID and the secret key that the page shows.

New keys have the code that YubiCloud knows in their first slot, which a short touch sends. For a key that has something else there,
YubiKey Manager makes a new code and tells YubiCloud of it.
