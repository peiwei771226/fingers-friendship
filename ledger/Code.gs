/** @OnlyCurrentDoc */
// ↑ 只要求「這一份試算表」的權限，不會要你雲端硬碟裡其他試算表的存取權

/**
 * 十指緊扣之旅：公帳後端（Google Apps Script，綁在一份 Google 試算表上）
 *
 * 試算表會自動建兩個工作表：
 *   「成員」     A 欄一列一個名字
 *   「公帳明細」 id／記錄時間／項目／金額／付款人／分攤人（以「、」分隔）／已刪除
 * 網頁刪除一筆只會在「已刪除」欄填「是」，資料不會真的消失；要救回來把那格清掉就好。
 *
 * 部署：擴充功能 → Apps Script → 貼上本檔 → 部署 → 新增部署作業 → 類型「網頁應用程式」
 *       執行身分「我」、存取權「所有人」→ 把 …/exec 網址填到 index.html 的 LEDGER_API。
 * 之後改了這支程式：部署 → 管理部署作業 → 編輯 → 版本選「新版本」，網址不變。
 */

const ITEMS = '公帳明細';
const MEMBERS = '成員';
const HEAD = ['id', '記錄時間', '項目', '金額', '付款人', '分攤人', '已刪除'];

function doGet() {
  return json_(readAll_());
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.action === 'add') addItem_(b.item);
    else if (b.action === 'delete') deleteItem_(String(b.id || ''));
    else if (b.action === 'setMembers') setMembers_(b.members);
    else throw new Error('未知的動作');
    SpreadsheetApp.flush();
    return json_(readAll_());
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function addItem_(it) {
  if (!it || typeof it !== 'object') throw new Error('資料格式不對');
  const id = clean_(it.id, 40);
  const item = clean_(it.item, 60);
  const payer = clean_(it.payer, 30);
  const amount = Math.round(Number(it.amount) * 100) / 100;
  const split = Array.isArray(it.split) ? it.split.map((s) => clean_(s, 30)).filter(Boolean).slice(0, 50) : [];
  if (!id || !item || !payer || !split.length) throw new Error('項目、付款人、分攤人都要有');
  if (!(amount > 0 && amount < 10000000)) throw new Error('金額不對');
  const sh = sheet_(ITEMS, HEAD);
  const n = sh.getLastRow() - 1;
  if (n > 0 && sh.getRange(2, 1, n, 1).getValues().some((r) => String(r[0]) === id)) return;   // 同一筆重送：不重複記
  let time = new Date(it.time);
  if (isNaN(time)) time = new Date();
  sh.appendRow([id, time, item, amount, payer, split.join('、'), '']);
}

function deleteItem_(id) {
  const sh = sheet_(ITEMS, HEAD);
  const n = sh.getLastRow() - 1;
  if (n <= 0) return;
  const ids = sh.getRange(2, 1, n, 1).getValues();
  const i = ids.findIndex((r) => String(r[0]) === id);
  if (i >= 0) sh.getRange(i + 2, 7).setValue('是');
}

function setMembers_(list) {
  if (!Array.isArray(list)) throw new Error('成員格式不對');
  const names = [...new Set(list.map((s) => clean_(s, 30)).filter(Boolean))].slice(0, 50);
  const sh = sheet_(MEMBERS, ['姓名']);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).clearContent();
  if (names.length) sh.getRange(2, 1, names.length, 1).setValues(names.map((x) => [x]));
}

function readAll_() {
  const mSh = sheet_(MEMBERS, ['姓名']);
  const members = mSh.getLastRow() > 1
    ? mSh.getRange(2, 1, mSh.getLastRow() - 1, 1).getValues().map((r) => String(r[0]).trim()).filter(Boolean)
    : [];
  const sh = sheet_(ITEMS, HEAD);
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues() : [];
  const items = rows
    .filter((r) => r[0] !== '' && String(r[6]).trim() !== '是')
    .map((r) => ({
      id: String(r[0]),
      time: r[1] instanceof Date ? r[1].toISOString() : String(r[1]),
      item: String(r[2]),
      amount: Number(r[3]) || 0,
      payer: String(r[4]),
      split: String(r[5]).split(/[、,，]/).map((s) => s.trim()).filter(Boolean)
    }));
  return { ok: true, members, items };
}

function sheet_(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(head);
    sh.setFrozenRows(1);
  }
  return sh;
}

// 去頭尾空白、限長度；開頭是 = + - @ 的加單引號，避免被試算表當成公式
function clean_(v, max) {
  let s = String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
