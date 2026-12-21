# deploy/scorer

What serves `truth.truvian.xyz` and `scorer.truvian.xyz`, as installed on
38.49.209.147 since 21 Dec 2026 (before that on the scorer VPS 38.9.97.25).
These are copies of the live files.

- `systemd/`: the long-running units (truth API, the ten Part 2 miners, the
  adapter gate, the ACP agent) and the executors the gate starts on demand
  (`truvian-scorer-*`, static or disabled).
- `systemd/truvian-{academic,weather,emailsec}.service.d/10-port.conf`: on that
  server those three miners listen on 8811, 8813 and 8814, because Truvian's
  pm2 miners already use 8798, 8803 and 8804. `nginx/truvian-truth.conf`
  proxies to the same ports.
- `nginx/`: the two sites, plus `conf.d/` with the `truth` rate-limit zone and
  the `scorer_body` log format (it keeps each batch the node POSTs).
- `adapter-gate.py`: the gate on 127.0.0.1:8090 that starts an executor on the
  first POST and stops it after 15 idle minutes.

## Paths the units expect

| Path | What |
|---|---|
| `/opt/truvian-truth` | a clone of this repository for the truth API (`npm ci`) |
| `/opt/truvian-registry` | `package*.json`, `tsconfig.json` and `src/` for the Part 2 miners (`npm ci`) |
| `/opt/truvian-acp` | a clone for the ACP agent; `acp/.env` holds its settings and is not in git |
| `/opt/truvian-scorer` | `adapter-gate.py`, the `v3/` packages, `node-batches/` |
| `/opt/telegraph-kit-v2`, `/opt/telegraph-kit-v3`, `/opt/telegraph-wasm-baseline` | Telegraph's kits: `adapterexec` and the foundation files |
| `/usr/local/node` | Node 26; the units call it by absolute path, so the system Node is untouched |
| `/var/www/truvian-<name>` | the sha256-named miner descriptors |
| `/var/www/truvian-adapter-pkg` | the adapter packages served at `truth.truvian.xyz/pkg/` |
| `/var/lib/private/truvian-sanctions` | the sanctions miner's state directory |

## Install

```bash
cp systemd/truvian-*.service /etc/systemd/system/
cp -r systemd/truvian-*.service.d /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now truvian-truth truvian-registry truvian-sanctions truvian-cve \
  truvian-academic truvian-filings truvian-macro truvian-ssl truvian-dns truvian-weather \
  truvian-emailsec truvian-adapter-gate truvian-acp

cp nginx/conf.d/*.conf /etc/nginx/conf.d/
cp nginx/truvian-truth.conf nginx/truvian-scorer.conf /etc/nginx/sites-available/
ln -s /etc/nginx/sites-available/truvian-truth.conf /etc/nginx/sites-enabled/
ln -s /etc/nginx/sites-available/truvian-scorer.conf /etc/nginx/sites-enabled/
# Until the certificates exist, comment out the listen 443 and ssl_* lines, reload, then:
certbot certonly --webroot -w /var/www/letsencrypt -d truth.truvian.xyz --deploy-hook "systemctl reload nginx"
certbot certonly --webroot -w /var/www/letsencrypt -d scorer.truvian.xyz --deploy-hook "systemctl reload nginx"
nginx -t && systemctl reload nginx
```

Only one ACP agent may run anywhere: stop the old one before starting a new one.
