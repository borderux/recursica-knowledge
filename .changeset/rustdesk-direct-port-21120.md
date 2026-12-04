---
"@recursica/knowledge": patch
---

CircleChat kit: with `remote_access.direct_ip` false, each firewall refuses RustDesk's direct-address ports 21118 to 21120, not 21118 and 21119 alone. A RustDesk client's direct IP access uses 21118 by default. The README moves the client's `direct-access-port` to 21120 on the server's computer, because `hbbs` and `hbbr` hold 21118 and 21119. That client's direct access stayed open.

- **pf on a Mac and nftables on Linux and in WSL** refuse TCP and UDP 21118 to 21120 (`firewall/rules.sh`).
- **`install-windows-guard.ps1 -BlockRustDeskDirect`** refuses TCP and UDP 21118 to 21120 in Windows Firewall and the Hyper-V firewall.

A client's direct access on any other port stays open. Check that no client's `RustDesk2.toml` sets `direct-access-port` outside 21118 to 21120.

### Upgrading

With `remote_access.direct_ip` false, run `install-cluster.sh` on each computer. On each Windows computer, also run `install-windows-guard.ps1 -BlockRustDeskDirect` in an Administrator PowerShell.
