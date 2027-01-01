# Image advisory register

Local Linux ARM64 Trivy 0.69.3 HIGH and CRITICAL results. Image IDs below are configuration hash prefixes from the scanner. The server image is shared by API and worker. Fixture storage is excluded. See [exposure analysis](operations.md#release-blockers) for evidence and remediation. No row is waived.

Each entry groups identical advisory, severity, OS, binary package, version, fix and advisory status across images. Multiple binary packages can come from the same source. Status reflects the named Trivy feed. Severity is Trivy's selection, which can differ from vendor priority. An empty fix means the feed supplied no applicable patch. “fixed” means an update exists for the old version. Presence in the final column determines whether a match remains. A removed match says nothing about other versions or architectures.

| Image | Before | After |
| --- | --- | --- |
| server | dbb2793c2dbc | ee905b942618 |
| migration | f04e22a936d6 | c1de30af75d8 |
| ai | 1b537810d411 | dcf656b8f19a |
| web | 70da19305216 | 4cd36410e695 |
| postgres | 24fe5bafb6d4 | a978e9e0ac12 |
| redis | eab78b9649d5 | 468f4ba155a2 |
| qdrant | c10663eb32ac | 0a3bf0c7fa92 |

## Reachability and remediation key

- **C** Public Caddy binary. HTTP handling is exposed. Optional codecs, HTML parsing and JWK processing have no demonstrated hostile input path in this configuration. Patched Go and module rebuild for cleared rows. Track upstream JOSE for the remaining denial of service.
- **G** PostgreSQL startup helper with embedded Go runtime. No HTTP listener or application input expected. Removed by running as postgres directly.
- **A** Alpine shell, utility or TLS library. Startup and administration use utilities. No inbound HTTPS listener on the data services. Patch from Alpine and recheck.
- **D** Private dashboard bundle. No public route. Remove dashboard and retain authenticated vector API.
- **P** Python packaging metadata. A live setuptools install was unconfirmed. No package index operations in request handling. Removed pip and bootstrap tooling.
- **Z** Debian zlib installed. Affected MiniZip writer excluded by Debian. Reassess vendor disposition on every rebuild.
- **L** Loaded C library or related binary. Conversion overflow needs a specific charset and buffer sizing. No matching application path identified. Prioritize vendor update.
- **S** SQLite package. No user SQL, session changesets, SQLite imports from uploads or CLI recovery in the service. Removed from Python. Qdrant base still needs it for system packages. Monitor patched distribution.
- **U** Private system tools or linked utilities. No user mount, namespace, package, ACL, login, archive helper or interactive terminal commands in the service contract. Risk increases with local access. Retain least privilege and refresh Debian packages when fixed.

## Matches

| Advisory | Level | Distribution | Package | Installed | Fix | Feed / status | Exposure | Before | After |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [CVE-2023-45853](https://security-tracker.debian.org/tracker/CVE-2023-45853) | CRITICAL | debian 12.15 | zlib1g | 1:1.2.13.dfsg-1+deb12u1 | — | debian / will_not_fix | Z | ai, migration, server | ai, migration, server |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | HIGH | debian 12.15 | libncursesw6 | 6.4-4 | — | debian / affected | U | ai | ai |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | HIGH | debian 12.15 | libtinfo6 | 6.4-4 | — | debian / affected | U | ai, migration, server | ai, migration, server |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | HIGH | debian 12.15 | ncurses-base | 6.4-4 | — | debian / affected | U | ai, migration, server | ai, migration, server |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | HIGH | debian 12.15 | ncurses-bin | 6.4-4 | — | debian / affected | U | ai, migration, server | ai, migration, server |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | HIGH | debian 13.8 | libtinfo6 | 6.5+20250216-2 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | HIGH | debian 13.8 | ncurses-base | 6.5+20250216-2 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | HIGH | debian 13.8 | ncurses-bin | 6.5+20250216-2 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-116587](https://nvd.nist.gov/vuln/detail/CVE-2026-116587) | HIGH | alpine 3.24.4 | github.com/go-jose/go-jose/v3 | v3.0.5 | — | ghsa / affected | C | web | web |
| [CVE-2026-119373](https://security-tracker.debian.org/tracker/CVE-2026-119373) | HIGH | debian 13.8 | libsqlite3-0 | 3.46.1-7+deb13u2 | — | debian / affected | S | qdrant | qdrant |
| [CVE-2026-119374](https://security-tracker.debian.org/tracker/CVE-2026-119374) | HIGH | debian 13.8 | libsqlite3-0 | 3.46.1-7+deb13u2 | — | debian / affected | S | qdrant | qdrant |
| [CVE-2026-119379](https://security-tracker.debian.org/tracker/CVE-2026-119379) | HIGH | debian 13.8 | libsqlite3-0 | 3.46.1-7+deb13u2 | — | debian / affected | S | qdrant | qdrant |
| [CVE-2026-119586](https://security-tracker.debian.org/tracker/CVE-2026-119586) | HIGH | debian 13.8 | libsqlite3-0 | 3.46.1-7+deb13u2 | — | debian / affected | S | qdrant | qdrant |
| [CVE-2026-146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) | HIGH | debian 12.15 | libc-bin | 2.36-9+deb12u15 | — | debian / affected | L | ai, migration, server | ai, migration, server |
| [CVE-2026-146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) | HIGH | debian 12.15 | libc6 | 2.36-9+deb12u15 | — | debian / affected | L | ai, migration, server | ai, migration, server |
| [CVE-2026-146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) | HIGH | debian 13.8 | libc-bin | 2.41-12+deb13u6 | — | debian / affected | L | qdrant | qdrant |
| [CVE-2026-146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) | HIGH | debian 13.8 | libc6 | 2.41-12+deb13u6 | — | debian / affected | L | qdrant | qdrant |
| [CVE-2026-154739](https://security-tracker.debian.org/tracker/CVE-2026-154739) | HIGH | debian 13.8 | libsqlite3-0 | 3.46.1-7+deb13u2 | — | debian / affected | S | qdrant | qdrant |
| [CVE-2026-154740](https://security-tracker.debian.org/tracker/CVE-2026-154740) | HIGH | debian 13.8 | libsqlite3-0 | 3.46.1-7+deb13u2 | — | debian / affected | S | qdrant | qdrant |
| [CVE-2026-159452](https://security-tracker.debian.org/tracker/CVE-2026-159452) | HIGH | debian 13.8 | libsqlite3-0 | 3.46.1-7+deb13u2 | — | debian / affected | S | qdrant | qdrant |
| [CVE-2026-16742](https://security-tracker.debian.org/tracker/CVE-2026-16742) | HIGH | debian 12.15 | libsystemd0 | 252.39-1~deb12u2 | — | debian / fix_deferred | U | ai, migration, server | ai, migration, server |
| [CVE-2026-16742](https://security-tracker.debian.org/tracker/CVE-2026-16742) | HIGH | debian 12.15 | libudev1 | 252.39-1~deb12u2 | — | debian / fix_deferred | U | ai, migration, server | ai, migration, server |
| [CVE-2026-16742](https://security-tracker.debian.org/tracker/CVE-2026-16742) | HIGH | debian 13.8 | libsystemd0 | 257.13-1~deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-16742](https://security-tracker.debian.org/tracker/CVE-2026-16742) | HIGH | debian 13.8 | libudev1 | 257.13-1~deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-41992](https://security-tracker.debian.org/tracker/CVE-2026-41992) | HIGH | debian 12.15 | gzip | 1.12-1 | — | debian / fix_deferred | U | ai, migration, server | ai, migration, server |
| [CVE-2026-54369](https://security-tracker.debian.org/tracker/CVE-2026-54369) | HIGH | debian 12.15 | libacl1 | 2.3.1-3 | — | debian / fix_deferred | U | ai, migration, server | ai, migration, server |
| [CVE-2026-54369](https://security-tracker.debian.org/tracker/CVE-2026-54369) | HIGH | debian 13.8 | libacl1 | 2.3.2-2+b1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | bsdutils | 1:2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | libblkid1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | liblastlog2-2 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | libmount1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | libsmartcols1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | libuuid1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | login | 1:4.16.0-2+really2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | mount | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-76642](https://security-tracker.debian.org/tracker/CVE-2026-76642) | HIGH | debian 13.8 | util-linux | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | bsdutils | 1:2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | libblkid1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | liblastlog2-2 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | libmount1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | libsmartcols1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | libuuid1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | login | 1:4.16.0-2+really2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | mount | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78408](https://security-tracker.debian.org/tracker/CVE-2026-78408) | HIGH | debian 13.8 | util-linux | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | bsdutils | 1:2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | libblkid1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | liblastlog2-2 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | libmount1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | libsmartcols1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | libuuid1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | login | 1:4.16.0-2+really2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | mount | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78409](https://security-tracker.debian.org/tracker/CVE-2026-78409) | HIGH | debian 13.8 | util-linux | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | bsdutils | 1:2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | libblkid1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | liblastlog2-2 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | libmount1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | libsmartcols1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | libuuid1 | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | login | 1:4.16.0-2+really2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | mount | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-78410](https://security-tracker.debian.org/tracker/CVE-2026-78410) | HIGH | debian 13.8 | util-linux | 2.41.5-0+deb13u1 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-91094](https://security-tracker.debian.org/tracker/CVE-2026-91094) | HIGH | debian 12.15 | dpkg | 1.21.23 | — | debian / fix_deferred | U | ai, migration, server | ai, migration, server |
| [CVE-2026-91094](https://security-tracker.debian.org/tracker/CVE-2026-91094) | HIGH | debian 13.8 | dpkg | 1.22.22 | — | debian / affected | U | qdrant | qdrant |
| [CVE-2026-9538](https://security-tracker.debian.org/tracker/CVE-2026-9538) | HIGH | debian 12.15 | perl-base | 5.36.0-7+deb12u4 | — | debian / fix_deferred | U | ai, migration, server | ai, migration, server |
| [CVE-2026-9538](https://security-tracker.debian.org/tracker/CVE-2026-9538) | HIGH | debian 13.8 | perl-base | 5.40.1-6+deb13u1 | — | debian / fix_deferred | U | qdrant | qdrant |
| [CVE-2025-68121](https://nvd.nist.gov/vuln/detail/CVE-2025-68121) | CRITICAL | alpine 3.25.1 | stdlib | v1.24.6 | 1.24.13, 1.25.7, 1.26.0-rc.3 | govulndb / fixed | G | postgres | — |
| [CVE-2025-7458](https://security-tracker.debian.org/tracker/CVE-2025-7458) | CRITICAL | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / affected | S | ai | — |
| [CVE-2025-47273](https://nvd.nist.gov/vuln/detail/CVE-2025-47273) | HIGH | debian 12.15 | setuptools | 70.3.0 | 78.1.1 | ghsa / fixed | P | ai | — |
| [CVE-2025-61726](https://nvd.nist.gov/vuln/detail/CVE-2025-61726) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.24.12, 1.25.6 | govulndb / fixed | G | postgres | — |
| [CVE-2025-61729](https://nvd.nist.gov/vuln/detail/CVE-2025-61729) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.24.11, 1.25.5 | govulndb / fixed | G | postgres | — |
| [CVE-2026-107494](https://nvd.nist.gov/vuln/detail/CVE-2026-107494) | HIGH | alpine 3.22.8 | libcrypto3 | 3.5.9-r0 | 3.5.10-r0 | alpine / fixed | A | redis | — |
| [CVE-2026-107494](https://nvd.nist.gov/vuln/detail/CVE-2026-107494) | HIGH | alpine 3.22.8 | libssl3 | 3.5.9-r0 | 3.5.10-r0 | alpine / fixed | A | redis | — |
| [CVE-2026-111943](https://nvd.nist.gov/vuln/detail/CVE-2026-111943) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.26.10, 1.27.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-116591](https://nvd.nist.gov/vuln/detail/CVE-2026-116591) | HIGH | alpine 3.24.4 | github.com/klauspost/compress | v1.20.1 | 1.20.2 | ghsa / fixed | C | web | — |
| [CVE-2026-11822](https://security-tracker.debian.org/tracker/CVE-2026-11822) | HIGH | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / fix_deferred | S | ai | — |
| [CVE-2026-11824](https://security-tracker.debian.org/tracker/CVE-2026-11824) | HIGH | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / fix_deferred | S | ai | — |
| [CVE-2026-119373](https://security-tracker.debian.org/tracker/CVE-2026-119373) | HIGH | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / affected | S | ai | — |
| [CVE-2026-119379](https://security-tracker.debian.org/tracker/CVE-2026-119379) | HIGH | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / affected | S | ai | — |
| [CVE-2026-119586](https://security-tracker.debian.org/tracker/CVE-2026-119586) | HIGH | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / affected | S | ai | — |
| [CVE-2026-124709](https://nvd.nist.gov/vuln/detail/CVE-2026-124709) | HIGH | alpine 3.22.8 | libcrypto3 | 3.5.9-r0 | 3.5.9-r2 | alpine / fixed | A | redis | — |
| [CVE-2026-124709](https://nvd.nist.gov/vuln/detail/CVE-2026-124709) | HIGH | alpine 3.22.8 | libssl3 | 3.5.9-r0 | 3.5.9-r2 | alpine / fixed | A | redis | — |
| [CVE-2026-124747](https://nvd.nist.gov/vuln/detail/CVE-2026-124747) | HIGH | alpine 3.22.8 | busybox | 1.37.0-r20 | 1.37.0-r24 | alpine / fixed | A | redis | — |
| [CVE-2026-124747](https://nvd.nist.gov/vuln/detail/CVE-2026-124747) | HIGH | alpine 3.22.8 | busybox-binsh | 1.37.0-r20 | 1.37.0-r24 | alpine / fixed | A | redis | — |
| [CVE-2026-124747](https://nvd.nist.gov/vuln/detail/CVE-2026-124747) | HIGH | alpine 3.22.8 | ssl_client | 1.37.0-r20 | 1.37.0-r24 | alpine / fixed | A | redis | — |
| [CVE-2026-124747](https://nvd.nist.gov/vuln/detail/CVE-2026-124747) | HIGH | alpine 3.25.1 | busybox | 1.38.0-r9 | 1.38.0-r12 | alpine / fixed | A | postgres | — |
| [CVE-2026-124747](https://nvd.nist.gov/vuln/detail/CVE-2026-124747) | HIGH | alpine 3.25.1 | busybox-binsh | 1.38.0-r9 | 1.38.0-r12 | alpine / fixed | A | postgres | — |
| [CVE-2026-124747](https://nvd.nist.gov/vuln/detail/CVE-2026-124747) | HIGH | alpine 3.25.1 | ssl_client | 1.38.0-r9 | 1.38.0-r12 | alpine / fixed | A | postgres | — |
| [CVE-2026-139876](https://nvd.nist.gov/vuln/detail/CVE-2026-139876) | HIGH | debian 13.8 | axios | 1.20.0 | 1.21.0 | ghsa / fixed | D | qdrant | — |
| [CVE-2026-140044](https://nvd.nist.gov/vuln/detail/CVE-2026-140044) | HIGH | alpine 3.22.8 | busybox | 1.37.0-r20 | 1.37.0-r21 | alpine / fixed | A | redis | — |
| [CVE-2026-140044](https://nvd.nist.gov/vuln/detail/CVE-2026-140044) | HIGH | alpine 3.22.8 | busybox-binsh | 1.37.0-r20 | 1.37.0-r21 | alpine / fixed | A | redis | — |
| [CVE-2026-140044](https://nvd.nist.gov/vuln/detail/CVE-2026-140044) | HIGH | alpine 3.22.8 | ssl_client | 1.37.0-r20 | 1.37.0-r21 | alpine / fixed | A | redis | — |
| [CVE-2026-154739](https://security-tracker.debian.org/tracker/CVE-2026-154739) | HIGH | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / affected | S | ai | — |
| [CVE-2026-154740](https://security-tracker.debian.org/tracker/CVE-2026-154740) | HIGH | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / affected | S | ai | — |
| [CVE-2026-159452](https://security-tracker.debian.org/tracker/CVE-2026-159452) | HIGH | debian 12.15 | libsqlite3-0 | 3.40.1-2+deb12u2 | — | debian / affected | S | ai | — |
| [CVE-2026-25679](https://nvd.nist.gov/vuln/detail/CVE-2026-25679) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.8, 1.26.1 | govulndb / fixed | G | postgres | — |
| [CVE-2026-27145](https://nvd.nist.gov/vuln/detail/CVE-2026-27145) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.11, 1.26.4 | govulndb / fixed | G | postgres | — |
| [CVE-2026-32280](https://nvd.nist.gov/vuln/detail/CVE-2026-32280) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.9, 1.26.2 | govulndb / fixed | G | postgres | — |
| [CVE-2026-32281](https://nvd.nist.gov/vuln/detail/CVE-2026-32281) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.9, 1.26.2 | govulndb / fixed | G | postgres | — |
| [CVE-2026-32283](https://nvd.nist.gov/vuln/detail/CVE-2026-32283) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.9, 1.26.2 | govulndb / fixed | G | postgres | — |
| [CVE-2026-33811](https://nvd.nist.gov/vuln/detail/CVE-2026-33811) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.10, 1.26.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-33814](https://nvd.nist.gov/vuln/detail/CVE-2026-33814) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.10, 1.26.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-33818](https://nvd.nist.gov/vuln/detail/CVE-2026-33818) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.13, 1.26.6, 1.27.0-rc.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-38754](https://nvd.nist.gov/vuln/detail/CVE-2026-38754) | HIGH | alpine 3.22.8 | busybox | 1.37.0-r20 | 1.37.0-r22 | alpine / fixed | A | redis | — |
| [CVE-2026-38754](https://nvd.nist.gov/vuln/detail/CVE-2026-38754) | HIGH | alpine 3.22.8 | busybox-binsh | 1.37.0-r20 | 1.37.0-r22 | alpine / fixed | A | redis | — |
| [CVE-2026-38754](https://nvd.nist.gov/vuln/detail/CVE-2026-38754) | HIGH | alpine 3.22.8 | ssl_client | 1.37.0-r20 | 1.37.0-r22 | alpine / fixed | A | redis | — |
| [CVE-2026-39820](https://nvd.nist.gov/vuln/detail/CVE-2026-39820) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.10, 1.26.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-39821](https://nvd.nist.gov/vuln/detail/CVE-2026-39821) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.13, 1.26.6, 1.27.0-rc.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-39822](https://nvd.nist.gov/vuln/detail/CVE-2026-39822) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.12, 1.26.5, 1.27.0-rc.2 | govulndb / fixed | G | postgres | — |
| [CVE-2026-39836](https://nvd.nist.gov/vuln/detail/CVE-2026-39836) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.10, 1.26.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-42499](https://nvd.nist.gov/vuln/detail/CVE-2026-42499) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.10, 1.26.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-42504](https://nvd.nist.gov/vuln/detail/CVE-2026-42504) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.11, 1.26.4 | govulndb / fixed | G | postgres | — |
| [CVE-2026-56853](https://nvd.nist.gov/vuln/detail/CVE-2026-56853) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.13, 1.26.6, 1.27.0-rc.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-56858](https://nvd.nist.gov/vuln/detail/CVE-2026-56858) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.13, 1.26.6, 1.27.0-rc.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-56859](https://nvd.nist.gov/vuln/detail/CVE-2026-56859) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.13, 1.26.6, 1.27.0-rc.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-56860](https://nvd.nist.gov/vuln/detail/CVE-2026-56860) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.13, 1.26.6, 1.27.0-rc.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-56862](https://nvd.nist.gov/vuln/detail/CVE-2026-56862) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.25.13, 1.26.6, 1.27.0-rc.3 | govulndb / fixed | G | postgres | — |
| [CVE-2026-78661](https://nvd.nist.gov/vuln/detail/CVE-2026-78661) | HIGH | alpine 3.24.4 | golang.org/x/net | v0.60.0 | 0.62.0 | govulndb / fixed | C | web | — |
| [CVE-2026-78667](https://nvd.nist.gov/vuln/detail/CVE-2026-78667) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.26.9, 1.27.2 | govulndb / fixed | G | postgres | — |
| [CVE-2026-78669](https://nvd.nist.gov/vuln/detail/CVE-2026-78669) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.26.9, 1.27.2 | govulndb / fixed | G | postgres | — |
| [CVE-2026-97031](https://nvd.nist.gov/vuln/detail/CVE-2026-97031) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.26.9, 1.27.2 | govulndb / fixed | G | postgres | — |
| [CVE-2026-97044](https://nvd.nist.gov/vuln/detail/CVE-2026-97044) | HIGH | alpine 3.24.4 | golang.org/x/net | v0.60.0 | 0.64.0 | govulndb / fixed | C | web | — |
| [CVE-2026-97044](https://nvd.nist.gov/vuln/detail/CVE-2026-97044) | HIGH | alpine 3.24.4 | stdlib | v1.27.3 | 1.26.12, 1.27.5 | govulndb / fixed | C | web | — |
| [CVE-2026-97044](https://nvd.nist.gov/vuln/detail/CVE-2026-97044) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.26.12, 1.27.5 | govulndb / fixed | G | postgres | — |
| [CVE-2026-97048](https://nvd.nist.gov/vuln/detail/CVE-2026-97048) | HIGH | alpine 3.24.4 | stdlib | v1.27.3 | 1.26.12, 1.27.5 | govulndb / fixed | C | web | — |
| [CVE-2026-97048](https://nvd.nist.gov/vuln/detail/CVE-2026-97048) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.26.12, 1.27.5 | govulndb / fixed | G | postgres | — |
| [CVE-2026-97049](https://nvd.nist.gov/vuln/detail/CVE-2026-97049) | HIGH | alpine 3.24.4 | stdlib | v1.27.3 | 1.26.12, 1.27.5 | govulndb / fixed | C | web | — |
| [CVE-2026-97049](https://nvd.nist.gov/vuln/detail/CVE-2026-97049) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.26.12, 1.27.5 | govulndb / fixed | G | postgres | — |
| [CVE-2026-97050](https://nvd.nist.gov/vuln/detail/CVE-2026-97050) | HIGH | alpine 3.24.4 | stdlib | v1.27.3 | 1.27.5 | govulndb / fixed | C | web | — |
| [CVE-2026-97053](https://nvd.nist.gov/vuln/detail/CVE-2026-97053) | HIGH | alpine 3.24.4 | stdlib | v1.27.3 | 1.26.12, 1.27.5 | govulndb / fixed | C | web | — |
| [CVE-2026-97053](https://nvd.nist.gov/vuln/detail/CVE-2026-97053) | HIGH | alpine 3.25.1 | stdlib | v1.24.6 | 1.26.12, 1.27.5 | govulndb / fixed | G | postgres | — |
