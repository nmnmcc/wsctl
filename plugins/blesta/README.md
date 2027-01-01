# @nmnmcc/wsctl-blesta

Reads what a Blesta knows through its API and writes it down as the files of an import, for whoever moves to wsctl. It only
asks, and changes nothing there.

```bash
export WSCTL_IMPORT_SECRET='the API key'
wsctl import from blesta moving --with address=https://billing.example.com --with identifier='the API user'
```

## Settings

- **Address**: where it is, such as `https://billing.example.com`. Without rewritten addresses it ends with `/index.php`.
- **API user** and **API key**: a credential from its settings, for the company that moves.
- **Company**: its name, if the installation has several.

It is written from the public reference of the API alone and was never tried with a real installation.
