# CalTrack

Pelacak kalori, protein, dan makro harian (mobile-first) dengan analisa foto makanan via Gemini Vision API. Tanpa build step, data tersimpan otomatis di `localStorage` perangkat.

## Hosting di GitHub Pages

1. Buat repository baru di GitHub (misalnya `caltrack`).
2. Hubungkan dan push folder ini ke GitHub:
   ```bash
   git remote add origin https://github.com/<username>/caltrack.git
   git push -u origin main
   ```
3. Buka **Settings → Pages** di repository GitHub:
   - **Source**: Deploy from a branch
   - **Branch**: `main` / `/ (root)` → klik **Save**
4. Situs akan live di `https://<username>.github.io/caltrack/`.

## Mengaktifkan Analisa Foto AI (Opsional)

Jangan pernah menaruh API Key di dalam kode/repository. Setelah situs live:
1. Buka tab **Target** di aplikasi.
2. Masukkan **Gemini API Key** dari [Google AI Studio](https://aistudio.google.com/apikey) lalu klik **Simpan**.
3. Key hanya disimpan di browser perangkatmu (`localStorage`).

## Menjalankan Test Lokal

```bash
node test.js
```
