# @nmnmcc/wsctl-hostbill

Reads what a HostBill knows through its Admin API and writes it down as the files of an
import, for whoever moves to wsctl. It only asks, and changes nothing there.

```bash
export WSCTL_IMPORT_SECRET='the API key'
wsctl import from hostbill moving --with address=https://billing.example.com --with identifier='the API ID'
```

## Settings

- **Address**: where it is, such as `https://billing.example.com`.
- **API ID** and **API key**: from its settings, for the address of this machine and every function whose name begins with
  `get`.

It is written from the public reference of the API alone and was never tried with a real installation.
