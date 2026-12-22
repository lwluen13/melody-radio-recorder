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

// ---------------------------------------------------------------------------
// On-time start for the GitHub recorder.
// GitHub's own schedule can start hours late, so this Apps Script timer presses
// "Run workflow" on the recorder every weekday at about 9:15am Malaysia time.
// Needs a GitHub fine-grained token (repo melody-radio-recorder, Actions: Read and write)
// saved in Project Settings > Script properties as GITHUB_TOKEN.
const GH_REPO = 'lwluen13/melody-radio-recorder';

function startRecorder() {
  const day = Number(Utilities.formatDate(new Date(), 'Asia/Singapore', 'u')); // 1 = Mon ... 7 = Sun
  if (day > 5) return;
  const r = githubCall_('post', '/actions/workflows/record.yml/dispatches',
                        { ref: 'main', inputs: { test_minutes: '0' } });
  if (r.getResponseCode() !== 204) {
    throw new Error('GitHub refused to start the recorder (' + r.getResponseCode() + '): ' +
                    r.getContentText().slice(0, 300));
  }
}

// Run once from the editor: sets the weekday 9:15am timer and checks the token.
function pasangJamRakaman() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'startRecorder') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('startRecorder').timeBased().everyDays(1).atHour(9).nearMinute(15)
    .inTimezone('Asia/Singapore').create();
  ujiToken();
  Logger.log('Timer set: every day about 9:15am Malaysia time (weekends are skipped).');
}

// Checks the GitHub token can see the recorder, without starting a recording.
function ujiToken() {
  const r = githubCall_('get', '/actions/workflows/record.yml');
  if (r.getResponseCode() !== 200) {
    throw new Error('Token check failed (' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 300));
  }
  Logger.log('Token OK: ' + JSON.parse(r.getContentText()).name);
}

function githubCall_(method, path, body) {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('GITHUB_TOKEN is missing: add it in Project Settings > Script properties.');
  const opt = { method: method, muteHttpExceptions: true,
                headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
                           'X-GitHub-Api-Version': '2022-11-28' } };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  return UrlFetchApp.fetch('https://api.github.com/repos/' + GH_REPO + path, opt);
}
