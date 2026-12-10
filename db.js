/**
 * ZIBAM PWA — Tamamen Çevrimdışı IndexedDB Veri Katmanı
 * Hiçbir ağ isteği veya harici servis kullanmaz.
 */

const ZibamDB = (() => {
  const DB_NAME = 'zibam_offline_db';
  const DB_VERSION = 1;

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

  function open() {
    if (dbInstance) return Promise.resolve(dbInstance);

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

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

    const tx = db.transaction(['days', 'exercises', 'settings'], 'readonly');
    const [seededRec, existingDays] = await Promise.all([
      reqToPromise(tx.objectStore('settings').get('seeded')),
      reqToPromise(tx.objectStore('days').getAll())
    ]);

    if (!seededRec && existingDays.length === 0) {
      await seedDefaults();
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

  async function getAllState() {
    const db = await open();
    const tx = db.transaction(['days', 'exercises', 'sets', 'settings'], 'readonly');

    const [days, exercises, sets, settingsList] = await Promise.all([
      reqToPromise(tx.objectStore('days').getAll()),
      reqToPromise(tx.objectStore('exercises').getAll()),
      reqToPromise(tx.objectStore('sets').getAll()),
      reqToPromise(tx.objectStore('settings').getAll())
    ]);

    days.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
    exercises.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
    sets.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));

    const settings = { ...DEFAULT_SETTINGS };
    for (const item of settingsList) {
      if (item && item.key) {
        settings[item.key] = item.value;
      }
    }

    return { days, exercises, sets, settings };
  }

  async function saveSetting(key, value) {
    const db = await open();
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ key, value });
    await txDone(tx);
  }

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

  async function exportAllData() {
    const { days, exercises, sets, settings } = await getAllState();
    return {
      app: 'ZIBAM-PWA',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        days,
        exercises,
        sets,
        settings
      }
    };
  }

  async function importAllData(payload) {
    if (!payload || typeof payload !== 'object' || !payload.data) {
      throw new Error('Geçersiz yedek dosyası formatı.');
    }

    const { days, exercises, sets, settings } = payload.data;
    if (!Array.isArray(days) || !Array.isArray(exercises) || !Array.isArray(sets)) {
      throw new Error('Yedek dosyasında gün, hareket veya set listesi eksik.');
    }

    const sanitizedDays = days
      .filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string')
      .map((d, idx) => ({
        id: d.id,
        name: d.name.trim() || `Gün ${idx + 1}`,
        order: Number.isFinite(Number(d.order)) ? Number(d.order) : idx,
        createdAt: Number.isFinite(Number(d.createdAt)) ? Number(d.createdAt) : Date.now()
      }));

    const sanitizedExercises = exercises
      .filter((e) => e && typeof e.id === 'string' && typeof e.dayId === 'string' && typeof e.name === 'string')
      .map((e, idx) => ({
        id: e.id,
        dayId: e.dayId,
        name: e.name.trim() || `Hareket ${idx + 1}`,
        order: Number.isFinite(Number(e.order)) ? Number(e.order) : idx,
        createdAt: Number.isFinite(Number(e.createdAt)) ? Number(e.createdAt) : Date.now()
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
        timestamp: Number.isFinite(Number(s.timestamp)) ? Number(s.timestamp) : Date.now()
      }));

    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      ...(settings && typeof settings === 'object' ? settings : {}),
      seeded: true
    };

    const db = await open();
    const tx = db.transaction(['days', 'exercises', 'sets', 'settings'], 'readwrite');
    tx.objectStore('days').clear();
    tx.objectStore('exercises').clear();
    tx.objectStore('sets').clear();
    tx.objectStore('settings').clear();

    for (const d of sanitizedDays) tx.objectStore('days').put(d);
    for (const e of sanitizedExercises) tx.objectStore('exercises').put(e);
    for (const s of sanitizedSets) tx.objectStore('sets').put(s);
    for (const [key, value] of Object.entries(mergedSettings)) {
      tx.objectStore('settings').put({ key, value });
    }

    await txDone(tx);

    return {
      daysCount: sanitizedDays.length,
      exercisesCount: sanitizedExercises.length,
      setsCount: sanitizedSets.length
    };
  }

  async function clearAllAndReset() {
    const db = await open();
    const tx = db.transaction(['days', 'exercises', 'sets', 'settings'], 'readwrite');
    tx.objectStore('days').clear();
    tx.objectStore('exercises').clear();
    tx.objectStore('sets').clear();
    tx.objectStore('settings').clear();
    await txDone(tx);
    await seedDefaults();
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
    exportAllData,
    importAllData,
    clearAllAndReset
  };
})();
