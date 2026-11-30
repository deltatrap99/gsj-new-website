// Daily Vercel Cron (see vercel.json). Free Supabase projects pause after about
// a week without requests, which makes the website forms fail. A tiny read
// keeps the "GSJ Website" project active. It uses the same public publishable
// key as supabase.js and returns no row data.
const endpoint = "https://vrdnbwdkapxoaglulujw.supabase.co/rest/v1";
const publishableKey = "sb_publishable_v83UdxeUwHztASgTKdVvxw_uNfiAcIb";

export default async function handler(request, response) {
  try {
    const result = await fetch(`${endpoint}/contact_submissions?select=id&limit=1`, {
      headers: { apikey: publishableKey },
      signal: AbortSignal.timeout(15000),
    });
    response.status(result.ok ? 200 : 502).json({ ok: result.ok, status: result.status });
  } catch {
    response.status(502).json({ ok: false });
  }
}
