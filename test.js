const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const Core = require("./core.js");

function makeMemoryStorage(quotaBytes = Infinity) {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      const s = String(v);
      if (s.length > quotaBytes) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      map.set(k, s);
    },
    removeItem(k) { map.delete(k); },
  };
}

// 1. Date helpers
assert.strictEqual(Core.shiftDate("2026-03-01", -1), "2026-02-28");
assert.strictEqual(Core.shiftDate("2026-12-31", 1), "2027-01-01");
assert.strictEqual(Core.formatDateIndo("2026-12-22", new Date(2026, 11, 22)).label, "Hari Ini");
assert.strictEqual(Core.formatDateIndo("2026-12-21", new Date(2026, 11, 22)).label, "Kemarin");

// 2. Security: HTML escape & thumbnail allowlist
assert.strictEqual(Core.esc(`<img src="x" onerror='alert(1)'>`), "&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt;");
assert.strictEqual(Core.safeThumbUrl("javascript:alert(1)"), "");
assert.strictEqual(Core.safeThumbUrl(`data:image/jpeg;base64,abc" onerror="alert(1)`), "");
assert.strictEqual(Core.safeThumbUrl("data:image/jpeg;base64,ABC123+/="), "data:image/jpeg;base64,ABC123+/=");

// 3. Validation & clamping
const entry = Core.normalizeEntry({
  name: "  Nasi Goreng  ",
  category: "InvalidCat",
  calories: -500,
  protein: 25.6,
  carbs: "NaN",
  fat: 99999,
  thumb: "javascript:bad",
}, "2026-12-22");
assert.strictEqual(entry.name, "Nasi Goreng");
assert.strictEqual(entry.category, "Camilan");
assert.strictEqual(entry.calories, 0);
assert.strictEqual(entry.protein, 26);
assert.strictEqual(entry.carbs, 0);
assert.strictEqual(entry.fat, 1000);
assert.strictEqual(entry.thumb, "");

const targets = Core.normalizeTargets({ calories: 100, protein: -5, currentWeight: -10 });
assert.strictEqual(targets.calories, 800);
assert.strictEqual(targets.protein, 20);
assert.strictEqual(targets.currentWeight, 20);

// 4. AI response parsing (including accidental markdown fences)
const ai = Core.parseAiResponse('```json\n{"name":"Sate Ayam","portion":"10 tusuk","calories":480.4,"protein":36,"carbs":22,"fat":-5,"tip":"Kurangi bumbu kacang"}\n```');
assert.strictEqual(ai.name, "Sate Ayam");
assert.strictEqual(ai.calories, 480);
assert.strictEqual(ai.fat, 0);

// 5. CSV formula injection prevention + BOM
const csv = Core.buildCsv([
  { date: "2026-12-22", category: "Sarapan", name: '=CMD|" /C calc"!A0', portion: "+1 porsi", calories: 100, protein: 5, carbs: 10, fat: 2 },
]);
assert.ok(csv.startsWith("\uFEFF"));
assert.ok(csv.includes(`"'=CMD|"" /C calc""!A0"`));
assert.ok(csv.includes(`"'+1 porsi"`));

// 6. Storage: first visit seeds once; clearing does NOT re-seed on reload
const store = makeMemoryStorage();
const first = Core.loadStore(store, "2026-12-22");
assert.strictEqual(first.entries.length, 3);
Core.saveEntries(store, []);
const second = Core.loadStore(store, "2026-12-22");
assert.strictEqual(second.entries.length, 0);

// 7. Theme persistence & system fallback
assert.strictEqual(Core.loadTheme(store, false), "light");
assert.strictEqual(Core.loadTheme(store, true), "dark");
Core.saveTheme(store, "dark");
assert.strictEqual(Core.loadTheme(store, false), "dark");

// 8. Storage quota fallback strips thumbnails instead of losing entries
const tinyStore = makeMemoryStorage(420);
const bigThumb = "data:image/jpeg;base64," + "A".repeat(400);
const saveRes = Core.saveEntries(tinyStore, [
  Core.normalizeEntry({ id: "1", date: "2026-12-22", category: "Sarapan", name: "Telur", calories: 150, thumb: bigThumb }),
]);
assert.strictEqual(saveRes.ok, true);
assert.strictEqual(saveRes.trimmedThumbs, true);
assert.strictEqual(saveRes.entries[0].thumb, "");

// 9. Verify inline scripts in index.html have valid JS syntax and zero em dashes (R-02)
const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
assert.strictEqual(html.includes("\u2014"), false, "Em dash found in index.html");
assert.strictEqual(fs.readFileSync(path.join(__dirname, "core.js"), "utf8").includes("\u2014"), false, "Em dash found in core.js");
const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map((m) => m[1])
  .filter((s) => s.trim());
assert.ok(inlineScripts.length >= 2);
inlineScripts.forEach((src, i) => new vm.Script(src, { filename: `index-inline-${i}.js` }));

console.log("All CalTrack core and hygiene tests passed.");
