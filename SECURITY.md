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
- Files are served and exported only from inside the library folder: any path that leaves it is
  refused (`/api/file`, `/api/export`).
- The robot writes nothing in the library besides each model's hidden `.meta3d.json`.
- Run it behind HTTPS if it is reachable from outside your home network (see *Network security* in
  the README).
