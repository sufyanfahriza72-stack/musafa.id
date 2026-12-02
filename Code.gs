const SPREADSHEET_ID = '177PCcDP638NfZCodr79eETVR5QcmsHbDDsWu0qEyM8s';
const SECRET_USER = 'fahriztommy';
const SECRET_PIN = 'FT';
const TTE_SECRET_SALT = 'MUSAFA_TTE_SECRET_KEY_2026';

// URL Direct Thumbnail Drive agar gambar logo & TTE tampil lancar tanpa blokir CORS
const LOGO_URL = 'https://drive.google.com/thumbnail?id=1v9XLw_NjWKP9zdtIgREkPYmgakhKMq_n&sz=w500';
const TTE_IMG_URL = 'https://drive.google.com/thumbnail?id=1mDzoyRWgLuyOutFn81FJd2XQ_JcAQtCo&sz=w800';

function doGet(e) {
  initSheets();
  const action = e.parameter.action;

  // Endpoint untuk PWA Manifest & Service Worker
  if (action === 'manifest') {
    return ContentService.createTextOutput(JSON.stringify(getManifestJson()))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (action === 'sw') {
    return ContentService.createTextOutput(getServiceWorkerJs())
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  if (action === 'appjs') {
    return HtmlService.createHtmlOutputFromFile('App.js')
      .getContent();
  }

  const template = HtmlService.createTemplateFromFile('Index');
  template.logoUrl = LOGO_URL;
  return template.evaluate()
    .setTitle('MUSAFA Mobile - Sistem Managemen Agenda dan Tugas')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function initSheets() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const schemas = {
    'Agenda': ['ID', 'Judul', 'Lokasi', 'TanggalMulai', 'Jam', 'DurasiHari', 'Prioritas', 'Status', 'DisposisiKepada', 'TamuKhusus', 'CreatedAt'],
    'Pelajaran': ['ID', 'MataPelajaran', 'Guru', 'Hari', 'JamMulai', 'JamSelesai'],
    'Ujian': ['ID', 'Hari', 'JamMulai', 'JamSelesai', 'MataPelajaran', 'Aktif'],
    'Tugas': ['ID', 'DeadlineTanggal', 'DeadlineJam', 'MataPelajaran', 'Guru', 'Detail', 'Selesai'],
    'Notulensi': ['ID', 'NomorSurat', 'Judul', 'Tanggal', 'Isi', 'TokenTTE', 'CreatedAt']
  };

  for (const [name, headers] of Object.entries(schemas)) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    }
  }
}

// --- AUTENTIKASI & KEAMANAN ---
function verifyLogin(username) {
  if (String(username).trim() === SECRET_USER) {
    return { success: true, role: 'admin' };
  }
  return { success: false, message: 'Username salah!' };
}

function verifyPin(pin) {
  return String(pin).trim().toUpperCase() === SECRET_PIN;
}

// --- GENERATOR TOKEN TTE DINAMIS PER MENIT ---
function getCurrentTTEToken() {
  const now = new Date();
  // Token berubah setiap 1 menit penuh
  const minuteBucket = Math.floor(now.getTime() / 60000);
  const raw = TTE_SECRET_SALT + '_' + minuteBucket;
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
  let hex = '';
  for (let i = 0; i < 4; i++) {
    let byte = digest[i];
    if (byte < 0) byte += 256;
    hex += ('0' + byte.toString(16)).slice(-2);
  }
  const secondsLeft = 60 - now.getSeconds();
  return {
    token: 'TTE-' + hex.toUpperCase(),
    secondsLeft: secondsLeft
  };
}

function validateTTEToken(inputToken) {
  const current = getCurrentTTEToken();
  // Toleransi 1 menit sebelumnya jika user baru saja scan di detik ke-59
  const prevBucket = Math.floor(new Date().getTime() / 60000) - 1;
  const rawPrev = TTE_SECRET_SALT + '_' + prevBucket;
  const digestPrev = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, rawPrev);
  let hexPrev = '';
  for (let i = 0; i < 4; i++) {
    let byte = digestPrev[i];
    if (byte < 0) byte += 256;
    hexPrev += ('0' + byte.toString(16)).slice(-2);
  }
  const prevToken = 'TTE-' + hexPrev.toUpperCase();

  const cleanInput = String(inputToken).trim().toUpperCase();
  if (cleanInput === current.token || cleanInput === prevToken) {
    return {
      valid: true,
      tteUrl: TTE_IMG_URL,
      signer: 'Muhammad Sufyan Fahriza',
      role: 'Eselon III (Pejabat Rohis)',
      timestamp: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd/MM/yyyy HH:mm:ss') + ' WIB'
    };
  }
  return { valid: false, message: 'Token TTE tidak valid atau sudah kedaluwarsa!' };
}

// --- AMBIL SEMUA DATA DASHBOARD ---
function getAllData(role) {
  initSheets();
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  
  const readSheet = (name) => {
    const sheet = ss.getSheetByName(name);
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) return [];
    const headers = data[0];
    return data.slice(1).map(row => {
      let obj = {};
      headers.forEach((h, i) => {
        if (row[i] instanceof Date) {
          if (h.toLowerCase().includes('jam')) {
            obj[h] = Utilities.formatDate(row[i], 'Asia/Jakarta', 'HH:mm');
          } else {
            obj[h] = Utilities.formatDate(row[i], 'Asia/Jakarta', 'yyyy-MM-dd');
          }
        } else {
          obj[h] = row[i];
        }
      });
      return obj;
    });
  };

  const result = {
    agenda: readSheet('Agenda'),
    pelajaran: readSheet('Pelajaran'),
    ujian: readSheet('Ujian'),
    tugas: readSheet('Tugas'),
    notulensi: readSheet('Notulensi'),
    logoUrl: LOGO_URL
  };

  // Token TTE hanya dikirim jika role adalah Admin
  if (role === 'admin') {
    result.tteInfo = getCurrentTTEToken();
  }

  return result;
}

// --- CRUD GENERIC DENGAN VALIDASI PIN ---
function saveRecord(sheetName, payload, pin) {
  if (!verifyPin(pin)) {
    return { success: false, message: 'PIN Salah! Akses ditolak.' };
  }
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(sheetName);
  const data = sheet.getDataRange().getValues();
  const headers = data[0];

  if (payload.ID) {
    // Update existing
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(payload.ID)) {
        const updatedRow = headers.map(h => payload[h] !== undefined ? payload[h] : data[i][headers.indexOf(h)]);
        sheet.getRange(i + 1, 1, 1, headers.length).setValues([updatedRow]);
        return { success: true, message: 'Data berhasil diperbarui!' };
      }
    }
  }

  // Insert new
  payload.ID = 'ID-' + new Date().getTime();
  if (headers.includes('CreatedAt')) {
    payload.CreatedAt = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
  }
  if (sheetName === 'Notulensi') {
    const count = data.length;
    const year = new Date().getFullYear();
    payload.NomorSurat = `${String(count).padStart(3, '0')}/NOT-MUSAFA/ROHIS/${year}`;
  }

  const newRow = headers.map(h => payload[h] !== undefined ? payload[h] : '');
  sheet.appendRow(newRow);
  return { success: true, message: 'Data berhasil disimpan!', record: payload };
}

function deleteRecord(sheetName, id, pin) {
  if (!verifyPin(pin)) {
    return { success: false, message: 'PIN Salah! Penghapusan dibatalkan.' };
  }
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(sheetName);
  const data = sheet.getDataRange().getValues();

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      sheet.deleteRow(i + 1);
      return { success: true, message: 'Data berhasil dihapus!' };
    }
  }
  return { success: false, message: 'Data tidak ditemukan.' };
}

function toggleTaskStatus(id, isDone) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName('Tugas');
  const data = sheet.getDataRange().getValues();
  const statusCol = data[0].indexOf('Selesai') + 1;

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      sheet.getRange(i + 1, statusCol).setValue(isDone ? 'TRUE' : 'FALSE');
      return { success: true };
    }
  }
  return { success: false };
}

function toggleUjianAktif(id, aktif, pin) {
  if (!verifyPin(pin)) return { success: false, message: 'PIN Salah!' };
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName('Ujian');
  const data = sheet.getDataRange().getValues();
  const aktifCol = data[0].indexOf('Aktif') + 1;

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      sheet.getRange(i + 1, aktifCol).setValue(aktif ? 'AKTIF' : 'NONAKTIF');
      return { success: true };
    }
  }
  return { success: false };
}

// --- PWA MANIFEST & SW ---
function getManifestJson() {
  return {
    "name": "MUSAFA Mobile - Sistem Managemen Agenda dan Tugas",
    "short_name": "MUSAFA Mobile",
    "start_url": ".",
    "display": "standalone",
    "background_color": "#0f172a",
    "theme_color": "#2563eb",
    "icons": [
      {
        "src": LOGO_URL,
        "sizes": "192x192",
        "type": "image/png"
      },
      {
        "src": LOGO_URL,
        "sizes": "512x512",
        "type": "image/png"
      }
    ]
  };
}

function getServiceWorkerJs() {
  return `
    const CACHE_NAME = 'musafa-mobile-v1';
    self.addEventListener('install', (e) => {
      self.skipWaiting();
    });
    self.addEventListener('activate', (e) => {
      e.waitUntil(clients.claim());
    });
    self.addEventListener('fetch', (e) => {
      e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
    });
  `;
}