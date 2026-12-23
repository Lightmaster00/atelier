# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for a security problem. Use
[**Report a vulnerability**](../../security/advisories/new) on the *Security* tab of this
repository, which reaches the maintainer privately, with what an attacker could do and how to
reproduce it.

## Supported versions

Only the latest image (`ghcr.io/lightmaster00/atelier:latest`) gets fixes.

## How Atelier protects your library

- Every API route needs a session; members browse, print and record, only the administrator changes
  printers, settings and the library (`server/middleware`).
- Files are served and exported only from inside the library folder and the folder of models to identify: any path that leaves it is
  refused (`/api/file`, `/api/export`).
- The robot writes nothing in the library besides each model's hidden `.meta3d.json`. When it is
  switched on, the identification robot also moves folders and adds one picture; every move is recorded
  and can be undone.
- Addresses found on the internet are only followed over HTTPS to public addresses, never into the home
  network, and pictures are checked on their content.
- The keys of the search sources are stored in the SQLite database, unencrypted, and never sent back to
  the browser: keep `appdata` private.
- Run it behind HTTPS if it is reachable from outside your home network (see *Network security* in
  the README).
