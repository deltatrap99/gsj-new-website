// Builds the Vietnamese site in vi/ from the English pages and content/vi/translations.json.
// Edits are applied at parse5 source offsets so the generated markup keeps the English
// layout byte for byte apart from the translated copy, URLs and language attributes.
// Run: node scripts/build-vi.mjs   (re-run after any change to an English page)
//      node scripts/build-vi.mjs --check   (fails if vi/ is stale or has a broken local link)
const check = process.argv.includes("--check");
const problems = [];
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { parse } from "parse5";

const pages = [
  "index.html",
  "about.html",
  "services.html",
  "study-abroad.html",
  "research.html",
  "become-mentor.html",
  "mentors.html",
  "student-stories.html",
  "questions.html",
  "contact.html",
  "terms.html",
];
const tm = JSON.parse(await readFile("content/vi/translations.json", "utf8"));
const escapeText = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeAttr = (s) => escapeText(s).replaceAll('"', "&quot;");
const clean = (t) =>
  t.replace(/[ \t\r\f\v]+/g, " ").replace(/ *\n */g, "\n").trim();
const skipText = new Set(["script", "style", "noscript"]);
const translatedAttrs = ["alt", "aria-label", "placeholder", "title"];
const urlAttrs = ["href", "src", "poster", "action"];

// Page links stay inside /vi/; everything else that is relative is a root asset.
const viUrl = (value) => {
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(value)) return value;
  const cut = value.search(/[?#]/);
  const [path, rest] = cut < 0 ? [value, ""] : [value.slice(0, cut), value.slice(cut)];
  if (pages.includes(path))
    return (path === "index.html" ? "/vi/" : "/vi/" + path) + rest;
  return "/" + value;
};
const enUrl = (page) => (page === "index.html" ? "/" : "/" + page);

const missing = new Map();
for (const page of pages) {
  const html = await readFile(page, "utf8");
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const edits = [];
  const replaceRange = (start, end, text) => edits.push([start, end, text]);
  const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value;
  const setAttr = (node, name, value) => {
    const loc = node.sourceCodeLocation.attrs[name];
    replaceRange(loc.startOffset, loc.endOffset, `${name}="${escapeAttr(value)}"`);
  };
  const tr = (s, where) => {
    const key = clean(s);
    if (!/[A-Za-z]/.test(key)) return null;
    if (key in tm) return tm[key];
    if (!missing.has(key)) missing.set(key, where);
    return null;
  };
  // Text as the CMS sees it: text nodes plus <br> as line breaks.
  const cmsText = (node) =>
    node.childNodes
      .map((c) =>
        c.nodeName === "#text"
          ? c.value.replace(/\s+/g, " ")
          : c.nodeName === "br"
            ? "\n"
            : "",
      )
      .join("");

  const walk = (node, inCms = false) => {
    if (node.nodeName === "#text") {
      if (inCms) return;
      const vi = tr(node.value, page);
      if (vi == null) return;
      const loc = node.sourceCodeLocation;
      const lead = node.value.match(/^\s*/)[0].length;
      const trail = node.value.match(/\s*$/)[0].length;
      replaceRange(
        loc.startOffset + lead,
        loc.endOffset - trail,
        escapeText(vi).replaceAll("\n", "<br />"),
      );
      return;
    }
    // Script/style bodies and icon ligatures (e.g. "arrow_back") are not copy, but their
    // attributes (script src!) still need rewriting, so only their children are skipped.
    const noCopy =
      skipText.has(node.nodeName) ||
      /\bmaterial-symbols-/.test(node.attrs?.find((a) => a.name === "class")?.value || "");
    const loc = node.sourceCodeLocation;
    if (node.attrs && loc?.attrs) {
      if (node.nodeName === "html" && attr(node, "lang")) setAttr(node, "lang", "vi");
      if (node.nodeName === "body" && attr(node, "data-cms-page"))
        setAttr(node, "data-cms-page", "vi-" + attr(node, "data-cms-page"));
      for (const name of translatedAttrs) {
        const value = attr(node, name);
        if (value == null) continue;
        const vi = tr(value, page + "#" + name);
        if (vi != null) setAttr(node, name, vi);
      }
      if (node.nodeName === "meta" && attr(node, "name") === "description") {
        const vi = tr(attr(node, "content"), page + "#description");
        if (vi != null) setAttr(node, "content", vi);
      }
      const lang = attr(node, "data-lang");
      if (lang) {
        setAttr(node, "href", lang === "en" ? enUrl(page) : viUrl(page));
        if (lang === "en" && loc.attrs["aria-current"]) {
          const a = loc.attrs["aria-current"];
          replaceRange(a.startOffset - 1, a.endOffset, "");
        }
        if (lang === "vi")
          replaceRange(loc.startTag.endOffset - 1, loc.startTag.endOffset - 1, ' aria-current="true"');
      } else {
        for (const name of urlAttrs) {
          const value = attr(node, name);
          if (value != null && viUrl(value) !== value) setAttr(node, name, viUrl(value));
        }
      }
      const srcset = attr(node, "srcset");
      if (srcset)
        setAttr(
          node,
          "srcset",
          srcset
            .split(",")
            .map((part) => part.trim().replace(/^\S+/, (u) => viUrl(u)))
            .join(", "),
        );
      // Counters fall back to their static text without JavaScript: use Vietnamese separators.
      if (attr(node, "data-count") != null && node.childNodes.length === 1) {
        const text = node.childNodes[0];
        if (/^\s*[\d,]+\+?\s*$/.test(text.value)) {
          const l = text.sourceCodeLocation;
          replaceRange(l.startOffset, l.endOffset, text.value.replaceAll(",", "."));
          return;
        }
      }
      if (attr(node, "data-cms-text") != null) {
        const vi = tr(cmsText(node), page + "#" + attr(node, "data-cms-text"));
        if (vi != null && loc.endTag)
          replaceRange(
            loc.startTag.endOffset,
            loc.endTag.startOffset,
            escapeText(vi).replaceAll("\n", "<br />"),
          );
        inCms = true;
      }
    }
    if (noCopy) return;
    for (const child of node.childNodes || []) walk(child, inCms);
    if (node.content) walk(node.content, inCms); // <template>
  };
  walk(doc);

  // Lexend carries the Vietnamese glyphs that Outfit lacks.
  const fontLink = html.indexOf('<link\n      href="https://fonts.googleapis.com/css2?family=Outfit');
  if (fontLink < 0) throw new Error(page + ": Outfit font link not found");
  edits.push([
    fontLink,
    fontLink,
    '<link\n      href="https://fonts.googleapis.com/css2?family=Lexend:wght@400;500;600;700;800&amp;display=swap"\n      rel="stylesheet"\n    />\n    ',
  ]);

  edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  let out = html;
  let last = Infinity;
  for (const [start, end, text] of edits) {
    if (end > last) throw new Error(`${page}: overlapping edits at ${start}`);
    out = out.slice(0, start) + text + out.slice(end);
    last = start;
  }
  for (const match of out.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    const file = match[1] === "/" ? "index.html" : match[1] === "/vi/" ? "vi/index.html" : decodeURIComponent(match[1].slice(1));
    await access(file).catch(() => problems.push(`vi/${page}: missing ${match[1]}`));
  }
  for (const match of out.matchAll(/\s(?:href|src|poster|action)="([^"]*)"/g))
    if (!/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(match[1]))
      problems.push(`vi/${page}: relative URL ${match[1]} would resolve under /vi/`);
  if (!/<html lang="vi">/.test(out)) problems.push(`vi/${page}: lang is not vi`);
  if (check) {
    const current = await readFile("vi/" + page, "utf8").catch(() => "");
    if (current !== out) problems.push(`vi/${page}: out of date, run node scripts/build-vi.mjs`);
  } else {
    await mkdir("vi", { recursive: true });
    await writeFile("vi/" + page, out);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
if (missing.size && !check) {
  console.log(`Kept in English (no translation): ${missing.size}`);
  for (const [key, where] of missing) console.log(`  ${where}: ${key.slice(0, 80)}`);
}
if (missing.size && check) problems.push(`${missing.size} strings have no Vietnamese entry`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(check
  ? `PASS: ${pages.length} Vietnamese pages up to date; every string translated; local links resolve.`
  : `Built ${pages.length} Vietnamese pages in vi/`);
