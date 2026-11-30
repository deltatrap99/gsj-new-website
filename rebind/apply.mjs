// Run from the studio folder: npx sanity exec ../rebind/apply.mjs --with-user-token   (dry run)
// Then: APPLY=1 npx sanity exec ../rebind/apply.mjs --with-user-token
import {getCliClient} from 'sanity/cli';
import {readFileSync} from 'node:fs';
const plan = JSON.parse(readFileSync(new URL('./plan.json', import.meta.url), 'utf8'));
const client = getCliClient({apiVersion: 'v2021-06-07'});
const ids = Object.keys(plan.expectedRevs);
const current = await client.fetch('*[_id in $ids]{_id,_rev}', {ids});
const changed = ids.filter((id) => current.find((d) => d._id === id)?._rev !== plan.expectedRevs[id]);
if (changed.length) { console.error('ABORT: documents changed since export:', changed); process.exit(1); }
console.log(`OK: all ${ids.length} documents unchanged since export.`);
const count = (d) => d.sections.reduce((n, s) => n + (s.texts?.length || 0) + (s.images?.length || 0) + (s.links?.length || 0), 0);
for (const d of plan.docs) console.log(d._id, 'sections', d.sections.length, 'fields', count(d));
if (process.env.APPLY !== '1') { console.log('DRY RUN only. Set APPLY=1 to write.'); process.exit(0); }
const tx = client.transaction();
for (const d of plan.docs) tx.createOrReplace(d);
const res = await tx.commit({visibility: 'sync'});
console.log('Committed transaction', res.transactionId);
const after = await client.fetch('*[_id in $ids]', {ids});
const stable = (v) => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v;
let bad = 0;
for (const d of plan.docs) {
  const a = after.find((x) => x._id === d._id);
  if (JSON.stringify(stable(a.sections)) !== JSON.stringify(stable(d.sections)) || a.seoTitle !== d.seoTitle || a.seoDescription !== d.seoDescription) { bad++; console.error('MISMATCH', d._id); }
}
console.log(bad ? `VERIFY FAILED (${bad})` : `VERIFY OK: ${plan.docs.length} documents match the plan.`);
