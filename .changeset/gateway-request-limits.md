---
"@recursica/knowledge": minor
---

CircleChat host kit: a model request never waits at the gateway without a bound or a log line. Each failed try to the cluster gets a spend log line with `try_failed: true`, the status, a reason, a fixed `failure` word and `retry_in_ms`. When LiteLLM refuses or drops the connection, or answers 5xx, for 2 minutes in a row across every request, the gateway answers 503 with LiteLLM's last error, instead of trying forever. A cluster that answers 429 is busy, and the gateway still tries again for as long as the cluster needs.

A request that waits for its agent's share of a model's slots longer than 10 minutes gets 429, with a `Retry-After` of 60 seconds and the request's place in the share's queue. Each slot a request holds comes free however the request ends, and the tests cover each way. `GET /health/slots`, from 127.0.0.1 inside the gateway's container, shows each handle's requests in flight and caps, and each share's busy and waiting requests. A program key's caps don't change.
