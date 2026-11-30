// One-time: create Vietnamese Sanity docs (page-vi-<slug>, site-settings-vi) from the live English docs.
// Usage (from studio/): npx sanity exec ../vi-seed/seed-vi.mjs --with-user-token -- [--write]
import {getCliClient} from 'sanity/cli';
import {readFileSync, writeFileSync} from 'node:fs';
const write = process.argv.includes('--write');
const map = JSON.parse(readFileSync(new URL('./vi-map.json', import.meta.url)));
const client = getCliClient({apiVersion: '2026-10-01'});
const ids = ['page-home','page-about','page-programs','page-study-abroad','page-research','page-become-mentor',
  'page-student-stories','page-questions','page-contact','page-terms','site-settings'];
const en = await client.fetch('*[_id in $ids]', {ids});
writeFileSync(new URL('./en-backup.json', import.meta.url), JSON.stringify(en, null, 1));
if (en.length !== ids.length) throw new Error('expected 11 EN docs, got ' + en.length);
const existing = await client.fetch('*[_id match "page-vi-*" || _id == "site-settings-vi" || _id match "drafts.page-vi-*"]._id');
console.log('existing VI docs:', existing);
const out = []; const report = {};
for (const doc of en) {
  const isSettings = doc._id === 'site-settings';
  const m = isSettings ? map['vi-home'] : map['vi-' + doc.slug];
  if (!m) throw new Error('no map for ' + doc._id);
  const vi = structuredClone(doc);
  for (const k of ['_rev', '_createdAt', '_updatedAt']) delete vi[k];
  vi._id = isSettings ? 'site-settings-vi' : 'page-vi-' + doc.slug;
  if (!isSettings) {
    vi.slug = 'vi-' + doc.slug;
    vi.name = (doc.name || doc.slug) + ' (VI)';
    if (m.seoTitle) vi.seoTitle = m.seoTitle;
    if (m.seoDescription) vi.seoDescription = m.seoDescription;
  }
  const miss = [];
  for (const s of vi.sections || []) {
    for (const t of s.texts || []) { if (t.code in m.texts) t.text = m.texts[t.code]; else miss.push(t.code); }
    for (const i of s.images || []) {
      if (i.code in m.alts) i.alt = m.alts[i.code];
      if (typeof i.source === 'string' && i.source && !/^(https?:)?\/\//.test(i.source) && !i.source.startsWith('/')) i.source = '/' + i.source;
    }
    for (const l of s.links || []) { if (l.code in m.links) l.href = m.links[l.code]; else miss.push(l.code); }
  }
  report[vi._id] = miss;
  out.push(vi);
}
for (const [id, miss] of Object.entries(report)) console.log(id, 'unmapped:', miss.length, miss.slice(0, 8).join(' '));
writeFileSync(new URL('./vi-docs.json', import.meta.url), JSON.stringify(out, null, 1));
if (write) {
  const tx = client.transaction();
  for (const d of out) tx.createOrReplace(d);
  const r = await tx.commit();
  console.log('WROTE', out.length, 'docs, transaction', r.transactionId);
} else console.log('DRY RUN: wrote vi-docs.json only. Re-run with --write.');
