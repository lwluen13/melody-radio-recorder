// Google Apps Script: receives the transcript from GitHub and saves it into your Drive folder,
// and lets the QUEST3+ lookup read and fill columns L to O of the screening Sheet.
// KEEP your own FOLDER_ID and SECRET values below when you paste this file.
const FOLDER_ID = 'PASTE_FOLDER_ID_HERE';
const SECRET = 'PASTE_YOUR_LONG_RANDOM_SECRET_HERE';
const SHEET_ID = '17YZBcBIUBkssQ2QYAnbBwGSIhIDCKVEy-8Rok2MxM4U';
const TAB = 'Saringan';
// Columns: A = Tarikh, L = Nama carian QUEST3+, M = Kategori QUEST3+, N = Keputusan QUEST3+, O = Disemak pada
const COL_DATE = 1, COL_NAME = 12, COL_CAT = 13, COL_RESULT = 14, COL_WHEN = 15;

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.secret !== SECRET) return reply({ ok: false, error: 'bad secret' });
    if (d.action === 'quest_results') return writeQuestResults(d.results);
    if (!/^[A-Za-z0-9_.-]+\.txt$/.test(d.name)) return reply({ ok: false, error: 'bad name' });
    if (typeof d.content !== 'string' || d.content.length > 2000000) return reply({ ok: false, error: 'bad content' });
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const it = folder.getFilesByName(d.name);
    let f;
    if (it.hasNext()) { f = it.next(); f.setContent(d.content); }
    else { f = folder.createFile(d.name, d.content, MimeType.PLAIN_TEXT); }
    return reply({ ok: true, id: f.getId() });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

function doGet(e) {
  try {
    const p = e.parameter || {};
    if (p.secret !== SECRET) return reply({ ok: false, error: 'bad secret' });
    if (p.action !== 'quest_queries') return reply({ ok: false, error: 'unknown action' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) return reply({ ok: false, error: 'bad date' });
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
    const last = sh.getLastRow();
    if (last < 2) return reply({ ok: true, rows: [] });
    const vals = sh.getRange(2, 1, last - 1, COL_WHEN).getDisplayValues();
    const rows = [];
    vals.forEach(function (v, i) {
      if (String(v[COL_DATE - 1]).trim() === p.date && String(v[COL_NAME - 1]).trim() !== '' &&
          String(v[COL_RESULT - 1]).trim() === '') {
        rows.push({ row: i + 2, name: v[COL_NAME - 1], cat: v[COL_CAT - 1] });
      }
    });
    return reply({ ok: true, rows: rows });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

function writeQuestResults(results) {
  if (!Array.isArray(results)) return reply({ ok: false, error: 'bad results' });
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
  const when = Utilities.formatDate(new Date(), 'Asia/Singapore', 'yyyy-MM-dd HH:mm');
  results.forEach(function (r) {
    const row = Number(r.row);
    if (!(row >= 2) || typeof r.text !== 'string') return;
    sh.getRange(row, COL_RESULT, 1, 2).setValues([[r.text.slice(0, 5000), when]]);
  });
  return reply({ ok: true, written: results.length });
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Run this once from the editor (Run button) to give the script permission to use the Sheet.
function izinSheet() {
  Logger.log('Sheet OK: ' + SpreadsheetApp.openById(SHEET_ID).getName());
}
