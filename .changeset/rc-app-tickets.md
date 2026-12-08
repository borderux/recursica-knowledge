---
"@recursica/knowledge": minor
---

CircleChat host kit: `recursicachat.app_tickets` in site.json lists internal apps, each `{ "name", "label", "url" }`, that a signed-in person with a work role opens from the RecursicaChat 2.0 server's sidebar with a short-lived signed ticket. `recursicachat/install.sh` writes the list to `/etc/recursicachat/app-tickets.json` (`CIRCLECHAT_APP_TICKETS`), makes the Ed25519 key that signs the tickets once, at `/etc/recursicachat/app-ticket.pem`, `root:_recursicachat` 440 (`CIRCLECHAT_APP_TICKET_KEY`), and writes its public key for each app to `/etc/agent-cluster/app-tickets/<name>-ticket.pub.pem`, `root:wheel` 644. The key is never printed. With no list, the server shows no app links, as before. The README says how each app gets its own Tailscale Service.
