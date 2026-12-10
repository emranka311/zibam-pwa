/**
 * ZIBAM PWA — Ana Uygulama Mantığı
 * Tamamen çevrimdışı, sıfır harici bağımlılık, IndexedDB + Web Audio API
 */

(() => {
  'use strict';

  const MONTHS_TR = [
    'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
  ];
  const MONTHS_SHORT_TR = [
    'Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz',
    'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'
  ];
  const WEEKDAYS_SHORT_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  const WEEKDAYS_FULL_TR = [
    'Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'
  ];

  const CARDIO_TYPES = ['Koşu Bandı', 'Yürüyüş', 'Bisiklet', 'Eliptik', 'Özel'];

  // Uygulama durumu
  const state = {
    tab: 'antrenman', // 'antrenman' | 'gecmis' | 'takvim' | 'ayarlar'
    workoutSubTab: 'agirlik', // 'agirlik' | 'kardiyo' | 'supplement'
    days: [],
    exercises: [],
    sets: [],
    cardio: [],
    supplements: [],
    supplementLogs: [],
    settings: {
      restDuration: 90,
      soundEnabled: true,
      vibrateEnabled: true,
      weightStep: 2.5,
      selectedDayId: null,
      selectedExerciseId: null
    },
    // Set giriş alanları
    inputWeight: 20,
    inputReps: 10,
    // Kardiyo form alanları
    cardioForm: {
      type: 'Koşu Bandı',
      customType: '',
      durationMin: '20',
      distanceKm: '',
      speedKmh: '',
      incline: '',
      calories: ''
    },
    // Geçmiş görünümü seçili hareketi ve kardiyo dönemi
    historyExerciseId: null,
    historyCardioPeriod: 'month', // 'week' | 'month' | '30d' | 'all'
    // Takvim durumu
    calendarMode: 'month', // 'month' | 'week'
    calendarCursor: new Date(),
    selectedCalendarDate: '',
    // Tarih değişimi kontrolü
    activeDateKey: '',
    // Dinlenme sayacı durumu
    timer: {
      durationSec: 90,
      remainingMs: 90 * 1000,
      running: false,
      finished: false,
      endTime: null,
      intervalId: null
    },
    // SW / Offline durumu
    swReady: false,
    pendingImportPayload: null
  };

  let audioCtx = null;
  let toastTimeout = null;

  // --- Tarih & Format Yardımcıları (Her zaman yerel saat) ---
  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatDateKey(dateObj) {
    return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
  }

  function getTodayKey() {
    return formatDateKey(new Date());
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function formatShortDateTR(dateKey) {
    const todayKey = getTodayKey();
    if (dateKey === todayKey) return 'Bugün';
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (dateKey === formatDateKey(yesterday)) return 'Dün';

    const dt = parseDateKey(dateKey);
    const now = new Date();
    const sameYear = dt.getFullYear() === now.getFullYear();
    return sameYear
      ? `${dt.getDate()} ${MONTHS_SHORT_TR[dt.getMonth()]}`
      : `${dt.getDate()} ${MONTHS_SHORT_TR[dt.getMonth()]} ${dt.getFullYear()}`;
  }

  function formatFullDateTR(dateKey) {
    const dt = parseDateKey(dateKey);
    const weekday = WEEKDAYS_FULL_TR[dt.getDay()];
    return `${dt.getDate()} ${MONTHS_TR[dt.getMonth()]} ${dt.getFullYear()}, ${weekday}`;
  }

  function formatTime(ts) {
    const d = new Date(ts);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatWeight(w) {
    const num = Math.round(Number(w || 0) * 100) / 100;
    return Number.isInteger(num) ? String(num) : String(num);
  }

  function formatVolume(vol) {
    return Math.round(vol).toLocaleString('tr-TR');
  }

  function formatTimer(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${pad2(mins)}:${pad2(secs)}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // --- Ses & Titreşim (Web Audio API — sıfır harici dosya) ---
  function ensureAudioContext() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      if (!audioCtx) {
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function unlockAudio() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch (_) {
      // Yoksay
    }
  }

  function playBeepPattern() {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const beeps = [
      { start: 0, freq: 880, dur: 0.14 },
      { start: 0.2, freq: 880, dur: 0.14 },
      { start: 0.42, freq: 1175, dur: 0.28 }
    ];

    beeps.forEach(({ start, freq, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.32, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });
  }

  function triggerVibrate(pattern) {
    if (navigator.vibrate && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch (_) {
        // iOS Safari desteklemezse sessizce geç
      }
    }
  }

  function notifyTimerFinished() {
    if (state.settings.soundEnabled) {
      playBeepPattern();
    }
    if (state.settings.vibrateEnabled) {
      triggerVibrate([200, 100, 200, 100, 320]);
    }
    showToast('Dinlenme bitti! Yeni sete hazırsın.', 'volt', 3800);
  }

  // --- Toast Bildirimi ---
  function showToast(message, variant = 'default', duration = 2400) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = `toast show toast-${variant}`;
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      el.classList.remove('show');
    }, duration);
  }

  // --- Dinlenme Sayacı Motoru (Arka plan / kilit ekranına dayanıklı) ---
  function setTimerDuration(seconds, autoStart = false) {
    state.timer.durationSec = seconds;
    state.timer.remainingMs = seconds * 1000;
    state.timer.finished = false;
    state.settings.restDuration = seconds;
    ZibamDB.saveSetting('restDuration', seconds).catch(() => {});

    if (autoStart) {
      startTimer();
    } else {
      stopTimerInterval();
      state.timer.running = false;
      state.timer.endTime = null;
      updateTimerUI();
    }
  }

  function startTimer() {
    unlockAudio();
    if (state.timer.remainingMs <= 0 || state.timer.finished) {
      state.timer.remainingMs = state.timer.durationSec * 1000;
      state.timer.finished = false;
    }
    state.timer.running = true;
    state.timer.endTime = Date.now() + state.timer.remainingMs;
    stopTimerInterval();
    state.timer.intervalId = setInterval(tickTimer, 200);
    updateTimerUI();
  }

  function pauseTimer() {
    if (!state.timer.running) return;
    if (state.timer.endTime) {
      state.timer.remainingMs = Math.max(0, state.timer.endTime - Date.now());
    }
    state.timer.running = false;
    state.timer.endTime = null;
    stopTimerInterval();
    updateTimerUI();
  }

  function resetTimer() {
    stopTimerInterval();
    state.timer.running = false;
    state.timer.finished = false;
    state.timer.endTime = null;
    state.timer.remainingMs = state.timer.durationSec * 1000;
    updateTimerUI();
  }

  function addTimerSeconds(deltaSec) {
    unlockAudio();
    state.timer.finished = false;
    if (state.timer.running && state.timer.endTime) {
      state.timer.endTime += deltaSec * 1000;
      state.timer.remainingMs = Math.max(0, state.timer.endTime - Date.now());
    } else {
      state.timer.remainingMs = Math.max(0, state.timer.remainingMs + deltaSec * 1000);
    }
    if (state.timer.remainingMs > state.timer.durationSec * 1000) {
      state.timer.durationSec = Math.ceil(state.timer.remainingMs / 1000);
    }
    updateTimerUI();
  }

  function stopTimerInterval() {
    if (state.timer.intervalId) {
      clearInterval(state.timer.intervalId);
      state.timer.intervalId = null;
    }
  }

  function tickTimer() {
    if (!state.timer.running || !state.timer.endTime) return;
    const left = state.timer.endTime - Date.now();
    if (left <= 0) {
      state.timer.remainingMs = 0;
      state.timer.running = false;
      state.timer.finished = true;
      state.timer.endTime = null;
      stopTimerInterval();
      updateTimerUI();
      notifyTimerFinished();
    } else {
      state.timer.remainingMs = left;
      updateTimerUI();
    }
  }

  function updateTimerUI() {
    const timeText = formatTimer(state.timer.remainingMs);
    const totalMs = Math.max(1000, state.timer.durationSec * 1000);
    const pct = Math.max(0, Math.min(100, (state.timer.remainingMs / totalMs) * 100));

    // Header mini canlı sayaç hapı
    const headerPill = document.getElementById('header-timer-pill');
    if (headerPill) {
      if (state.timer.running) {
        headerPill.hidden = false;
        headerPill.textContent = `⏱ ${timeText}`;
        headerPill.classList.remove('finished');
      } else if (state.timer.finished) {
        headerPill.hidden = false;
        headerPill.textContent = '✓ SÜRE BİTTİ';
        headerPill.classList.add('finished');
      } else {
        headerPill.hidden = true;
      }
    }

    // Antrenman sekmesindeki ana sayaç kartı (DOM yeniden çizmeden akıcı güncelleme)
    const display = document.getElementById('timer-display');
    const bar = document.getElementById('timer-progress-bar');
    const card = document.getElementById('rest-timer-card');
    const toggleBtn = document.getElementById('timer-toggle-btn');
    const statusLabel = document.getElementById('timer-status-label');

    if (display) display.textContent = timeText;
    if (bar) bar.style.width = `${pct}%`;
    if (card) {
      card.classList.toggle('is-running', state.timer.running);
      card.classList.toggle('is-finished', state.timer.finished);
    }
    if (toggleBtn) {
      toggleBtn.textContent = state.timer.running ? 'Duraklat' : 'Başlat';
      toggleBtn.classList.toggle('btn-active', state.timer.running);
    }
    if (statusLabel) {
      if (state.timer.finished) {
        statusLabel.textContent = 'SÜRE BİTTİ — YENİ SETE HAZIR';
      } else if (state.timer.running) {
        statusLabel.textContent = 'DİNLENME DEVAM EDİYOR';
      } else {
        statusLabel.textContent = 'DİNLENME SAYACI';
      }
    }

    document.querySelectorAll('.timer-preset-btn').forEach((btn) => {
      const sec = Number(btn.dataset.sec);
      btn.classList.toggle('active', sec === state.settings.restDuration);
    });
  }

  // --- Veri Yardımcıları ---
  function getExercisesForDay(dayId) {
    return state.exercises.filter((e) => e.dayId === dayId);
  }

  function getSelectedDay() {
    return state.days.find((d) => d.id === state.settings.selectedDayId) || state.days[0] || null;
  }

  function getSelectedExercise() {
    const day = getSelectedDay();
    if (!day) return null;
    const list = getExercisesForDay(day.id);
    return list.find((e) => e.id === state.settings.selectedExerciseId) || list[0] || null;
  }

  function getSetsForExercise(exerciseId) {
    return state.sets
      .filter((s) => s.exerciseId === exerciseId)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  function getTodaySetsForExercise(exerciseId) {
    const today = getTodayKey();
    return state.sets
      .filter((s) => s.exerciseId === exerciseId && s.date === today)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  function getLastSessionSets(exerciseId) {
    const today = getTodayKey();
    const prevSets = state.sets
      .filter((s) => s.exerciseId === exerciseId && s.date < today)
      .sort((a, b) => b.date.localeCompare(a.date) || a.timestamp - b.timestamp);

    if (prevSets.length === 0) return { date: null, sets: [] };
    const lastDate = prevSets[0].date;
    const setsOnLastDate = prevSets
      .filter((s) => s.date === lastDate)
      .sort((a, b) => a.timestamp - b.timestamp);

    return { date: lastDate, sets: setsOnLastDate };
  }

  function getExercisePR(exerciseId) {
    const list = getSetsForExercise(exerciseId);
    if (list.length === 0) return null;

    let bestWeightSet = list[0];
    let best1RM = 0;
    let bestVolume = 0;

    for (const s of list) {
      if (
        s.weight > bestWeightSet.weight ||
        (s.weight === bestWeightSet.weight && s.reps > bestWeightSet.reps)
      ) {
        bestWeightSet = s;
      }
      const est1RM = s.reps <= 1 ? s.weight : s.weight * (1 + s.reps / 30);
      if (est1RM > best1RM) best1RM = est1RM;

      const vol = s.weight * s.reps;
      if (vol > bestVolume) bestVolume = vol;
    }

    return {
      maxWeight: bestWeightSet.weight,
      maxWeightReps: bestWeightSet.reps,
      maxWeightDate: bestWeightSet.date,
      est1RM: Math.round(best1RM * 10) / 10,
      bestVolume: Math.round(bestVolume),
      totalSets: list.length
    };
  }

  function getAllKnownExercisesForHistory() {
    // Mevcut şablon hareketleri (gün sırasına göre) + geçmişte kaydedilip silinmiş hareketler
    const map = new Map();
    for (const day of state.days) {
      for (const ex of getExercisesForDay(day.id)) {
        map.set(ex.id, {
          id: ex.id,
          name: ex.name,
          dayName: day.name
        });
      }
    }
    for (const ex of state.exercises) {
      if (!map.has(ex.id)) {
        map.set(ex.id, { id: ex.id, name: ex.name, dayName: '' });
      }
    }
    for (const s of state.sets) {
      if (s.exerciseId && !map.has(s.exerciseId)) {
        map.set(s.exerciseId, {
          id: s.exerciseId,
          name: s.exerciseName || 'Silinmiş Hareket',
          dayName: s.dayName || 'Arşiv'
        });
      }
    }
    return Array.from(map.values());
  }

  function prefillInputsForExercise(exerciseId) {
    const sets = getSetsForExercise(exerciseId);
    if (sets.length > 0) {
      const last = sets[sets.length - 1];
      state.inputWeight = last.weight;
      state.inputReps = last.reps;
    } else {
      state.inputWeight = 20;
      state.inputReps = 10;
    }
  }

  function ensureValidSelections() {
    if (state.days.length > 0) {
      const dayExists = state.days.some((d) => d.id === state.settings.selectedDayId);
      if (!dayExists) {
        state.settings.selectedDayId = state.days[0].id;
      }
      const dayExercises = getExercisesForDay(state.settings.selectedDayId);
      const exExists = dayExercises.some((e) => e.id === state.settings.selectedExerciseId);
      if (!exExists) {
        state.settings.selectedExerciseId = dayExercises[0] ? dayExercises[0].id : null;
      }
    } else {
      state.settings.selectedDayId = null;
      state.settings.selectedExerciseId = null;
    }

    const allHistEx = getAllKnownExercisesForHistory();
    if (!state.historyExerciseId || !allHistEx.some((e) => e.id === state.historyExerciseId)) {
      state.historyExerciseId = state.settings.selectedExerciseId || (allHistEx[0] ? allHistEx[0].id : null);
    }

    if (!state.selectedCalendarDate) {
      state.selectedCalendarDate = getTodayKey();
    }
  }

  // --- Eylemler ---
  async function selectDay(dayId) {
    state.settings.selectedDayId = dayId;
    const dayExercises = getExercisesForDay(dayId);
    state.settings.selectedExerciseId = dayExercises[0] ? dayExercises[0].id : null;
    if (state.settings.selectedExerciseId) {
      prefillInputsForExercise(state.settings.selectedExerciseId);
    }
    await ZibamDB.saveSetting('selectedDayId', dayId);
    await ZibamDB.saveSetting('selectedExerciseId', state.settings.selectedExerciseId);
    render();
  }

  async function selectExercise(exerciseId) {
    state.settings.selectedExerciseId = exerciseId;
    prefillInputsForExercise(exerciseId);
    await ZibamDB.saveSetting('selectedExerciseId', exerciseId);
    render();
  }

  function adjustWeight(delta) {
    const next = Math.max(0, Math.round((Number(state.inputWeight || 0) + delta) * 100) / 100);
    state.inputWeight = next;
    const inp = document.getElementById('weight-input');
    if (inp) inp.value = formatWeight(next);
  }

  function adjustReps(delta) {
    const next = Math.max(1, Math.round(Number(state.inputReps || 1) + delta));
    state.inputReps = next;
    const inp = document.getElementById('reps-input');
    if (inp) inp.value = String(next);
  }

  function applyQuickSet(weight, reps) {
    state.inputWeight = Number(weight);
    state.inputReps = Number(reps);
    const wInp = document.getElementById('weight-input');
    const rInp = document.getElementById('reps-input');
    if (wInp) wInp.value = formatWeight(state.inputWeight);
    if (rInp) rInp.value = String(state.inputReps);

    const entryCard = document.getElementById('set-entry-card');
    if (entryCard) {
      entryCard.classList.remove('flash-copy');
      void entryCard.offsetWidth;
      entryCard.classList.add('flash-copy');
    }
    showToast(`${formatWeight(weight)} kg × ${reps} aktarıldı`, 'volt', 1700);
  }

  async function handleSaveSet() {
    unlockAudio();
    const day = getSelectedDay();
    const exercise = getSelectedExercise();
    if (!day || !exercise) {
      showToast('Önce bir antrenman günü ve hareket seçin.', 'danger');
      return;
    }

    const wInp = document.getElementById('weight-input');
    const rInp = document.getElementById('reps-input');
    if (wInp) state.inputWeight = Math.max(0, parseFloat(String(wInp.value).replace(',', '.')) || 0);
    if (rInp) state.inputReps = Math.max(1, parseInt(rInp.value, 10) || 1);

    const prevPR = getExercisePR(exercise.id);
    const isNewPR = prevPR ? state.inputWeight > prevPR.maxWeight : state.inputWeight > 0;

    const newSet = await ZibamDB.addSet({
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      dayId: day.id,
      dayName: day.name,
      date: getTodayKey(),
      weight: state.inputWeight,
      reps: state.inputReps
    });

    state.sets.push(newSet);

    // Dinlenme sayacını otomatik başlat
    setTimerDuration(state.settings.restDuration || 90, true);

    const todayCount = getTodaySetsForExercise(exercise.id).length;
    if (isNewPR && prevPR) {
      showToast(`🏆 YENİ PR! ${formatWeight(newSet.weight)} kg × ${newSet.reps} • Dinlenme başladı`, 'volt', 3200);
    } else {
      showToast(`Set #${todayCount} kaydedildi • ${state.settings.restDuration}s dinlenme`, 'success', 2200);
    }

    render();
  }

  async function handleDeleteSet(setId) {
    await ZibamDB.deleteSet(setId);
    state.sets = state.sets.filter((s) => s.id !== setId);
    showToast('Set silindi.');
    render();
  }

  // --- Modal Yardımcıları ---
  function openModal({ title, bodyHtml, confirmText = 'Kaydet', danger = false, onConfirm }) {
    const overlay = document.getElementById('modal-overlay');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    const confirmBtn = document.getElementById('modal-confirm-btn');
    const cancelBtn = document.getElementById('modal-cancel-btn');

    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    confirmBtn.textContent = confirmText;
    confirmBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';

    overlay.hidden = false;
    requestAnimationFrame(() => {
      overlay.classList.add('open');
      const firstInput = bodyEl.querySelector('input, select');
      if (firstInput) firstInput.focus();
    });

    const close = () => {
      overlay.classList.remove('open');
      setTimeout(() => {
        overlay.hidden = true;
      }, 150);
    };

    cancelBtn.onclick = close;
    overlay.onclick = (e) => {
      if (e.target === overlay) close();
    };

    confirmBtn.onclick = async () => {
      const ok = await onConfirm(bodyEl);
      if (ok !== false) close();
    };
  }

  function openAddDayModal() {
    openModal({
      title: 'Yeni Antrenman Günü',
      confirmText: 'Günü Ekle',
      bodyHtml: `
        <label class="field-label" for="new-day-name">Gün / Şablon Adı</label>
        <input id="new-day-name" class="text-input" type="text" placeholder="Örn: İtiş, Çekiş, Full Body" maxlength="40" autocomplete="off">
      `,
      onConfirm: async (bodyEl) => {
        const name = bodyEl.querySelector('#new-day-name').value.trim();
        if (!name) {
          showToast('Lütfen bir gün adı girin.', 'danger');
          return false;
        }
        const day = await ZibamDB.addDay(name);
        state.days.push(day);
        await selectDay(day.id);
        showToast(`"${day.name}" eklendi.`, 'success');
        return true;
      }
    });
  }

  function openAddExerciseModal() {
    const day = getSelectedDay();
    if (!day) {
      showToast('Önce bir antrenman günü ekleyin.', 'danger');
      return;
    }
    openModal({
      title: `Hareket Ekle (${day.name})`,
      confirmText: 'Hareketi Ekle',
      bodyHtml: `
        <label class="field-label" for="new-ex-name">Hareket Adı</label>
        <input id="new-ex-name" class="text-input" type="text" placeholder="Örn: Dumbbell Fly, Bulgarian Split Squat" maxlength="50" autocomplete="off">
      `,
      onConfirm: async (bodyEl) => {
        const name = bodyEl.querySelector('#new-ex-name').value.trim();
        if (!name) {
          showToast('Lütfen hareket adını girin.', 'danger');
          return false;
        }
        const ex = await ZibamDB.addExercise(day.id, name);
        state.exercises.push(ex);
        await selectExercise(ex.id);
        showToast(`"${ex.name}" eklendi.`, 'success');
        return true;
      }
    });
  }

  function openDeleteDayConfirm(dayId) {
    const day = state.days.find((d) => d.id === dayId);
    if (!day) return;
    openModal({
      title: 'Günü Sil',
      confirmText: 'Sil',
      danger: true,
      bodyHtml: `
        <p class="modal-desc"><strong>${escapeHtml(day.name)}</strong> gününü ve içindeki şablon hareketlerini silmek istiyor musun?</p>
        <p class="modal-note">Daha önce kaydedilmiş set geçmişin ve takvim kayıtların silinmez.</p>
      `,
      onConfirm: async () => {
        await ZibamDB.deleteDay(dayId);
        state.days = state.days.filter((d) => d.id !== dayId);
        state.exercises = state.exercises.filter((e) => e.dayId !== dayId);
        ensureValidSelections();
        if (state.settings.selectedExerciseId) {
          prefillInputsForExercise(state.settings.selectedExerciseId);
        }
        await ZibamDB.saveSetting('selectedDayId', state.settings.selectedDayId);
        await ZibamDB.saveSetting('selectedExerciseId', state.settings.selectedExerciseId);
        showToast(`"${day.name}" silindi.`);
        render();
        return true;
      }
    });
  }

  function openDeleteExerciseConfirm(exId) {
    const ex = state.exercises.find((e) => e.id === exId);
    if (!ex) return;
    openModal({
      title: 'Hareketi Sil',
      confirmText: 'Sil',
      danger: true,
      bodyHtml: `
        <p class="modal-desc"><strong>${escapeHtml(ex.name)}</strong> hareketini bu günden kaldırmak istiyor musun?</p>
        <p class="modal-note">Eski set kayıtların Geçmiş ve Takvimde saklanmaya devam eder.</p>
      `,
      onConfirm: async () => {
        await ZibamDB.deleteExercise(exId);
        state.exercises = state.exercises.filter((e) => e.id !== exId);
        ensureValidSelections();
        if (state.settings.selectedExerciseId) {
          prefillInputsForExercise(state.settings.selectedExerciseId);
        }
        await ZibamDB.saveSetting('selectedExerciseId', state.settings.selectedExerciseId);
        showToast(`"${ex.name}" kaldırıldı.`);
        render();
        return true;
      }
    });
  }

  // --- JSON Dışa Aktarma & Geri Yükleme ---
  async function handleExportJSON() {
    try {
      const payload = await ZibamDB.exportAllData();
      const jsonStr = JSON.stringify(payload, null, 2);
      const filename = `zibam-yedek-${getTodayKey()}.json`;
      const blob = new Blob([jsonStr], { type: 'application/json' });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);

      showToast(`Yedek indirildi: ${filename}`, 'success', 3000);
    } catch (err) {
      showToast('Dışa aktarma başarısız: ' + err.message, 'danger', 3200);
    }
  }

  function handleImportFileSelected(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !parsed.data || !Array.isArray(parsed.data.sets)) {
          throw new Error('Bu dosya geçerli bir ZIBAM JSON yedeği değil.');
        }

        const daysN = Array.isArray(parsed.data.days) ? parsed.data.days.length : 0;
        const exN = Array.isArray(parsed.data.exercises) ? parsed.data.exercises.length : 0;
        const setsN = parsed.data.sets.length;
        const cardioN = Array.isArray(parsed.data.cardio) ? parsed.data.cardio.length : 0;
        const supN = Array.isArray(parsed.data.supplements) ? parsed.data.supplements.length : null;
        const supLogsN = Array.isArray(parsed.data.supplementLogs) ? parsed.data.supplementLogs.length : 0;

        openModal({
          title: 'Yedekten Geri Yükle',
          confirmText: 'Geri Yükle',
          bodyHtml: `
            <p class="modal-desc">Seçilen yedek dosyası mevcut verilerin üzerine yazılacak:</p>
            <div class="import-summary">
              <div><span>Gün</span><strong>${daysN}</strong></div>
              <div><span>Hareket</span><strong>${exN}</strong></div>
              <div><span>Set</span><strong>${setsN}</strong></div>
              <div><span>Kardiyo</span><strong>${cardioN}</strong></div>
              <div><span>Supplement</span><strong>${supN !== null ? supN : '4 (Vars.)'}</strong></div>
              <div><span>Alım Kaydı</span><strong>${supLogsN}</strong></div>
            </div>
            <p class="modal-note">${supN === null ? 'Eski sürüm yedek algılandı: mevcut ağırlık verilerin korunur ve varsayılan supplement listesi yüklenir.' : 'Devam etmek istediğinden emin misin?'}</p>
          `,
          onConfirm: async () => {
            try {
              const res = await ZibamDB.importAllData(parsed);
              await reloadAllState();
              showToast(`Geri yüklendi: ${res.setsCount} set, ${res.cardioCount} kardiyo.`, 'success', 3200);
              return true;
            } catch (e) {
              showToast('Geri yükleme hatası: ' + e.message, 'danger', 3200);
              return false;
            }
          }
        });
      } catch (err) {
        showToast(err.message || 'JSON dosyası okunamadı.', 'danger', 3200);
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  function openResetAllModal() {
    openModal({
      title: 'Tüm Verileri Sıfırla',
      confirmText: 'Evet, Sıfırla',
      danger: true,
      bodyHtml: `
        <p class="modal-desc">Tüm kayıtlı setler, PR kayıtları ve özel şablonlar silinecek ve varsayılan ZIBAM şablonlarına dönülecek.</p>
        <p class="modal-note">Önce JSON yedeği alman önerilir.</p>
      `,
      onConfirm: async () => {
        await ZibamDB.clearAllAndReset();
        await reloadAllState();
        showToast('Tüm veriler sıfırlandı.', 'default');
        return true;
      }
    });
  }

  // --- SVG Grafik (Geçmiş & Gelişim için sıfır harici kütüphane) ---
  function renderProgressChartSVG(sessions) {
    // sessions: [{ date, maxWeight }] en yeniden eskiye -> grafiğe eskiden yeniye al
    const recent = sessions.slice(0, 10).reverse();
    if (recent.length < 2) return '';

    const w = 320;
    const h = 110;
    const padX = 22;
    const padTop = 22;
    const padBottom = 22;
    const weights = recent.map((s) => s.maxWeight);
    const minW = Math.min(...weights);
    const maxW = Math.max(...weights);
    const range = maxW - minW || 1;

    const points = recent.map((item, idx) => {
      const x = padX + (idx / (recent.length - 1)) * (w - padX * 2);
      const norm = (item.maxWeight - minW) / range;
      const y = h - padBottom - norm * (h - padTop - padBottom);
      return { x, y, ...item };
    });

    const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = `M ${points[0].x.toFixed(1)},${h - padBottom} ` +
      points.map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
      ` L ${points[points.length - 1].x.toFixed(1)},${h - padBottom} Z`;

    return `
      <div class="chart-card">
        <div class="chart-header">
          <span>Ağırlık Gelişimi (Son ${recent.length} Antrenman)</span>
          <span class="chart-range">${formatWeight(minW)} → ${formatWeight(maxW)} kg</span>
        </div>
        <svg class="progress-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="Ağırlık gelişim grafiği">
          <defs>
            <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#A855F7" stop-opacity="0.32"/>
              <stop offset="100%" stop-color="#8B5CF6" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <path d="${areaPath}" fill="url(#chartFill)"/>
          <polyline fill="none" stroke="#A855F7" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${polyline}"/>
          ${points.map((p, i) => `
            <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${i === points.length - 1 ? 4.5 : 3}" fill="#A855F7"/>
            ${(i === 0 || i === points.length - 1 || p.maxWeight === maxW)
              ? `<text x="${p.x.toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#F8FAFC">${formatWeight(p.maxWeight)}</text>`
              : ''}
          `).join('')}
        </svg>
      </div>
    `;
  }

  // --- Kardiyo & Supplement Yardımcıları ve Eylemleri ---
  function formatDurationTR(totalMin) {
    const mins = Math.max(0, Math.round(Number(totalMin) || 0));
    if (mins < 60) return `${mins} dk`;
    const h = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${h} sa ${rem} dk` : `${h} sa`;
  }

  function formatCardioMeta(rec) {
    const parts = [];
    if (rec.distanceKm !== null && rec.distanceKm !== undefined) parts.push(`${formatWeight(rec.distanceKm)} km`);
    if (rec.speedKmh !== null && rec.speedKmh !== undefined) parts.push(`${formatWeight(rec.speedKmh)} km/h`);
    if (rec.incline) parts.push(`Eğim/Sv: ${rec.incline}`);
    if (rec.calories !== null && rec.calories !== undefined) parts.push(`${rec.calories} kcal`);
    return parts.join(' • ');
  }

  function getCardioForDate(dateKey) {
    return state.cardio
      .filter((c) => c.date === dateKey)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  function getCardioForPeriod(period) {
    const now = new Date();
    const todayKey = getTodayKey();
    let startKey = null;

    if (period === 'week') {
      startKey = formatDateKey(getWeekStartMonday(now));
    } else if (period === 'month') {
      startKey = formatDateKey(new Date(now.getFullYear(), now.getMonth(), 1));
    } else if (period === '30d') {
      const d30 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
      startKey = formatDateKey(d30);
    }

    return state.cardio
      .filter((c) => (!startKey || (c.date >= startKey && c.date <= todayKey)))
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || b.timestamp - a.timestamp);
  }

  function getSupplementLogsMapForDate(dateKey) {
    const map = new Map();
    for (const log of state.supplementLogs) {
      if (log.date === dateKey && log.taken) {
        map.set(log.supplementId, log);
      }
    }
    return map;
  }

  function getTodaySupplementProgress() {
    const todayKey = getTodayKey();
    const todayMap = getSupplementLogsMapForDate(todayKey);
    const total = state.supplements.length;
    const completed = state.supplements.filter((s) => todayMap.has(s.id)).length;
    return { completed, total, todayMap };
  }

  function syncCardioFormFromDOM() {
    const durEl = document.getElementById('cardio-duration');
    const customEl = document.getElementById('cardio-custom-type');
    const distEl = document.getElementById('cardio-distance');
    const speedEl = document.getElementById('cardio-speed');
    const incEl = document.getElementById('cardio-incline');
    const calEl = document.getElementById('cardio-calories');

    if (durEl) state.cardioForm.durationMin = durEl.value;
    if (customEl) state.cardioForm.customType = customEl.value;
    if (distEl) state.cardioForm.distanceKm = distEl.value;
    if (speedEl) state.cardioForm.speedKmh = speedEl.value;
    if (incEl) state.cardioForm.incline = incEl.value;
    if (calEl) state.cardioForm.calories = calEl.value;
  }

  function adjustCardioDuration(delta) {
    syncCardioFormFromDOM();
    const cur = parseInt(state.cardioForm.durationMin, 10) || 0;
    const next = Math.max(1, cur + delta);
    state.cardioForm.durationMin = String(next);
    const durEl = document.getElementById('cardio-duration');
    if (durEl) durEl.value = state.cardioForm.durationMin;
  }

  async function handleSaveCardio() {
    syncCardioFormFromDOM();
    const isCustom = state.cardioForm.type === 'Özel';
    const finalType = isCustom ? state.cardioForm.customType.trim() : state.cardioForm.type;
    if (!finalType) {
      showToast('Lütfen özel kardiyo türünü yazın.', 'danger');
      return;
    }

    const dur = parseInt(state.cardioForm.durationMin, 10);
    if (!Number.isFinite(dur) || dur < 1) {
      showToast('Süre en az 1 dakika olmalıdır.', 'danger');
      return;
    }

    try {
      const rec = await ZibamDB.addCardio({
        type: finalType,
        durationMin: dur,
        distanceKm: state.cardioForm.distanceKm,
        speedKmh: state.cardioForm.speedKmh,
        incline: state.cardioForm.incline,
        calories: state.cardioForm.calories,
        date: getTodayKey()
      });

      state.cardio.push(rec);
      // İsteğe bağlı alanları temizle, türü ve süreyi hızlı tekrar için koru
      state.cardioForm.distanceKm = '';
      state.cardioForm.speedKmh = '';
      state.cardioForm.incline = '';
      state.cardioForm.calories = '';
      if (isCustom) state.cardioForm.customType = '';

      showToast(`${rec.type} (${rec.durationMin} dk) kaydedildi.`, 'volt', 2400);
      render();
    } catch (err) {
      showToast(err.message || 'Kardiyo kaydedilemedi.', 'danger');
    }
  }

  async function handleDeleteCardio(cardioId) {
    await ZibamDB.deleteCardio(cardioId);
    state.cardio = state.cardio.filter((c) => c.id !== cardioId);
    showToast('Kardiyo kaydı silindi.');
    render();
  }

  async function handleToggleSupplement(supplementId) {
    const sup = state.supplements.find((s) => s.id === supplementId);
    if (!sup) return;
    const todayKey = getTodayKey();
    const logId = `${todayKey}__${supplementId}`;
    const alreadyTaken = state.supplementLogs.some((l) => l.id === logId && l.taken);

    const record = await ZibamDB.toggleSupplementLog({
      date: todayKey,
      supplementId: sup.id,
      supplementName: sup.name,
      dose: sup.dose || '',
      taken: !alreadyTaken
    });

    state.supplementLogs = state.supplementLogs.filter((l) => l.id !== logId);
    if (record) {
      state.supplementLogs.push(record);
      const { completed, total } = getTodaySupplementProgress();
      if (total > 0 && completed === total) {
        showToast(`Tüm günlük supplementler tamamlandı! (${completed}/${total})`, 'volt', 2600);
      }
    }
    render();
  }

  function openAddSupplementModal() {
    openModal({
      title: 'Yeni Supplement Ekle',
      confirmText: 'Ekle',
      bodyHtml: `
        <label class="field-label" for="sup-name-input">Supplement Adı</label>
        <input id="sup-name-input" class="text-input" type="text" placeholder="Örn: D3 Vitamini, ZMA, Whey Protein" maxlength="45" autocomplete="off">
        <label class="field-label" for="sup-dose-input" style="margin-top:12px;">Doz / Not (İsteğe Bağlı)</label>
        <input id="sup-dose-input" class="text-input" type="text" placeholder="Örn: 1 kapsül • Akşam yemeği" maxlength="60" autocomplete="off">
      `,
      onConfirm: async (bodyEl) => {
        const name = bodyEl.querySelector('#sup-name-input').value.trim();
        const dose = bodyEl.querySelector('#sup-dose-input').value.trim();
        if (!name) {
          showToast('Lütfen supplement adını girin.', 'danger');
          return false;
        }
        const added = await ZibamDB.addSupplement({ name, dose });
        state.supplements.push(added);
        showToast(`"${added.name}" eklendi.`, 'success');
        render();
        return true;
      }
    });
  }

  function openEditSupplementModal(supplementId) {
    const sup = state.supplements.find((s) => s.id === supplementId);
    if (!sup) return;
    openModal({
      title: 'Supplement Düzenle',
      confirmText: 'Güncelle',
      bodyHtml: `
        <label class="field-label" for="sup-name-input">Supplement Adı</label>
        <input id="sup-name-input" class="text-input" type="text" value="${escapeHtml(sup.name)}" maxlength="45" autocomplete="off">
        <label class="field-label" for="sup-dose-input" style="margin-top:12px;">Doz / Not</label>
        <input id="sup-dose-input" class="text-input" type="text" value="${escapeHtml(sup.dose || '')}" placeholder="Örn: 5 g • Günlük" maxlength="60" autocomplete="off">
      `,
      onConfirm: async (bodyEl) => {
        const name = bodyEl.querySelector('#sup-name-input').value.trim();
        const dose = bodyEl.querySelector('#sup-dose-input').value.trim();
        if (!name) {
          showToast('Supplement adı boş olamaz.', 'danger');
          return false;
        }
        const updated = await ZibamDB.updateSupplement({ id: sup.id, name, dose });
        state.supplements = state.supplements.map((s) => (s.id === sup.id ? updated : s));
        showToast(`"${updated.name}" güncellendi.`, 'success');
        render();
        return true;
      }
    });
  }

  function openDeleteSupplementConfirm(supplementId) {
    const sup = state.supplements.find((s) => s.id === supplementId);
    if (!sup) return;
    openModal({
      title: 'Supplementi Sil',
      confirmText: 'Sil',
      danger: true,
      bodyHtml: `
        <p class="modal-desc"><strong>${escapeHtml(sup.name)}</strong> günlük listeden kaldırılsın mı?</p>
        <p class="modal-note">Geçmiş günlere ait alım kayıtların Takvim ve yedeklerde korunur.</p>
      `,
      onConfirm: async () => {
        await ZibamDB.deleteSupplement(sup.id);
        state.supplements = state.supplements.filter((s) => s.id !== sup.id);
        showToast(`"${sup.name}" silindi.`);
        render();
        return true;
      }
    });
  }

  function renderWorkoutSubNav() {
    const todayKey = getTodayKey();
    const todayCardioCount = getCardioForDate(todayKey).length;
    const { completed, total } = getTodaySupplementProgress();

    return `
      <div class="subtab-bar" role="tablist" aria-label="Antrenman Bölümleri">
        <button type="button" class="subtab-btn ${state.workoutSubTab === 'agirlik' ? 'active' : ''}" data-action="workout-subtab" data-subtab="agirlik" role="tab" aria-selected="${state.workoutSubTab === 'agirlik'}">
          Ağırlık
        </button>
        <button type="button" class="subtab-btn ${state.workoutSubTab === 'kardiyo' ? 'active' : ''}" data-action="workout-subtab" data-subtab="kardiyo" role="tab" aria-selected="${state.workoutSubTab === 'kardiyo'}">
          Kardiyo${todayCardioCount > 0 ? `<span class="subtab-badge">${todayCardioCount}</span>` : ''}
        </button>
        <button type="button" class="subtab-btn ${state.workoutSubTab === 'supplement' ? 'active' : ''}" data-action="workout-subtab" data-subtab="supplement" role="tab" aria-selected="${state.workoutSubTab === 'supplement'}">
          Supplement${total > 0 ? `<span class="subtab-badge">${completed}/${total}</span>` : ''}
        </button>
      </div>
    `;
  }

  function renderCardioSubView() {
    const todayKey = getTodayKey();
    const todayCardio = getCardioForDate(todayKey);
    const todayTotalMin = todayCardio.reduce((sum, c) => sum + c.durationMin, 0);
    const cf = state.cardioForm;

    return `
      <section class="card set-entry-card" aria-label="Kardiyo Kaydı">
        <div class="card-header-row">
          <span class="eyebrow">KARDİYO KAYDI</span>
          <span class="meta-dot">${escapeHtml(formatShortDateTR(todayKey))}</span>
        </div>

        <label class="field-label">Kardiyo Türü</label>
        <div class="cardio-type-pills">
          ${CARDIO_TYPES.map((t) => `
            <button type="button" class="ex-chip ${cf.type === t ? 'active' : ''}" data-action="cardio-type" data-type="${escapeHtml(t)}">
              ${escapeHtml(t)}
            </button>
          `).join('')}
        </div>

        ${cf.type === 'Özel' ? `
          <div style="margin-top:10px;">
            <label class="field-label" for="cardio-custom-type">Özel Tür Adı</label>
            <input id="cardio-custom-type" class="text-input" type="text" value="${escapeHtml(cf.customType)}" placeholder="Örn: Merdiven, İp Atlama, Kürek" maxlength="40" autocomplete="off">
          </div>
        ` : ''}

        <div style="margin-top:12px;">
          <label class="field-label" for="cardio-duration">Süre (Dakika)</label>
          <div class="stepper-row">
            <button type="button" class="step-btn" data-action="cardio-dur-dec" aria-label="Süreyi 5 dk azalt">−5</button>
            <div class="value-box">
              <input id="cardio-duration" class="big-num-input" type="number" inputmode="numeric" step="1" min="1" value="${escapeHtml(cf.durationMin)}" aria-label="Süre (dakika)">
              <span class="unit-label">DAKİKA</span>
            </div>
            <button type="button" class="step-btn" data-action="cardio-dur-inc" aria-label="Süreyi 5 dk artır">+5</button>
          </div>
        </div>

        <div class="cardio-opt-grid">
          <div>
            <label class="field-label" for="cardio-distance">Mesafe (km)</label>
            <input id="cardio-distance" class="text-input compact-input" type="number" inputmode="decimal" step="0.1" min="0" value="${escapeHtml(cf.distanceKm)}" placeholder="İsteğe bağlı">
          </div>
          <div>
            <label class="field-label" for="cardio-speed">Hız (km/h)</label>
            <input id="cardio-speed" class="text-input compact-input" type="number" inputmode="decimal" step="0.1" min="0" value="${escapeHtml(cf.speedKmh)}" placeholder="İsteğe bağlı">
          </div>
          <div>
            <label class="field-label" for="cardio-incline">Eğim / Seviye</label>
            <input id="cardio-incline" class="text-input compact-input" type="text" value="${escapeHtml(cf.incline)}" placeholder="Örn: %8 / Sv.6" maxlength="24">
          </div>
          <div>
            <label class="field-label" for="cardio-calories">Kalori (kcal)</label>
            <input id="cardio-calories" class="text-input compact-input" type="number" inputmode="numeric" step="1" min="0" value="${escapeHtml(cf.calories)}" placeholder="İsteğe bağlı">
          </div>
        </div>

        <button type="button" class="save-set-btn" data-action="save-cardio" style="margin-top:14px;">
          <span>KARDİYO KAYDET</span>
        </button>
      </section>

      <section class="card" aria-label="Bugünkü Kardiyo Kayıtları">
        <div class="card-header-row">
          <span class="eyebrow">BUGÜNKÜ KARDİYO (${todayCardio.length})</span>
          ${todayTotalMin > 0 ? `<span class="pr-chip">${formatDurationTR(todayTotalMin)}</span>` : ''}
        </div>
        ${todayCardio.length === 0 ? `
          <p class="muted-line">Bugün için henüz kardiyo kaydı eklenmedi.</p>
        ` : `
          <ul class="set-list">
            ${todayCardio.map((c) => {
              const meta = formatCardioMeta(c);
              return `
                <li class="set-row">
                  <div class="cardio-item-main">
                    <div class="cardio-item-top">
                      <strong>${escapeHtml(c.type)}</strong>
                      <span class="cardio-dur-pill">${c.durationMin} dk</span>
                    </div>
                    <div class="cardio-item-sub">
                      <span>${meta ? escapeHtml(meta) : 'Ek detay girilmedi'}</span>
                      <span>${formatTime(c.timestamp)}</span>
                    </div>
                  </div>
                  <button type="button" class="icon-del-btn" data-action="delete-cardio" data-id="${escapeHtml(c.id)}" aria-label="Kardiyo kaydını sil">×</button>
                </li>
              `;
            }).join('')}
          </ul>
        `}
      </section>
    `;
  }

  function renderSupplementSubView() {
    const todayKey = getTodayKey();
    const { completed, total, todayMap } = getTodaySupplementProgress();
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    // Son 7 günlük kısa özet
    const last7 = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = formatDateKey(d);
      const dayLogs = state.supplementLogs.filter((l) => l.date === key && l.taken);
      const wdIdx = (d.getDay() + 6) % 7;
      last7.push({
        key,
        label: WEEKDAYS_SHORT_TR[wdIdx],
        count: dayLogs.length,
        isToday: key === todayKey
      });
    }

    return `
      <section class="card sup-progress-card" aria-label="Günlük Supplement İlerlemesi">
        <div class="card-header-row">
          <div>
            <span class="eyebrow">GÜNLÜK SUPPLEMENT TAKİBİ</span>
            <h2 class="sup-progress-title">Bugün: ${completed} / ${total} Tamamlandı</h2>
          </div>
          <button type="button" class="btn-chip btn-chip-accent" data-action="add-supplement">+ Ekle</button>
        </div>

        <div class="sup-progress-meta">
          <span>${escapeHtml(formatFullDateTR(todayKey))}</span>
          <strong>%${pct}</strong>
        </div>
        <div class="timer-progress-track" style="margin-bottom:0;">
          <div class="timer-progress-bar" style="width:${pct}%"></div>
        </div>
      </section>

      <section class="card" aria-label="Supplement Kontrol Listesi">
        ${state.supplements.length === 0 ? `
          <div class="empty-card" style="padding:14px 8px;">
            <p class="empty-title">Liste boş</p>
            <p class="empty-sub">Takip etmek için yukarıdaki <strong>+ Ekle</strong> butonuna dokun.</p>
          </div>
        ` : `
          <ul class="sup-list">
            ${state.supplements.map((sup) => {
              const log = todayMap.get(sup.id);
              const taken = Boolean(log);
              return `
                <li class="sup-row ${taken ? 'is-taken' : ''}">
                  <button type="button" class="sup-check-area" data-action="toggle-supplement" data-id="${escapeHtml(sup.id)}" role="checkbox" aria-checked="${taken}">
                    <span class="sup-checkbox ${taken ? 'checked' : ''}" aria-hidden="true">${taken ? '✓' : ''}</span>
                    <span class="sup-info">
                      <strong class="sup-name">${escapeHtml(sup.name)}</strong>
                      <span class="sup-dose">${sup.dose ? escapeHtml(sup.dose) : 'Doz/not eklenmedi'}${taken ? ` • ${formatTime(log.timestamp)} alındı` : ''}</span>
                    </span>
                  </button>
                  <div class="sup-row-actions">
                    <button type="button" class="icon-edit-btn" data-action="edit-supplement" data-id="${escapeHtml(sup.id)}" aria-label="${escapeHtml(sup.name)} düzenle">✎</button>
                    <button type="button" class="icon-del-btn" data-action="delete-supplement" data-id="${escapeHtml(sup.id)}" aria-label="${escapeHtml(sup.name)} sil">×</button>
                  </div>
                </li>
              `;
            }).join('')}
          </ul>
        `}
      </section>

      <section class="card" aria-label="Son 7 Gün Supplement Özeti">
        <div class="card-header-row">
          <span class="eyebrow">SON 7 GÜN ALIM GEÇMİŞİ</span>
          <span class="meta-dot">Her gün otomatik yenilenir</span>
        </div>
        <div class="sup-week-strip">
          ${last7.map((d) => {
            const full = total > 0 && d.count >= total;
            const partial = d.count > 0 && !full;
            return `
              <div class="sup-day-chip ${d.isToday ? 'is-today' : ''} ${full ? 'is-full' : (partial ? 'is-partial' : '')}">
                <span class="sup-day-wd">${d.label}</span>
                <strong class="sup-day-cnt">${d.count}</strong>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  // --- Sekme 1: ANTRENMAN ---
  function renderWorkoutView() {
    const subNav = renderWorkoutSubNav();
    if (state.workoutSubTab === 'kardiyo') {
      return subNav + renderCardioSubView();
    }
    if (state.workoutSubTab === 'supplement') {
      return subNav + renderSupplementSubView();
    }

    const selectedDay = getSelectedDay();
    const dayExercises = selectedDay ? getExercisesForDay(selectedDay.id) : [];
    const selectedEx = getSelectedExercise();
    const todayKey = getTodayKey();
    const step = Number(state.settings.weightStep) || 2.5;

    // Bugünkü set sayıları haritası
    const todayCounts = new Map();
    for (const s of state.sets) {
      if (s.date === todayKey) {
        todayCounts.set(s.exerciseId, (todayCounts.get(s.exerciseId) || 0) + 1);
      }
    }

    const lastSession = selectedEx ? getLastSessionSets(selectedEx.id) : { date: null, sets: [] };
    const todaySets = selectedEx ? getTodaySetsForExercise(selectedEx.id) : [];
    const pr = selectedEx ? getExercisePR(selectedEx.id) : null;

    return subNav + `
      <!-- Üst Antrenman Günü / Şablon Seçici -->
      <section class="selector-block" aria-label="Antrenman Günü Seçici">
        <div class="pill-scroller" id="day-scroller">
          ${state.days.map((d) => `
            <button type="button" class="day-pill ${selectedDay && d.id === selectedDay.id ? 'active' : ''}" data-action="select-day" data-id="${escapeHtml(d.id)}">
              ${escapeHtml(d.name)}
            </button>
          `).join('')}
          <button type="button" class="day-pill pill-add" data-action="add-day">+ Gün</button>
        </div>

        <!-- Hareket Seçici -->
        <div class="pill-scroller exercise-scroller" id="exercise-scroller">
          ${dayExercises.map((ex) => {
            const count = todayCounts.get(ex.id) || 0;
            const isActive = selectedEx && ex.id === selectedEx.id;
            return `
              <button type="button" class="ex-chip ${isActive ? 'active' : ''}" data-action="select-exercise" data-id="${escapeHtml(ex.id)}">
                <span>${escapeHtml(ex.name)}</span>
                ${count > 0 ? `<span class="ex-badge">${count}</span>` : ''}
              </button>
            `;
          }).join('')}
          ${selectedDay ? `<button type="button" class="ex-chip chip-add" data-action="add-exercise">+ Hareket</button>` : ''}
        </div>
      </section>

      ${!selectedEx ? `
        <div class="card empty-card">
          <p class="empty-title">Henüz hareket yok</p>
          <p class="empty-sub">Başlamak için yukarıdan <strong>+ Hareket</strong> butonuna dokun.</p>
        </div>
      ` : `
        <!-- Geçen Sefer Kartı -->
        <section class="card last-session-card" aria-label="Geçen Sefer">
          <div class="card-header-row">
            <div>
              <span class="eyebrow">GEÇEN SEFER</span>
              ${lastSession.date ? `<span class="meta-dot">• ${escapeHtml(formatShortDateTR(lastSession.date))}</span>` : ''}
            </div>
            ${lastSession.sets.length > 0 ? `<span class="hint-tag">Dokun &amp; Aktar</span>` : ''}
          </div>
          ${lastSession.sets.length === 0 ? `
            <p class="muted-line">Bu hareket için önceki antrenman kaydı yok. İlk setini aşağıdan kaydet!</p>
          ` : `
            <div class="last-sets-grid">
              ${lastSession.sets.map((s, idx) => `
                <button type="button" class="quick-set-pill" data-action="copy-set" data-weight="${s.weight}" data-reps="${s.reps}">
                  <span class="qs-idx">${idx + 1}.</span>
                  <span class="qs-val"><strong>${formatWeight(s.weight)}</strong> kg × <strong>${s.reps}</strong></span>
                </button>
              `).join('')}
            </div>
          `}
        </section>

        <!-- Set Girişi Kartı (Tek Elle Kullanım Odaklı) -->
        <section class="card set-entry-card" id="set-entry-card" aria-label="Set Girişi">
          <div class="entry-title-row">
            <h2 class="exercise-heading">${escapeHtml(selectedEx.name)}</h2>
            ${pr ? `<span class="pr-chip">PR ${formatWeight(pr.maxWeight)} kg</span>` : ''}
          </div>

          <div class="stepper-stack">
            <!-- Ağırlık Satırı -->
            <div class="stepper-row">
              <button type="button" class="step-btn" data-action="weight-dec" aria-label="Ağırlığı ${step} kg azalt">
                −${formatWeight(step)}
              </button>
              <div class="value-box">
                <input id="weight-input" class="big-num-input" type="number" inputmode="decimal" step="0.5" min="0" value="${formatWeight(state.inputWeight)}" aria-label="Ağırlık (kg)">
                <span class="unit-label">KG</span>
              </div>
              <button type="button" class="step-btn" data-action="weight-inc" aria-label="Ağırlığı ${step} kg artır">
                +${formatWeight(step)}
              </button>
            </div>

            <!-- Tekrar Satırı -->
            <div class="stepper-row">
              <button type="button" class="step-btn" data-action="reps-dec" aria-label="Tekrarı 1 azalt">
                −1
              </button>
              <div class="value-box">
                <input id="reps-input" class="big-num-input" type="number" inputmode="numeric" step="1" min="1" value="${state.inputReps}" aria-label="Tekrar">
                <span class="unit-label">TEKRAR</span>
              </div>
              <button type="button" class="step-btn" data-action="reps-inc" aria-label="Tekrarı 1 artır">
                +1
              </button>
            </div>
          </div>

          <button type="button" class="save-set-btn" data-action="save-set">
            <span>KAYDET</span>
            <span class="save-set-sub">Set #${todaySets.length + 1}</span>
          </button>
        </section>

        <!-- Dinlenme Sayacı Kartı -->
        <section class="card timer-card ${state.timer.running ? 'is-running' : ''} ${state.timer.finished ? 'is-finished' : ''}" id="rest-timer-card" aria-label="Dinlenme Sayacı">
          <div class="timer-top-row">
            <div>
              <div class="eyebrow" id="timer-status-label">
                ${state.timer.finished ? 'SÜRE BİTTİ — YENİ SETE HAZIR' : (state.timer.running ? 'DİNLENME DEVAM EDİYOR' : 'DİNLENME SAYACI')}
              </div>
              <div class="timer-clock" id="timer-display">${formatTimer(state.timer.remainingMs)}</div>
            </div>
            <div class="timer-presets">
              ${[60, 90, 120].map((sec) => `
                <button type="button" class="timer-preset-btn ${state.settings.restDuration === sec ? 'active' : ''}" data-action="timer-preset" data-sec="${sec}">
                  ${sec}s
                </button>
              `).join('')}
            </div>
          </div>

          <div class="timer-progress-track">
            <div class="timer-progress-bar" id="timer-progress-bar" style="width:${Math.max(0, Math.min(100, (state.timer.remainingMs / Math.max(1000, state.timer.durationSec * 1000)) * 100))}%"></div>
          </div>

          <div class="timer-controls">
            <button type="button" class="timer-ctrl-btn ${state.timer.running ? 'btn-active' : ''}" id="timer-toggle-btn" data-action="timer-toggle">
              ${state.timer.running ? 'Duraklat' : 'Başlat'}
            </button>
            <button type="button" class="timer-ctrl-btn" data-action="timer-plus15">+15s</button>
            <button type="button" class="timer-ctrl-btn" data-action="timer-reset">Sıfırla</button>
          </div>
        </section>

        <!-- Bugün Yapılan Setler -->
        <section class="card today-sets-card" aria-label="Bugünkü Setler">
          <div class="card-header-row">
            <span class="eyebrow">BUGÜNKÜ SETLER (${todaySets.length})</span>
            ${todaySets.length > 0 ? `<span class="meta-dot">Hacim: ${formatVolume(todaySets.reduce((a, s) => a + s.weight * s.reps, 0))} kg</span>` : ''}
          </div>
          ${todaySets.length === 0 ? `
            <p class="muted-line">Bugün bu hareket için henüz set kaydedilmedi.</p>
          ` : `
            <ul class="set-list">
              ${todaySets.map((s, idx) => `
                <li class="set-row">
                  <button type="button" class="set-row-main" data-action="copy-set" data-weight="${s.weight}" data-reps="${s.reps}">
                    <span class="set-num">Set ${idx + 1}</span>
                    <span class="set-metric"><strong>${formatWeight(s.weight)}</strong> kg × <strong>${s.reps}</strong></span>
                    <span class="set-time">${formatTime(s.timestamp)}</span>
                  </button>
                  <button type="button" class="icon-del-btn" data-action="delete-set" data-id="${escapeHtml(s.id)}" aria-label="Seti sil">×</button>
                </li>
              `).join('')}
            </ul>
          `}
        </section>
      `}
    `;
  }

  // --- Sekme 2: GEÇMİŞ & GELİŞİM ---
  function renderHistoryView() {
    const allEx = getAllKnownExercisesForHistory();
    const selectedEx = allEx.find((e) => e.id === state.historyExerciseId) || allEx[0] || null;
    const sets = selectedEx ? getSetsForExercise(selectedEx.id) : [];
    const pr = selectedEx ? getExercisePR(selectedEx.id) : null;

    // Seçili dönem kardiyo özeti
    const periodCardio = getCardioForPeriod(state.historyCardioPeriod);
    const periodCardioMin = periodCardio.reduce((sum, c) => sum + c.durationMin, 0);
    const periodCardioKm = periodCardio.reduce((sum, c) => sum + (Number(c.distanceKm) || 0), 0);
    const periodCardioKcal = periodCardio.reduce((sum, c) => sum + (Number(c.calories) || 0), 0);

    // Tarih bazlı gruplama (en yeni tarih üstte)
    const groupedMap = new Map();
    for (const s of sets) {
      if (!groupedMap.has(s.date)) groupedMap.set(s.date, []);
      groupedMap.get(s.date).push(s);
    }
    const sessions = Array.from(groupedMap.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, list]) => {
        list.sort((a, b) => a.timestamp - b.timestamp);
        const maxWeight = Math.max(...list.map((x) => x.weight));
        const volume = list.reduce((sum, x) => sum + x.weight * x.reps, 0);
        return { date, sets: list, maxWeight, volume };
      });

    // Tüm hareketlerin PR özeti
    const prLeaderboard = allEx
      .map((ex) => ({ ex, pr: getExercisePR(ex.id) }))
      .filter((item) => item.pr !== null)
      .sort((a, b) => b.pr.maxWeight - a.pr.maxWeight);

    return `
      <!-- Seçili Dönem Kardiyo Özeti -->
      <section class="card" aria-label="Kardiyo Özeti">
        <div class="card-header-row">
          <span class="eyebrow">KARDİYO ÖZETİ</span>
          <span class="meta-dot">${periodCardio.length} seans</span>
        </div>
        <div class="period-pills">
          ${[
            { id: 'week', label: 'Bu Hafta' },
            { id: 'month', label: 'Bu Ay' },
            { id: '30d', label: 'Son 30 Gün' },
            { id: 'all', label: 'Tümü' }
          ].map((p) => `
            <button type="button" class="mini-seg-btn ${state.historyCardioPeriod === p.id ? 'active' : ''}" data-action="history-cardio-period" data-period="${p.id}">
              ${p.label}
            </button>
          `).join('')}
        </div>

        <div class="stats-grid" style="margin-top:12px;">
          <div class="stat-box stat-highlight">
            <span class="stat-label">TOPLAM KARDİYO SÜRESİ</span>
            <strong class="stat-val">${formatDurationTR(periodCardioMin)}</strong>
            <span class="stat-sub">${periodCardioMin} dakika toplam</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">TOPLAM SEANS</span>
            <strong class="stat-val">${periodCardio.length}</strong>
            <span class="stat-sub">${periodCardioKm > 0 ? `${formatWeight(periodCardioKm)} km` : 'Kayıtlı kardiyo'}${periodCardioKcal > 0 ? ` • ${formatVolume(periodCardioKcal)} kcal` : ''}</span>
          </div>
        </div>

        ${periodCardio.length > 0 ? `
          <ul class="set-list" style="margin-top:12px;">
            ${periodCardio.slice(0, 6).map((c) => {
              const meta = formatCardioMeta(c);
              return `
                <li class="set-row">
                  <div class="cardio-item-main">
                    <div class="cardio-item-top">
                      <strong>${escapeHtml(c.type)}</strong>
                      <span class="cardio-dur-pill">${c.durationMin} dk</span>
                    </div>
                    <div class="cardio-item-sub">
                      <span>${escapeHtml(formatShortDateTR(c.date))}${meta ? ` • ${escapeHtml(meta)}` : ''}</span>
                      <span>${formatTime(c.timestamp)}</span>
                    </div>
                  </div>
                  <button type="button" class="icon-del-btn" data-action="delete-cardio" data-id="${escapeHtml(c.id)}" aria-label="Kardiyo kaydını sil">×</button>
                </li>
              `;
            }).join('')}
          </ul>
        ` : `<p class="muted-line" style="margin-top:10px;">Seçili dönemde kayıtlı kardiyo seansı bulunmuyor.</p>`}
      </section>

      <section class="card">
        <label class="field-label" for="history-ex-select">Hareket Seç</label>
        <select id="history-ex-select" class="select-input">
          ${allEx.map((ex) => `
            <option value="${escapeHtml(ex.id)}" ${selectedEx && ex.id === selectedEx.id ? 'selected' : ''}>
              ${escapeHtml(ex.name)}${ex.dayName ? ` (${escapeHtml(ex.dayName)})` : ''}
            </option>
          `).join('')}
        </select>

        ${!pr ? `
          <p class="muted-line" style="margin-top:14px;">Bu hareket için henüz kayıtlı set bulunmuyor.</p>
        ` : `
          <div class="stats-grid" style="margin-top:14px;">
            <div class="stat-box stat-highlight">
              <span class="stat-label">EN YÜKSEK AĞIRLIK (PR)</span>
              <strong class="stat-val">${formatWeight(pr.maxWeight)} kg</strong>
              <span class="stat-sub">${pr.maxWeightReps} tekrar • ${formatShortDateTR(pr.maxWeightDate)}</span>
            </div>
            <div class="stat-box">
              <span class="stat-label">TAHMİNİ 1RM</span>
              <strong class="stat-val">${formatWeight(pr.est1RM)} kg</strong>
              <span class="stat-sub">Epley formülü</span>
            </div>
            <div class="stat-box">
              <span class="stat-label">TOPLAM SET</span>
              <strong class="stat-val">${pr.totalSets}</strong>
              <span class="stat-sub">${sessions.length} antrenman günü</span>
            </div>
            <div class="stat-box">
              <span class="stat-label">EN YÜKSEK SET HACMİ</span>
              <strong class="stat-val">${formatVolume(pr.bestVolume)} kg</strong>
              <span class="stat-sub">Ağırlık × Tekrar</span>
            </div>
          </div>
        `}
      </section>

      ${sessions.length >= 2 ? renderProgressChartSVG(sessions) : ''}

      <!-- Tarih Bazlı Set Geçmişi -->
      ${sessions.length > 0 ? `
        <section class="card">
          <div class="card-header-row">
            <span class="eyebrow">TARİH BAZLI SET GEÇMİŞİ</span>
            <span class="meta-dot">${sessions.length} gün</span>
          </div>
          <div class="history-sessions">
            ${sessions.map((sess) => `
              <div class="history-day-block">
                <div class="history-day-head">
                  <strong>${escapeHtml(formatShortDateTR(sess.date))}</strong>
                  <span>Maks ${formatWeight(sess.maxWeight)} kg • ${formatVolume(sess.volume)} kg hacim</span>
                </div>
                <ul class="set-list compact">
                  ${sess.sets.map((s, idx) => `
                    <li class="set-row">
                      <div class="set-row-main static">
                        <span class="set-num">Set ${idx + 1}</span>
                        <span class="set-metric"><strong>${formatWeight(s.weight)}</strong> kg × <strong>${s.reps}</strong></span>
                        <span class="set-time">${formatTime(s.timestamp)}</span>
                      </div>
                      <button type="button" class="icon-del-btn" data-action="delete-set" data-id="${escapeHtml(s.id)}" aria-label="Seti sil">×</button>
                    </li>
                  `).join('')}
                </ul>
              </div>
            `).join('')}
          </div>
        </section>
      ` : ''}

      <!-- Tüm Hareketler PR Tablosu -->
      ${prLeaderboard.length > 0 ? `
        <section class="card">
          <div class="card-header-row">
            <span class="eyebrow">TÜM HAREKETLER — PR ÖZETİ</span>
          </div>
          <div class="pr-list">
            ${prLeaderboard.map(({ ex, pr: p }) => `
              <button type="button" class="pr-row ${selectedEx && ex.id === selectedEx.id ? 'active' : ''}" data-action="pick-history-ex" data-id="${escapeHtml(ex.id)}">
                <div class="pr-row-left">
                  <strong>${escapeHtml(ex.name)}</strong>
                  <span>${formatShortDateTR(p.maxWeightDate)} • ${p.totalSets} set</span>
                </div>
                <div class="pr-row-right">
                  <strong>${formatWeight(p.maxWeight)} kg</strong>
                  <span>× ${p.maxWeightReps}</span>
                </div>
              </button>
            `).join('')}
          </div>
        </section>
      ` : ''}
    `;
  }

  // --- Sekme 3: TAKVİM (Çalışılan Günler) ---
  function getWeekStartMonday(dateObj) {
    const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    const jsDay = d.getDay(); // 0=Paz, 1=Pzt ...
    const diff = jsDay === 0 ? -6 : 1 - jsDay;
    d.setDate(d.getDate() + diff);
    return d;
  }

  function renderCalendarView() {
    const todayKey = getTodayKey();
    const setsByDate = new Map();
    for (const s of state.sets) {
      if (!setsByDate.has(s.date)) setsByDate.set(s.date, []);
      setsByDate.get(s.date).push(s);
    }
    const cardioByDate = new Map();
    for (const c of state.cardio) {
      if (!cardioByDate.has(c.date)) cardioByDate.set(c.date, []);
      cardioByDate.get(c.date).push(c);
    }

    const cursor = state.calendarCursor;
    let periodLabel = '';
    let cells = [];
    let visibleKeys = [];

    if (state.calendarMode === 'month') {
      const year = cursor.getFullYear();
      const month = cursor.getMonth();
      periodLabel = `${MONTHS_TR[month]} ${year}`;

      const firstOfMonth = new Date(year, month, 1);
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      // Pazartesi=0 ... Pazar=6
      const leadingBlanks = (firstOfMonth.getDay() + 6) % 7;

      for (let i = 0; i < leadingBlanks; i++) {
        cells.push({ empty: true });
      }
      for (let day = 1; day <= daysInMonth; day++) {
        const dt = new Date(year, month, day);
        const key = formatDateKey(dt);
        visibleKeys.push(key);
        cells.push({
          empty: false,
          key,
          dayNum: day,
          setsCount: (setsByDate.get(key) || []).length,
          cardioCount: (cardioByDate.get(key) || []).length
        });
      }
    } else {
      const monday = getWeekStartMonday(cursor);
      const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
      periodLabel = `${monday.getDate()} ${MONTHS_SHORT_TR[monday.getMonth()]} – ${sunday.getDate()} ${MONTHS_SHORT_TR[sunday.getMonth()]} ${sunday.getFullYear()}`;

      for (let i = 0; i < 7; i++) {
        const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
        const key = formatDateKey(dt);
        visibleKeys.push(key);
        cells.push({
          empty: false,
          key,
          dayNum: dt.getDate(),
          setsCount: (setsByDate.get(key) || []).length,
          cardioCount: (cardioByDate.get(key) || []).length
        });
      }
    }

    const trainedDaysInPeriod = visibleKeys.filter(
      (k) => (setsByDate.get(k) || []).length > 0 || (cardioByDate.get(k) || []).length > 0
    ).length;
    const totalSetsInPeriod = visibleKeys.reduce((acc, k) => acc + (setsByDate.get(k) || []).length, 0);
    const totalCardioMinInPeriod = visibleKeys.reduce(
      (acc, k) => acc + (cardioByDate.get(k) || []).reduce((cAcc, c) => cAcc + c.durationMin, 0),
      0
    );

    // Seçili günün hareket, set, kardiyo ve supplement dökümü
    const selectedDate = state.selectedCalendarDate || todayKey;
    const selectedDaySets = (setsByDate.get(selectedDate) || []).slice().sort((a, b) => a.timestamp - b.timestamp);
    const selectedDayCardio = (cardioByDate.get(selectedDate) || []).slice().sort((a, b) => a.timestamp - b.timestamp);
    const selectedDaySups = state.supplementLogs
      .filter((l) => l.date === selectedDate && l.taken)
      .sort((a, b) => a.timestamp - b.timestamp);

    const exGroups = [];
    const exGroupMap = new Map();
    for (const s of selectedDaySets) {
      const liveEx = state.exercises.find((e) => e.id === s.exerciseId);
      const displayName = liveEx ? liveEx.name : (s.exerciseName || 'Hareket');
      const groupKey = s.exerciseId || displayName;
      if (!exGroupMap.has(groupKey)) {
        const grp = { name: displayName, dayName: s.dayName || '', sets: [] };
        exGroupMap.set(groupKey, grp);
        exGroups.push(grp);
      }
      exGroupMap.get(groupKey).sets.push(s);
    }

    const selectedDayVolume = selectedDaySets.reduce((sum, s) => sum + s.weight * s.reps, 0);
    const selectedDayCardioMin = selectedDayCardio.reduce((sum, c) => sum + c.durationMin, 0);
    const hasAnyActivity = selectedDaySets.length > 0 || selectedDayCardio.length > 0 || selectedDaySups.length > 0;

    return `
      <section class="card calendar-card">
        <!-- Haftalık / Aylık Mod Seçici -->
        <div class="cal-top-bar">
          <div class="segmented-control" role="tablist">
            <button type="button" class="seg-btn ${state.calendarMode === 'month' ? 'active' : ''}" data-action="cal-mode" data-mode="month">Aylık</button>
            <button type="button" class="seg-btn ${state.calendarMode === 'week' ? 'active' : ''}" data-action="cal-mode" data-mode="week">Haftalık</button>
          </div>
          <button type="button" class="cal-today-btn" data-action="cal-today">Bugün</button>
        </div>

        <!-- Önceki / Sonraki Ay-Hafta Geçişi -->
        <div class="cal-nav-row">
          <button type="button" class="cal-nav-btn" data-action="cal-prev" aria-label="Önceki">‹</button>
          <strong class="cal-period-title">${escapeHtml(periodLabel)}</strong>
          <button type="button" class="cal-nav-btn" data-action="cal-next" aria-label="Sonraki">›</button>
        </div>

        <!-- Dönem Özeti -->
        <div class="cal-summary-strip">
          <div><strong>${trainedDaysInPeriod}</strong><span>Çalışılan Gün</span></div>
          <div><strong>${totalSetsInPeriod}</strong><span>Toplam Set</span></div>
          <div><strong>${totalCardioMinInPeriod} dk</strong><span>Kardiyo</span></div>
        </div>

        <!-- Gün Başlıkları -->
        <div class="cal-weekdays">
          ${WEEKDAYS_SHORT_TR.map((wd) => `<span>${wd}</span>`).join('')}
        </div>

        <!-- Takvim Hücreleri -->
        <div class="cal-grid ${state.calendarMode === 'week' ? 'week-mode' : ''}">
          ${cells.map((cell) => {
            if (cell.empty) return `<div class="cal-cell empty"></div>`;
            const isTrained = cell.setsCount > 0 || cell.cardioCount > 0;
            const isToday = cell.key === todayKey;
            const isSelected = cell.key === selectedDate;
            return `
              <button type="button"
                class="cal-cell ${isTrained ? 'trained' : ''} ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}"
                data-action="cal-select-date"
                data-date="${cell.key}">
                <span class="cal-day-num">${cell.dayNum}</span>
                ${isTrained ? `<span class="cal-dot" title="${cell.setsCount} set, ${cell.cardioCount} kardiyo"></span>` : `<span class="cal-dot-spacer"></span>`}
              </button>
            `;
          }).join('')}
        </div>
      </section>

      <!-- Seçili Gün Detay Listesi ("O Gün Ne Çalıştım?") -->
      <section class="card">
        <div class="card-header-row">
          <div>
            <span class="eyebrow">O GÜN NE ÇALIŞTIM?</span>
            <h3 class="cal-selected-heading">${escapeHtml(formatFullDateTR(selectedDate))}</h3>
          </div>
          ${selectedDaySets.length > 0 ? `<span class="pr-chip">${exGroups.length} hareket • ${selectedDaySets.length} set</span>` : ''}
        </div>

        ${!hasAnyActivity ? `
          <p class="muted-line">Bu tarihte kayıtlı antrenman, kardiyo veya supplement kaydı bulunmuyor.</p>
        ` : `
          ${selectedDaySets.length > 0 ? `
            <div class="cal-day-meta">Toplam Günlük Hacim: <strong>${formatVolume(selectedDayVolume)} kg</strong></div>
            <div class="cal-exercises-list">
              ${exGroups.map((grp) => `
                <div class="cal-ex-block">
                  <div class="cal-ex-head">
                    <strong>${escapeHtml(grp.name)}</strong>
                    <span>${grp.sets.length} set</span>
                  </div>
                  <div class="cal-ex-sets">
                    ${grp.sets.map((s, idx) => `
                      <span class="cal-set-tag"><em>#${idx + 1}</em> ${formatWeight(s.weight)} kg × ${s.reps}</span>
                    `).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : ''}

          ${selectedDayCardio.length > 0 ? `
            <div class="cal-sub-section">
              <div class="card-header-row" style="margin-bottom:8px;">
                <span class="eyebrow">KARDİYO KAYITLARI (${selectedDayCardio.length})</span>
                <span class="pr-chip">${formatDurationTR(selectedDayCardioMin)}</span>
              </div>
              <ul class="set-list">
                ${selectedDayCardio.map((c) => {
                  const meta = formatCardioMeta(c);
                  return `
                    <li class="set-row">
                      <div class="cardio-item-main">
                        <div class="cardio-item-top">
                          <strong>${escapeHtml(c.type)}</strong>
                          <span class="cardio-dur-pill">${c.durationMin} dk</span>
                        </div>
                        <div class="cardio-item-sub">
                          <span>${meta ? escapeHtml(meta) : 'Ek detay girilmedi'}</span>
                          <span>${formatTime(c.timestamp)}</span>
                        </div>
                      </div>
                      <button type="button" class="icon-del-btn" data-action="delete-cardio" data-id="${escapeHtml(c.id)}" aria-label="Kardiyo kaydını sil">×</button>
                    </li>
                  `;
                }).join('')}
              </ul>
            </div>
          ` : ''}

          ${selectedDaySups.length > 0 ? `
            <div class="cal-sub-section">
              <div class="card-header-row" style="margin-bottom:8px;">
                <span class="eyebrow">ALINAN SUPPLEMENTLER (${selectedDaySups.length})</span>
              </div>
              <div class="cal-ex-sets">
                ${selectedDaySups.map((l) => `
                  <span class="cal-set-tag cal-sup-tag">✓ ${escapeHtml(l.supplementName)}</span>
                `).join('')}
              </div>
            </div>
          ` : ''}
        `}
      </section>
    `;
  }

  // --- Sekme 4: AYARLAR & YEDEKLEME ---
  function renderSettingsView() {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const step = Number(state.settings.weightStep) || 2.5;

    return `
      <!-- Yedekleme & Geri Yükleme -->
      <section class="card">
        <div class="card-header-row">
          <span class="eyebrow">VERİ YEDEKLEME (JSON)</span>
          <span class="status-badge">100% Yerel</span>
        </div>
        <p class="muted-line" style="margin-bottom:14px;">
          Tüm verilerin yalnızca bu cihazın IndexedDB hafızasında saklanır. Telefon değiştirmeden veya tarayıcı verilerini temizlemeden önce JSON yedeği alabilirsin.
        </p>
        <div class="backup-actions">
          <button type="button" class="btn btn-primary btn-block" data-action="export-json">
            ↓ Tüm Verileri JSON Olarak Dışa Aktar
          </button>
          <button type="button" class="btn btn-secondary btn-block" data-action="trigger-import-json">
            ↑ JSON Dosyasından Geri Yükle
          </button>
        </div>
      </section>

      <!-- Antrenman & Sayaç Ayarları -->
      <section class="card">
        <div class="card-header-row">
          <span class="eyebrow">ANTRENMAN &amp; SAYAÇ AYARLARI</span>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <strong>Varsayılan Dinlenme</strong>
            <span>Set kaydedilince başlayan süre</span>
          </div>
          <div class="mini-seg">
            ${[60, 90, 120].map((sec) => `
              <button type="button" class="mini-seg-btn ${state.settings.restDuration === sec ? 'active' : ''}" data-action="set-default-rest" data-sec="${sec}">${sec}s</button>
            `).join('')}
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <strong>Ağırlık Artış Adımı</strong>
            <span>− / + butonlarının adım değeri</span>
          </div>
          <div class="mini-seg">
            ${[1.25, 2.5, 5].map((st) => `
              <button type="button" class="mini-seg-btn ${step === st ? 'active' : ''}" data-action="set-weight-step" data-step="${st}">${st}</button>
            `).join('')}
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <strong>Süre Bitince Sesli Uyarı</strong>
            <span>Çevrimdışı sentezlenen bip sesi</span>
          </div>
          <div class="setting-actions-inline">
            <button type="button" class="btn-chip" data-action="test-sound">Test</button>
            <button type="button" class="toggle-switch ${state.settings.soundEnabled ? 'on' : ''}" data-action="toggle-sound" role="switch" aria-checked="${state.settings.soundEnabled}"></button>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <strong>Süre Bitince Titreşim</strong>
            <span>Cihaz destekliyorsa titreşim verir</span>
          </div>
          <button type="button" class="toggle-switch ${state.settings.vibrateEnabled ? 'on' : ''}" data-action="toggle-vibrate" role="switch" aria-checked="${state.settings.vibrateEnabled}"></button>
        </div>
      </section>

      <!-- Şablon Yönetimi -->
      <section class="card">
        <div class="card-header-row">
          <span class="eyebrow">ŞABLON YÖNETİMİ</span>
          <button type="button" class="btn-chip" data-action="add-day">+ Yeni Gün</button>
        </div>
        <div class="template-manage-list">
          ${state.days.map((d) => {
            const exList = getExercisesForDay(d.id);
            return `
              <div class="tmpl-day-item">
                <div class="tmpl-day-head">
                  <strong>${escapeHtml(d.name)}</strong>
                  <button type="button" class="text-danger-btn" data-action="delete-day" data-id="${escapeHtml(d.id)}">Günü Sil</button>
                </div>
                <div class="tmpl-ex-chips">
                  ${exList.length === 0 ? `<span class="muted-inline">Hareket yok</span>` : exList.map((ex) => `
                    <span class="tmpl-ex-pill">
                      ${escapeHtml(ex.name)}
                      <button type="button" class="tmpl-ex-del" data-action="delete-exercise" data-id="${escapeHtml(ex.id)}" aria-label="${escapeHtml(ex.name)} sil">×</button>
                    </span>
                  `).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- Cihaz & Çevrimdışı Durum -->
      <section class="card">
        <div class="card-header-row">
          <span class="eyebrow">UYGULAMA DURUMU</span>
        </div>
        <div class="info-list">
          <div class="info-row"><span>Kayıtlı Veri</span><strong>${state.days.length} gün • ${state.sets.length} set • ${state.cardio.length} kardiyo • ${state.supplements.length} supp</strong></div>
          <div class="info-row"><span>Çevrimdışı Önbellek (SW)</span><strong>${state.swReady ? 'Aktif (Uçak Modu Hazır)' : 'Yerel Mod'}</strong></div>
          <div class="info-row"><span>Çalışma Modu</span><strong>${isStandalone ? 'Tam Ekran Uygulama' : 'Tarayıcı Modu'}</strong></div>
        </div>
        ${!isStandalone ? `
          <div class="ios-tip-box">
            <strong>iPhone Tam Ekran Kurulumu:</strong> Safari alt menüsünden <strong>Paylaş (↑)</strong> → <strong>Ana Ekrana Ekle</strong> seçeneğine dokun.
          </div>
        ` : ''}
      </section>

      <!-- Tehlikeli Bölge -->
      <section class="card danger-zone">
        <button type="button" class="btn btn-danger-outline btn-block" data-action="reset-all">
          Tüm Verileri Sıfırla ve Varsayılanlara Dön
        </button>
      </section>
    `;
  }

  // --- Ana Render ---
  function render() {
    const main = document.getElementById('app-main');
    if (!main) return;

    if (state.tab === 'antrenman') {
      main.innerHTML = renderWorkoutView();
    } else if (state.tab === 'gecmis') {
      main.innerHTML = renderHistoryView();
    } else if (state.tab === 'takvim') {
      main.innerHTML = renderCalendarView();
    } else if (state.tab === 'ayarlar') {
      main.innerHTML = renderSettingsView();
    }

    // Alt sekme barını güncelle
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const active = btn.dataset.tab === state.tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    // Üst başlık alt yazısını güncelle
    const subtitle = document.getElementById('header-subtitle');
    if (subtitle) {
      if (state.tab === 'antrenman') {
        if (state.workoutSubTab === 'kardiyo') {
          subtitle.textContent = `${formatShortDateTR(getTodayKey())} • Kardiyo`;
        } else if (state.workoutSubTab === 'supplement') {
          const { completed, total } = getTodaySupplementProgress();
          subtitle.textContent = `Supplement • Bugün ${completed}/${total}`;
        } else {
          const d = getSelectedDay();
          subtitle.textContent = d ? `${formatShortDateTR(getTodayKey())} • ${d.name}` : formatShortDateTR(getTodayKey());
        }
      } else if (state.tab === 'gecmis') {
        subtitle.textContent = 'Geçmiş, PR & Kardiyo Özeti';
      } else if (state.tab === 'takvim') {
        subtitle.textContent = 'Çalışılan Günler Takvimi';
      } else {
        subtitle.textContent = 'Ayarlar & JSON Yedekleme';
      }
    }

    updateTimerUI();
  }

  // --- Olay Yönetimi (Event Delegation) ---
  function bindEvents() {
    const main = document.getElementById('app-main');

    main.addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.dataset.action;

      switch (action) {
        case 'select-day':
          selectDay(target.dataset.id);
          break;
        case 'select-exercise':
          selectExercise(target.dataset.id);
          break;
        case 'add-day':
          openAddDayModal();
          break;
        case 'add-exercise':
          openAddExerciseModal();
          break;
        case 'delete-day':
          openDeleteDayConfirm(target.dataset.id);
          break;
        case 'delete-exercise':
          openDeleteExerciseConfirm(target.dataset.id);
          break;
        case 'copy-set':
          applyQuickSet(Number(target.dataset.weight), Number(target.dataset.reps));
          break;
        case 'weight-dec':
          adjustWeight(-(Number(state.settings.weightStep) || 2.5));
          break;
        case 'weight-inc':
          adjustWeight(Number(state.settings.weightStep) || 2.5);
          break;
        case 'reps-dec':
          adjustReps(-1);
          break;
        case 'reps-inc':
          adjustReps(1);
          break;
        case 'save-set':
          handleSaveSet();
          break;
        case 'delete-set':
          handleDeleteSet(target.dataset.id);
          break;
        case 'timer-preset': {
          const sec = Number(target.dataset.sec);
          setTimerDuration(sec, state.timer.running);
          break;
        }
        case 'timer-toggle':
          if (state.timer.running) pauseTimer();
          else startTimer();
          break;
        case 'timer-plus15':
          addTimerSeconds(15);
          break;
        case 'timer-reset':
          resetTimer();
          break;
        case 'pick-history-ex':
          state.historyExerciseId = target.dataset.id;
          render();
          main.scrollTo({ top: 0, behavior: 'smooth' });
          break;
        case 'cal-mode':
          state.calendarMode = target.dataset.mode;
          render();
          break;
        case 'cal-today':
          state.calendarCursor = new Date();
          state.selectedCalendarDate = getTodayKey();
          render();
          break;
        case 'cal-prev': {
          const c = state.calendarCursor;
          if (state.calendarMode === 'month') {
            state.calendarCursor = new Date(c.getFullYear(), c.getMonth() - 1, 1);
          } else {
            state.calendarCursor = new Date(c.getFullYear(), c.getMonth(), c.getDate() - 7);
          }
          render();
          break;
        }
        case 'cal-next': {
          const c = state.calendarCursor;
          if (state.calendarMode === 'month') {
            state.calendarCursor = new Date(c.getFullYear(), c.getMonth() + 1, 1);
          } else {
            state.calendarCursor = new Date(c.getFullYear(), c.getMonth(), c.getDate() + 7);
          }
          render();
          break;
        }
        case 'cal-select-date':
          state.selectedCalendarDate = target.dataset.date;
          render();
          break;
        case 'export-json':
          handleExportJSON();
          break;
        case 'trigger-import-json': {
          const fileInp = document.getElementById('import-json-input');
          if (fileInp) fileInp.click();
          break;
        }
        case 'set-default-rest': {
          const sec = Number(target.dataset.sec);
          setTimerDuration(sec, false);
          render();
          showToast(`Varsayılan dinlenme: ${sec}s`);
          break;
        }
        case 'set-weight-step': {
          const st = Number(target.dataset.step);
          state.settings.weightStep = st;
          ZibamDB.saveSetting('weightStep', st).catch(() => {});
          render();
          showToast(`Ağırlık adımı: ${st} kg`);
          break;
        }
        case 'toggle-sound': {
          state.settings.soundEnabled = !state.settings.soundEnabled;
          ZibamDB.saveSetting('soundEnabled', state.settings.soundEnabled).catch(() => {});
          render();
          break;
        }
        case 'test-sound':
          unlockAudio();
          playBeepPattern();
          triggerVibrate([120, 80, 120]);
          showToast('Uyarı sesi çalındı.');
          break;
        case 'toggle-vibrate': {
          state.settings.vibrateEnabled = !state.settings.vibrateEnabled;
          ZibamDB.saveSetting('vibrateEnabled', state.settings.vibrateEnabled).catch(() => {});
          render();
          break;
        }
        case 'reset-all':
          openResetAllModal();
          break;
        case 'workout-subtab':
          if (state.workoutSubTab === 'kardiyo') syncCardioFormFromDOM();
          state.workoutSubTab = target.dataset.subtab;
          render();
          break;
        case 'cardio-type':
          syncCardioFormFromDOM();
          state.cardioForm.type = target.dataset.type;
          render();
          break;
        case 'cardio-dur-dec':
          adjustCardioDuration(-5);
          break;
        case 'cardio-dur-inc':
          adjustCardioDuration(5);
          break;
        case 'save-cardio':
          handleSaveCardio();
          break;
        case 'delete-cardio':
          handleDeleteCardio(target.dataset.id);
          break;
        case 'toggle-supplement':
          handleToggleSupplement(target.dataset.id);
          break;
        case 'add-supplement':
          openAddSupplementModal();
          break;
        case 'edit-supplement':
          openEditSupplementModal(target.dataset.id);
          break;
        case 'delete-supplement':
          openDeleteSupplementConfirm(target.dataset.id);
          break;
        case 'history-cardio-period':
          state.historyCardioPeriod = target.dataset.period;
          render();
          break;
      }
    });

    // Doğrudan sayısal ve kardiyo form giriş değişikliklerini yakala
    main.addEventListener('input', (e) => {
      if (e.target.id === 'weight-input') {
        const val = parseFloat(String(e.target.value).replace(',', '.'));
        if (Number.isFinite(val) && val >= 0) state.inputWeight = val;
      } else if (e.target.id === 'reps-input') {
        const val = parseInt(e.target.value, 10);
        if (Number.isFinite(val) && val >= 1) state.inputReps = val;
      } else if (e.target.id === 'cardio-custom-type') {
        state.cardioForm.customType = e.target.value;
      } else if (e.target.id === 'cardio-duration') {
        state.cardioForm.durationMin = e.target.value;
      } else if (e.target.id === 'cardio-distance') {
        state.cardioForm.distanceKm = e.target.value;
      } else if (e.target.id === 'cardio-speed') {
        state.cardioForm.speedKmh = e.target.value;
      } else if (e.target.id === 'cardio-incline') {
        state.cardioForm.incline = e.target.value;
      } else if (e.target.id === 'cardio-calories') {
        state.cardioForm.calories = e.target.value;
      }
    });

    main.addEventListener('change', (e) => {
      if (e.target.id === 'history-ex-select') {
        state.historyExerciseId = e.target.value;
        render();
      }
    });

    // Alt navigasyon sekmeleri
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.tab === 'antrenman' && state.workoutSubTab === 'kardiyo') {
          syncCardioFormFromDOM();
        }
        state.tab = btn.dataset.tab;
        if (state.tab === 'gecmis' && state.settings.selectedExerciseId) {
          state.historyExerciseId = state.settings.selectedExerciseId;
        }
        render();
        const mainEl = document.getElementById('app-main');
        if (mainEl) mainEl.scrollTop = 0;
      });
    });

    // Üst canlı sayaç hapına tıklayınca Antrenman > Ağırlık sekmesine dön
    const headerPill = document.getElementById('header-timer-pill');
    if (headerPill) {
      headerPill.addEventListener('click', () => {
        state.tab = 'antrenman';
        state.workoutSubTab = 'agirlik';
        render();
        const card = document.getElementById('rest-timer-card');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }

    // JSON Geri Yükleme dosya inputu
    const importInput = document.getElementById('import-json-input');
    if (importInput) {
      importInput.addEventListener('change', handleImportFileSelected);
    }

    // Tarih gece yarısını geçtiğinde günlük supplement/antrenman ekranını otomatik yenile
    const checkDateRollover = () => {
      const nowKey = getTodayKey();
      if (state.activeDateKey && nowKey !== state.activeDateKey) {
        state.activeDateKey = nowKey;
        state.selectedCalendarDate = nowKey;
        state.calendarCursor = new Date();
        render();
      }
    };

    // Ekran kilidi açılınca sayacı ve tarihi senkronize et
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        if (state.timer.running) tickTimer();
        checkDateRollover();
      }
    });

    setInterval(checkDateRollover, 60000);
  }

  // --- Service Worker Kaydı ---
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const doRegister = async () => {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
        if (reg.active || reg.installing || reg.waiting) {
          state.swReady = true;
          if (state.tab === 'ayarlar') render();
        }
      } catch (_) {
        // Dosya protokolünde sessizce yoksay
      }
    };
    if (document.readyState === 'complete') {
      doRegister();
    } else {
      window.addEventListener('load', doRegister, { once: true });
    }
  }

  // --- Başlatma ---
  async function reloadAllState() {
    const loaded = await ZibamDB.getAllState();
    state.days = loaded.days;
    state.exercises = loaded.exercises;
    state.sets = loaded.sets;
    state.cardio = loaded.cardio || [];
    state.supplements = loaded.supplements || [];
    state.supplementLogs = loaded.supplementLogs || [];
    state.settings = loaded.settings;
    state.activeDateKey = getTodayKey();

    ensureValidSelections();

    state.timer.durationSec = Number(state.settings.restDuration) || 90;
    if (!state.timer.running) {
      state.timer.remainingMs = state.timer.durationSec * 1000;
    }

    if (state.settings.selectedExerciseId) {
      prefillInputsForExercise(state.settings.selectedExerciseId);
    }

    render();
  }

  async function boot() {
    try {
      await ZibamDB.init();
      bindEvents();
      registerServiceWorker();
      await reloadAllState();
    } catch (err) {
      const main = document.getElementById('app-main');
      if (main) {
        main.innerHTML = `
          <div class="card empty-card">
            <p class="empty-title">Veritabanı başlatılamadı</p>
            <p class="empty-sub">${escapeHtml(err.message || 'Bilinmeyen hata')}</p>
          </div>
        `;
      }
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
