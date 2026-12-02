<script>
  let APP_STATE = {
    role: null,
    data: { agenda: [], pelajaran: [], ujian: [], tugas: [], notulensi: [] },
    currentMonth: new Date().getMonth(),
    currentYear: new Date().getFullYear(),
    selectedDate: formatDateISO(new Date()),
    triggeredAlarms: new Set(),
    tteTimer: null,
    deferredPrompt: null
  };

  const HARI_INDO = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const BULAN_INDO = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  // --- INISIALISASI PWA ---
  window.addEventListener('DOMContentLoaded', () => {
    const baseUrl = window.location.href.split('?')[0];
    document.getElementById('pwa-manifest').setAttribute('href', baseUrl + '?action=manifest');

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register(baseUrl + '?action=sw').catch(() => {});
    }

    if ('Notification' in window && Notification.permission !== 'granted') {
      Notification.requestPermission();
    }

    // Load saved theme & font
    const savedTheme = localStorage.getItem('musafa_theme') || 'light';
    const savedFont = localStorage.getItem('musafa_font') || 'medium';
    setTheme(savedTheme);
    setFontSize(savedFont);

    startLiveClock();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    APP_STATE.deferredPrompt = e;
    document.getElementById('btn-install-pwa').style.display = 'inline-flex';
  });

  function installPWA() {
    if (APP_STATE.deferredPrompt) {
      APP_STATE.deferredPrompt.prompt();
      APP_STATE.deferredPrompt.userChoice.then(() => {
        APP_STATE.deferredPrompt = null;
        document.getElementById('btn-install-pwa').style.display = 'none';
      });
    } else {
      Swal.fire('Info Instalasi PWA', 'Klik menu browser (titik tiga di pojok kanan atas) lalu pilih "Install App" atau "Tambahkan ke Layar Utama".', 'info');
    }
  }

  // --- LOGIN & LOGOUT ---
  function toggleLoginEye() {
    const input = document.getElementById('login-username');
    const icon = document.getElementById('eye-icon');
    if (input.type === 'password') {
      input.type = 'text';
      icon.className = 'fa-solid fa-eye-slash';
    } else {
      input.type = 'password';
      icon.className = 'fa-solid fa-eye';
    }
  }

  function handleAdminLogin() {
    const userVal = document.getElementById('login-username').value;
    if (!userVal) return Swal.fire('Peringatan', 'Silakan masukkan username!', 'warning');

    Swal.showLoading();
    google.script.run.withSuccessHandler(res => {
      Swal.close();
      if (res.success) {
        enterApp('admin');
      } else {
        Swal.fire('Akses Ditolak', res.message, 'error');
      }
    }).verifyLogin(userVal);
  }

  function handleGuestLogin() {
    enterApp('guest');
  }

  function enterApp(role) {
    APP_STATE.role = role;
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app-container').style.display = 'block';

    const adminItems = document.querySelectorAll('.admin-only');
    if (role === 'guest') {
      adminItems.forEach(el => el.style.display = 'none');
      document.getElementById('role-badge').textContent = 'MODE TAMU (VIEW ONLY)';
      document.getElementById('admin-tte-panel').style.display = 'none';
    } else {
      adminItems.forEach(el => el.style.display = 'flex');
      document.getElementById('role-badge').textContent = 'ADMINISTRATOR';
      document.getElementById('admin-tte-panel').style.display = 'block';
    }

    refreshAllData();
  }

  function logoutApp() {
    closeModal('modal-setting');
    APP_STATE.role = null;
    document.getElementById('login-username').value = '';
    document.getElementById('app-container').style.display = 'none';
    document.getElementById('login-screen').style.display = 'flex';
  }

  // --- NAVIGASI & SETTING ---
  function switchTab(tabId, btn) {
    document.querySelectorAll('.tab-section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.getElementById(tabId).classList.add('active');
    btn.classList.add('active');
  }

  function setTheme(mode) {
    document.documentElement.setAttribute('data-theme', mode);
    localStorage.setItem('musafa_theme', mode);
  }

  function setFontSize(size) {
    document.documentElement.setAttribute('data-font', size);
    localStorage.setItem('musafa_font', size);
  }

  function openModal(id) {
    document.getElementById(id).style.display = 'flex';
    if (id === 'modal-tte' && APP_STATE.role === 'admin') {
      updateAdminTTE();
    }
  }

  function closeModal(id) {
    document.getElementById(id).style.display = 'none';
  }

  // --- SINKRONISASI DATA SPREADSHEET ---
  function refreshAllData() {
    google.script.run.withSuccessHandler(res => {
      APP_STATE.data = res;
      if (res.tteInfo && APP_STATE.role === 'admin') {
        renderAdminQR(res.tteInfo);
      }
      renderDashboard();
      renderManageLists();
    }).getAllData(APP_STATE.role);
  }

  // --- LIVE CLOCK, COUNTDOWN & ALARM 1 JAM SEBELUM JATUH TEMPO ---
  function startLiveClock() {
    setInterval(() => {
      const now = new Date();
      const hari = HARI_INDO[now.getDay()];
      const tgl = now.getDate();
      const bln = BULAN_INDO[now.getMonth()];
      const thn = now.getFullYear();
      const jam = String(now.getHours()).padStart(2, '0');
      const mnt = String(now.getMinutes()).padStart(2, '0');
      const dtk = String(now.getSeconds()).padStart(2, '0');

      document.getElementById('live-date').textContent = `${hari}, ${tgl} ${bln} ${thn}`;
      document.getElementById('live-time').textContent = `${jam}:${mnt}:${dtk} WIB`;

      updateCountdownAndAlarms(now);

      // Update countdown token TTE setiap detik
      if (APP_STATE.role === 'admin') {
        const secLeft = 60 - now.getSeconds();
        const cdEl = document.getElementById('token-countdown');
        if (cdEl) cdEl.textContent = secLeft;
        if (secLeft === 60) updateAdminTTE();
      }
    }, 1000);
  }

  function updateCountdownAndAlarms(now) {
    const prioWeight = { 'DINAS': 1, 'KHUSUS': 2, 'UMUM': 3 };

    // Filter agenda yang belum lewat jatuh temponya
    const upcomingAgendas = (APP_STATE.data.agenda || [])
      .map(a => {
        const dt = new Date(`${a.TanggalMulai}T${a.Jam || '00:00'}:00`);
        return { ...a, dateObj: dt };
      })
      .filter(a => a.dateObj > now)
      .sort((a, b) => {
        const diff = a.dateObj - b.dateObj;
        if (Math.abs(diff) < 3600000) {
          return (prioWeight[a.Prioritas] || 9) - (prioWeight[b.Prioritas] || 9);
        }
        return diff;
      });

    // Cek Alarm 1 Jam (<= 3600 detik dan > 0 detik) untuk Agenda
    upcomingAgendas.forEach(a => {
      const diffMs = a.dateObj - now;
      if (diffMs <= 3600000 && diffMs > 0 && !APP_STATE.triggeredAlarms.has('AG-' + a.ID)) {
        APP_STATE.triggeredAlarms.add('AG-' + a.ID);
        triggerAlarmNotification(`PENGINGAT AGENDA (1 JAM LAGI)`, `${a.Judul} di ${a.Lokasi} pukul ${a.Jam}`);
      }
    });

    // Cek Alarm 1 Jam untuk Tugas
    (APP_STATE.data.tugas || []).forEach(t => {
      if (String(t.Selesai) === 'TRUE') return;
      const dt = new Date(`${t.DeadlineTanggal}T${t.DeadlineJam || '23:59'}:00`);
      const diffMs = dt - now;
      if (diffMs <= 3600000 && diffMs > 0 && !APP_STATE.triggeredAlarms.has('TG-' + t.ID)) {
        APP_STATE.triggeredAlarms.add('TG-' + t.ID);
        triggerAlarmNotification(`DEADLINE TUGAS (1 JAM LAGI)`, `Mapel ${t.MataPelajaran}: ${t.Detail}`);
      }
    });

    // Render Hitung Mundur Agenda Terdekat
    const infoEl = document.getElementById('countdown-info');
    const badgeEl = document.getElementById('cd-priority-badge');
    if (upcomingAgendas.length === 0) {
      infoEl.innerHTML = `<p style="color: var(--text-secondary);">Tidak ada agenda mendatang.</p>`;
      badgeEl.innerHTML = '';
      ['cd-days', 'cd-hours', 'cd-mins', 'cd-secs'].forEach(id => document.getElementById(id).textContent = '00');
      return;
    }

    const nearest = upcomingAgendas[0];
    const diff = nearest.dateObj - now;
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const mins = Math.floor((diff / 1000 / 60) % 60);
    const secs = Math.floor((diff / 1000) % 60);

    badgeEl.innerHTML = `<span class="badge badge-${nearest.Prioritas.toLowerCase()}">${nearest.Prioritas}</span>`;
    infoEl.innerHTML = `
      <strong style="font-size: 1.05rem;">${nearest.Judul}</strong>
      <p style="font-size: 0.85rem; color: var(--text-secondary); margin-top: 2px;">
        <i class="fa-solid fa-location-dot"></i> ${nearest.Lokasi} &bull; ${nearest.TanggalMulai} (${nearest.Jam} WIB)
      </p>
    `;

    document.getElementById('cd-days').textContent = String(days).padStart(2, '0');
    document.getElementById('cd-hours').textContent = String(hours).padStart(2, '0');
    document.getElementById('cd-mins').textContent = String(mins).padStart(2, '0');
    document.getElementById('cd-secs').textContent = String(secs).padStart(2, '0');
  }

  function triggerAlarmNotification(title, body) {
    // Bunyi beep alarm Web Audio API
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 1.2);
    } catch (e) {}

    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body: body });
    }
    Swal.fire({ icon: 'warning', title: title, text: body, timer: 10000 });
  }

  // --- RENDER DASHBOARD ---
  function renderDashboard() {
    renderCalendar();
    renderSelectedDateEvents(APP_STATE.selectedDate);
    renderDailySchedule();
    renderDashboardAgendaAndTugas();
  }

  function renderDailySchedule() {
    const now = new Date();
    const todayName = HARI_INDO[now.getDay()];
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    const tomorrowName = HARI_INDO[tomorrow.getDay()];

    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const activeExams = (APP_STATE.data.ujian || []).filter(u => String(u.Aktif).toUpperCase() === 'AKTIF');
    const activeTasks = (APP_STATE.data.tugas || []).filter(t => String(t.Selesai) !== 'TRUE');

    const hasTaskForSubject = (mapelName) => {
      return activeTasks.some(t => t.MataPelajaran.trim().toLowerCase() === mapelName.trim().toLowerCase());
    };

    // 1. JADWAL HARI INI
    const todayContainer = document.getElementById('schedule-today-list');
    const todayBadge = document.getElementById('today-mode-badge');
    const todayExams = activeExams.filter(u => u.Hari === todayName);

    let todayItems = [];
    if (todayExams.length > 0) {
      todayBadge.textContent = 'MODE UJIAN AKTIF';
      todayBadge.className = 'badge badge-dinas';
      todayItems = todayExams.filter(u => u.JamSelesai > currentHHMM).map(u => ({
        mapel: u.MataPelajaran, guru: 'Pengawas Ujian', mulai: u.JamMulai, selesai: u.JamSelesai, isExam: true
      }));
    } else {
      todayBadge.textContent = 'KBM NORMAL';
      todayBadge.className = 'badge badge-umum';
      todayItems = (APP_STATE.data.pelajaran || [])
        .filter(p => p.Hari === todayName && p.JamSelesai > currentHHMM)
        .map(p => ({
          mapel: p.MataPelajaran, guru: p.Guru, mulai: p.JamMulai, selesai: p.JamSelesai, isExam: false
        }));
    }

    todayItems.sort((a, b) => a.mulai.localeCompare(b.mulai));

    if (todayItems.length === 0) {
      todayContainer.innerHTML = `
        <div class="list-item" style="text-align: center; border-color: var(--success); background: rgba(16,185,129,0.1);">
          <strong style="color: var(--success); font-size: 0.95rem;">
            “TERIMAKASIH SUDAH BEKERJA DENGAN BAIK, SAATNYA ISTIRAHAT”
          </strong>
        </div>`;
    } else {
      todayContainer.innerHTML = todayItems.map(item => `
        <div class="list-item" style="display: flex; justify-content: space-between; align-items: center;">
          <div>
            <strong>${item.mapel}</strong> ${hasTaskForSubject(item.mapel) ? '<span class="badge badge-tugas">ADA TUGAS!</span>' : ''}
            <div style="font-size: 0.82rem; color: var(--text-secondary);">${item.guru}</div>
          </div>
          <span class="badge badge-umum">${item.mulai} - ${item.selesai}</span>
        </div>
      `).join('');
    }

    // 2. JADWAL BESOK
    const tomorrowContainer = document.getElementById('schedule-tomorrow-list');
    const tomorrowBadge = document.getElementById('tomorrow-mode-badge');
    const tomorrowExams = activeExams.filter(u => u.Hari === tomorrowName);
    const tomorrowDateStr = formatDateISO(tomorrow);
    const tomorrowAgendas = (APP_STATE.data.agenda || []).filter(a => a.TanggalMulai === tomorrowDateStr);

    let tomorrowItems = [];
    if (tomorrowExams.length > 0) {
      tomorrowBadge.textContent = 'UJIAN BESOK';
      tomorrowBadge.className = 'badge badge-dinas';
      tomorrowItems = tomorrowExams.map(u => ({
        mapel: u.MataPelajaran, guru: 'Jadwal Ujian', mulai: u.JamMulai, selesai: u.JamSelesai
      }));
    } else {
      tomorrowBadge.textContent = 'KBM BESOK';
      tomorrowBadge.className = 'badge badge-umum';
      tomorrowItems = (APP_STATE.data.pelajaran || [])
        .filter(p => p.Hari === tomorrowName)
        .map(p => ({
          mapel: p.MataPelajaran, guru: p.Guru, mulai: p.JamMulai, selesai: p.JamSelesai
        }));
    }

    tomorrowItems.sort((a, b) => a.mulai.localeCompare(b.mulai));

    if (tomorrowItems.length === 0 && tomorrowAgendas.length === 0) {
      tomorrowContainer.innerHTML = `
        <div class="list-item" style="text-align: center; border-color: var(--accent); background: rgba(37,99,235,0.1);">
          <strong style="color: var(--accent); font-size: 0.95rem;">
            “SAATNYA PULANG KE TEMPAT ASAL HATI HATI DIJALAN”
          </strong>
        </div>`;
    } else {
      tomorrowContainer.innerHTML = tomorrowItems.map(item => `
        <div class="list-item" style="display: flex; justify-content: space-between; align-items: center;">
          <div>
            <strong>${item.mapel}</strong> ${hasTaskForSubject(item.mapel) ? '<span class="badge badge-tugas">ADA TUGAS!</span>' : ''}
            <div style="font-size: 0.82rem; color: var(--text-secondary);">${item.guru}</div>
          </div>
          <span class="badge badge-umum">${item.mulai} - ${item.selesai}</span>
        </div>
      `).join('');
    }
  }

  function renderDashboardAgendaAndTugas() {
    const now = new Date();
    const prioWeight = { 'DINAS': 1, 'KHUSUS': 2, 'UMUM': 3 };

    // Agenda urut tanggal jatuh tempo terdekat & prioritas DINAS > KHUSUS > UMUM
    const sortedAgendas = [...(APP_STATE.data.agenda || [])].sort((a, b) => {
      const da = new Date(`${a.TanggalMulai}T${a.Jam || '00:00'}:00`);
      const db = new Date(`${b.TanggalMulai}T${b.Jam || '00:00'}:00`);
      if (a.TanggalMulai === b.TanggalMulai) {
        return (prioWeight[a.Prioritas] || 9) - (prioWeight[b.Prioritas] || 9);
      }
      return da - db;
    });

    const agList = document.getElementById('dashboard-agenda-list');
    agList.innerHTML = sortedAgendas.length ? sortedAgendas.map(a => {
      const endDt = new Date(`${a.TanggalMulai}T${a.Jam || '23:59'}:00`);
      const durasi = parseInt(a.DurasiHari || 0);
      if (durasi > 1) endDt.setDate(endDt.getDate() + durasi - 1);
      const isExpired = now > endDt;
      const statusDisplay = isExpired ? 'SELESAI (OTOMATIS)' : (a.Status === 'Disposisi' ? `Disposisi ke: ${a.DisposisiKepada}` : a.Status);

      return `
        <div class="list-item">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <span class="badge badge-${a.Prioritas.toLowerCase()}">${a.Prioritas}</span>
            <span class="badge ${isExpired ? 'badge-selesai' : 'badge-umum'}">${statusDisplay}</span>
          </div>
          <strong>${a.Judul}</strong>
          <div style="font-size:0.83rem; color:var(--text-secondary); margin-top:4px;">
            <i class="fa-regular fa-clock"></i> ${a.TanggalMulai} (${a.Jam}) ${durasi > 0 ? `[Full Day ${durasi} Hari]` : ''}<br>
            <i class="fa-solid fa-location-dot"></i> ${a.Lokasi} ${a.TamuKhusus ? `| Tamu: ${a.TamuKhusus}` : ''}
          </div>
        </div>
      `;
    }).join('') : '<p style="color:var(--text-secondary);">Belum ada agenda terdaftar.</p>';

    // Tugas & Progres
    const tugasArr = APP_STATE.data.tugas || [];
    const doneCount = tugasArr.filter(t => String(t.Selesai) === 'TRUE').length;
    const totalCount = tugasArr.length;
    const pct = totalCount === 0 ? 0 : Math.round((doneCount / totalCount) * 100);

    document.getElementById('progress-percent').textContent = `${pct}%`;
    document.getElementById('progress-bar-fill').style.width = `${pct}%`;
    document.getElementById('progress-detail').textContent = `${doneCount} dari ${totalCount} tugas sekolah selesai.`;

    const tgList = document.getElementById('dashboard-tugas-list');
    tgList.innerHTML = tugasArr.length ? tugasArr.map(t => {
      const isDone = String(t.Selesai) === 'TRUE';
      return `
        <div class="list-item" style="opacity: ${isDone ? '0.65' : '1'};">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>${t.MataPelajaran} (${t.Guru})</strong>
            <label style="font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:5px;">
              <input type="checkbox" ${isDone ? 'checked' : ''} onchange="markTaskDone('${t.ID}', this.checked)"> Selesai
            </label>
          </div>
          <p style="font-size:0.88rem; margin:6px 0; text-decoration: ${isDone ? 'line-through' : 'none'};">${t.Detail}</p>
          <small style="color:var(--danger); font-weight:600;">Deadline: ${t.DeadlineTanggal} pukul ${t.DeadlineJam}</small>
        </div>
      `;
    }).join('') : '<p style="color:var(--text-secondary);">Tidak ada tugas sekolah.</p>';
  }

  // --- KALENDER & PEMBLOKIRAN FULL DAY MULTI-HARI ---
  function renderCalendar() {
    const grid = document.getElementById('calendar-grid');
    const label = document.getElementById('cal-month-label');
    label.textContent = `${BULAN_INDO[APP_STATE.currentMonth]} ${APP_STATE.currentYear}`;

    const firstDay = new Date(APP_STATE.currentYear, APP_STATE.currentMonth, 1).getDay();
    const daysInMonth = new Date(APP_STATE.currentYear, APP_STATE.currentMonth + 1, 0).getDate();
    const todayStr = formatDateISO(new Date());

    // Hitung semua tanggal yang terblokir oleh Agenda Full Day (1, 2, 3, atau 7 hari)
    const blockedDates = new Set();
    const eventDates = new Set();

    (APP_STATE.data.agenda || []).forEach(a => {
      eventDates.add(a.TanggalMulai);
      const dur = parseInt(a.DurasiHari || 0);
      if (dur >= 1) {
        const start = new Date(a.TanggalMulai + 'T00:00:00');
        for (let d = 0; d < dur; d++) {
          const temp = new Date(start);
          temp.setDate(start.getDate() + d);
          blockedDates.add(formatDateISO(temp));
          eventDates.add(formatDateISO(temp));
        }
      }
    });

    (APP_STATE.data.tugas || []).forEach(t => eventDates.add(t.DeadlineTanggal));

    let html = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map(d => `<div class="cal-day-name">${d}</div>`).join('');
    for (let i = 0; i < firstDay; i++) html += `<div></div>`;

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${APP_STATE.currentYear}-${String(APP_STATE.currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isToday = dateStr === todayStr ? 'today' : '';
      const isSelected = dateStr === APP_STATE.selectedDate ? 'selected' : '';
      const isBlocked = blockedDates.has(dateStr) ? 'blocked-fullday' : '';
      const hasDot = eventDates.has(dateStr) ? '<div class="cal-dot"></div>' : '';

      html += `
        <div class="cal-cell ${isToday} ${isSelected} ${isBlocked}" onclick="selectCalDate('${dateStr}')">
          ${day}
          ${hasDot}
        </div>
      `;
    }
    grid.innerHTML = html;
  }

  function changeMonth(delta) {
    APP_STATE.currentMonth += delta;
    if (APP_STATE.currentMonth < 0) { APP_STATE.currentMonth = 11; APP_STATE.currentYear--; }
    if (APP_STATE.currentMonth > 11) { APP_STATE.currentMonth = 0; APP_STATE.currentYear++; }
    renderCalendar();
  }

  function selectCalDate(dateStr) {
    APP_STATE.selectedDate = dateStr;
    renderCalendar();
    renderSelectedDateEvents(dateStr);
  }

  function renderSelectedDateEvents(dateStr) {
    document.getElementById('selected-date-label').textContent = dateStr;
    const container = document.getElementById('selected-date-events');
    const targetDt = new Date(dateStr + 'T00:00:00');

    const matchingAgendas = (APP_STATE.data.agenda || []).filter(a => {
      if (a.TanggalMulai === dateStr) return true;
      const dur = parseInt(a.DurasiHari || 0);
      if (dur > 1) {
        const start = new Date(a.TanggalMulai + 'T00:00:00');
        const end = new Date(start);
        end.setDate(start.getDate() + dur - 1);
        return targetDt >= start && targetDt <= end;
      }
      return false;
    });

    const matchingTugas = (APP_STATE.data.tugas || []).filter(t => t.DeadlineTanggal === dateStr);

    let html = '';
    matchingAgendas.forEach(a => {
      html += `<div class="list-item"><strong>[Agenda - ${a.Prioritas}] ${a.Judul}</strong><br><small>${a.Lokasi} | Pukul ${a.Jam}</small></div>`;
    });
    matchingTugas.forEach(t => {
      html += `<div class="list-item" style="border-left: 4px solid var(--warning);"><strong>[Tugas] ${t.MataPelajaran}</strong><br><small>${t.Detail} (Deadline ${t.DeadlineJam})</small></div>`;
    });

    container.innerHTML = html || '<p style="color:var(--text-secondary);">Tidak ada agenda maupun tugas pada tanggal ini.</p>';
  }

  // --- CRUD DENGAN VERIFIKASI PIN ---
  async function askPinAndSave(sheetName, payload, formId, hiddenId) {
    const { value: pin } = await Swal.fire({
      title: 'Otorisasi Keamanan',
      input: 'password',
      inputLabel: 'Masukkan PIN Akses untuk menyimpan data:',
      inputPlaceholder: 'Masukkan PIN...',
      showCancelButton: true
    });
    if (!pin) return;

    Swal.showLoading();
    google.script.run.withSuccessHandler(res => {
      Swal.close();
      if (res.success) {
        Swal.fire('Berhasil', res.message, 'success');
        if (formId) resetForm(formId, hiddenId);
        refreshAllData();
      } else {
        Swal.fire('Gagal', res.message, 'error');
      }
    }).saveRecord(sheetName, payload, pin);
  }

  async function askPinAndDelete(sheetName, id) {
    const { value: pin } = await Swal.fire({
      title: 'Konfirmasi Hapus',
      input: 'password',
      inputLabel: 'Masukkan PIN Akses untuk menghapus data:',
      showCancelButton: true
    });
    if (!pin) return;

    Swal.showLoading();
    google.script.run.withSuccessHandler(res => {
      Swal.close();
      if (res.success) {
        Swal.fire('Terhapus', res.message, 'success');
        refreshAllData();
      } else {
        Swal.fire('Gagal', res.message, 'error');
      }
    }).deleteRecord(sheetName, id, pin);
  }

  function toggleDisposisiField() {
    const st = document.getElementById('agenda-status').value;
    document.getElementById('disposisi-wrapper').style.display = st === 'Disposisi' ? 'block' : 'none';
  }

  function submitAgenda(e) {
    e.preventDefault();
    const payload = {
      ID: document.getElementById('agenda-id').value,
      Judul: document.getElementById('agenda-judul').value,
      Lokasi: document.getElementById('agenda-lokasi').value,
      TanggalMulai: document.getElementById('agenda-tanggal').value,
      Jam: document.getElementById('agenda-jam').value,
      DurasiHari: document.getElementById('agenda-durasi').value,
      Prioritas: document.getElementById('agenda-prioritas').value,
      Status: document.getElementById('agenda-status').value,
      DisposisiKepada: document.getElementById('agenda-disposisi').value,
      TamuKhusus: document.getElementById('agenda-tamu').value
    };
    askPinAndSave('Agenda', payload, 'form-agenda', 'agenda-id');
  }

  function submitPelajaran(e) {
    e.preventDefault();
    const payload = {
      ID: document.getElementById('pelajaran-id').value,
      MataPelajaran: document.getElementById('pelajaran-nama').value,
      Guru: document.getElementById('pelajaran-guru').value,
      Hari: document.getElementById('pelajaran-hari').value,
      JamMulai: document.getElementById('pelajaran-mulai').value,
      JamSelesai: document.getElementById('pelajaran-selesai').value
    };
    askPinAndSave('Pelajaran', payload, 'form-pelajaran', 'pelajaran-id');
  }

  function submitUjian(e) {
    e.preventDefault();
    const payload = {
      ID: document.getElementById('ujian-id').value,
      Hari: document.getElementById('ujian-hari').value,
      JamMulai: document.getElementById('ujian-mulai').value,
      JamSelesai: document.getElementById('ujian-selesai').value,
      MataPelajaran: document.getElementById('ujian-mapel').value,
      Aktif: document.getElementById('ujian-aktif').value
    };
    askPinAndSave('Ujian', payload, 'form-ujian', 'ujian-id');
  }

  function submitTugas(e) {
    e.preventDefault();
    const payload = {
      ID: document.getElementById('tugas-id').value,
      DeadlineTanggal: document.getElementById('tugas-tanggal').value,
      DeadlineJam: document.getElementById('tugas-jam').value,
      MataPelajaran: document.getElementById('tugas-mapel').value,
      Guru: document.getElementById('tugas-guru').value,
      Detail: document.getElementById('tugas-detail').value,
      Selesai: 'FALSE'
    };
    askPinAndSave('Tugas', payload, 'form-tugas', 'tugas-id');
  }

  function markTaskDone(id, checked) {
    google.script.run.withSuccessHandler(() => refreshAllData()).toggleTaskStatus(id, checked);
  }

  // --- RENDER LIST KELOLA (EDIT & HAPUS) ---
  function renderManageLists() {
    // 1. Agenda
    document.getElementById('manage-agenda-list').innerHTML = (APP_STATE.data.agenda || []).map(a => `
      <div class="list-item">
        <strong>${a.Judul}</strong> <span class="badge badge-${a.Prioritas.toLowerCase()}">${a.Prioritas}</span>
        <div style="font-size:0.82rem; color:var(--text-secondary); margin:4px 0;">${a.TanggalMulai} ${a.Jam} | ${a.Lokasi}</div>
        <div style="display:flex; gap:6px; margin-top:8px;">
          <button class="btn btn-sm btn-warning" onclick='editAgenda(${JSON.stringify(a)})'><i class="fa-solid fa-pen"></i> Edit</button>
          <button class="btn btn-sm btn-danger" onclick="askPinAndDelete('Agenda', '${a.ID}')"><i class="fa-solid fa-trash"></i> Hapus</button>
        </div>
      </div>
    `).join('');

    // 2. Pelajaran
    document.getElementById('manage-pelajaran-list').innerHTML = (APP_STATE.data.pelajaran || []).map(p => `
      <div class="list-item">
        <strong>${p.MataPelajaran}</strong> (${p.Hari}, ${p.JamMulai}-${p.JamSelesai})
        <div style="font-size:0.82rem; color:var(--text-secondary);">Guru: ${p.Guru}</div>
        <div style="display:flex; gap:6px; margin-top:8px;">
          <button class="btn btn-sm btn-warning" onclick='editPelajaran(${JSON.stringify(p)})'>Edit</button>
          <button class="btn btn-sm btn-danger" onclick="askPinAndDelete('Pelajaran', '${p.ID}')">Hapus</button>
        </div>
      </div>
    `).join('');

    // 3. Ujian
    document.getElementById('manage-ujian-list').innerHTML = (APP_STATE.data.ujian || []).map(u => `
      <div class="list-item">
        <strong>${u.MataPelajaran}</strong> <span class="badge ${u.Aktif === 'AKTIF' ? 'badge-selesai' : 'badge-dinas'}">${u.Aktif}</span>
        <div style="font-size:0.82rem; color:var(--text-secondary);">${u.Hari}, ${u.JamMulai}-${u.JamSelesai}</div>
        <div style="display:flex; gap:6px; margin-top:8px;">
          <button class="btn btn-sm btn-warning" onclick='editUjian(${JSON.stringify(u)})'>Edit</button>
          <button class="btn btn-sm btn-danger" onclick="askPinAndDelete('Ujian', '${u.ID}')">Hapus</button>
        </div>
      </div>
    `).join('');

    // 4. Tugas
    document.getElementById('manage-tugas-list').innerHTML = (APP_STATE.data.tugas || []).map(t => `
      <div class="list-item">
        <strong>${t.MataPelajaran}</strong> - ${t.Guru}
        <div style="font-size:0.82rem;">${t.Detail} (DL: ${t.DeadlineTanggal} ${t.DeadlineJam})</div>
        <div style="display:flex; gap:6px; margin-top:8px;">
          <button class="btn btn-sm btn-warning" onclick='editTugas(${JSON.stringify(t)})'>Edit</button>
          <button class="btn btn-sm btn-danger" onclick="askPinAndDelete('Tugas', '${t.ID}')">Hapus</button>
        </div>
      </div>
    `).join('');

    // 5. Notulensi
    document.getElementById('manage-notulensi-list').innerHTML = (APP_STATE.data.notulensi || []).map(n => `
      <div class="list-item">
        <strong>${n.Judul}</strong>
        <div style="font-size:0.8rem; color:var(--text-secondary);">No: ${n.NomorSurat} | Tgl: ${n.Tanggal}</div>
        <div style="font-size:0.78rem; color:var(--accent); font-weight:700;">Token TTE: ${n.TokenTTE}</div>
      </div>
    `).join('');
  }

  function editAgenda(a) {
    document.getElementById('agenda-id').value = a.ID;
    document.getElementById('agenda-judul').value = a.Judul;
    document.getElementById('agenda-lokasi').value = a.Lokasi;
    document.getElementById('agenda-tanggal').value = a.TanggalMulai;
    document.getElementById('agenda-jam').value = a.Jam;
    document.getElementById('agenda-durasi').value = a.DurasiHari;
    document.getElementById('agenda-prioritas').value = a.Prioritas;
    document.getElementById('agenda-status').value = a.Status;
    document.getElementById('agenda-disposisi').value = a.DisposisiKepada;
    document.getElementById('agenda-tamu').value = a.TamuKhusus;
    toggleDisposisiField();
  }

  function editPelajaran(p) {
    document.getElementById('pelajaran-id').value = p.ID;
    document.getElementById('pelajaran-nama').value = p.MataPelajaran;
    document.getElementById('pelajaran-guru').value = p.Guru;
    document.getElementById('pelajaran-hari').value = p.Hari;
    document.getElementById('pelajaran-mulai').value = p.JamMulai;
    document.getElementById('pelajaran-selesai').value = p.JamSelesai;
  }

  function editUjian(u) {
    document.getElementById('ujian-id').value = u.ID;
    document.getElementById('ujian-hari').value = u.Hari;
    document.getElementById('ujian-mulai').value = u.JamMulai;
    document.getElementById('ujian-selesai').value = u.JamSelesai;
    document.getElementById('ujian-mapel').value = u.MataPelajaran;
    document.getElementById('ujian-aktif').value = u.Aktif;
  }

  function editTugas(t) {
    document.getElementById('tugas-id').value = t.ID;
    document.getElementById('tugas-tanggal').value = t.DeadlineTanggal;
    document.getElementById('tugas-jam').value = t.DeadlineJam;
    document.getElementById('tugas-mapel').value = t.MataPelajaran;
    document.getElementById('tugas-guru').value = t.Guru;
    document.getElementById('tugas-detail').value = t.Detail;
  }

  function resetForm(formId, hiddenId) {
    document.getElementById(formId).reset();
    document.getElementById(hiddenId).value = '';
  }

  // --- FITUR TTE (QR CODE DINAMIS & VERIFIKASI) ---
  function updateAdminTTE() {
    google.script.run.withSuccessHandler(info => {
      renderAdminQR(info);
    }).getCurrentTTEToken();
  }

  function renderAdminQR(info) {
    document.getElementById('admin-token-text').textContent = info.token;
    const qrBox = document.getElementById('tte-qrcode');
    qrBox.innerHTML = '';
    new QRCode(qrBox, {
      text: info.token,
      width: 150,
      height: 150
    });
  }

  function verifyTTEAction() {
    const tokenVal = document.getElementById('input-verify-token').value;
    if (!tokenVal) return Swal.fire('Info', 'Masukkan Token TTE terlebih dahulu.', 'info');

    Swal.showLoading();
    google.script.run.withSuccessHandler(res => {
      Swal.close();
      if (res.valid) {
        document.getElementById('tte-result-box').style.display = 'block';
        document.getElementById('tte-signature-img').src = res.tteUrl;
        document.getElementById('tte-signer-name').textContent = res.signer;
        document.getElementById('tte-signer-role').textContent = res.role;
        document.getElementById('tte-timestamp').textContent = 'Disahkan pada: ' + res.timestamp;
      } else {
        document.getElementById('tte-result-box').style.display = 'none';
        Swal.fire('Token Tidak Valid', res.message, 'error');
      }
    }).validateTTEToken(tokenVal);
  }

  // --- FITUR NOTULENSI & DOWNLOAD PDF DENGAN TANDA TANGAN OTOMATIS ---
  async function initiateNotulensiPDF() {
    const judul = document.getElementById('notulensi-judul').value;
    const tanggal = document.getElementById('notulensi-tanggal').value;
    const isi = document.getElementById('notulensi-isi').value;

    if (!judul || !tanggal || !isi) {
      return Swal.fire('Data Belum Lengkap', 'Harap isi Judul, Tanggal, dan Isi Notulensi terlebih dahulu.', 'warning');
    }

    // Setelah klik Download PDF, muncul dialog persetujuan & input PIN/Token untuk membubuhkan TTE otomatis
    const { value: pin } = await Swal.fire({
      title: 'Pengesahan Notulensi (TTE)',
      text: 'Klik Setujui & masukkan PIN Admin untuk membubuhkan Tanda Tangan Elektronik dan mengunduh PDF otomatis.',
      input: 'password',
      inputPlaceholder: 'Masukkan PIN Otorisasi...',
      confirmButtonText: 'Setujui & Tanda Tangani',
      showCancelButton: true
    });

    if (!pin) return;

    Swal.showLoading();
    // Ambil token TTE aktif saat ini
    google.script.run.withSuccessHandler(tteInfo => {
      google.script.run.withSuccessHandler(tteData => {
        if (!tteData.valid) {
          Swal.close();
          return Swal.fire('Error', 'Gagal memuat TTE', 'error');
        }

        const payload = {
          Judul: judul,
          Tanggal: tanggal,
          Isi: isi,
          TokenTTE: tteInfo.token
        };

        google.script.run.withSuccessHandler(saveRes => {
          Swal.close();
          if (!saveRes.success) {
            return Swal.fire('Ditolak', saveRes.message, 'error');
          }

          // Isi template PDF sesuai format
          document.getElementById('pdf-nomor').textContent = saveRes.record.NomorSurat;
          document.getElementById('pdf-judul').textContent = judul;
          document.getElementById('pdf-tanggal').textContent = tanggal;
          document.getElementById('pdf-isi').textContent = isi;
          document.getElementById('pdf-tte-img').src = tteData.tteUrl;
          document.getElementById('pdf-token').textContent = tteInfo.token;

          const element = document.getElementById('pdf-render-area');
          const opt = {
            margin: 10,
            filename: `Notulensi_${judul.replace(/\s+/g, '_')}.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
          };

          html2pdf().set(opt).from(element).save().then(() => {
            Swal.fire('Selesai!', 'Notulensi telah disahkan dengan TTE dan terunduh otomatis dalam format PDF.', 'success');
            refreshAllData();
          });
        }).saveRecord('Notulensi', payload, pin);
      }).validateTTEToken(tteInfo.token);
    }).getCurrentTTEToken();
  }

  function formatDateISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
</script>