import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { load } from "cheerio";
import { pages, preparePage } from "./cms-model.mjs";
const require = createRequire(import.meta.url);
const {
  signPreview,
  verifyPreview,
  project,
} = require("../cms/src/utils/website.js");
const seed = JSON.parse(await readFile("cms/seed/website.json", "utf8"));
assert.equal(seed.pages.length, 10);
// Headings that still carry their original CMS key. Copy revised from the
// "SỬA WEBSITE" sheet (Nov 2026) was re-bound on 2026-11-30 under new keys
// (next free index per section) after Sanity was updated with the same copy.
const expectedHeadings = {
  home: {
    "section3.t2": "More than academic excellence,",
  },
  research: {
    "section1.t2": "Your curiosity,",
  },
  "student-stories": { "section1.t2": "Real experiences," },
};
let fields = 0;
for (const [file, slug] of [...pages, ["mentors.html", "become-mentor"]]) {
  const html = await readFile(file, "utf8"),
    $ = load(html);
  assert.equal($("body").attr("data-cms-page"), slug);
  assert.equal($('script[src^="cms-client.js"]').length, 1);
  const doc = seed.pages.find((page) => page.slug === slug);
  const expected = [...doc.sections, ...seed.settings.sections].flatMap(
    (section) => section.fields,
  );
  const codes = expected.map((f) => f.code);
  assert.equal(new Set(codes).size, codes.length, `${file}: unique keys`);
  for (const [code, text] of Object.entries(expectedHeadings[slug] || {})) {
    const node = $(`[data-cms-text="${code}"]`);
    assert.equal(node.closest("h1,h2").length, 1, `${file}: heading ${code}`);
    assert.equal(
      node.text().replace(/\s+/g, " ").trim(),
      text,
      `${file}: comma between heading clauses`,
    );
    assert.equal(
      expected.find((item) => item.code === code)?.text,
      text,
      `${file}: CMS seed uses the same punctuation`,
    );
  }
  // Every key in the HTML must be a known, unique CMS key of the right kind.
  // Existing keys are never re-numbered; new elements get the next free index
  // in their section, so published CMS content only reaches its own element.
  const byCode = new Map(expected.map((item) => [item.code, item.kind]));
  for (const kind of ["text", "image", "link"]) {
    const seen = new Set();
    $(`[data-cms-${kind}]`).each((_, element) => {
      const code = $(element).attr(`data-cms-${kind}`);
      assert.equal(byCode.get(code), kind, `${file}: known ${kind} key ${code}`);
      assert(!seen.has(code), `${file}: key ${code} used once`);
      seen.add(code);
      fields++;
    });
  }
  assert.equal(
    $(".material-symbols-outlined[data-cms-text]").length,
    0,
    "icons are never editable text",
  );
  // Re-tagging is positional; do not re-run prepare-cms on edited pages.
  assert.ok(preparePage(html, slug).sections.length > 0);
}
const secret = "unit-test-only-not-a-real-secret";
const payload = {
  uid: "api::page.page",
  documentId: "test-document",
  slug: "home",
  status: "draft",
};
const token = signPreview(payload, secret);
assert.equal(verifyPreview(token, secret).documentId, "test-document");
assert.equal(verifyPreview(token, secret + "wrong"), null);
assert.equal(verifyPreview(token + "changed", secret), null);
assert.equal(verifyPreview("invalid", secret), null);
const output = project({
  password: "never expose",
  createdBy: { email: "private" },
  sections: [
    {
      texts: [
        { code: "a", text: "<script>alert(1)</script>", private: "omit" },
      ],
      images: [{
        code: "b",
        image: {
          url: "/uploads/test.webp",
          updatedAt: "2026-10-30T18:05:46.658Z",
          private: "omit",
        },
      }],
    },
  ],
});
assert(!JSON.stringify(output).includes("never expose"));
assert(!JSON.stringify(output).includes("private"));
assert.equal(output.fields.find((field) => field.kind === "image").image.updatedAt, "2026-10-30T18:05:46.658Z");
assert.equal(
  output.fields[0].text,
  "<script>alert(1)</script>",
  "CMS text is data, not HTML",
);
console.log(
  `PASS: ${fields} page/global field mappings across 11 routes; stable keys; icons protected; preview signatures; explicit public data projection.`,
);
