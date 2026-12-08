---
"@recursica/knowledge": minor
---

CircleChat host kit: an hourly gateway health check on the control Mac (`circlechat/cluster/gateway-health.mjs`, unit `cluster-gateway-health`). Each run checks that `cc-gateway` and `cc-litellm` are both running, and sends one small chat request through the gateway with a key made only for the check: the handle `svc-gateway-health`, with one route, one request at a time and a daily cap of 48 (`gateway_health` in site.json). After two failed runs in a row, the cluster's channel gets one post with the reason, and one more when the gateway recovers. The nightly security check now lists required root jobs, and fails when the health check's job is missing or has stopped recording runs. The morning summary shows the health check's last result.
