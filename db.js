/**
 * ZIBAM PWA — Tamamen Çevrimdışı IndexedDB Veri Katmanı (v2)
 * Mevcut verileri koruyarak Kardiyo ve Supplement Takibi depolarını içerir.
 * Hiçbir ağ isteği veya harici servis kullanmaz.
 */

const ZibamDB = (() => {
  const DB_NAME = 'zibam_offline_db';
  const DB_VERSION = 2;

  const DEFAULT_DAYS = [
    { id: 'day_gogus_omuz', name: 'Göğüs - Omuz', order: 0 },
    { id: 'day_sirt_kol', name: 'Sırt - Kol', order: 1 },
    { id: 'day_bacak', name: 'Bacak', order: 2 }
  ];

  const DEFAULT_EXERCISES = [
    // Göğüs - Omuz
    { id: 'ex_bench_press', dayId: 'day_gogus_omuz', name: 'Bench Press', order: 0 },
    { id: 'ex_incline_db_press', dayId: 'day_gogus_omuz', name: 'Incline Dumbbell Press', order: 1 },
    { id: 'ex_cable_fly', dayId: 'day_gogus_omuz', name: 'Cable Fly', order: 2 },
    { id: 'ex_overhead_press', dayId: 'day_gogus_omuz', name: 'Overhead Press', order: 3 },
    { id: 'ex_lateral_raise', dayId: 'day_gogus_omuz', name: 'Lateral Raise', order: 4 },
    // Sırt - Kol
    { id: 'ex_lat_pulldown', dayId: 'day_sirt_kol', name: 'Lat Pulldown', order: 0 },
    { id: 'ex_barbell_row', dayId: 'day_sirt_kol', name: 'Barbell Row', order: 1 },
    { id: 'ex_seated_cable_row', dayId: 'day_sirt_kol', name: 'Seated Cable Row', order: 2 },
    { id: 'ex_barbell_curl', dayId: 'day_sirt_kol', name: 'Barbell Curl', order: 3 },
    { id: 'ex_triceps_pushdown', dayId: 'day_sirt_kol', name: 'Triceps Pushdown', order: 4 },
    // Bacak
    { id: 'ex_squat', dayId: 'day_bacak', name: 'Squat', order: 0 },
    { id: 'ex_leg_press', dayId: 'day_bacak', name: 'Leg Press', order: 1 },
    { id: 'ex_romanian_deadlift', dayId: 'day_bacak', name: 'Romanian Deadlift', order: 2 },
    { id: 'ex_leg_extension', dayId: 'day_bacak', name: 'Leg Extension', order: 3 },
    { id: 'ex_leg_curl', dayId: 'day_bacak', name: 'Leg Curl', order: 4 },
    { id: 'ex_calf_raise', dayId: 'day_bacak', name: 'Calf Raise', order: 5 }
  ];

  const DEFAULT_SUPPLEMENTS = [
    { id: 'sup_kreatin', name: 'Kreatin', dose: '5 g • Günlük', order: 0 },
    { id: 'sup_omega3', name: 'Omega-3', dose: '2 kapsül • Yemekle', order: 1 },
    { id: 'sup_multivitamin', name: 'Multivitamin', dose: '1 tablet • Sabah', order: 2 },
    { id: 'sup_preworkout', name: 'Pre-Workout', dose: '1 ölçek • Antrenman öncesi', order: 3 }
  ];

  const DEFAULT_SETTINGS = {
    restDuration: 90,
    soundEnabled: true,
    vibrateEnabled: true,
    weightStep: 2.5,
    selectedDayId: 'day_gogus_omuz',
    selectedExerciseId: 'ex_bench_press'
  };

  let dbInstance = null;

  function uid(prefix = 'id') {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
  }

  function optionalNumber(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(String(val).replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }

  function open() {
    if (dbInstance) return Promise.resolve(dbInstance);

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // v1 depoları (mevcut veriler korunur)
        if (!db.objectStoreNames.contains('days')) {
          db.createObjectStore('days', { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains('exercises')) {
          const exStore = db.createObjectStore('exercises', { keyPath: 'id' });
          exStore.createIndex('by_dayId', 'dayId', { unique: false });
        }

        if (!db.objectStoreNames.contains('sets')) {
          const setStore = db.createObjectStore('sets', { keyPath: 'id' });
          setStore.createIndex('by_exerciseId', 'exerciseId', { unique: false });
          setStore.createIndex('by_date', 'date', { unique: false });
          setStore.createIndex('by_timestamp', 'timestamp', { unique: false });
        }

        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }

        // v2 depoları: Kardiyo ve Supplement Takibi
        if (!db.objectStoreNames.contains('cardio')) {
          const cardioStore = db.createObjectStore('cardio', { keyPath: 'id' });
          cardioStore.createIndex('by_date', 'date', { unique: false });
          cardioStore.createIndex('by_timestamp', 'timestamp', { unique: false });
        }

        if (!db.objectStoreNames.contains('supplements')) {
          db.createObjectStore('supplements', { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains('supplementLogs')) {
          const logStore = db.createObjectStore('supplementLogs', { keyPath: 'id' });
          logStore.createIndex('by_date', 'date', { unique: false });
          logStore.createIndex('by_supplementId', 'supplementId', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        dbInstance = event.target.result;
        dbInstance.onversionchange = () => {
          dbInstance.close();
          dbInstance = null;
        };
        resolve(dbInstance);
      };

      request.onerror = () => {
        reject(request.error || new Error('IndexedDB açılamadı'));
      };
    });
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Veritabanı işlemi başarısız'));
      tx.onabort = () => reject(tx.error || new Error('Veritabanı işlemi iptal edildi'));
    });
  }

  async function init() {
    const db = await open();

    // iOS/tarayıcı kalıcı depolama iznini bloklamadan arka planda iste
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      try {
        navigator.storage.persist().catch(() => {});
      } catch (_) {
        // Sessizce yoksay
      }
    }

    const tx = db.transaction(['days', 'exercises', 'supplements', 'settings'], 'readonly');
    const [seededRec, supSeededRec, existingDays, existingSups] = await Promise.all([
      reqToPromise(tx.objectStore('settings').get('seeded')),
      reqToPromise(tx.objectStore('settings').get('supplementsSeeded')),
      reqToPromise(tx.objectStore('days').getAll()),
      reqToPromise(tx.objectStore('supplements').getAll())
    ]);

    if (!seededRec && existingDays.length === 0) {
      await seedDefaults();
    }

    if (!supSeededRec && existingSups.length === 0) {
      await seedDefaultSupplements();
    }

    return true;
  }

  async function seedDefaults() {
    const db = await open();
    const now = Date.now();
    const tx = db.transaction(['days', 'exercises', 'settings'], 'readwrite');
    const daysStore = tx.objectStore('days');
    const exStore = tx.objectStore('exercises');
    const settingsStore = tx.objectStore('settings');

    for (const d of DEFAULT_DAYS) {
      daysStore.put({ ...d, createdAt: now });
    }
    for (const ex of DEFAULT_EXERCISES) {
      exStore.put({ ...ex, createdAt: now });
    }
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      settingsStore.put({ key, value });
    }
    settingsStore.put({ key: 'seeded', value: true });

    await txDone(tx);
  }

  async function seedDefaultSupplements() {
    const db = await open();
    const now = Date.now();
    const tx = db.transaction(['supplements', 'settings'], 'readwrite');
    const supStore = tx.objectStore('supplements');
    const settingsStore = tx.objectStore('settings');

    for (const s of DEFAULT_SUPPLEMENTS) {
      supStore.put({ ...s, createdAt: now });
    }
    settingsStore.put({ key: 'supplementsSeeded', value: true });

    await txDone(tx);
  }

  async function getAllState() {
    const db = await open();
    const tx = db.transaction(
      ['days', 'exercises', 'sets', 'settings', 'cardio', 'supplements', 'supplementLogs'],
      'readonly'
    );

    const [days, exercises, sets, settingsList, cardio, supplements, supplementLogs] = await Promise.all([
      reqToPromise(tx.objectStore('days').getAll()),
      reqToPromise(tx.objectStore('exercises').getAll()),
      reqToPromise(tx.objectStore('sets').getAll()),
      reqToPromise(tx.objectStore('settings').getAll()),
      reqToPromise(tx.objectStore('cardio').getAll()),
      reqToPromise(tx.objectStore('supplements').getAll()),
      reqToPromise(tx.objectStore('supplementLogs').getAll())
    ]);

    days.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
    exercises.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
    sets.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    cardio.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
    supplements.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
    supplementLogs.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));

    const settings = { ...DEFAULT_SETTINGS };
    for (const item of settingsList) {
      if (item && item.key) {
        settings[item.key] = item.value;
      }
    }

    return { days, exercises, sets, settings, cardio, supplements, supplementLogs };
  }

  async function saveSetting(key, value) {
    const db = await open();
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ key, value });
    await txDone(tx);
  }

  // --- Antrenman Günleri, Hareketler, Setler ---
  async function addDay(name) {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Gün adı boş olamaz.');

    const db = await open();
    const readTx = db.transaction('days', 'readonly');
    const existing = await reqToPromise(readTx.objectStore('days').getAll());
    const maxOrder = existing.reduce((max, d) => Math.max(max, d.order ?? 0), -1);

    const newDay = {
      id: uid('day'),
      name: trimmed,
      order: maxOrder + 1,
      createdAt: Date.now()
    };

    const tx = db.transaction('days', 'readwrite');
    tx.objectStore('days').put(newDay);
    await txDone(tx);
    return newDay;
  }

  async function deleteDay(dayId) {
    const db = await open();
    const readTx = db.transaction('exercises', 'readonly');
    const relatedExercises = await reqToPromise(
      readTx.objectStore('exercises').index('by_dayId').getAll(dayId)
    );

    const tx = db.transaction(['days', 'exercises'], 'readwrite');
    tx.objectStore('days').delete(dayId);
    for (const ex of relatedExercises) {
      tx.objectStore('exercises').delete(ex.id);
    }

    await txDone(tx);
  }

  async function addExercise(dayId, name) {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Hareket adı boş olamaz.');

    const db = await open();
    const readTx = db.transaction('exercises', 'readonly');
    const existing = await reqToPromise(readTx.objectStore('exercises').index('by_dayId').getAll(dayId));
    const maxOrder = existing.reduce((max, e) => Math.max(max, e.order ?? 0), -1);

    const newEx = {
      id: uid('ex'),
      dayId,
      name: trimmed,
      order: maxOrder + 1,
      createdAt: Date.now()
    };

    const tx = db.transaction('exercises', 'readwrite');
    tx.objectStore('exercises').put(newEx);
    await txDone(tx);
    return newEx;
  }

  async function deleteExercise(exerciseId) {
    const db = await open();
    const tx = db.transaction('exercises', 'readwrite');
    tx.objectStore('exercises').delete(exerciseId);
    await txDone(tx);
  }

  async function addSet({ exerciseId, exerciseName, dayId, dayName, date, weight, reps }) {
    const cleanWeight = Math.max(0, Math.round(Number(weight) * 100) / 100);
    const cleanReps = Math.max(1, Math.round(Number(reps)));

    const newSet = {
      id: uid('set'),
      exerciseId,
      exerciseName: String(exerciseName || 'Hareket'),
      dayId: String(dayId || ''),
      dayName: String(dayName || ''),
      date: String(date),
      weight: Number.isFinite(cleanWeight) ? cleanWeight : 0,
      reps: Number.isFinite(cleanReps) ? cleanReps : 1,
      timestamp: Date.now()
    };

    const db = await open();
    const tx = db.transaction('sets', 'readwrite');
    tx.objectStore('sets').put(newSet);
    await txDone(tx);
    return newSet;
  }

  async function deleteSet(setId) {
    const db = await open();
    const tx = db.transaction('sets', 'readwrite');
    tx.objectStore('sets').delete(setId);
    await txDone(tx);
  }

  // --- Kardiyo Kayıtları ---
  async function addCardio({ type, durationMin, distanceKm, speedKmh, incline, calories, date }) {
    const cleanType = String(type || '').trim();
    if (!cleanType) throw new Error('Kardiyo türü boş olamaz.');

    const cleanDur = Math.round(Number(String(durationMin).replace(',', '.')));
    if (!Number.isFinite(cleanDur) || cleanDur < 1) {
      throw new Error('Süre en az 1 dakika olmalıdır.');
    }

    const record = {
      id: uid('car'),
      type: cleanType,
      durationMin: cleanDur,
      distanceKm: optionalNumber(distanceKm),
      speedKmh: optionalNumber(speedKmh),
      incline: String(incline ?? '').trim() || null,
      calories: optionalNumber(calories) !== null ? Math.round(optionalNumber(calories)) : null,
      date: String(date),
      timestamp: Date.now()
    };

    const db = await open();
    const tx = db.transaction('cardio', 'readwrite');
    tx.objectStore('cardio').put(record);
    await txDone(tx);
    return record;
  }

  async function deleteCardio(cardioId) {
    const db = await open();
    const tx = db.transaction('cardio', 'readwrite');
    tx.objectStore('cardio').delete(cardioId);
    await txDone(tx);
  }

  // --- Supplement Listesi & Günlük Alım Kayıtları ---
  async function addSupplement({ name, dose }) {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new Error('Supplement adı boş olamaz.');

    const db = await open();
    const readTx = db.transaction('supplements', 'readonly');
    const existing = await reqToPromise(readTx.objectStore('supplements').getAll());
    const maxOrder = existing.reduce((max, s) => Math.max(max, s.order ?? 0), -1);

    const newSup = {
      id: uid('sup'),
      name: trimmed,
      dose: String(dose || '').trim(),
      order: maxOrder + 1,
      createdAt: Date.now()
    };

    const tx = db.transaction('supplements', 'readwrite');
    tx.objectStore('supplements').put(newSup);
    await txDone(tx);
    return newSup;
  }

  async function updateSupplement({ id, name, dose }) {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new Error('Supplement adı boş olamaz.');

    const db = await open();
    const readTx = db.transaction('supplements', 'readonly');
    const current = await reqToPromise(readTx.objectStore('supplements').get(id));
    if (!current) throw new Error('Supplement bulunamadı.');

    const updated = {
      ...current,
      name: trimmed,
      dose: String(dose || '').trim()
    };

    const tx = db.transaction('supplements', 'readwrite');
    tx.objectStore('supplements').put(updated);
    await txDone(tx);
    return updated;
  }

  async function deleteSupplement(supplementId) {
    const db = await open();
    const tx = db.transaction('supplements', 'readwrite');
    tx.objectStore('supplements').delete(supplementId);
    await txDone(tx);
  }

  async function toggleSupplementLog({ date, supplementId, supplementName, dose, taken }) {
    const logId = `${date}__${supplementId}`;
    const db = await open();
    const tx = db.transaction('supplementLogs', 'readwrite');
    const store = tx.objectStore('supplementLogs');

    if (taken) {
      const record = {
        id: logId,
        date: String(date),
        supplementId: String(supplementId),
        supplementName: String(supplementName || 'Supplement'),
        dose: String(dose || ''),
        taken: true,
        timestamp: Date.now()
      };
      store.put(record);
      await txDone(tx);
      return record;
    } else {
      store.delete(logId);
      await txDone(tx);
      return null;
    }
  }

  // --- JSON Dışa Aktarma & Geriye Dönük Uyumlu Geri Yükleme ---
  async function exportAllData() {
    const { days, exercises, sets, settings, cardio, supplements, supplementLogs } = await getAllState();
    return {
      app: 'ZIBAM-PWA',
      version: 2,
      exportedAt: new Date().toISOString(),
      data: {
        days,
        exercises,
        sets,
        settings,
        cardio,
        supplements,
        supplementLogs
      }
    };
  }

  async function importAllData(payload) {
    if (!payload || typeof payload !== 'object' || !payload.data) {
      throw new Error('Geçersiz yedek dosyası formatı.');
    }

    const { days, exercises, sets, settings, cardio, supplements, supplementLogs } = payload.data;
    if (!Array.isArray(days) || !Array.isArray(exercises) || !Array.isArray(sets)) {
      throw new Error('Yedek dosyasında gün, hareket veya set listesi eksik.');
    }

    const now = Date.now();

    const sanitizedDays = days
      .filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string')
      .map((d, idx) => ({
        id: d.id,
        name: d.name.trim() || `Gün ${idx + 1}`,
        order: Number.isFinite(Number(d.order)) ? Number(d.order) : idx,
        createdAt: Number.isFinite(Number(d.createdAt)) ? Number(d.createdAt) : now
      }));

    const sanitizedExercises = exercises
      .filter((e) => e && typeof e.id === 'string' && typeof e.dayId === 'string' && typeof e.name === 'string')
      .map((e, idx) => ({
        id: e.id,
        dayId: e.dayId,
        name: e.name.trim() || `Hareket ${idx + 1}`,
        order: Number.isFinite(Number(e.order)) ? Number(e.order) : idx,
        createdAt: Number.isFinite(Number(e.createdAt)) ? Number(e.createdAt) : now
      }));

    const sanitizedSets = sets
      .filter((s) => s && typeof s.id === 'string' && typeof s.date === 'string')
      .map((s) => ({
        id: s.id,
        exerciseId: String(s.exerciseId || ''),
        exerciseName: String(s.exerciseName || 'Hareket'),
        dayId: String(s.dayId || ''),
        dayName: String(s.dayName || ''),
        date: s.date,
        weight: Math.max(0, Math.round((Number(s.weight) || 0) * 100) / 100),
        reps: Math.max(1, Math.round(Number(s.reps) || 1)),
        timestamp: Number.isFinite(Number(s.timestamp)) ? Number(s.timestamp) : now
      }));

    // Geriye dönük uyumluluk: Eski v1 yedeklerinde cardio / supplements / supplementLogs olmayabilir
    const sanitizedCardio = Array.isArray(cardio)
      ? cardio
          .filter((c) => c && typeof c.id === 'string' && typeof c.date === 'string')
          .map((c) => ({
            id: c.id,
            type: String(c.type || 'Kardiyo').trim() || 'Kardiyo',
            durationMin: Math.max(1, Math.round(Number(c.durationMin) || 1)),
            distanceKm: optionalNumber(c.distanceKm),
            speedKmh: optionalNumber(c.speedKmh),
            incline: c.incline !== null && c.incline !== undefined && String(c.incline).trim() !== ''
              ? String(c.incline).trim()
              : null,
            calories: optionalNumber(c.calories) !== null ? Math.round(optionalNumber(c.calories)) : null,
            date: c.date,
            timestamp: Number.isFinite(Number(c.timestamp)) ? Number(c.timestamp) : now
          }))
      : [];

    const hasSupplementsInBackup = Array.isArray(supplements);
    const sanitizedSupplements = hasSupplementsInBackup
      ? supplements
          .filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string')
          .map((s, idx) => ({
            id: s.id,
            name: s.name.trim() || `Supplement ${idx + 1}`,
            dose: String(s.dose || '').trim(),
            order: Number.isFinite(Number(s.order)) ? Number(s.order) : idx,
            createdAt: Number.isFinite(Number(s.createdAt)) ? Number(s.createdAt) : now
          }))
      : DEFAULT_SUPPLEMENTS.map((s) => ({ ...s, createdAt: now }));

    const sanitizedSupplementLogs = Array.isArray(supplementLogs)
      ? supplementLogs
          .filter((l) => l && typeof l.date === 'string' && typeof l.supplementId === 'string')
          .map((l) => ({
            id: typeof l.id === 'string' && l.id ? l.id : `${l.date}__${l.supplementId}`,
            date: l.date,
            supplementId: l.supplementId,
            supplementName: String(l.supplementName || 'Supplement'),
            dose: String(l.dose || ''),
            taken: true,
            timestamp: Number.isFinite(Number(l.timestamp)) ? Number(l.timestamp) : now
          }))
      : [];

    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      ...(settings && typeof settings === 'object' ? settings : {}),
      seeded: true,
      supplementsSeeded: true
    };

    const db = await open();
    const tx = db.transaction(
      ['days', 'exercises', 'sets', 'settings', 'cardio', 'supplements', 'supplementLogs'],
      'readwrite'
    );
    tx.objectStore('days').clear();
    tx.objectStore('exercises').clear();
    tx.objectStore('sets').clear();
    tx.objectStore('settings').clear();
    tx.objectStore('cardio').clear();
    tx.objectStore('supplements').clear();
    tx.objectStore('supplementLogs').clear();

    for (const d of sanitizedDays) tx.objectStore('days').put(d);
    for (const e of sanitizedExercises) tx.objectStore('exercises').put(e);
    for (const s of sanitizedSets) tx.objectStore('sets').put(s);
    for (const c of sanitizedCardio) tx.objectStore('cardio').put(c);
    for (const sup of sanitizedSupplements) tx.objectStore('supplements').put(sup);
    for (const log of sanitizedSupplementLogs) tx.objectStore('supplementLogs').put(log);
    for (const [key, value] of Object.entries(mergedSettings)) {
      tx.objectStore('settings').put({ key, value });
    }

    await txDone(tx);

    return {
      daysCount: sanitizedDays.length,
      exercisesCount: sanitizedExercises.length,
      setsCount: sanitizedSets.length,
      cardioCount: sanitizedCardio.length,
      supplementsCount: sanitizedSupplements.length,
      supplementLogsCount: sanitizedSupplementLogs.length
    };
  }

  async function clearAllAndReset() {
    const db = await open();
    const tx = db.transaction(
      ['days', 'exercises', 'sets', 'settings', 'cardio', 'supplements', 'supplementLogs'],
      'readwrite'
    );
    tx.objectStore('days').clear();
    tx.objectStore('exercises').clear();
    tx.objectStore('sets').clear();
    tx.objectStore('settings').clear();
    tx.objectStore('cardio').clear();
    tx.objectStore('supplements').clear();
    tx.objectStore('supplementLogs').clear();
    await txDone(tx);
    await seedDefaults();
    await seedDefaultSupplements();
  }

  return {
    init,
    getAllState,
    saveSetting,
    addDay,
    deleteDay,
    addExercise,
    deleteExercise,
    addSet,
    deleteSet,
    addCardio,
    deleteCardio,
    addSupplement,
    updateSupplement,
    deleteSupplement,
    toggleSupplementLog,
    exportAllData,
    importAllData,
    clearAllAndReset
  };
})();
