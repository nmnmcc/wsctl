# @nmnmcc/wsctl-whmcs

Reads what a WHMCS knows through its public API and writes it down as the files of an
import, for whoever moves to wsctl. It only asks, and changes nothing there.

```bash
export WSCTL_IMPORT_SECRET='the secret'
wsctl import from whmcs moving --with address=https://billing.example.com --with identifier='the identifier'
```

## Settings

- **Address**: where it is, such as `https://billing.example.com`.
- **API identifier** and **API secret**: a pair of API credentials, for a role that may use every action whose name begins
  with `Get`.
- **API access key**: only if the addresses that may use the API are limited and this machine is not among them.

It is written from the public reference of the API alone and was never tried with a real installation.
