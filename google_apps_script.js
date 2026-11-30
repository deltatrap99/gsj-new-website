// ============================================
// GSJ website leads -> Google Sheet (pull sync)
// ============================================
// Paste into the Google Sheet: Extensions > Apps Script. Then:
//   1. Project Settings > Script properties: add LEADS_SECRET (ask the
//      developer; it is never stored in this repository).
//   2. Run `setup` once and approve the permissions. It copies every existing
//      lead and then checks for new ones every 10 minutes.
// The secret only allows reading leads through the Supabase function
// public.export_leads; it cannot change or delete anything.

const SUPABASE_URL = 'https://vrdnbwdkapxoaglulujw.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_v83UdxeUwHztASgTKdVvxw_uNfiAcIb'; // public, same as supabase.js

// Columns written by the script. "Trạng thái" and "Ghi chú" are left for the
// sales team and are never overwritten.
const TABS = {
  contact: {
    name: 'Contact',
    columns: [
      ['Thời gian', 'created_at'], ['Họ tên', 'full_name'], ['Email', 'email'],
      ['Chủ đề', 'subject'], ['Nội dung', 'message'],
    ],
  },
  question: {
    name: 'Questions',
    columns: [
      ['Thời gian', 'created_at'], ['Họ tên', 'full_name'], ['Email', 'email'], ['Câu hỏi', 'question'],
    ],
  },
  mentor: {
    name: 'Mentor',
    columns: [
      ['Thời gian', 'created_at'], ['Họ', 'last_name'], ['Tên', 'first_name'], ['Email', 'email'],
      ['Điện thoại', 'phone'], ['Lĩnh vực', 'research_field'], ['Tên dự án', 'project_title'],
      ['Tổng quan dự án', 'project_overview'], ['Thời gian rảnh', 'availability'],
      ['Hình thức', 'mode_of_engagement'], ['Kinh nghiệm', 'prior_experience'],
      ['Nhiệm vụ học sinh', 'student_responsibilities'], ['Hồ sơ học sinh phù hợp', 'ideal_student_profile'],
      ['Kỹ năng / kết quả', 'skills_learning_outcomes'], ['Thời lượng mỗi tuần', 'weekly_time_commitment'],
      ['Thông tin thêm', 'additional_info'], ['Biết GSJ qua', 'how_heard'],
    ],
  },
};
const EXTRA = ['Trạng thái', 'Ghi chú', 'ID'];

function setup() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'syncLeads')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncLeads').timeBased().everyMinutes(10).create();
  syncLeads();
}

function syncLeads() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const secret = props.getProperty('LEADS_SECRET');
    if (!secret) throw new Error('Missing script property LEADS_SECRET');
    const since = Object.keys(TABS)
      .map((key) => props.getProperty('SINCE_' + key) || '1970-01-01T00:00:00Z')
      .sort()[0];
    const response = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/export_leads', {
      method: 'post',
      contentType: 'application/json',
      headers: { apikey: PUBLISHABLE_KEY },
      payload: JSON.stringify({ p_secret: secret, p_since: since }),
      muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200) {
      throw new Error('Supabase ' + response.getResponseCode() + ': ' + response.getContentText().slice(0, 200));
    }
    const data = JSON.parse(response.getContentText());
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    for (const [key, tab] of Object.entries(TABS)) {
      const rows = data[key] || [];
      const sheet = getTab(ss, tab);
      const idColumn = tab.columns.length + EXTRA.length;
      const last = sheet.getLastRow();
      const seen = new Set(last > 1 ? sheet.getRange(2, idColumn, last - 1, 1).getValues().map((r) => r[0]) : []);
      const fresh = rows.filter((row) => !seen.has(row.id));
      if (fresh.length) {
        const values = fresh.map((row) => [
          ...tab.columns.map(([, field]) => (field === 'created_at' ? new Date(row[field]) : row[field] || '')),
          '', '', row.id,
        ]);
        sheet.getRange(sheet.getLastRow() + 1, 1, values.length, values[0].length).setValues(values);
        sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).setNumberFormat('dd/MM/yyyy HH:mm');
      }
      // Advance this tab's cursor. A full page (500) may have more rows after it;
      // otherwise the tab is caught up, so move close to the server's clock
      // (5 minutes of overlap; duplicates are skipped by ID).
      const lastRow = rows.length ? new Date(rows[rows.length - 1].created_at).toISOString() : null;
      const caughtUp = new Date(new Date(data.server_time).getTime() - 5 * 60 * 1000).toISOString();
      const cursor = rows.length === 500 ? lastRow : [lastRow, caughtUp].filter(Boolean).sort().pop();
      props.setProperty('SINCE_' + key, cursor);
    }
  } finally {
    lock.releaseLock();
  }
}

function getTab(ss, tab) {
  let sheet = ss.getSheetByName(tab.name);
  if (!sheet) sheet = ss.insertSheet(tab.name);
  if (sheet.getLastRow() === 0) {
    const header = [...tab.columns.map(([title]) => title), ...EXTRA];
    sheet.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}
