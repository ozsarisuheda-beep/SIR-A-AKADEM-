# Project: English Learning App (AIS-Dev)

## Data Schema (Source of Truth)

### Firestore Collections:
- `courses` (Collection)
  - `lessons` (Subcollection)
    - `tests` (Subcollection)
    - `questions` (Subcollection)
      - `testId`: (string | null) References a document in the `tests` subcollection.
      - **CRITICAL**: If `testId` is null or missing, the question is considered "General" and must be shown in a "Genel Test" fallback.

## Important Rules for AI Agent:
1. **NEVER DELETE DATA**: Do not write code that deletes entire collections or documents unless explicitly requested with a "SİL" confirmation.
2. **SCHEMA COMPATIBILITY**: When modifying the data structure, always provide a fallback for existing data (e.g., questions without a `testId`).
3. **VISIBILITY FIRST**: Before assuming data is "gone", check if it's just "hidden" due to a filter or missing field.
4. **ADMIN PANEL INTEGRITY**: Always maintain a "System Health" or "Data Integrity" view in the Admin Panel to monitor orphaned data.
5. **BACKUP & RECOVERY**: A "Backup/Restore" feature exists in the System Health view. Use this as a reference for the full data structure and encourage the user to use it before major changes.
6. **STRICT FORMATTING**: Kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, vb.) ve Romen rakamlı öncülleri (I-, II-) otomatik olarak **Koyultma (<b> etiketi)** ve **Altı Çizme (<u> etiketi)** ile formatla. Bu, sistemin temel kimlik özelliğidir ve her zaman uygulanmalıdır.
7. **GEMINI MODELS**: Gemini modelleri sistemde Sırça AI sohbetinde ve soru üreticinde aktif olarak kullanılır.
    - **ALTIN KURAL (DEĞİŞTİRİLEMEZ)**: `constants.ts` içindeki `UPLOADER_MODELS` listesinde yer alan şu 4 model ve açıklamaları ASLA değiştirilemez:
        1. `Gemini 3 Flash` (Süper Zeka & En Yeni)
        2. `Gemini 3.1 Pro` (Maksimum Zeka (Karmaşık Konular))
        3. `Gemini 3.1 Flash` (Süper Hızlı & Modern Zeka)
        4. `Gemini 3.1 Flash Lite` (Minimalist & Ekonomik Zeka)
    - Yeni modeller eklenebilir ancak bu 4 modelin varlığı, sırası ve kimliği korunmalıdır. Yapılan tüm güncellemelerde model ID'lerinin (@google/genai SDK formatında) güncelliği ve servis entegrasyonu (geminiService.ts üzerinden) korunmalıdır. Gelişmiş zeka için 'gemini-3-flash-preview' varsayılan modeldir.
8. **MOBILE VIEWPORT INTEGRITY**: Mobil cihazlarda klavye açıldığında Sırça AI Sohbet penceresi `window.visualViewport` değerlerine göre dinamik olarak boyutlandırılmalı, `position: fixed` ve `top: viewportOffsetTop` değerleri ile klavye üstünde sabitlenmeli ve input odaklandığında otomatik olarak en alta kaydırılmalıdır.
9. **AUTOFILL SUPPRESSION**: Sırça AI sohbet girişlerinde tarayıcıların otomatik doldurma çubuklarını (şifre, kart, adres) göstermemesi için `autocomplete="off"`, `name` ve `id` değerleri anonim tutulmalı, form düzeyinde engelleme uygulanmalıdır.
10. **YOUTUBE TRANSCRIPT FALLBACK**: YouTube'dan altyazı çekilirken Türkçe (tr) doğrudan bulunamazsa, mevcut dildeki altyazı (İngilizce vb.) otomatik olarak Gemini 3 Flash modeli ile doğal bir Türkçeye çevrilmeli ve kullanıcıya sunulmalıdır. Hem manuel hem de otomatik oluşturulmuş (auto-generated) altyazılar desteklenmelidir.
