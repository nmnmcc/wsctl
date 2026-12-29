# @nmnmcc/wsctl-postmark

Hands all emails to Postmark, over HTTPS. It is for servers whose network lets no connection to a mail server out.

## Settings

- **Sender address**: from which emails come that name no other. Postmark has to know it, or its domain.
- **Server token**: of the server at Postmark, from its page "API Tokens".
- **Message stream**: the ID of the stream for ordinary emails. Empty: `outbound`, which every server has.
- **Message stream for newsletters**: the ID of a stream of the kind "Broadcast", for emails from which readers can
  unsubscribe. Postmark wants these apart. Empty: the same stream as all others.

## At Postmark

1. Open an account (https://postmarkapp.com) and have it approved. Until then it only sends to addresses of your own domain.
2. Verify the domain of your sender address under "Sender Signatures", with the two records for the DNS that stand there.
3. Create a server of the type "Live". A "Sandbox" takes emails and delivers none.

Postmark sends nothing more to an address from which an email came back or whose reader complained. The log of emails says so.
