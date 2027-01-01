# @nmnmcc/wsctl-fossbilling

Reads what a FOSSBilling knows through its API and writes it down as the files of an
import, for whoever moves to wsctl. It only asks, and changes nothing there.

```bash
export WSCTL_IMPORT_KEY='the API key'
wsctl import from fossbilling moving --with address=https://billing.example.com
```

## Settings

- **Address**: where it is, such as `https://billing.example.com`.
- **API key**: that of an administrator who may see everything, from their profile.

It waits when it is told that it has asked too often, which is after 1,000 requests in an hour as a rule.
