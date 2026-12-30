# Connected apps

Copia can be connected to one other household app, Household Chores. Both work fully without it.

- A shopping trip finished there becomes a **draft expense** here. Drafts are in no total, balance or
  export. When a statement is imported, the bank's row with the same amount (at most five days apart)
  replaces the draft and keeps its category and note. What was paid in cash is confirmed by hand.
- Bills that are due here are shown on its calendar: name, due date and expected amount. Balances and
  transactions are never sent.

## Switching it on

It is off until the server has two settings. Nothing else depends on them.

| Setting           | Where          | What                                                             |
| ----------------- | -------------- | ---------------------------------------------------------------- |
| `CONNECTIONS_KEY` | API and worker | 32 random bytes in base64: `openssl rand -base64 32`             |
| `PUBLIC_API_URL`  | API            | The HTTPS address of this API, such as `https://api.example.com` |

The key encrypts the secrets shared with the other app (AES-256-GCM). It is not in the database
backups: keep it with your other secrets. If it is lost, disconnect and connect again.

Then an owner opens Settings -> Connected apps and either creates a code to type into the other app,
or enters the other app's address and code.

## What goes over the wire

For whoever builds the other side. All bodies are JSON, all addresses HTTPS.

**Pairing.** `POST {address}/integrations/pair` with

```json
{ "code": "7K2M-…", "callbackUrl": "https://…", "source": "household-chores" }
```

`callbackUrl` is the base address where the caller receives events. The answer is
`{ "linkId": "…", "secret": "…" }`, once. Both sides use the same `linkId`. A code works once, for ten
minutes. Every refusal is `400 { "code": "PAIRING_REFUSED" }`.

**Events.** `POST {base address}/integrations/events/{linkId}`, answered with `202`.

- `X-HH-Timestamp`: unix seconds. More than five minutes off is refused.
- `X-HH-Signature`: `v1=` and the hex HMAC-SHA256 of the timestamp, a dot and the raw body. The HMAC
  key is the UTF-8 text of `secret`, as it was received.
- Anything that cannot be proven to come from the other app is answered with `401`.

```json
{
  "specversion": "1",
  "id": "a UUID; the same one again is ignored",
  "type": "shopping.trip_completed",
  "source": "household-chores",
  "time": "2027-01-10T16:21:00Z",
  "data": {
    "tripRef": "names the trip for good",
    "date": "2027-01-10",
    "store": "optional",
    "total": { "amount": "12.30", "currency": "ILS" }
  }
}
```

Copia sends `finance.bill_due` with `billRef` (one due date of one bill), `name`, `dueDate`, `status`
(`due`, `paid` or `cancelled`) and `expected`. Unknown types are accepted and ignored.

Events arrive at least once and in any order. Copia retries for 24 hours, at first after half a
minute and then less and less often, and then gives up. Only the newest state of a bill is sent.

## How it is kept safe

- Every outgoing connection checks, as it is made, that the name leads to public addresses only.
  Private, loopback and link-local ones are refused, and redirects are not followed.
- Codes are stored as a hash and secrets encrypted. Disconnecting deletes the secret at once.
