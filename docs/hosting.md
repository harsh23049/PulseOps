# Hosting decision pending approval

USD monthly list-price estimates for one environment. Taxes, domain, excess traffic, additional backup storage, email, AI generation, CI usage and operations time are excluded. No account or infrastructure was created. Recheck region, capacity and checkout price before ordering.

| Option | Calculation | Constraints |
| --- | --- | --- |
| Lean demo | $24 VM + $4.80 weekly backups + $5 storage = **$33.80** | 2 shared vCPUs, 4 GiB RAM, 80 GiB disk. Suitable for a supervised rehearsal with off-host builds. Container limits can collectively exceed host memory. No HA. |
| Recommended for controlled early users | $48 VM + $9.60 weekly backups + $5 storage = **$62.60** | 4 shared vCPUs, 8 GiB RAM and 160 GiB disk. Single failure domain, self-managed PostgreSQL, Redis and Qdrant. No automatic idle suspension. |
| Managed components | $10 API + $10 worker + $25 Python + $15.15 PostgreSQL + $15 Valkey + $5 storage = **$80.15 minimum** | Includes a static frontend and prototype free vector cluster. Add dedicated vector pricing and networking for production. Requires separate routing, cookie, private connectivity, noeviction, socket and BullMQ compatibility tests. |

The recommended VM leaves room for document processing bursts and disk maintenance. The observed workloads were small. Two always-on recommended environments with separate storage subscriptions would cost about $125.20 per month. Prefer temporary staging and budget it separately. A stopped provisioned VM can still incur charges. Confirm the provider's billing and disposal process before proceeding.

Sources are [DigitalOcean Droplets](https://www.digitalocean.com/pricing/droplets), [weekly backups](https://www.digitalocean.com/pricing/backups), [Spaces](https://www.digitalocean.com/pricing/spaces-object-storage), [App Platform](https://www.digitalocean.com/pricing/app-platform), [managed databases](https://www.digitalocean.com/pricing/managed-databases) and [Qdrant Cloud](https://qdrant.tech/pricing/). Spaces includes 250 GiB storage at the base price. Qdrant Free has 1 GB RAM, 4 GB disk and no HA. Static hosting does not run continuous workers. No promotional credits or trial periods are included. Managed pricing is an illustrative lower bound. A compatible paid private vector service has no verified fixed quote here.

The reference VM supplies TCP Redis with persistence, Lua and Pub/Sub, a local network for stateful services and Caddy for HTTPS and WebSockets. Use an always-on host. HTTP-only caches and sleeping workers cannot satisfy the queue contract. Do not substitute managed Valkey until a staging test exercises blocking commands, locks, rate limits, adapter fanout, connection ceilings and outage recovery.

Approval requires the hosting account owner to select a region, project, spending cap, staging lifetime and domain strategy. Use separate private storage credentials and SSH keys in the provider and GitHub dashboards. SMTP, Google Cloud OAuth and Gemini require independent accounts or projects and explicit test authorization. Public package distribution requires an approved license and registry owner. Never send secrets in chat.
