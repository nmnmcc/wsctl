# @nmnmcc/wsctl-clientexec

Reads what a Clientexec knows through version 3 of its API and writes it down as the files of an import, for whoever moves
to wsctl. It only asks, and changes nothing there.

```bash
export WSCTL_IMPORT_KEY='the API key'
wsctl import from clientexec moving --with address=https://billing.example.com
```

## Settings

- **Address**: where it is, such as `https://billing.example.com`. It has to be Clientexec 7.3.0 or later.
- **API key**: that of an administrator who may see everything and uses Clientexec in English, as it writes the units of
  its billing cycles in their language.

It waits when it is told that it has asked too often. It is written from the public reference of the API alone and was
never tried with a real installation.
