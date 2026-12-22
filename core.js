// Pure logic, validation, CSV export, theme preference, and localStorage persistence for CalTrack.
// Loaded via <script src="./core.js"> in browser and require("./core.js") in Node tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.CalTrackCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const DEFAULT_TARGETS = {
    calories: 2200,
    protein: 140,
    carbs: 260,
    fat: 65,
    currentWeight: 76,
    targetWeight: "68-70",
  };

  const MEAL_CATEGORIES = [
    { key: "Sarapan", slot: "Pagi", desc: "Asupan awal hari" },
    { key: "Makan Siang", slot: "Siang", desc: "Menu utama siang" },
    { key: "Makan Malam", slot: "Malam", desc: "Pemulihan malam" },
    { key: "Camilan", slot: "Sela", desc: "Sela atau pra-latihan" },
  ];

  const VALID_CATEGORIES = new Set(MEAL_CATEGORIES.map((c) => c.key));

  const STORAGE_KEYS = {
    entries: "caltrack_entries_v1",
    targets: "caltrack_targets_v1",
    apiKey: "caltrack_gemini_key_v1",
    theme: "caltrack_theme_v1",
  };

  function todayStr(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function shiftDate(dateStr, deltaDays) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + deltaDays);
    return todayStr(dt);
  }

  function formatDateIndo(dateStr, now = new Date()) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const formatted = dt.toLocaleDateString("id-ID", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const t = todayStr(now);
    let label = formatted;
    if (dateStr === t) label = "Hari Ini";
    else if (dateStr === shiftDate(t, -1)) label = "Kemarin";
    else if (dateStr === shiftDate(t, 1)) label = "Besok";
    return { label, sub: formatted };
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeThumbUrl(url) {
    if (typeof url !== "string") return "";
    return /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(url) ? url : "";
  }

  function clampInt(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  }

  function clampFloat(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n * 10) / 10));
  }

  function normalizeTargets(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      calories: clampInt(src.calories, 800, 6000, DEFAULT_TARGETS.calories),
      protein: clampInt(src.protein, 20, 400, DEFAULT_TARGETS.protein),
      carbs: clampInt(src.carbs, 20, 800, DEFAULT_TARGETS.carbs),
      fat: clampInt(src.fat, 15, 250, DEFAULT_TARGETS.fat),
      currentWeight: clampFloat(src.currentWeight, 20, 300, DEFAULT_TARGETS.currentWeight),
      targetWeight: String(src.targetWeight || "").trim().slice(0, 20) || DEFAULT_TARGETS.targetWeight,
    };
  }

  function normalizeEntry(raw, fallbackDate) {
    const src = raw && typeof raw === "object" ? raw : {};
    const date = /^\d{4}-\d{2}-\d{2}$/.test(src.date) ? src.date : fallbackDate || todayStr();
    const category = VALID_CATEGORIES.has(src.category) ? src.category : "Camilan";
    return {
      id: String(src.id || `entry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
      date,
      category,
      name: String(src.name || "").trim().slice(0, 120),
      portion: String(src.portion || "").trim().slice(0, 80) || "1 porsi",
      calories: clampInt(src.calories, 0, 10000, 0),
      protein: clampInt(src.protein, 0, 1000, 0),
      carbs: clampInt(src.carbs, 0, 2000, 0),
      fat: clampInt(src.fat, 0, 1000, 0),
      tip: String(src.tip || "").trim().slice(0, 300),
      thumb: safeThumbUrl(src.thumb),
      isSample: Boolean(src.isSample),
      createdAt: Number.isFinite(Number(src.createdAt)) ? Number(src.createdAt) : Date.now(),
    };
  }

  function calcDayTotals(entries, dateStr) {
    const dayEntries = entries
      .filter((e) => e.date === dateStr)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    let calories = 0, protein = 0, carbs = 0, fat = 0;
    for (const e of dayEntries) {
      calories += Number(e.calories) || 0;
      protein += Number(e.protein) || 0;
      carbs += Number(e.carbs) || 0;
      fat += Number(e.fat) || 0;
    }
    return { dayEntries, calories, protein, carbs, fat };
  }

  function parseAiResponse(rawText) {
    if (typeof rawText !== "string" || !rawText.trim()) {
      throw new Error("Respons AI kosong.");
    }
    const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Format respons AI tidak valid.");
    }
    return {
      name: String(parsed.name || "Makanan").trim().slice(0, 120),
      portion: String(parsed.portion || "1 porsi").trim().slice(0, 80),
      calories: clampInt(parsed.calories, 0, 10000, 0),
      protein: clampInt(parsed.protein, 0, 1000, 0),
      carbs: clampInt(parsed.carbs, 0, 2000, 0),
      fat: clampInt(parsed.fat, 0, 1000, 0),
      tip: String(parsed.tip || "").trim().slice(0, 300),
    };
  }

  // Neutralize Excel/Sheets formula injection (=, +, -, @, tab, CR) before quoting.
  function csvCell(val) {
    let s = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function buildCsv(entries) {
    const header = [
      "Tanggal",
      "Waktu Makan",
      "Nama Makanan",
      "Porsi",
      "Kalori (kkal)",
      "Protein (g)",
      "Karbohidrat (g)",
      "Lemak (g)",
    ];
    const rows = entries.map((e) =>
      [
        csvCell(e.date),
        csvCell(e.category),
        csvCell(e.name),
        csvCell(e.portion || "1 porsi"),
        Number(e.calories) || 0,
        Number(e.protein) || 0,
        Number(e.carbs) || 0,
        Number(e.fat) || 0,
      ].join(",")
    );
    return "\uFEFF" + [header.join(","), ...rows].join("\n");
  }

  function createSampleEntries(dateStr = todayStr()) {
    const now = Date.now();
    return [
      {
        id: "sample-0",
        date: dateStr,
        category: "Sarapan",
        name: "Bubur Ayam Kuning + 1 Telur Rebus",
        portion: "1 mangkuk",
        calories: 430,
        protein: 22,
        carbs: 56,
        fat: 12,
        tip: "Pisahkan kerupuk atau cukup 1 sampai 2 keping agar kalori tetap terjaga.",
        thumb: "",
        isSample: true,
        createdAt: now - 3000,
      },
      {
        id: "sample-1",
        date: dateStr,
        category: "Makan Siang",
        name: "Nasi Ayam Bakar Lalapan",
        portion: "1 piring sedang",
        calories: 640,
        protein: 42,
        carbs: 72,
        fat: 18,
        tip: "Pilih bagian dada tanpa kulit supaya lemak tetap terkontrol.",
        thumb: "",
        isSample: true,
        createdAt: now - 2000,
      },
      {
        id: "sample-2",
        date: dateStr,
        category: "Camilan",
        name: "2 Butir Telur Rebus",
        portion: "2 butir",
        calories: 155,
        protein: 13,
        carbs: 1,
        fat: 11,
        tip: "Camilan tinggi protein yang praktis dan mengenyangkan.",
        thumb: "",
        isSample: true,
        createdAt: now - 1000,
      },
    ];
  }

  // shortcut: device-local persistence in localStorage; upgrade to Firebase/Supabase if multi-device sync is needed.
  function loadStore(storage, dateStr = todayStr()) {
    let targets = { ...DEFAULT_TARGETS };
    let entries = [];
    let apiKey = "";
    let storageAvailable = true;

    try {
      const rawTargets = storage.getItem(STORAGE_KEYS.targets);
      if (rawTargets) targets = normalizeTargets(JSON.parse(rawTargets));

      const rawEntries = storage.getItem(STORAGE_KEYS.entries);
      if (rawEntries === null) {
        entries = createSampleEntries(dateStr);
        storage.setItem(STORAGE_KEYS.entries, JSON.stringify(entries));
      } else {
        const parsed = JSON.parse(rawEntries);
        entries = Array.isArray(parsed)
          ? parsed.map((e) => normalizeEntry(e, dateStr)).filter((e) => e.name)
          : [];
      }

      apiKey = String(storage.getItem(STORAGE_KEYS.apiKey) || "").trim();
    } catch {
      storageAvailable = false;
      entries = createSampleEntries(dateStr);
    }

    return { targets, entries, apiKey, storageAvailable };
  }

  // Strips oldest thumbnails if localStorage quota is hit so food logs are never lost.
  function saveEntries(storage, entries) {
    try {
      storage.setItem(STORAGE_KEYS.entries, JSON.stringify(entries));
      return { ok: true, trimmedThumbs: false };
    } catch {
      const cloned = entries.map((e) => ({ ...e }));
      for (const e of cloned) {
        if (!e.thumb) continue;
        e.thumb = "";
        try {
          storage.setItem(STORAGE_KEYS.entries, JSON.stringify(cloned));
          return { ok: true, trimmedThumbs: true, entries: cloned };
        } catch {
          // keep stripping older thumbs until payload fits
        }
      }
      return { ok: false, trimmedThumbs: false };
    }
  }

  function saveTargets(storage, targets) {
    try {
      storage.setItem(STORAGE_KEYS.targets, JSON.stringify(targets));
      return true;
    } catch {
      return false;
    }
  }

  function saveApiKey(storage, key) {
    const clean = String(key || "").trim();
    try {
      if (clean) storage.setItem(STORAGE_KEYS.apiKey, clean);
      else storage.removeItem(STORAGE_KEYS.apiKey);
      return true;
    } catch {
      return false;
    }
  }

  function loadTheme(storage, prefersDark = false) {
    try {
      const saved = storage.getItem(STORAGE_KEYS.theme);
      if (saved === "light" || saved === "dark") return saved;
    } catch {
      // fall through to preference
    }
    return prefersDark ? "dark" : "light";
  }

  function saveTheme(storage, theme) {
    if (theme !== "light" && theme !== "dark") return false;
    try {
      storage.setItem(STORAGE_KEYS.theme, theme);
      return true;
    } catch {
      return false;
    }
  }

  return {
    DEFAULT_TARGETS,
    MEAL_CATEGORIES,
    VALID_CATEGORIES,
    STORAGE_KEYS,
    todayStr,
    shiftDate,
    formatDateIndo,
    esc,
    safeThumbUrl,
    normalizeTargets,
    normalizeEntry,
    calcDayTotals,
    parseAiResponse,
    csvCell,
    buildCsv,
    createSampleEntries,
    loadStore,
    saveEntries,
    saveTargets,
    saveApiKey,
    loadTheme,
    saveTheme,
  };
});
