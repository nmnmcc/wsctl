# @nmnmcc/wsctl-wisecp

Reads what a WISECP knows through its API and writes it down as the files of an import, for whoever moves to wsctl. It only
asks, and changes nothing there.

```bash
export WSCTL_IMPORT_KEY='the API key'
wsctl import from wisecp moving --with address=https://billing.example.com
```

## Settings

- **Address**: where it is, such as `https://billing.example.com`.
- **API key**: a credential for the administrators' part of the API, from **Settings** and **API Credentials**. It needs
  to read everything but the secrets of tickets and domains.

It waits when it is told that it has asked too often, which is after 120 requests in a minute as a rule. It is written from
the public reference of the API alone and was never tried with a real installation.
