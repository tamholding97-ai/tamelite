# Deploying TAM Elite on a Hostinger VPS

Everything (dashboard, Dashboard API, Mobile API, PostgreSQL) runs on one Hostinger **VPS**. nginx sits in front with free HTTPS certificates from Let's Encrypt.

```
admin.example.com       ─┐                 ┌─ dashboard      127.0.0.1:3000
api.example.com         ─┼─ nginx (HTTPS) ─┼─ dashboard API  127.0.0.1:4000 ─┐
mobile-api.example.com  ─┘                 └─ mobile API     127.0.0.1:4100 ─┴─ PostgreSQL 127.0.0.1:5432
```

## Which Hostinger plan

- **Use a VPS, not shared "Web hosting".** The Business and Cloud web-hosting plans can run a Node.js app, but not this one: it needs three apps, PostgreSQL (those plans only connect to external databases), a background job (membership expiry and reminders), and root access.
- **KVM 2** (2 vCPU, 8 GB RAM, 100 GB NVMe) is the right start: it builds and runs all three apps and PostgreSQL comfortably. KVM 1 (4 GB) works for testing but is tight while building. Move to KVM 4 later if needed; Hostinger upgrades in place.
- Pick the data-centre closest to your members, choose the **Ubuntu 24.04** template, and turn on Hostinger's **weekly backups** (the deploy script also takes a database backup before every migration).
- Promotional prices are for the first term; renewals cost more.

## 1. DNS

In your domain's DNS (Hostinger hPanel → Domains → DNS, or wherever the domain is), add three **A records** pointing at the VPS IP: `admin`, `api`, `mobile-api`.

## 2. Server setup (once, as root)

```bash
ssh root@<vps-ip>
git clone https://github.com/Tam-Holding-Group/tamelite.git /tmp/tamelite   # or scp setup-server.sh and tune-postgres.sh into one folder
bash /tmp/tamelite/deploy/hostinger/setup-server.sh
```

It installs Node.js 22, PostgreSQL, nginx, certbot and PM2, turns on the firewall (SSH + web only), sizes PostgreSQL for the server (`tune-postgres.sh`, see **Database load**), creates the `tamelite` user and database, and **prints `DATABASE_URL` once**: save it.

The repository is private: give the server read access with a **deploy key** (`ssh-keygen` as the `tamelite` user, add the public key in GitHub → repo → Settings → Deploy keys, read-only), then clone with the `git@github.com:` address.

## 3. Code and settings (as the `tamelite` user)

```bash
su - tamelite
git clone git@github.com:Tam-Holding-Group/tamelite.git ~/tamelite
cd ~/tamelite
cp dashboard/.env.example dashboard/.env.production
cp dashboard-api/.env.example dashboard-api/.env.production
cp mobile-api/.env.example mobile-api/.env.production
chmod 600 */.env.production
```

The server uses `.env.production` only (`.env.local` stays for development). Next.js lets `.env.local` override `.env.production`, so `deploy.sh` refuses to run while a `.env.local` exists on the server.

Fill them in (`nano dashboard-api/.env.production`, etc.):

| File | Setting | Value |
| --- | --- | --- |
| `dashboard-api` and `mobile-api` | `DATABASE_URL` | from step 2 (the same database) |
| `dashboard/.env.production` | `NEXT_PUBLIC_API_URL` | `https://api.example.com` (baked in at build time) |
| | `NEXT_PUBLIC_USE_MOCKS` | `false` |
| `dashboard-api/.env.production` | `JWT_SECRET` | `openssl rand -base64 48` |
| | `CORS_ORIGINS` | `https://admin.example.com` |
| | `DASHBOARD_URL` | `https://admin.example.com` (links in "forgot password" emails) |
| | `SMTP_*`, `MAIL_FROM` | your mail provider (Hostinger email works: `smtp.hostinger.com`, port 465, `SMTP_SECURE=true`) |
| | `FIREBASE_SERVICE_ACCOUNT_FILE` | `/home/tamelite/secrets/firebase-service-account.json` (upload with `scp`, then `chmod 600`) |
| | `FCM_ANDROID_CHANNEL_ID` | Optional: the Android notification channel id the app creates (e.g. `tamelite_notifications`) |
| | `SEED_*` | first admin accounts (a strong `SEED_ADMIN_PASSWORD`, changed after first sign-in) |
| | `STORAGE_DRIVER`, `UPLOADS_DIR`, `MEDIA_BASE_URL` | `local`, `/var/www/tamelite-media`, `https://api.example.com/media` (see **Images** below) |
| `mobile-api/.env.production` | `JWT_SECRET` | a **different** `openssl rand -base64 48` |
| | `GOOGLE_CLIENT_IDS`, `SMTP_*`, `MAIL_FROM` | as in development. **SMTP is required**: sign-up and sign-in codes are emailed |
| | `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` (or `TWILIO_FROM`) | SMS codes through Twilio; until set, SMS codes aren't sent: the app gets "code sent" and the code is in `pm2 logs tamelite-mobile-api` (temporary) |
| | `MIN_APP_VERSION_*`, `LATEST_APP_VERSION_*`, `STORE_URL_*` | when the app is in the stores |
| | `API_DOCS` | `off` unless you want Swagger public |
| | `MEDIA_BASE_URL` | the same `https://api.example.com/media` |

Never commit these files or the Firebase key.

## 4. First deploy

```bash
cd ~/tamelite
bash deploy/hostinger/deploy.sh main     # install, back up + migrate the DB, build, start
NODE_ENV=production npm run db:seed      # first time only: creates the SEED_* admin accounts
pm2 startup systemd -u tamelite --hp /home/tamelite   # prints one command: run it as root
pm2 save
```

## 5. nginx and HTTPS (as root)

```bash
cp /home/tamelite/tamelite/deploy/hostinger/nginx-tamelite.conf /etc/nginx/sites-available/tamelite
sed -i 's/example\.com/yourdomain.com/g' /etc/nginx/sites-available/tamelite
ln -s /etc/nginx/sites-available/tamelite /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
certbot --nginx -d admin.yourdomain.com -d api.yourdomain.com -d mobile-api.yourdomain.com
```

Certbot adds HTTPS and renews the certificates automatically.

The config also limits requests per client address before they reach the apps: 20 a second (bursts of 60) in general and 2 a second (bursts of 10) on `/api/v1/auth/`. A flooding address gets HTTP 429 with `{ "success": false, "code": "TOO_MANY_REQUESTS" }`. The apps add their own limits per account, email and number. If real users ever hit 429 (many phones share one mobile-network address), raise `rate` / `burst` in the file and run `nginx -t && systemctl reload nginx`.

## 6. Check

- `https://admin.yourdomain.com` → sign in with the seeded super admin.
- `https://api.yourdomain.com/api/v1/health` and `https://mobile-api.yourdomain.com/api/v1/app/version` answer JSON.
- `pm2 status` shows three `online` apps; `pm2 logs` shows errors; `api_error_logs` in the database has the details.
- Give the Flutter app `https://mobile-api.yourdomain.com` as its base URL.

## Updating

```bash
su - tamelite && cd ~/tamelite && bash deploy/hostinger/deploy.sh main
```

Each deploy backs up the database to `~/backups` (kept 14 days) before migrating. To restore one: `pg_restore --clean -d "$DATABASE_URL" ~/backups/<file>.dump`. Copy backups off the server now and then (Hostinger's VPS backups cover the whole disk weekly).

## Database load

`tune-postgres.sh` sizes PostgreSQL from the server's memory (out of the box it uses 128 MB whatever the
server has), turns on `pg_stat_statements` and logs queries slower than half a second. `setup-server.sh`
runs it; on a server set up before it existed, and after moving to a bigger plan, run it once as root:

```bash
bash /home/tamelite/tamelite/deploy/hostinger/tune-postgres.sh
```

It restarts PostgreSQL (a few seconds in which requests fail), so pick a quiet time.

**Which queries cost the most**, in total time since the last reset (as root):

```bash
sudo -u postgres psql -d postgres -c "
  SELECT round(total_exec_time) AS total_ms, calls, round(mean_exec_time::numeric, 1) AS mean_ms, rows,
         left(regexp_replace(query, '\s+', ' ', 'g'), 120) AS query
  FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 15"
```

Start a fresh measurement (e.g. after a deploy) with `sudo -u postgres psql -d postgres -c "SELECT pg_stat_statements_reset()"`.
Slow queries are in `/var/log/postgresql/` (without their values, which can hold members' details).

The Mobile API also keeps the catalog shared by every member (the category tree, trending...) in memory
for `CATALOG_CACHE_SECONDS` (default 30): a change in the dashboard shows in the app within that time.

## Images (category, offer and partner pictures)

Pictures uploaded in the dashboard are checked, resized to WebP (400 / 900 / 1600 px wide) and saved
on this server's disk, one row per file in the `attachments` table. nginx serves them at
`https://api.example.com/media/...` (the `location /media/` block). One-time setup, as root:

```bash
mkdir -p /var/www/tamelite-media
chown tamelite:tamelite /var/www/tamelite-media
chmod 755 /var/www/tamelite-media
```

Then in **both** `dashboard-api/.env.production` and `mobile-api/.env.production`:
`MEDIA_BASE_URL=https://api.example.com/media`, and in `dashboard-api/.env.production` also
`STORAGE_DRIVER=local` and `UPLOADS_DIR=/var/www/tamelite-media`. The folder is outside the code, so
deploys never touch it.

**Backups:** the database backups don't include the pictures. Hostinger's weekly VPS backup covers the
disk; also copy the folder off the server now and then, e.g. from your computer:
`rsync -az tamelite@<server>:/var/www/tamelite-media/ ./tamelite-media-backup/`.

**Moving to cloud storage later** (Cloudflare R2 / AWS S3, when there are many pictures or the app has
many users): all file access goes through `dashboard-api/src/lib/storage.ts` and every row records
its `storage`, so it's a new driver plus copying the folder to the bucket and pointing
`MEDIA_BASE_URL` at the bucket's address.
