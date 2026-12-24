# Certificate pins (mobile app)

Record of the root CA(s) the Android app pins for API traffic. See
[`mobile-hardening.md` §2](mobile-hardening.md#2-certificate-pinning) for how pinning works and how to roll it out.

**Pinning is currently OFF** (no `PINNED_CA_PEM_B64` is set in any build). Fill this table in when it is enabled.

| Environment | API host | Pinned root (subject) | SHA-256 fingerprint | Expires | Recorded | By |
| --- | --- | --- | --- | --- | --- | --- |
| staging | _todo_ | _todo_ | _todo_ | _todo_ | _todo_ | _todo_ |
| production | _todo_ | _todo_ | _todo_ | _todo_ | _todo_ | _todo_ |

Generate the values with `scripts/export-pinned-ca.sh <host>` from a machine that can reach the host directly (not behind a
TLS-inspecting proxy — that would pin the proxy's CA instead). Pin at least **two** roots (current + backup).

Build with: `flutter build apk --dart-define=PINNED_CA_PEM_B64=<value> …`

Rotation checklist: add the new root alongside the old one → ship → wait until old app versions are below
`min_supported_version` → remove the old root in a later release.
