// Development only: fills the reports with sample offer uses (redemptions), so Offer Use, Popular
// Locations, App Usage and the Overview have something to show. Uses the members, offers and branches
// already in the database; the times are spread over the last 90 days, busier in the evenings and at
// the weekend (Qatar time). Every sample row has device_id "demo-seed", so they can be removed again.
//
//   node scripts/seed-demo-redemptions.mjs            adds 600 sample uses
//   node scripts/seed-demo-redemptions.mjs 1500       adds 1500
//   node scripts/seed-demo-redemptions.mjs --remove   removes every sample use
//
// Reads DATABASE_URL from .env.local. Refuses to run with NODE_ENV=production.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

if (process.env.NODE_ENV === "production") {
  console.error("Sample data is for development only (NODE_ENV=production).");
  process.exit(1);
}
const root = dirname(dirname(fileURLToPath(import.meta.url)));
for (const file of [".env.local", ".env"]) if (existsSync(join(root, file))) process.loadEnvFile(join(root, file));
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set (.env.local).");
  process.exit(1);
}
const MARK = "demo-seed";
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

if (process.argv.includes("--remove")) {
  const { rowCount } = await client.query(`DELETE FROM offer_redemptions WHERE device_id = $1`, [MARK]);
  console.log(`Removed ${rowCount} sample uses.`);
  await client.end();
  process.exit(0);
}

const count = Math.max(1, Math.min(20000, Number(process.argv[2]) || 600));
const members = (
  await client.query(`SELECT m.id, m.name, m.card_number, m.plan FROM members m JOIN card_types t ON t.key = m.plan
                      WHERE m.status = 'active' ORDER BY random() LIMIT 300`)
).rows;
const offers = (
  await client.query(`SELECT o.id, o.partner_id, o.title_en, o.title_ar, o.original_price::float AS original, o.offer_price::float AS price, o.all_branches, p.name_en AS partner_name
                      FROM offers o JOIN partners p ON p.id = o.partner_id WHERE o.status = 'active'`)
).rows;
const branches = (await client.query(`SELECT id, partner_id, name_en, latitude::float AS lat, longitude::float AS lng FROM partner_branches WHERE status = 'active'`)).rows;
const offerBranches = (await client.query(`SELECT offer_id, branch_id FROM offer_branches`)).rows;
const staff = (await client.query(`SELECT id, partner_id FROM partner_users WHERE status = 'active'`)).rows;
if (!members.length || !offers.length || !branches.length) {
  console.error("Needs active members with a card, active offers and active branches.");
  await client.end();
  process.exit(1);
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
// Some offers and members are much more popular than others
const weighted = (list) => list[Math.floor(list.length * Math.pow(Math.random(), 2.2))];
const hourWeights = [0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 8, 9, 6, 4, 4, 5, 7, 10, 12, 11, 7, 3];
const hourOf = () => {
  let r = Math.random() * hourWeights.reduce((a, b) => a + b, 0);
  for (let h = 0; h < 24; h++) if ((r -= hourWeights[h]) < 0) return h;
  return 20;
};
const branchesOf = (offer) => {
  if (offer.all_branches) return branches.filter((b) => b.partner_id === offer.partner_id);
  const ids = new Set(offerBranches.filter((x) => x.offer_id === offer.id).map((x) => x.branch_id));
  return branches.filter((b) => ids.has(b.id));
};

let added = 0;
await client.query("BEGIN");
try {
  for (let i = 0; i < count; i++) {
    const offer = weighted(offers);
    const at = branchesOf(offer);
    if (!at.length) continue;
    const branch = pick(at);
    const member = weighted(members);
    // A day in the last 90 (weekends busier), then a Qatar hour
    let daysAgo = Math.floor(Math.random() * 90);
    const day = new Date(Date.now() - daysAgo * 86_400_000);
    const weekday = day.getUTCDay(); // 4 Thu, 5 Fri, 6 Sat
    if (![4, 5, 6].includes(weekday) && Math.random() < 0.3) daysAgo = Math.max(0, daysAgo - ((weekday + 2) % 7));
    const qatarMidnight = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) - 3 * 3_600_000;
    const redeemedAt = new Date(qatarMidnight + hourOf() * 3_600_000 + Math.floor(Math.random() * 3_600_000));
    if (redeemedAt > new Date()) continue;
    const original = offer.original ?? 50 + Math.round(Math.random() * 300);
    const price = offer.price ?? Math.round(original * (0.6 + Math.random() * 0.3));
    const source = Math.random() < 0.6 ? "app_qr" : Math.random() < 0.65 ? "card_qr" : "code";
    const scanner = source === "code" ? null : pick(staff.filter((s) => s.partner_id === offer.partner_id)) ?? null;
    const far = Math.random() < 0.03;
    const distance = far ? 2500 + Math.round(Math.random() * 6000) : Math.round(5 + Math.random() * 250);
    await client.query(
      `INSERT INTO offer_redemptions (status, member_id, member_name, card_number, card_type_key, offer_id, offer_title_en, offer_title_ar,
                                      original_price, offer_price, savings, currency, partner_id, partner_name, branch_id, branch_name,
                                      latitude, longitude, distance_m, device_id, platform, source, partner_user_id,
                                      claimed_at, redeemed_at, available_again_at, created_at)
       VALUES ('redeemed', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'QAR', $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22::timestamptz, $22::timestamptz, $22::timestamptz + interval '1 month', $22::timestamptz)`,
      [
        member.id, member.name, member.card_number, member.plan, offer.id, offer.title_en, offer.title_ar,
        original, price, Math.round((original - price) * 100) / 100, offer.partner_id, offer.partner_name, branch.id, branch.name_en,
        branch.lat, branch.lng, distance, MARK, Math.random() < 0.55 ? "ios" : "android", source, scanner?.id ?? null, redeemedAt,
      ],
    );
    added++;
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
}
console.log(`Added ${added} sample uses (remove them with --remove).`);
await client.end();
