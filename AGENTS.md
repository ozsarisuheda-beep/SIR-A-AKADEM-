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
    - **Sırça AI Sohbet Entegrasyonu**: Sırça AI sohbetindeki seçilen her model, arka planda tek bir modele (örn. geçici/eski modellere) indirgenmemeli veya zorla katlanmamalıdır (folding/down-scaling). Her model, kendi benzersiz SDK model kimliğiyle (`gemini-3-flash-preview`, `gemini-3.1-pro-preview`, `gemini-3.1-flash-preview`, `gemini-3.1-flash-lite`, `gemini-3.5-flash` vb.) doğrudan sunucu proxy'sine (`/api/sirca-chat`) ulaşmalı ve kendi orijinal SDK gücüyle bağımsız çalışmalıdır. Sunucu (`server.ts`) ve istemci (`geminiService.ts`) tarafındaki `normalizeModelId` fonksiyonları bu özgünlüğü tam koruyacak şekilde kodlanmış olmalıdır.
8. **MOBILE VIEWPORT INTEGRITY**: Mobil cihazlarda klavye açıldığında Sırça AI Sohbet penceresi `window.visualViewport` değerlerine göre dinamik olarak boyutlandırılmalı, `position: fixed` ve `top: viewportOffsetTop` değerleri ile klavye üstünde sabitlenmeli ve input odaklandığında otomatik olarak en alta kaydırılmalıdır.
9. **AUTOFILL SUPPRESSION**: Sırça AI sohbet girişlerinde tarayıcıların otomatik doldurma çubuklarını (şifre, kart, adres) göstermemesi için `autocomplete="off"`, `name` ve `id` değerleri anonim tutulmalı, form düzeyinde engelleme uygulanmalıdır.
10. **YOUTUBE TRANSCRIPT FALLBACK**: YouTube'dan altyazı çekilirken Türkçe (tr) doğrudan bulunamazsa, mevcut dildeki altyazı (İngilizce vb.) otomatik olarak Gemini 3 Flash modeli ile doğal bir Türkçeye çevrilmeli ve kullanıcıya sunulmalıdır. Hem manuel hem de otomatik oluşturulmuş (auto-generated) altyazılar desteklenmelidir.
11. **PWA INSTALLATION (STRICT)**: Cihazlara "Ana Ekrana Ekle" (Install App) özelliğinin sorunsuz çalışması için 4 altın kural her zaman korunmalıdır:
    - (1) **Global Prompt Yakalama**: `beforeinstallprompt` event listener React yüklenmeden önce global olarak doğrudan `index.html` içerisindeki bir `<script>` tag'i ile anında yakalanıp `window.deferredPWAInstallPrompt` değişkenine atanmalıdır.
    - (2) **Geçerli İkon Formatı**: Android/Chrome kurulum penceresini tetiklemek için `/public` dizininde `pwa-192x192.png` ve `512x512.png` ikonları gerçekten geçerli bir PNG Buffer (sharp ile vs. üretilmiş) dosya yapısına sahip orijinal PNG olarak eklenmelidir.
    - (3) **Vite-PWA & Suffix Yasağı**: `vite.config.ts` VitePWA plugin ayarlarında ikon yollarına cache karmaşasını önlemek adına versiyon suffix'i (ör: ?v=2) kesinlikle eklenmemelidir.
    - (4) **Safari (iOS) Desteği**: iOS (iPhone/iPad) Safari tarayıcısı `beforeinstallprompt` desteklemediği için özel olarak cihaz tespiti (`navigator.userAgent`) yapılmalı ve iOS kullanıcılarına özel olarak "Paylaş -> Ana Ekrana Ekle" yönergesi görsel bir Modal içinde gösterilmelidir.
    - (5) **Sunucu Cache Politikası (KRİTİK)**: `server.ts` içinde statik assetler sunulurken `index.html` için `no-store` uygulanmalıdır; fakat `manifest.webmanifest`, `sw.js` ve `registersw.js` gibi PWA kritik dosyaları için asla `no-store` veya `no-cache` uygulanmamalı, revalide edilebilir cache politikası (`public, max-age=0, must-revalidate`) ile sunulmalıdır. Aksi takdirde Chromium tabanlı tarayıcılar (başta Xiaomi/Redmi ve eski Android sürümleri olmak üzere) PWA uygunluk kriterlerini reddeder.
    - (6) **Strict MIME Types**: Sunucu düzeyinde manifest ve service worker dosyalarının MIME tipleri kesin bir şekilde (`application/manifest+json; charset=utf-8` ve `application/javascript; charset=utf-8`) `Content-Type` başlığı ile ayarlanmalıdır.
    - (7) **Agresif Kayıt (Aggressive Registration)**: Kullanıcı iframe dışında (top window) uygulamayı açtığında service worker olabildiğince erken (`index.html` içinden) agresif şekilde tescil edilmeli ve güncelliği periyodik olarak zorlanmalıdır. İndirme işlevi tüm cihazlar için bu konfigürasyonda titizlikle muhafaza edilmelidir.
12. **AI DEDEKTÖR (İTİRAF YASAĞI VE KESİNLİK EMRİ)**: Sistemin yapay zeka entegrasyonunun merkezinde (`geminiService.ts`) yer alan `auditAndFixQuestionWithAI`, `fixOptionWithAI`, `fixQuestionTextWithAI` ve `generateAuditReport` fonksiyonları Kritik Sistem Çekirdeği olarak korunmalıdır. Çoktan seçmeli soruları veya çözümleri incelerken/üretirken YZ kesinlikle "Düzeltme:", "Söz konusu soru hatalıdır", "Aslında 2400 ama 1200 verilmiş" gibi HATASINI İTİRAF EDEN metinler yazamaz. Tüm çeldiriciler benzersiz, dilbilgisi hatasız olmak zorundadır. Matematik ve Mantık sonuçları TAM SAYI ve belirtilen değişkene (A-B-C-D-E gibi tam sıralı) göre çıkacak ve mantık çöküşleri olmadan mükemmel sonuçlanacaktır. Toplu testlerin analizinde acımasız ve otoriter bir dille esprili bir Hata Raporlama ekranı oluşturularak kullanıcıya sunulmalıdır. Denetçi Butonu (Kalkan ikonu), AdminPanel test yönetim alanında her zaman mevcuttur ve koruma altındadır.
13. **MOBILE & TABLET NATIVE RESPONSIVENESS & CAPACITOR COMPATIBILITY**: Uygulamanın tüm arayüzleri cep telefonu (bütün iOS/Android modelleri), tablet ve bilgisayar ekranlarında tam uyumlu, taşma (clipping) yapmayan, kaydırması akıcı bir "Native App" (Doğal Uygulama) görünümüne sahip olmalıdır. Gelecekte Capacitor ile mobil mağazalarda (App Store, Play Store) paketleneceği ve pürüzsüz çalışması gerektiği için:
    - Ana taşmalara sebep olan `w-full` veya geniş statik genişlikler (`w-[...]`), `min-w-[...]` değerleri mobil ekranlarda (breakpoint `md` öncesi) esnek (`flex-1`, `w-auto`, max-w-full veya yüzde bazlı) hale getirilmelidir.
    - Aşırı uzun buton etiketleri, tab isimleri, buton içi yazılar kırpılmak veya kaybolmak yerine esnek sarılmalı (wrapping) ya da yatay kaydırma çubukları (`overflow-x-auto sb-hidden`) içine sarılmalıdır.
    - Mobil viewport bütünlüğü için sayfa genelinde veya ana bileşenlerde `overflow-x-hidden` konularak istenmeyen yatay kaydırmalar engellenmeli, dokunmatik hedefler (touch targets) en az `44px` boyutunda olmalıdır.
    - Tüm başlıklar, kartlar, listeler ve modal pencereler mobil odaklı kurgulanmalı, metin ve ikonlar viewport sınırlarına çarpmayacak şekilde minimum `px-4 ml-2 mr-2` gibi güvenli kenar boşlukları ile konumlandırılmalıdır.
