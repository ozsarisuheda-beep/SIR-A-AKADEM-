import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  X, ZoomIn, ZoomOut, Search, Sparkles, BookOpen, Clock, Play, Pause, RotateCcw, 
  Send, Loader2, Compass, Shield, Sword, Anchor, HelpCircle, User, Bot, MapPin, 
  ChevronRight, Volume2, Info, ChevronDown, ChevronUp
} from 'lucide-react';
import { callGeminiDirect } from '../services/geminiService';
import { formatExamText } from '../lib/textUtils';
import { OTTOMAN_RULERS, CONTEMPORARY_STUDY, OttomanRuler, ContemporarySection } from '../data/KpssHistoryData';

interface KpssMapGameProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile?: any;
}

// ==========================================
// GEOGRAPHY DATA TYPES AND DATASETS (KPSS)
// ==========================================
interface GeoItem {
  id: string;
  name: string;
  category: string; // mountains, rivers, plains, plateaus, gulfs, lakes, mines, energy, massive, volcano, coast
  subType?: string; // Volcanic, Folded, Kırık/Faulted, Tectonic, Karstic, Delta, etc.
  x: number; // Percent relative x (0-100)
  y: number; // Percent relative y (0-100)
  kpssFact: string; // High-yield exam facts
  mnemonic?: string; // Mnemonics like TAKKE, vb.
}

const GEOGRAPHY_DATA: GeoItem[] = [
  // --- MOUNTAINS ---
  { id: 'mt_uyl', name: 'Erciyes Dağı', category: 'mountains', subType: 'Volcanic', x: 50, y: 55, kpssFact: 'İç Anadolu\'nun en yüksek volkanik kütlesidir. Karstik aşınım ve buzul şekilleri barındırır. Klorofil bakımından zengin Alpin çayırlar vardır.', mnemonic: 'İç Anadolu Volkanları: Kelebek Gibi Uçar Erciyes (Melendiz, Hasan, Karacadağ, Karadağ, Erciyes)' },
  { id: 'mt_agr', name: 'Ağrı Dağı', category: 'mountains', subType: 'Volcanic', x: 92, y: 40, kpssFact: 'Türkiye\'nin en yüksek dağıdır (5137m). Üzerinde Türkiye\'nin en büyük buzul örtüsü (Takke buzulu) yer alır.', mnemonic: 'Doğu Anadolu Volkanları: NeSeTeA (Nemrut, Süphan, Tendürek, Ağrı)' },
  { id: 'mt_nem', name: 'Nemrut Volkanı', category: 'mountains', subType: 'Volcanic', x: 80, y: 56, kpssFact: 'En son 1441\'de patlamıştır. Krateri üzerinde dünyanın en büyük ikinci, Türkiye\'nin en büyük krater gölü bulunur.', mnemonic: 'Krater Gölü denince Doğu Anadolu\'da Nemrut krateri akla gelir.' },
  { id: 'mt_has', name: 'Hasan Dağı', category: 'mountains', subType: 'Volcanic', x: 44, y: 58, kpssFact: 'Kapadokya peri bacalarının oluşumunda dış püskürük küller yaymış aktif görünümlü bir volkandır.', mnemonic: 'Has peri bacaları buradaki tüflerle oluştu.' },
  { id: 'mt_kul', name: 'Kula Tepeleri', category: 'mountains', subType: 'Volcanic', x: 23, y: 58, kpssFact: 'Türkiye\'nin en genç volkanik alanıdır ("Katakekaumene" / Yanık Ülke). Türkiye\'nin ilk ve tek UNESCO Jeoparkıdır.', mnemonic: 'Ege\'de tek volkan Kula\'dır.' },
  { id: 'mt_kac', name: 'Kaçkar Dağları', category: 'mountains', subType: 'Folded', x: 74, y: 22, kpssFact: 'Doğu Karadeniz kıvrım dağ kuşağıdır. Güncel sirk ve vadi buzulları taşır. Boyuna kıyı tipinin tipik örneğidir.' },
  { id: 'mt_bol', name: 'Bolkarlar & Aladağlar', category: 'mountains', subType: 'Folded', x: 48, y: 72, kpssFact: 'Torosların en yüksek kıvrım kuşağıdır. Karstik tüneller, mağaralar ve buzul gölleri bolca görülür.' },
  { id: 'mt_kaz', name: 'Kaz Dağları', category: 'mountains', subType: 'Faulted', x: 12, y: 46, kpssFact: 'Ege Bölgesi\'nin ünlü bir Horst-Graben sistemidir (Madra, Yunt, Bozdağlar, Aydın ile birlikte kırık dağdır).', mnemonic: 'Kırık Dağlar: MaYuntBozAydMente (Madra, Yunt, Bozdağlar, Aydın, Menteşe ve Nur)' },
  { id: 'mt_men', name: 'Menteşe Dağları', category: 'mountains', subType: 'Faulted', x: 16, y: 74, kpssFact: 'Menteşe yöresindeki bu kırık dağ serisi Ege\'de kıyıya PARALEL uzanan istisnadır. Bu yüzden çok fazla yağış alır.' },
  { id: 'mt_nur', name: 'Nur (Amanos) Dağları', category: 'mountains', subType: 'Faulted', x: 57, y: 82, kpssFact: 'Akdeniz\'deki tek Horst (kırık) dağdır. Kıyıya paralel uzanır, gediği Amik Grabenidir.' },

  // --- RIVERS ---
  { id: 'rv_kiz', name: 'Kızılırmak', category: 'rivers', x: 52, y: 35, kpssFact: 'Türkiye sınırları içindeki en uzun nehirdir. Sivas Kızıldağ\'dan doğar, Karadeniz\'de Bafra Deltası\'nı oluşturur.' },
  { id: 'rv_fir', name: 'Fırat Nehri', category: 'rivers', x: 73, y: 65, kpssFact: 'Türkiye\'nin su taşıma potansiyeli en yüksek akarsuyudur. Keban, Karakaya ve Atatürk barajları üzerindedir. Sınır aşan bir nehirdir.' },
  { id: 'rv_dic', name: 'Dicle Nehri', category: 'rivers', x: 84, y: 68, kpssFact: 'Hazar Gölü\'nden beslenir, Irak\'ta Fırat ile birleşip Şattülarap oluşturur. Basra körfezine dökülür.' },
  { id: 'rv_sak', name: 'Sakarya Nehri', category: 'rivers', x: 32, y: 39, kpssFact: 'En çok bölgeden geçen nehir unvanına sahiptir (İç Anadolu, Ege, Marmara, Karadeniz).' },
  { id: 'rv_mer', name: 'Meriç', category: 'rivers', x: 6, y: 22, kpssFact: 'Yunanistan sınırımızı çizer. Bulgaristan\'dan doğup Ege denizine dökülür. Sık sık taşkın yapar.' },
  { id: 'rv_cor', name: 'Çoruh Nehri', category: 'rivers', x: 80, y: 24, kpssFact: 'Dünyanın en hızlı akan nehirlerindendir. Rafting sporu yapılır. Gürcistan/Batum sınırından Karadeniz\'e dökülür.' },

  // --- PLAINS (OVALAR) ---
  { id: 'pl_cuk', name: 'Çukurova Deltası', category: 'plains', subType: 'Delta', x: 52, y: 78, kpssFact: 'Seyhan ve Ceyhan nehirlerinin oluşturduğu Türkiye\'nin en büyük delta ovasıdır. Alüvyal toprakları sayesinde yılda birden çok ürün alınır.' },
  { id: 'pl_baf', name: 'Bafra Ovası', category: 'plains', subType: 'Delta', x: 55, y: 20, kpssFact: 'Kızılırmak\'ın taşıdığı alüvyonlarla Karadeniz\'de inşa ettiği delta ovasıdır. Tütün ve çeltik tarımı yaygındır.' },
  { id: 'pl_car', name: 'Çarşamba Ovası', category: 'plains', subType: 'Delta', x: 60, y: 21, kpssFact: 'Yeşilırmak\'ın oluşturduğu delta ovasıdır. Fındık ve mısır tarımı yoğundur.' },
  { id: 'pl_kon', name: 'Konya Ovası', category: 'plains', subType: 'Tectonic', x: 42, y: 62, kpssFact: 'Türkiye\'nin en geniş tabanlı çöküntü (tektonik) kapalı havza ovasıdır. En az yağış alan yerlerdendir. Obruk tehlikesi yüksektir.' },
  { id: 'pl_aci', name: 'Acıpayam Ovası', category: 'plains', subType: 'Karstic', x: 21, y: 68, kpssFact: 'Akdeniz\'deki karstik polye ovasıdır. Karstik kireçli topraklardan oluştuğu için verimi sulamaya bağlıdır.', mnemonic: 'Karstik Ovalar şifresi: TAKKE (Tefenni, Acıpayam, Korkuteli, Kestel, Elmalı)' },
  { id: 'pl_cor', name: 'Korkuteli Ovası', category: 'plains', subType: 'Karstic', x: 26, y: 70, kpssFact: 'Antalya arkasındaki karstik yapıdadır. Yaz kuraklığı belirgindir.', mnemonic: 'TAKKE\'nin K harfi Korkuteli\'dir.' },

  // --- PLATEAUS (PLATOLAR) ---
  { id: 'pt_teke', name: 'Teke Platosu', category: 'plateaus', subType: 'Karstic', x: 28, y: 76, kpssFact: 'Kalker yapılı karstik platodur. Toprak sızdırması fazladır, su sıkıntısı yaşanır. Nüfus çok seyrektir. Kıl keçisi besiciliği yaygındır.', mnemonic: 'Teke ve Taşeli; Türkiye\'nin en seyrek nüfuslu karstik kaplı platolarıdır.' },
  { id: 'pt_tas', name: 'Taşeli Platosu', category: 'plateaus', subType: 'Karstic', x: 38, y: 78, kpssFact: 'Karstik aşınım yüzeyidir. Ulaşım zor, tarım kısıtlıdır. Karstik mağaralar yaygındır.' },
  { id: 'pt_erz', name: 'Erzurum-Kars Platosu', category: 'plateaus', subType: 'Volcanic', x: 84, y: 32, kpssFact: 'Lav örtüsü (volkanik) platosudur. Çernezyom (kara toprak) barındırır. Yaz yağışları sayesinde mera hayvancılığı (büyükbaş) yapılır.', mnemonic: 'Yaz yağışı, Çernezyom, Büyükbaş = Erzurum-Kars-Ardahan.' },
  { id: 'pt_hay', name: 'Haymana Platosu', category: 'plateaus', subType: 'Tectonic', x: 38, y: 48, kpssFact: 'İç Anadolu\'daki yatay duruşlu aşınım düzlüğü platosudur (küçükbaş hayvancılık dendiğinde İç Anadolu platoları akla gelir).' },
  { id: 'pt_cat', name: 'Çatalca-Kocaeli Platosu', category: 'plateaus', subType: 'Aşınım', x: 19, y: 22, kpssFact: 'Türkiye\'nin en alçak aşınım düzlüğü platosudur. Beşeri faaliyetler, Sanayileşme ve nüfus yoğunluğu en yüksek platodur.' },

  // --- LAKES (GÖLLER) ---
  { id: 'lk_van', name: 'Van Gölü', category: 'lk_golu', subType: 'Volcanic-Tectonic Barrier', x: 87, y: 50, kpssFact: 'Türkiye\'nin en büyük gölüdür. Suları sodalıdır (inci kefali yaşar). Karma yapılıdır (Nemrut volkanik lav seti ve tektonik çöküntü).' },
  { id: 'lk_tuz', name: 'Tuz Gölü', category: 'lk_golu', subType: 'Tectonic', x: 44, y: 53, kpssFact: 'Türkiye\'nin en sığ tektonik gölüdür. Yazın buharlaşma ile alanı en çok küçülen göldür. Tuz üretimi yapılır.' },
  { id: 'lk_sal', name: 'Salda Gölü', category: 'lk_golu', subType: 'Karstic', x: 22, y: 71, kpssFact: 'Göller Yöresindeki karstik derin göldür. Beyaz magnezyen kumları nedeniyle "Türkiye\'nin Maldivleri" olarak anılır.' },

  // --- MINES & ENERGY ---
  { id: 'mn_bor', name: 'Seyitgazi / Bor', category: 'mines', subType: 'Boron', x: 28, y: 46, kpssFact: 'Dünya bor rezervinin %70\'inden fazlası Türkiye\'dedir. Kırka (Eskişehir), Kestelek, Bigadiç havzasındadır.' },
  { id: 'mn_bak', name: 'Murgul / Bakır', category: 'mines', subType: 'Copper', x: 80, y: 18, kpssFact: 'Artvin Murgul, Elazığ Maden, Kastamonu Küre ile birlikte bakırın çıkarıldığı en önemli merkezlerin başında gelir.', mnemonic: 'Bakır çıkarılan yerler şifresi: Kader (Kastamonu, Artvin, Diyarbakır, Elazığ, Rize)' },
  { id: 'mn_dem', name: 'Divriği / Demir', category: 'mines', subType: 'Iron', x: 68, y: 45, kpssFact: 'Sivas Divriği ve Malatya Hekimhan Türkiye\'nin en büyük demir maden yataklarıdır. Karabük ve Ereğli fabrikalarına taşınır.' },
  { id: 'en_zon', name: 'Zonguldak / Taşkömürü', category: 'energy', subType: 'Coal', x: 38, y: 22, kpssFact: 'Paleozoik (1.Jeolojik Zaman) arazisidir. Çatalağzı Termik Santralinde elektrik üretimine ve Demir-Çelik eritilmesine hizmet eder.' },
  { id: 'en_sar', name: 'Sarayköy / Jeotermal', category: 'energy', subType: 'Geothermal', x: 18, y: 64, kpssFact: 'Kırıklı (fay) fay hatlarından çıkan buhar enerjisidir. İlk Jeotermal santral Denizli Sarayköy\'e kurulmuştur.' },
  { id: 'en_akk', name: 'Akkuyu / Nükleer', category: 'energy', subType: 'Nuclear', x: 44, y: 81, kpssFact: 'Türkiye\'nin ilk nükleer enerji santralidir. Su kaynağı ve deprem riski düşük olduğu için Mersin kıyısı seçilmiştir.' },

  // --- MASIF lands ---
  { id: 'ms_yil', name: 'Yıldız Dağları Masifi', category: 'massive', x: 9, y: 16, kpssFact: '1. Jeolojik zamanda oluşmuş yaşlı sert kütledir. Deprem riski çok düşüktür. Karstik ve volkanik hareketlilik barındırmaz.' },
  { id: 'ms_men', name: 'Menteşe Masifi', category: 'massive', x: 14, y: 70, kpssFact: 'Ege\'nin yaşlı temel kaya kuşağıdır. Sert yapısı fay kırılmalarıyla Hors-Grabenleşmiştir.' },
  { id: 'ms_bit', name: 'Bitlis Masifi', category: 'massive', x: 82, y: 55, kpssFact: 'Doğu Anadolu\'nun en sağlam yaşlı metamorfik kütlesidir. Sıkışan levhalar arasında yüksek blok kalmıştır.' },

  // --- COAST TYPES ---
  { id: 'ct_eni', name: 'Enine Kıyı Tipi (Ege)', category: 'coast', x: 10, y: 60, kpssFact: 'Dağların kıyıya DİK uzandığı Ege kıyılarıdır. Kıyı çok girintili çıkıntılıdır, doğal liman, koy, körfez boldur. Kıta sahanlığı geniştir.' },
  { id: 'ct_boy', name: 'Boyuna Kıyı Tipi (Karadeniz)', category: 'coast', x: 50, y: 18, kpssFact: 'Dağların kıyıya PARALEL uzandığı kıyılardır. Falezler (yalıyar) yaygındır, dalga aşınımı fazladır, kıta sahanlığı dardır.' },
  { id: 'ct_dal', name: 'Dalmaçya Kıyı (Kaş-Fethiye)', category: 'coast', x: 23, y: 78, kpssFact: 'Antalya Kaş kıyılarıdır. Kıyıya paralel uzanan dağların deniz yükselmesiyle sular altında kalarak adacıklara dönüşmesi şeklidir.' },
  { id: 'ct_ria', name: 'Ria Kıyı (Boğazlar)', category: 'coast', x: 17, y: 25, kpssFact: 'Eski akarsu vadilerinin deniz suları altında kalmasıyla oluşur. İstanbul Boğazı, Çanakkale Boğazı, Haliç ve Gökova riadır.' },

  // --- NEW HIGH YIELD MINES (Krom, Boksit) ---
  { id: 'mn_chr', name: 'Elazığ Guleman (Krom)', category: 'mines', subType: 'Chromium', x: 74, y: 58, kpssFact: 'Türkiye krom madeni bakımından dünya liderleri arasındadır. Elazığ Guleman en önemli yataktır. Antalya ve Elazığ Ferrokrom fabrikalarında işlenir.' },
  { id: 'mn_bxt', name: 'Seydişehir (Boksit / Alüminyum)', category: 'mines', subType: 'Bauxite', x: 30, y: 73, kpssFact: 'Boksit, hafif sanayinin vazgeçilmezi olan alüminyum madeninin hammaddesidir. Konya Seydişehir tesislerinde üretilir ve işlenir.' },

  // --- NEW HIGH YIELD ENERGY SOURCES (Linyit, Doğalgaz) ---
  { id: 'en_lng', name: 'Manisa Soma (Linyit)', category: 'energy', subType: 'Lignite', x: 19, y: 56, kpssFact: 'Linyit kömürü 3. jeolojik zamanda oluşmuş, hemen her bölgemizde çıkarılan kalorisi düşük kömürdür. Soma Termik santrali çok ünlüdür.' },
  { id: 'en_kir', name: 'Hamitabat (Doğalgaz)', category: 'energy', subType: 'Natural Gas', x: 11, y: 16, kpssFact: 'Türkiye doğalgazda dışa bağımlıdır ancak Kırklareli Hamitabat Termik Santralinde ithal gazla elektrik üretilir.' },

  // --- NEW HIGH YIELD PLATEAUS ---
  { id: 'pt_cih', name: 'Cihanbeyli Platosu', category: 'plateaus', subType: 'Tectonic', x: 42, y: 54, kpssFact: 'İç Anadolu bölgesinde yer alır. Türkiye\'nin "Tahıl Ambarı" ovaları çevresinde yatay duruşlu bir aşınım düzlüğü platosudur.' },
  { id: 'pt_boz', name: 'Bozok Platosu', category: 'plateaus', subType: 'Tectonic', x: 50, y: 46, kpssFact: 'Yozgat çevresindedir. Volkanik değil yatay duruşludur. Küçükbaş hayvancılık, tiftik keçisi yetiştiriciliği ve buğday tarımı yaygındır.' },

  // --- NEW HIGH YIELD LAKES ---
  { id: 'lk_bey', name: 'Beyşehir Gölü', category: 'lk_golu', subType: 'Karma (Karstik-Tektonik)', x: 28, y: 69, kpssFact: 'Türkiye\'nin en büyük tatlı su gölüdür. Göller Yöresindeki bu gölün gidegeni (çarşamba suyu) olduğu için suları tatlıdır ve balıkçılık yapılır.' },
  { id: 'lk_tor', name: 'Tortum Gölü (Heyelan Set)', category: 'lk_golu', subType: 'Heyelan Set', x: 80, y: 31, kpssFact: 'Erzurum\'da Tortum Çayı üzerinde oluşan meşhur bir heyelan set gölüdür. Bir heyelan sonucunda vadinin önünün kapanmasıyla meydana gelmiştir.' }
];

// ==========================================
// HISTORY DATA TYPES AND DATASETS (KPSS)
// ==========================================
interface Battle {
  id: string;
  name: string;
  year: number;
  commanderA: string; // Ottoman / Turkish Side
  commanderB: string; // Opponent
  factionA: string;
  factionB: string;
  mapCoords: { x: number; y: number };
  causes: string[];
  consequences: string[];
  sultanQuote: string;
  gridTerrain: string[][]; // 10x8 tile layout
  initialA: BattleUnit[];
  initialB: BattleUnit[];
  era: 'Kuruluş' | 'Yükselme' | 'Klasik' | 'Milli Mücadele' | 'Çağdaş Dünya';
}

interface BattleUnit {
  id: string;
  name: string;
  type: 'cavalry' | 'infantry' | 'artillery' | 'general' | 'enemy_heavy' | 'enemy_foot' | 'enemy_general';
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  faction: 'A' | 'B';
  alive: boolean;
  initials: string;
}

// KPSS custom helper functions for Battle metadata
const getBattleLeader = (bat: Battle): string => {
  const id = bat.id.toLowerCase();

  switch (id) {
    // İlk Türk Devletleri (Hun / Göktürk / Uygur / Abbasiler)
    case 'paiteng':
      return "Hun Devleti / Mete Han Dönemi";
    case 'gobi':
      return "Hun Devleti / Mete Han Dönemi";
    case 'talas':
      return "Abbasiler & Karluklar Dönemi";

    // Büyük Selçuklu ve Anadolu Selçuklu Devleti
    case 'dandanakana':
      return "Tuğrul & Çağrı Bey Dönemi";
    case 'pasinler':
      return "Tuğrul Bey Dönemi (İlk Selçuklu-Bizans)";
    case 'malazgirt':
      return "Sultan Alparslan Dönemi (Anadolu'nun Kapısı)";
    case 'katvan':
      return "Sultan Sencer Dönemi (Büyük Selçuklu Akıbeti)";
    case 'miryokefalon':
      return "II. Kılıç Arslan Dönemi";
    case 'yassicemen':
      return "I. Alâeddin Keykubad Dönemi";
    case 'kosedag':
      return "II. Gıyaseddin Keyhüsrev Dönemi";

    // Osmanlı Devleti - Kuruluş Dönemi
    case 'koyunhisar':
      return "Osman Bey Dönemi (Bapheus)";
    case 'dimbos':
      return "Osman Bey Dönemi (Sınır Genişlemesi)";
    case 'pelekanon':
      return "Orhan Bey Dönemi (Maltepe)";
    case 'sazlidere':
      return "I. Murad Dönemi (Edirne'nin Fethi)";
    case 'sirpsindigi':
      return "I. Murad Dönemi (İlk Haçlı Sırpsındığı)";
    case 'kosova1':
      return "I. Murad Dönemi (I. Kosova Meydan)";
    case 'nigbolu':
      return "Yıldırım Bayezid Dönemi (Niğbolu Haçlı Seferi)";
    case 'ankara':
      return "Yıldırım Bayezid Dönemi (Timur / Ankara Muharebesi)";
    case 'cali_bey':
      return "I. Mehmed (Çelebi) Dönemi (İlk Osmanlı-Venedik Deniz Savaşı)";
    case 'varna':
      return "II. Murad Dönemi (Varna Savaşı)";
    case 'kosova2':
      return "II. Murad Dönemi (II. Kosova)";

    // Osmanlı Devleti - Yükselme / Klasik Dönemi
    case 'feth':
      return "Fatih Sultan Mehmed Dönemi (İstanbul'un Fethi)";
    case 'otlukbeli':
      return "Fatih Sultan Mehmed Dönemi (Doğu Sınırı / Otlukbeli)";
    case 'caldiran':
      return "Yavuz Sultan Selim Dönemi";
    case 'turnadag':
      return "Yavuz Sultan Selim Dönemi (Anadolu Birliği)";
    case 'mercidabik':
      return "Yavuz Sultan Selim Dönemi (Mısır Seferi / Suriye)";
    case 'ridaniye':
      return "Yavuz Sultan Selim Dönemi (Hilafet ve Kahire)";
    case 'belgrad':
      return "Kanuni Sultan Süleyman Dönemi (Belgrad'ın Fethi)";
    case 'mohac':
      return "Kanuni Sultan Süleyman Dönemi (Mohaç)";
    case 'viyana1':
      return "Kanuni Sultan Süleyman Dönemi (I. Viyana Kuşatması)";
    case 'preveze':
      return "Kanuni Sultan Süleyman Dönemi (Barbaros Preveze)";
    case 'cerbe':
      return "Kanuni Sultan Süleyman Dönemi (Piyale Paşa Cerbe)";
    case 'zigetvar':
      return "Kanuni Sultan Süleyman Dönemi (Zigetvar / Son Sefer)";
    case 'kibris1571':
      return "II. Selim & Sokullu Mehmed Paşa Dönemi (Kıbrıs & İnebahtı)";
    case 'hacova':
      return "III. Mehmed Dönemi (Haçova)";
    case 'hotin':
      return "II. Osman (Genç Osman) Dönemi";
    case 'bagdat':
      return "IV. Murad Dönemi";
    case 'viiyana':
      return "IV. Mehmed Dönemi (II. Viyana / Avcı Mehmed)";
    case 'prut':
      return "III. Ahmed Dönemi (Lale Devri Başlangıcı)";
    case 'belgrad1739':
      return "I. Mahmut Dönemi (Belgrad Savaşları & Humbaracı Ahmet)";
    case 'cesme':
      return "III. Mustafa Dönemi (Çeşme Limanı Baskını)";
    case 'akka':
      return "III. Selim Dönemi (Nizam-ı Cedit / Cezzar Ahmed)";
    case 'navarin':
      return "II. Mahmud Dönemi (Osmanlı Donanma Yangını)";
    case 'kirim':
      return "Sultan Abdülmecid Dönemi (İlk Borçlanma / Kırım Savaşı)";
    case 'harb93':
      return "II. Abdülhamid Dönemi (93 Harbi / Gazi Osman Paşa)";
    case 'domeke':
      return "II. Abdülhamid Dönemi (Son Meydan Muharebesi)";
    case 'trablusgarp':
      return "V. Mehmed Reşad Dönemi (Trablusgarp Savaşı)";
    case 'balkan':
      return "V. Mehmed Reşad Dönemi (Balkan Savaşları)";
    case 'canakkale':
      return "V. Mehmed Reşad Dönemi (Çanakkale Savaşı / Anafartalar)";

    // Milli Mücadele Dönemi
    case 'inonu1':
      return "Milli Mücadele Dönemi (I. İnönü Zaferi)";
    case 'kutahya':
      return "Milli Mücadele Dönemi (Geri Çekiliş / Kütahya-Eskişehir)";
    case 'sakarya':
      return "Milli Mücadele Dönemi (Melhame-i Kübra / Sakarya)";
    case 'buyuktaarruz':
      return "Milli Mücadele Dönemi (Büyük Taarruz Başkomutanlık)";

    // Çağdaş Türk ve Dünya Tarihi Dönemi
    case '31_mart':
      return "II. Abdülhamid Dönemi (31 Mart Vakası)";
    case 'bab_i_ali':
      return "V. Mehmed Reşad Dönemi (Bâb-ı Âli Baskını)";
    case 'seyh_said':
      return "Mustafa Kemal Atatürk Dönemi (Şeyh Said İsyanı)";
    case 'ataturk_incidents':
      return "Mustafa Kemal Atatürk Dönemi (Dil ve Hukuk Zaferleri)";
    case 'menemen':
      return "Mustafa Kemal Atatürk Dönemi (Menemen / Kubilay Vakası)";
    case 'hatay':
      return "Tayfur Sökmen Dönemi (Hatay Cumhuriyeti 1939)";
    case 'ww2_tr':
      return "İsmet İnönü Dönemi (II. Dünya Savaşı)";
    case 'korea_war':
      return "Tahsin Yazıcı Dönemi (Kore Savaşı ve NATO)";
    case 'cyprus_1974':
      return "Bülent Ecevit & Erbakan Dönemi (Kıbrıs Harekâtı)";
    case 'cold_war':
      return "Milli Şef & Demokrat Parti Soğuk Savaş Dönemi";
    case 'cuban_missile':
      return "Cemal Gürsel & Kennedy Dönemi (Küba Buhranı)";

    default:
      return bat.commanderA + " Dönemi";
  }
};

const matchEraFilter = (bat: Battle, filter: string): boolean => {
  if (!filter || filter === 'all') return true;
  if (filter === 'İlk Türk Devletleri' || filter === 'Klasik') {
    return ['paiteng', 'gobi', 'talas', 'kursad_639'].includes(bat.id);
  }
  if (filter === 'Selçuklu Devleti') {
    return ['dandanakana', 'katvan', 'pasinler', 'malazgirt', 'miryokefalon', 'yassicemen', 'kosedag', 'serahs_1038'].includes(bat.id);
  }
  if (filter === 'Osmanlı Devleti' || filter === 'Kuruluş' || filter === 'Yükselme') {
    return !['paiteng', 'gobi', 'talas', 'kursad_639', 'dandanakana', 'katvan', 'pasinler', 'malazgirt', 'miryokefalon', 'yassicemen', 'kosedag', 'serahs_1038'].includes(bat.id) && 
           bat.era !== 'Milli Mücadele' && 
           bat.era !== 'Çağdaş Dünya';
  }
  if (filter === 'Milli Mücadele') {
    return bat.era === 'Milli Mücadele';
  }
  if (filter === 'Çağdaş Dünya') {
    return bat.era === 'Çağdaş Dünya';
  }
  return bat.era === filter;
};

const getBattleAdditionalInfo = (bat: Battle) => {
  const id = bat.id.toLowerCase();
  const n = bat.name.toLowerCase();

  let winner = "Müslüman Türk Ordusu (Büyük Zafer)";
  let treaty = "Belgeli bir antlaşma yoktur (Fetih ya da doğrudan askeri üstünlük kazanılmıştır).";

  if (id.includes("paiteng") || id.includes("pai-teng")) {
    winner = "Büyük Hun İmparatorluğu (Mete Han)";
    treaty = "Pai-Teng Antlaşması (Tarihte Çin'in vergiye bağlandığı ilk anlaşma)";
  } else if (id.includes("gobi")) {
    winner = "Beraberlik / Stratejik Bozkır Savunması";
    treaty = "Yazılı antlaşma yoktur. Hun orduları çölün derinliklerine çekilmiş ve Çin'i yıpratmıştır.";
  } else if (id.includes("talas")) {
    winner = "Karluk Türkleri & Abbasiler (Ortak Zafer)";
    treaty = "Türk-Arap dostluğu başlamış, Çin sınırlandırılmış ve Kağıt ilk kez Semerkant'ta üretilmiştir.";
  } else if (id.includes("dandanakana")) {
    winner = "Büyük Selçuklu Devleti (Tuğrul & Çağrı Beyler)";
    treaty = "Rey Kurultayı / Gazne Yıkılış Dönemi (Selçuklu resmen bağımsız bir devlet olmuştur).";
  } else if (id.includes("pasinler")) {
    winner = "Büyük Selçuklu Devleti";
    treaty = "İstanbul Antlaşması (Bizans'la yapılan ilk savaş. İstanbul camisi onarılmış, Abbasi adına hutbe okunmuştur).";
  } else if (id.includes("malazgirt")) {
    winner = "Büyük Selçuklu Devleti (Sultan Alparslan)";
    treaty = "Malazgirt Barış Antlaşması (Anadolu'nun kapıları Türklere tamamen ve kesin olarak açılmıştır).";
  } else if (id.includes("katvan")) {
    winner = "Karahitaylar (Moğollar)";
    treaty = "Antlaşma yoktur. Selçuklu Devleti ağır darbe alarak fiilen yıkılış sürecine girmiştir.";
  } else if (id.includes("miryokefalon")) {
    winner = "Anadolu Selçuklu Devleti (II. Kılıç Arslan)";
    treaty = "Bizans Tazminat Anlaşması (Anadolu'nun kesin olarak TÜRK YURDU olduğu tescillenmiş, Bizans savunmaya geçmiştir).";
  } else if (id.includes("yassıçemen")) {
    winner = "Anadolu Selçuklu Devleti";
    treaty = "Harzemşahlar Devleti yıkılmış, Selçuklu devleti Moğol tehlikesine karşı tampon bölgesini kaybetmiştir.";
  } else if (id.includes("kösedağ")) {
    winner = "İlhanlı Devleti (Moğollar)";
    treaty = "Selçuklu Moğol egemenliğine tabi oldu. Anadolu'da ikinci beylikler dönemi başladı ve Türk siyasi birliği dağıldı.";
  } else if (id.includes("koyunhisar") || id.includes("bapheus")) {
    winner = "Osmanlı Beyliği (Osman Bey')";
    treaty = "Bizans ile yapılan İLK savaş. Türk akıncıları tekfurları mağlup ederek İzmit yolunu açmıştır.";
  } else if (id.includes("palekanon") || id.includes("maltepe")) {
    winner = "Osmanlı Devleti (Orhan Bey)";
    treaty = "Palekanon Anlaşması (İznik'in fethi kesinleşmiş ve Kocaeli yarımadası Osmanlı kontrolüne geçmiştir).";
  } else if (id.includes("sazlıdere")) {
    winner = "Osmanlı Devleti (Süleyman Paşa / I. Murad)";
    treaty = "Bizans-Sırp gücü kırılmış, Edirne fethedilmiş ve derhal devletin yeni başkenti ilan edilmiştir.";
  } else if (id.includes("sırpsındığı")) {
    winner = "Osmanlı Devleti (I. Murad / Hacı İlbeyi Gece Baskını)";
    treaty = "Haçlı ordusu yok edildi. Haçlılarla yapılan ilk savaş olup balkanlarda Türk ilerleyişi kolaylaşmıştır.";
  } else if (id.includes("çirmen")) {
    winner = "Osmanlı Devleti (Balkan Akıncıları)";
    treaty = "Sırp krallığı mağlup edildi, Sırbistan vergiye bağlandı ve Makedonya kapıları tamamen açıldı.";
  } else if (id.includes("kosova1") || id.includes("kosova_i")) {
    winner = "Osmanlı Devleti (I. Murad Muzafferiyeti)";
    treaty = "İlk defa savaşta top ateşlenmiştir. Savaş sonrası I. Murad şehit edilmiş, Balkan hakimiyeti güçlenmiştir.";
  } else if (id.includes("niğbolu")) {
    winner = "Osmanlı Devleti (Yıldırım Bayezid)";
    treaty = "Halife tarafından Yıldırım'a 'Sultan-ı İklim-i Rum' unvanı verildi. Bulgaristan Osmanlı toprağı oldu.";
  } else if (id.includes("ankara")) {
    winner = "Timur İmparatorluğu (Aksak Timur)";
    treaty = "Osmanlı'da 11 yıllık 'Fetret Devri' başladı. Anadolu beylikleri bağımsızlığını geri kazandı.";
  } else if (id.includes("cali_bey") || id.includes("çalı bey")) {
    winner = "Venedik Cumhuriyeti Donanması";
    treaty = "Osmanlı tarihinin ilk deniz savaşıdır. Deniz ve taktik tecrübesizliği yüzünden kaybedilmiş, Çalı Bey şehit düşmüştür.";
  } else if (id.includes("varna")) {
    winner = "Osmanlı Devleti (II. Murad Reisliği)";
    treaty = "Haçlı ordusu imha edildi. Macaristan ve balkan beyliklerinin Osmanlı'dan kurtulma ümidi kalmadı.";
  } else if (id.includes("kosova2") || id.includes("kosova_ii")) {
    winner = "Osmanlı Devleti (II. Murad)";
    treaty = "Balkanların kesin TÜRK YURDU olduğu tescillendi. Haçlılar Türkleri balkanlardan atma ümidini kaybetti.";
  } else if (id.includes("istanbul")) {
    winner = "Osmanlı Devleti (Fatih Sultan Mehmed)";
    treaty = "Bizans yıkıldı, Orta Çağ kapandı Yeni Çağ başladı. İpek yolu kontrol altına alındı.";
  } else if (id.includes("otlukbeli")) {
    winner = "Osmanlı Devleti (Fatih Sultan Mehmed)";
    treaty = "Akkoyunlu Uzun Hasan yenildi, Doğu Anadolu bölgesi tamamen Osmanlı egemenliğine girdi.";
  } else if (id.includes("çaldıran")) {
    winner = "Osmanlı Devleti (Yavuz Sultan Selim)";
    treaty = "Safevi Şah İsmail mağlup edilerek Şii yayılma tehlikesi uzun süre engellenmiş ve Tebriz yolu açılmıştır.";
  } else if (id.includes("turnadağ")) {
    winner = "Osmanlı Devleti (Yavuz Sultan Selim Paşaları)";
    treaty = "Dulkadiroğlu beyliği ilhak edildi. Anadolu Türk Siyasi Birliği (ATSB) KESİN olarak tamamlandı.";
  } else if (id.includes("mercidabık")) {
    winner = "Osmanlı Devleti (Yavuz Sultan Selim)";
    treaty = "Memlük hükümdarı Kansu Gavri yenildi, Suriye ve Filistin toprakları Osmanlı'ya katıldı.";
  } else if (id.includes("ridaniye")) {
    winner = "Osmanlı Devleti (Yavuz Sultan Selim)";
    treaty = "Memlük devleti tarihten silindi. Halifelik, Kutsal emanetler, Baharat yolu ve Mısır hazinesi Osmanlı'ya geçti.";
  } else if (id.includes("belgrad") && !id.includes("1739")) {
    winner = "Osmanlı İmparatorluğu (Kanuni Sultan Süleyman)";
    treaty = "Belgrad fethedildi. Fatih'in kuşatıp alamadığı bu kilit yerin fethiyle Orta Avrupa kapıları açılmıştır.";
  } else if (id.includes("mohaç")) {
    winner = "Osmanlı Devleti (Kanuni Sultan Süleyman - 2 Saatlik Rekor)";
    treaty = "Macaristan krallığı yıkıldı ve Osmanlı himayesine girdi. Orta Avrupa'da Osmanlı üstünlüğü kuruldu.";
  } else if (id.includes("viyana1") || id.includes("viyana_kuşatması_i")) {
    winner = "Avusturya Savunma Odakları (Kuşatmanın Kaldırılması)";
    treaty = "Uzaklık, kış şartları ve ağır topların getirilmemesi sebebiyle ilk Viyana kuşatması neticesiz kalmıştır.";
  } else if (id.includes("preveze")) {
    winner = "Osmanlı Donanması (Barbaros Hayreddin Paşa)";
    treaty = "Akdeniz'de Haçlı donanması imha edildi ve Akdeniz resmen bir 'Türk Gölü' haline gelmiştir.";
  } else if (id.includes("cerbe")) {
    winner = "Osmanlı Donanması (Piyale Paşa ve Turgut Reis)";
    treaty = "Preveze'den sonraki en büyük deniz zaferidir. Kuzey Afrika'daki İspanyol-St.Jean şövalyeleri hakimiyeti kırıldı.";
  } else if (id.includes("zigetvar")) {
    winner = "Osmanlı İmparatorluğu (Sokullu Mehmed Paşa Komutası)";
    treaty = "Zigetvar fethedildi. Kanuni'nin son seferidir; vefatı ordu bozulmasın diye Sokullu tarafından 48 gün gizlenmiştir.";
  } else if (id.includes("kibris1571") || id.includes("kıbrıs") || id.includes("inebahtı")) {
    winner = "Kısmi Başarı (Kıbrıs Fethedildi lakin İnebahtı'da Donanma Yakıldı)";
    treaty = "Sokullu'nun meşhur sözü: 'Siz Kıbrıs'ı alarak bizim sakalımızı tıraş ettiniz; biz İnebahtı'da donanmanızı yakarak kolunuzu kestiniz.'";
  } else if (id.includes("haçova")) {
    winner = "Osmanlı Devleti (III. Mehmed - Eğri Fatihi Sancağı)";
    treaty = "Osmanlı askeri geri hizmetlilerinin (aşçı, oduncu) kazma kürekle katılmasıyla kazanılan fantastik zaferdir.";
  } else if (id.includes("hotin")) {
    winner = "Osmanlı Devleti (Kısmi Başarı / Yeniçeri İnatçılığı)";
    treaty = "Hotin Antlaşması (Genç Osman yeniçeri ocağını kaldırmak için ilk ciddi planı bu seferde yapmıştır).";
  } else if (id.includes("bağdat")) {
    winner = "Osmanlı Devleti (IV. Murad - Demir Bilek)";
    treaty = "Kasr-ı Şirin Antlaşması (Bugünkü Türkiye-İran sınırını dağlık hatlarla çizen tarihi anlaşma imzalanmıştır).";
  } else if (id.includes("viyana")) {
    winner = "Kutsal İttifak (Hristiyan Haçlı Orduları)";
    treaty = "Karlofça Antlaşması (Osmanlı İmparatorluğu tarihinde ilk defa batıda devasa toprak parçası kaybetmiştir).";
  } else if (id.includes("prut")) {
    winner = "Osmanlı Devleti (Baltacı Mehmed Paşa Kuşatması)";
    treaty = "Prut Antlaşması (Azak kalesi Osmanlı'ya geçti. Kaybedilen Karlofça topraklarını geri alma umudu doğdu).";
  } else if (id.includes("belgrad1739") || (id.includes("belgrad") && id.includes("1739"))) {
    winner = "Osmanlı İmparatorluğu (Humbaracı Ahmet Paşa Reformu)";
    treaty = "1739 Belgrad Antlaşması (Osmanlı'nın 18. yüzyıldaki son kazançlı antlaşmasıdır, Karadeniz'ın Türk gölü olduğu son kez tescillendi).";
  } else if (id.includes("çeşme")) {
    winner = "Rus İmparatorluğu (Uykuda Gece Baskını)";
    treaty = "Küçük Kaynarca Antlaşması (Kırım bağımsız oldu ve Osmanlı tarihinde ilk defa savaş tazminatı ödedi).";
  } else if (id.includes("akka")) {
    winner = "Osmanlı Devleti (82 Yaşındaki Cezzar Ahmed Paşa)";
    treaty = "El-Ariş Antlaşması (Tarihte Napolyon Bonapart'ı ilk kez yenen Osmanlı ordusu Nizam-ı Cedit olmuştur).";
  } else if (id.includes("navarin")) {
    winner = "İngiliz-Fransız-Rus Ortak Baskın Donanması";
    treaty = "Edirne Antlaşması (Osmanlı ilk defa bir tebaaya/Yunanistan'a bağımsızlık tanımak zorunda kalmıştır).";
  } else if (id.includes("kırım")) {
    winner = "Osmanlı Devleti (İngiliz ve Fransızlar Rusya'ya karşı ittifak etti)";
    treaty = "Paris Antlaşması (Osmanlı Avrupa devleti sayıldı, ancak Karadeniz'de tersane bulundurması yasaklandı).";
  } else if (id.includes("93 harbi") || id.includes("plevne")) {
    winner = "Rus Çarlığı";
    treaty = "Berlin Antlaşması (Kars, Ardahan, Batum elden çıktı. Sırbistan, Karadağ ve Romanya tamamen bağımsız oldu).";
  } else if (id.includes("dömeke")) {
    winner = "Osmanlı Devleti (Meydanda Muzaffer, Masada Mağlup)";
    treaty = "İstanbul Antlaşması (Meydanda kazanılan son meydan savaşıdır ama Girit'e özerklik verildi).";
  } else if (id.includes("trablusgarp")) {
    winner = "İtalya Krallığı";
    treaty = "Uşi Antlaşması (Kuzey Afrika'daki son toprak ve 12 Ada geçici olarak İtalya'ya bırakılmıştır).";
  } else if (id.includes("balkan")) {
    winner = "Balkan Devletleri (Bulgaristan, Yunanistan, Sırbistan)";
    treaty = "Londra ve Bükreş Antlaşmaları (Doğu ve Batı Trakya sınırı kırıldı. Edirne Enver Paşa tarafından sonradan kurtarıldı).";
  } else if (id.includes("çanakkale")) {
    winner = "Osmanlı İmparatorluğu (Geçit Vermeyen Kahramanlar)";
    treaty = "Liman von Sanders & Çanakkale Savunması (Rusya'ya yardım gitmediği için Çarlık rejimi yıkılmış, I. Dünya savaşı uzamıştır).";
  } else if (id.includes("inönü") || id.includes("i. inönü") || id.includes("ii. inönü")) {
    winner = "TBMM Düzenli Orduları (Miralay İsmet Bey Altında)";
    treaty = "Moskova Dostluk Antlaşması & Londra Konferansı (TBMM'nin askeri başarısı siyasi diplomasiye dönüşmüştür).";
  } else if (id.includes("kütahya")) {
    winner = "Yunan Krallığı Ordusu";
    treaty = "Antlaşma yoktur. TBMM düzenli ordusu Sakarya nehrinin doğusuna çekilmiş ve meclis Kayseri tartışmaları yapmıştır.";
  } else if (id.includes("sakarya")) {
    winner = "TBMM Türk Ordusu (Mustafa Kemal - Melhame-i Kübra)";
    treaty = "Kars Antlaşması (Doğu Sınırı Sıfırlandı) & Ankara Antlaşması (Fransa TBMM'yi tanıyan ilk İtilaf devleti oldu).";
  } else if (id.includes("taarruz") || id.includes("büyük taarruz")) {
    winner = "TBMM Türk Ordusu (Başkomutan Mustafa Kemal'in Orduları)";
    treaty = "Mudanya Ateşkes Antlaşması (Diplomasi yoluyla İstanbul ve Doğu Trakya savaşsız kurtarılmış, Lozan yolu açılmıştır).";
  } else if (id.includes("31_mart")) {
    winner = "Meşrutiyet Yanlısı Hareket Ordusu & TBMM Kararı";
    treaty = "II. Abdülhamid'in tahttan indirilmesi (Böylece padişah meclis kararı vasıtasıyla ilk kez görevden el çektirilmiştir).";
  } else if (id.includes("bab_i_ali")) {
    winner = "Enver Bey & Talat Bey (İttihat ve Terakki Cemiyeti)";
    treaty = "Hükümet darbesiyle Kâmil Paşa'nın istifaya zorlanması ve İttihatçıların ülke yönetiminde sarsılmaz diktatörlük dönemi.";
  } else if (id.includes("seyh_said")) {
    winner = "Türkiye Cumhuriyeti Ordusu (İstiklal Alayları)";
    treaty = "Takrir-i Sükun Kanunu & İstiklal Mahkemeleri yargılamaları vasıtasıyla asilerin idamı ve Şark bölgesinde asayişin teşkili.";
  } else if (id.includes("ataturk_incidents")) {
    winner = "Türkiye Cumhuriyeti Adalet ve Dil Diplomatları";
    treaty = "Lahey Adalet Divanı Bozkurt-Lotus Kararı (Mahmut Esat Bozkurt'un zaferi) & Vagon-Li millileştirme kararları.";
  } else if (id.includes("menemen")) {
    winner = "Türkiye Cumhuriyeti Kamu Düzeni ve Anayasal Rejimi";
    treaty = "Divan-ı Harp Yargılamaları (Kubilay Vakası sonrası bölgede sıkıyönetim ilan edilmiş, Cumhuriyet asileri cezalandırılmıştır).";
  } else if (id.includes("hatay")) {
    winner = "Türkiye Cumhuriyeti & Hatay Meclisi (Aktif Diplomasi)";
    treaty = "23 Haziran 1939 Ankara Antlaşması (Fransa ile imzalanmış, Hatay'ın Türkiye topraklarına katılımını resmileştirmiştir).";
  } else if (id.includes("ww2_tr")) {
    winner = "Türkiye Cumhuriyeti (Aktif Tarafsızlık Başarısı)";
    treaty = "Yalta Konferansı kararlarına göre Birleşmiş Milletler'e (BM) kurucu üye olarak kabul edilmek.";
  } else if (id.includes("korea_war")) {
    winner = "Birleşmiş Milletler Koalisyonu & Türk Şimal Yıldızı Tugayı";
    treaty = "1953 Kore Panmunjom Ateşkes Antlaşması (Türkiye savaşa girmesi sayesinde 1952'de NATO üyeliğiyle ödüllendirilmiştir).";
  } else if (id.includes("cyprus_1974")) {
    winner = "Türk Silahlı Kuvvetleri (Kıbrıs Barış Gücü)";
    treaty = "Cenevre Deklarasyonu (Kıbrıs'ta iki otonom yönetimin tescili) & sonrasında KKTC ilanı.";
  } else if (id.includes("cold_war")) {
    winner = "Demokratik Türkiye Devleti (Stalinist Baskıyı Aşma Diplomasisi)";
    treaty = "Truman Doktrini Kanunu & Marshall Ortak İktisadi Kalkınma Antlaşması (Türkiye'nin Batı Blokunda yer edinmesi).";
  } else if (id.includes("cuban_missile")) {
    winner = "Uluslararası Kamuoyu (Süper Güçlerin Gizli Mutabakatı)";
    treaty = "Kennedy-Kruşçev Gizli Antlaşması (Küba'daki Sovyet füzelerine karşılık İzmir Çiğli'deki ABD Jüpiter füzelerinin sökülmesi).";
  } else if (id.includes("kursad_639")) {
    winner = "Çin Tang Hanedanlığı Saray Muhafızları (Kısmi Yenilgi)";
    treaty = "Yazılı antlaşma yoktur. Ancak <b><u>Kür Şad İhtilali</b></u> Türk boylarında <b><u>bağımsızlık meşalesini</b></u> tutuşturmuş ve akabinde Kutluk (II. Göktürk) Devleti kurulmuştur.";
  } else if (id.includes("serahs_1038")) {
    winner = "Büyük Selçuklu Kurucu Beyliği (Tuğrul ve Çağrı Beyler)";
    treaty = "<b><u>Serahs Savaşı</b></u> ile Gazneliler ağır mağlubiyet almış, Tuğrul Bey Nişabur'da <b><u>kendi adına ilk hutbeyi okutarak</b></u> bağımsızlığın kurumsal adımını atmıştır.";
  } else if (id.includes("plosnik_1387")) {
    winner = "Sırp ve Boşnak Birleşik Krallık Ordusu";
    treaty = "Osmanlı'nın balkanlardaki <b><u>ilk büyük yenilgisidir</b></u>. Bu galibiyet Haçlıları cesaretlendirmiş ve <b><u>I. Kosova Savaşı</b></u>'na giden büyük ittifakın kıvılcımını yakmıştır.";
  } else if (id.includes("irakeyn_1534")) {
    winner = "Osmanlı İmparatorluğu (Kanuni Sultan Süleyman)";
    treaty = "<b><u>Irakeyn Seferi</b></u> neticesinde Bağdat Osmanlı eline geçmiş ve <b><u>Bağdat'ın fethiyle</b></u> ilk kez Irak bölgesi imparatorluk sınırına dahil edilmiştir.";
  } else if (id.includes("zenta_1697")) {
    winner = "Avusturya İmparatorluğu (Prens Eugene de Savoie)";
    treaty = "<b><u>Zenta Muharebesi</b></u> Osmanlı'nın balkanlarda aldığı en sarsıcı mağlubiyetlerdendir. Sadrazam Elmas Mehmed Paşa şehit olmuş ve savaştan sonra <b><u>Karlofça Antlaşması</b></u>'nı kabul etmek kaçınılmaz hale gelmiştir.";
  } else if (id.includes("petervaradin_1716")) {
    winner = "Avusturya Habsburg Ordusu";
    treaty = "Sadrazam Silahdar (Şehit) Ali Paşa'nın taarruzu başarısız olmuş, Belgrad elden çıkmış ve bu hezimet Osmanlı'yı barışa zorlayarak <b><u>Pasarofça Antlaşması ve Lale Devri</b></u>'ne götürmüştür.";
  } else if (id.includes("nezip_1839")) {
    winner = "Kavalalı İbrahim Paşa (Mısır Eyalet Güçleri)";
    treaty = "Valisi karşısında ordusu yok olan padişah II. Mahmud kederinden vefat etmiş, tahta geçen Abdülmecid Avrupalıların desteğini kapmak için <b><u>Tanzimat Fermanı (1839)</b></u> fermanını ilan etmiştir.";
  } else if (id.includes("basmaci_1921")) {
    winner = "Bolşevik Sovyet Kızıl Ordusu (Kısmi Başarı)";
    treaty = "Müstakil Türkistan davasını güden <b><u>Basmacı Hareketi</b></u>, liderlerin bölünmesi ve Enver Paşa'nın Tacikistan'da kahramanca şehit düşmesiyle zayıflamıştır.";
  } else if (id.includes("great_depression_1929")) {
    winner = "Korumacı Yerli Piyasa (Türk Ekonomisi Başarısı)";
    treaty = "Türkiye bu büyük buhrana karşı <b><u>Devletçilik</b></u> ilkesini benimsemiş, takas (barter) ve clearing sistemini devreye sokmuş ve <b><u>Milli İktisat ve Tasarruf Cemiyeti</b></u>'ni kurarak yerli üretimi perçinlemiştir.";
  } else if (id.includes("pearl_harbor_1941")) {
    winner = "Japon İmparatorluk Hava Kuvvetleri (Taktiksel Baskın)";
    treaty = "Baskın sonrası ABD, II. Dünya Savaşı'na fiilen katılmış, 1943 <b><u>Kahire</b></u> ve 1945 <b><u>Yalta konferansları</b></u> ile savaşı sonlandıracak müttefik stratejileri şekillenmiştir.";
  } else if (id.includes("stalingrad_1942")) {
    winner = "Sovyet Sosyalist Cumhuriyetler Birliği Kızıl Ordusu";
    treaty = "Nazi Almanyası'nın doğudaki ilerleyişi kesin olarak durdurulmuştur. II. Dünya Savaşı'nın en büyük <b><u>kanlı dönüm noktası</b></u> olarak kabul edilir, Alman 6. Ordusu imha edilmiştir.";
  } else if (id.includes("bandung_1955")) {
    winner = "Bağlantısızlar Hareketi (Nehru, Tito ve Abdünnasır)";
    treaty = "Asya ve Afrika'dan sömürgeden yeni çıkan 29 ülke bir araya gelmiş, emperyalizme karşı <b><u>silahsızlanma ve barış içinde bir arada yaşama</b></u> ilkelerini tescillemiştir.";
  } else if (id.includes("suez_crisis_1956")) {
    winner = "Mısır Diplomatik Başarısı (Kanal Kamulaştırıldı)";
    treaty = "Mısır'a saldıran batılıları ABD ve SSCB baskıyla durdurmuştur. Bu kriz sonrasında Ortadoğu'da komünizmi önlemek adına ABD <b><u>Eisenhower Doktrini</b></u>'ni ilan edip Türkiye dahil ülkelere hibe vermiştir.";
  } else if (id.includes("space_race_1957")) {
    winner = "Sovyetler Birliği (Uzay Aşamasındaki İlk Liderlik)";
    treaty = "Sovyetlerin ilk yapay uydu olan <b><u>Sputnik-1</b></u>'i uzaya fırlatmasıyla ABD paniklemiş, NASA'yı kurarak uzay bütçesini artırmış ve <b><u>uzay yarışı</b></u> zirveye tırmanmıştır.";
  } else if (id.includes("asala_1975")) {
    winner = "Türkiye Cumhuriyeti (Terör Hücrelerinin Çökertilmesi)";
    treaty = "Diplomatlarımızı haince katleden ASALA terör örgütü, Türk devletinin kararlı karşı operasyonları ve 1983 <b><u>Orly Havalimanı</b></u> saldırısı sonrası dünya kamuoyunda dışlanarak dağıtılmıştır.";
  } else if (id.includes("bosnia_1995")) {
    winner = "Bosna Hersek Cumhuriyeti (Aliyah İzzetbegoviç Liderliği)";
    treaty = "İki yüz binden fazla insanın katledildiği iç savaş, batının geç müdahalesi sonrası <b><u>Dayton Antlaşması</b></u> (1995) ile sonlanmış, bağımsız Bosna-Hersek devleti tüm dünyaca tescil edilmiştir.";
  }

  return { winner, treaty };
};

export const HISTORICAL_BATTLES: Battle[] = [
  {
    "id": "paiteng",
    "name": "Pai-Teng Savaşı",
    "year": -200,
    "commanderA": "Mete Han (Mao-dun)",
    "commanderB": "İmparator Gaozu (Çin)",
    "factionA": "Büyük Hun İmparatorluğu",
    "factionB": "Han Hanedanı (Çin)",
    "mapCoords": {
      "x": 95,
      "y": 5
    },
    "causes": [
      "Hun Hakanı Mete Han'ın Orta Asya bozkır birliğini sağlayıp Çin sınırlarını zorlaması.",
      "Çin'in Hun akınlarını kesin olarak durdurup Türkleri İpek Yolu'ndan uzaklaştırma emeli."
    ],
    "consequences": [
      "Tarihte ilk kez <b><u>Turan (Hilal) taktiği</b></u> ile büyük Çin ordusu çembere alınarak <b><u>yenilgiye uğratılmıştır</b></u>.",
      "Çin İmparatoru vergi vermeyi kabul etmiş, Hunlar bölgedeki mutlak egemenliğini perçinlemiştir.",
      "Mete Han, kalabalık Çin nüfusu içinde asimile olmamak için Çin'e yerleşmeyip sadece <b><u>vergiye bağlamıştır</b></u>."
    ],
    "sultanQuote": "Bozkırın evlatları, Çin'in saray nizamını ve surlarını sarsacak kudrettedir. Çembere aldığımız orduları ancak hürriyetimizle vergiye boğarız!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Mete Han",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "MH"
      },
      {
        "id": "a_sip",
        "name": "Atlı Okçular",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "AO"
      },
      {
        "id": "a_foot",
        "name": "Mete'nin Bölüğü",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "MB"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "İmp. Gaozu",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "GZ"
      },
      {
        "id": "b_kn",
        "name": "Çin Ağır Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "AS"
      },
      {
        "id": "b_foot",
        "name": "Han Piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "HP"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "gobi",
    "name": "Kuzey Şansi (Gobi) Savaşı",
    "year": -119,
    "commanderA": "Yisixie Şanyü",
    "commanderB": "General Wei Qing (Çin)",
    "factionA": "Asya Hun İmparatorluğu",
    "factionB": "Han Hanedanı (Çin)",
    "mapCoords": {
      "x": 96,
      "y": 7
    },
    "causes": [
      "Hunların Çin içlerine düzenlediği akınlar ile stratejik öneme sahip İpek Yolu güzergahının hakimiyet mücadelesi.",
      "Çin İmparatoru Wu'nun Hun gücünü kökten yok etmek için Gobi Çölü'ne devasa ordular göndermesi."
    ],
    "consequences": [
      "Büyük çöl muharebelerinde iki taraf da ağır kayıplar vermiş, Hunların güney kanat gücü zayıflamıştır.",
      "Hunlar bozkırın derinliklerine çekilmiş, bu süreçte tarım ve ticaret havzaları geçici olarak Çin kontrolüne geçmiştir.",
      "Bu savaşlar Türk boylarının batıya doğru göç hareketlerini tetikleyen <b><u>ilk</b></u> stratejik kırılmalardan biridir."
    ],
    "sultanQuote": "Sonsuz bozkırlarımız ve çöllerimiz bizim güvencemizdir. Çin orduları çölde kaybolmaya, evlatlarımız ise yeni ufuklara akmaya devam edecektir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Yisixie Şanlı",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "YŞ"
      },
      {
        "id": "a_sip",
        "name": "Bozkır Süvarileri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "BS"
      },
      {
        "id": "a_foot",
        "name": "Türk Yayaları",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TY"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Gen. Wei Qing",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "WQ"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Çin Atlıları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "ZC"
      },
      {
        "id": "b_foot",
        "name": "Piyade Alayı",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "PA"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "talas",
    "name": "Talas Savaşı",
    "year": 751,
    "commanderA": "Karluk Hakanı",
    "commanderB": "General Gao Xianzhi",
    "factionA": "Karluk Boyları & Abbasi Halifeliği",
    "factionB": "Tang Hanedanı (Çin)",
    "mapCoords": {
      "x": 94,
      "y": 18
    },
    "causes": [
      "Çin'in İpek Yolu ticaretini kendi tekeline alarak Türkistan'ı tamamen yutmak istemesi.",
      "Abbasi Devleti ile Çin arasındaki Maveraünnehir bölgesi egemenlik çatışmaları.",
      "Karluk Türklerinin bağımsızlık adına Araplar ile iş birliği yaparak Çin yayılmacılığını durdurmak istemesi."
    ],
    "consequences": [
      "Türk boyları bu savaştan sonra kitleler halinde <b><u>İslamiyet'i kabul etmeye başlamıştır</b></u>.",
      "Orta Asya'nın tamamen Çinlileşmesi kesin olarak <b><u>engellenmiştir</b></u>.",
      "<b><u>Kağıt, matbaa, barut ve pusula</b></u> Çin dışında (Semerkant) üretilmeye başlanmış, dünya kültür tarihini kökten etkilemiştir."
    ],
    "sultanQuote": "Çin imparatorluğunun zulmü bizim yiğit okçularımız ve sarsılmaz imanımız karşısında darmadağın olacaktır! Karluk sancağı dalgalanacak!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Karluk Hakanı",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "KH"
      },
      {
        "id": "a_sip",
        "name": "Karluk Atlı Okçuları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "KO"
      },
      {
        "id": "a_foot",
        "name": "Abbasi Gönüllüleri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AG"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Gen. Gao Xianzhi",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "GX"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Tang Süvarileri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "TS"
      },
      {
        "id": "b_foot",
        "name": "Çin Seçkin Mızrakçıları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "CM"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "dandanakana",
    "name": "Dandanakana Savaşı",
    "year": 1040,
    "commanderA": "Tuğrul Bey & Çağrı Bey",
    "commanderB": "Sultan Mesud (Gazneli)",
    "factionA": "Büyük Selçuklu Devleti",
    "factionB": "Gazneliler Devleti",
    "mapCoords": {
      "x": 93,
      "y": 35
    },
    "causes": [
      "Selçuklu boylarının Horasan bölgesine yerleşmek ve geniş otlaklar elde etmek istemesi.",
      "Gaznelilerin bu gelişen göçebe Türkmen gücünü devletin bekası için büyük bir tehdit olarak görmesi."
    ],
    "consequences": [
      "Büyük Selçuklu Devleti bu zaferle <b><u>resmen kurulmuştur</b></u>, Gazneliler ise yıkılış sürecine girmiştir.",
      "Selçukluların İslam dünyasındaki askeri ve siyasi liderliği hızla yükselmeye başlamıştır.",
      "Horasan ve tüm Maveraünnehir bölgesi kesin olarak <b><u>Türk birliği</b></u> idaresine girmiştir."
    ],
    "sultanQuote": "Tuğrul ve Çağrı boylarının kazandığı bu şanlı gün, cihan devletimizin müjdesidir! Gazne kibirlendi ancak adalet kazandı!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Tuğrul Bey",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "TB"
      },
      {
        "id": "a_sip",
        "name": "Çağrı Bey Kınık Atlıları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "ÇB"
      },
      {
        "id": "a_foot",
        "name": "Gazi Türkmenleri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "GT"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Sultan Mesud",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "SM"
      },
      {
        "id": "b_kn",
        "name": "Gazneli Savaş Filleri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "GF"
      },
      {
        "id": "b_foot",
        "name": "Gulam Ordusu",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "GO"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "pasinler",
    "name": "Pasinler Savaşı",
    "year": 1048,
    "commanderA": "İbrahim Yınal",
    "commanderB": "General Liparites",
    "factionA": "Büyük Selçuklu Devleti",
    "factionB": "Bizans İmparatorluğu & Gürcü Krallığı",
    "mapCoords": {
      "x": 82,
      "y": 40
    },
    "causes": [
      "Tuğrul Bey liderliğindeki Selçukluların Anadolu'yu yurt edinmek için başlattıkları keşif ve fetih gazaları.",
      "Bizans'ın Türklerin batı yönlü akınlarını henüz Erzurum civarındayken tamamen durdurma teşebbüsü."
    ],
    "consequences": [
      "Büyük Selçuklu ile Bizans arasındaki <b><u>tarihteki ilk büyük meydan savaşıdır</b></u> ve Türkler galip gelmiştir.",
      "Bizans ordusu yenilmiş, Gürcü Prensi Liparites esir alınmıştır.",
      "Savaşın sonucunda İstanbul'daki cami onarılmış ve burada Abbasi Halifesi ile Tuğrul Bey adına <b><u>hutbe okunması</b></u> kabul ettirilmiştir."
    ],
    "sultanQuote": "Pasinler ovasında dalgalanan sancağımız, Anadolu'nun fethinin müjdecisidir. Bu mukaddes topraklar her adımımızla canlanacaktır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "İbrahim Yınal",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "İY"
      },
      {
        "id": "a_sip",
        "name": "Selçuklu Alp Süvarileri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "AS"
      },
      {
        "id": "a_foot",
        "name": "Gazi Piyadeleri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "GP"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Liparites",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "LP"
      },
      {
        "id": "b_kn",
        "name": "Ağır Bizans Katofraktı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "BK"
      },
      {
        "id": "b_foot",
        "name": "Gürcü Muhafızları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "GM"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "malazgirt",
    "name": "Malazgirt Meydan Muharebesi",
    "year": 1071,
    "commanderA": "Sultan Alparslan",
    "commanderB": "Romen Diyojen (Romanos Diogenes)",
    "factionA": "Büyük Selçuklu Devleti",
    "factionB": "Bizans İmparatorluğu",
    "mapCoords": {
      "x": 85,
      "y": 45
    },
    "causes": [
      "Selçukluların Anadolu'yu vatan yapma amacı ile düzenledikleri akınlar.",
      "Bizans'ın Türk akınlarını tamamen durdurmak ve Türkleri Anadolu'dan atmak istemesi.",
      "İslam Halifesinin Selçuklulardan yardım talebi ve Doğu hristiyan tebaanın mutsuz olması."
    ],
    "consequences": [
      "<b><u>Anadolu'nun kapıları Türklere tamamen açılmıştır</u></b>.",
      "Anadolu'da birinci dönem Türk Beylikleri (Saltuklular, Danişmendliler, Mengücekliler, Artuklular) kurulmuştur.",
      "Bizans papa vasıtasıyla Haçlı Seferleri çağrısı yapmış, Haçlı Seferleri zemin bulmuştur.",
      "Türkiye Tarihi resmen başlamıştır."
    ],
    "sultanQuote": "Eğer ölürsem bu beyaz elbisem kefenim olsun! Biz ne kadar az olursak olalım, onlar ne kadar çok olurlarsa olsunlar, bugün bütün Müslümanlar mihraplarda bizim için dua ederken hücum edeceğiz!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Sultan Alparslan",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "AP"
      },
      {
        "id": "a_sip",
        "name": "Sipahiler (Sol Kanat)",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "S1"
      },
      {
        "id": "a_foot",
        "name": "Alp Okçuları",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "OK"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Romen Diyojen",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "RD"
      },
      {
        "id": "b_kn",
        "name": "Bizans Ağır Şövalyeleri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "BK"
      },
      {
        "id": "b_foot",
        "name": "Paralı Peçenek & Kuman Düşmanı",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "PK"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "katvan",
    "name": "Katvan Savaşı",
    "year": 1141,
    "commanderA": "Sultan Sencer",
    "commanderB": "Yelu Dashi (Karahitay Hanı)",
    "factionA": "Büyük Selçuklu Devleti",
    "factionB": "Karahitaylar (Moğollar)",
    "mapCoords": {
      "x": 93,
      "y": 48
    },
    "causes": [
      "Selçuklu Devleti'nin doğuya doğru sızan göçebe Karahitay ordularının Maveraünnehir akınlarını durdurma hedefi.",
      "Sultan Sencer'in doğu sınırındaki otoriteleri koruma ve Karahanlıları destekleme çabası."
    ],
    "consequences": [
      "Büyük Selçuklu Devleti bu savaşta ağır bir yenilgi alarak <b><u>yıkılış sürecine girmiştir</b></u>.",
      "Sultan Sencer'in askeri karizması sarsılmış, Maveraünnehir Moğol kökenli Karahitayların eline geçmiştir.",
      "Anadolu'ye yönelik Türkmen göçlerini daha da hızlandırarak batıda yeni yurt arayışlarını tetiklemiştir."
    ],
    "sultanQuote": "Selçuklu saltanatı doğuda sarsılsa da din-i mübin ve sancağımız ebedidir. Katvan ovası bir hüzün yaprağıdır ancak her dertte bir derman gizlidir.",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Sultan Sencer",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "SS"
      },
      {
        "id": "a_sip",
        "name": "Doğu Selçuklu Atlısı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "SA"
      },
      {
        "id": "a_foot",
        "name": "Eyalet Piyadesi",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "EP"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Yelu Dashi",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "YD"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Karahitay Atlısı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "KA"
      },
      {
        "id": "b_foot",
        "name": "Moğol Göçebeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "MG"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "miryokefalon",
    "name": "Miryokefalon Muharebesi",
    "year": 1176,
    "commanderA": "II. Kılıç Arslan",
    "commanderB": "İmparator I. Manuel Komnenos",
    "factionA": "Anadolu Selçuklu Devleti",
    "factionB": "Bizans İmparatorluğu (Doğu Roma)",
    "mapCoords": {
      "x": 32,
      "y": 68
    },
    "causes": [
      "Bizans'ın Türkleri Anadolu'dan tamamen çıkarma ümidini kaybetmek istemesi ve son bir büyük taarruz hamlesi yapması.",
      "Türk akınlarının ve fetihlerinin Bizans sınır bölgelerinde yoğunlaşması."
    ],
    "consequences": [
      "Bu savaş, KPSS kaynaklarında <b><u>\"Yurt Tutan Savaş\"</b></u> olarak adlandırılır.",
      "<b><u>Anadolu'nun Türk yurdu olduğu kesinleşmiş</b></u> ve Bizans tamamen savunmaya çekilmiştir.",
      "Avrupalı seyyahlar ve kaynaklar Anadolu için ilk kez \"Turchia\" (Türkiye) ismini kullanmaya başlamıştır.",
      "Bizans'ın Anadolu'yu geri alma ümidi tamamen <b><u>kalmamıştır</b></u>."
    ],
    "sultanQuote": "Bizans surlarının kibirli orduları dar geçitlerimizde bozguna uğradı. Anadolu artık ebediyen İslam ve Türk toprağıdır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "II. Kılıç Arslan",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "KA"
      },
      {
        "id": "a_sip",
        "name": "Miri Selçuklu Atlıları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "MS"
      },
      {
        "id": "a_foot",
        "name": "Gaziyan-ı Rum Alayları",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "GR"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Manuel Komnenos",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "MK"
      },
      {
        "id": "b_kn",
        "name": "Bizans Ağır Süvarileri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "BA"
      },
      {
        "id": "b_foot",
        "name": "Bizans Saray Muhafızları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "BM"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "yassicemen",
    "name": "Yassıçemen Savaşı",
    "year": 1230,
    "commanderA": "Sultan I. Alâeddin Keykubad",
    "commanderB": "Celâleddin Harezmşah",
    "factionA": "Anadolu Selçuklu Devleti",
    "factionB": "Harezmşahlar Devleti",
    "mapCoords": {
      "x": 72,
      "y": 45
    },
    "causes": [
      "Celâleddin Harezmşah'ın Moğol önünden kaçarken Anadolu Selçuklu sınırındaki Ahlat'ı işgal edip harap etmesi.",
      "İki büyük Türk-İslam devletinin Doğu Anadolu egemenlik rekabeti."
    ],
    "consequences": [
      "Harezmşahlar Devleti ağır bir yenilgi alıp <b><u>tamamen yıkılma sürecine girmiştir</b></u>.",
      "Osmanlığın ve Selçuklu tarihi için en kötü sonuç: <b><u>Tampon bölge çökerek</b></u> Selçuklu ile Moğollar (İlhanlılar) yüz yüze gelmiştir.",
      "Selçuklu en parlak döneminde olmasına rağmen doğudaki Moğol istilası tehdidine karşı savunmasız kalmıştır."
    ],
    "sultanQuote": "Celâleddin Harezmşah, Moğol belasını unutup kılıcını kardeşine çekti. Sonucu kendi hanedanının yıkılışı ve kederimiz oldu!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "I. Alâeddin Keykubad",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "AK"
      },
      {
        "id": "a_sip",
        "name": "Mükemmel Selçuklu Süvarisi",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "SS"
      },
      {
        "id": "a_foot",
        "name": "Saray Gulam Alayı",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "GA"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Celâleddin H.,",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "CH"
      },
      {
        "id": "b_kn",
        "name": "Aşiret Harezm Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "HS"
      },
      {
        "id": "b_foot",
        "name": "Kıpçak Paralı Askeri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "KA"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "kosedag",
    "name": "Kösedağ Savaşı",
    "year": 1243,
    "commanderA": "Sultan II. Gıyaseddin Keyhüsrev",
    "commanderB": "Baycu Noyan",
    "factionA": "Anadolu Selçuklu Devleti",
    "factionB": "İlhanlı Devleti (Moğollar)",
    "mapCoords": {
      "x": 64,
      "y": 42
    },
    "causes": [
      "Moğolların (İlhanlılar) Anadolu topraklarını yutmak için düzenlediği batı seferleri.",
      "Baba İshak İsyanı ile Selçuklu'nun zayıfladığını anlayan Moğolların Anadolu'yu işgale karar vermesi."
    ],
    "consequences": [
      "Anadolu Selçuklu Devleti yenilip <b><u>Moğol egemenliğine girmiş ve yıkılış sürecine girmiştir</b></u>.",
      "Anadolu'da merkezi otorite tamamen çökmüş, <b><u>İkinci Dönem Türk Beylikleri</b></u> kurulmuştur.",
      "<b><u>Anadolu Türk Siyasi Birliği (ATSB) tamamen bozulmuştur</b></u>.",
      "Moğol zulmünden kaçan yoğun Türk nüfusu batı Anadolu'ya sığınarak buraların Türkleşmesini ve nihayetinde Osmanlı'yı doğuran ocağı hızlandırmıştır."
    ],
    "sultanQuote": "Moğol tırpanı Selçuk tahtını yıksa da, sarsılan her kaleden hürriyet ateşi fışkıracaktır. Türk boyları kendi yurtlarında elbet beyliklerini yeşertecektir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "II. Gıyaseddin Keyhüsrev",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "GK"
      },
      {
        "id": "a_sip",
        "name": "Selçuklu Çeri Müfrezesi",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "ÇM"
      },
      {
        "id": "a_foot",
        "name": "Ermeni-Gürcü Lejyonu",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "EG"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Baycu Noyan",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "BN"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Moğol Süvarileri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "MS"
      },
      {
        "id": "b_foot",
        "name": "Moğol Atlı Okçu Birliği",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "MA"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "koyunhisar",
    "name": "Koyunhisar (Bapheus) Savaşı",
    "year": 1302,
    "commanderA": "Osman Bey (Osman Gazi)",
    "commanderB": "Muzalon (Bizans Komutanı)",
    "factionA": "Osmanlı Beyliği",
    "factionB": "Bizans İmparatorluğu Ordusu",
    "mapCoords": {
      "x": 24,
      "y": 34
    },
    "causes": [
      "Osman Bey komutasındaki Osmanlıların İzmit ve Bursa yönünde yayılmasının Bizans sınır tekfurlarını sarsması.",
      "Bizans merkez yönetiminin ilk kez tehlikeyi görüp tekfurlarla birleşerek Osmanlı yı yok etmek için ordu göndermesi."
    ],
    "consequences": [
      "<b><u>Bizans ile Osmanlı arasındaki ilk savaş olup Osmanlı zaferiyle sonuçlanmıştır</u></b>.",
      "Ünlü tarihçi <b><u>Halil İnalcık'ya göre Osmanlı Devleti'nin asıl fiili kuruluşu</b></u> 1302 Koyunhisar savaşıdır.",
      "Bursa'nın kuzey ticaret yolları kesilmiş ve İzmit'in fethi kolaylaşmıştır."
    ],
    "sultanQuote": "Gazilerim! Bizans tekfurları gaza sancağımızı bükmek ister, ancak bizim pusulamız hürriyet ve kızılelmadır! Hücum eyleyin!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Osman Gazi",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "OG"
      },
      {
        "id": "a_sip",
        "name": "Osmanlı Aşiret Atlısı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "AA"
      },
      {
        "id": "a_foot",
        "name": "Alp ve Bacıyan Gönüllüsü",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AB"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Muzalon",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "MZ"
      },
      {
        "id": "b_kn",
        "name": "Bizans Saray Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "BS"
      },
      {
        "id": "b_foot",
        "name": "Alan Paralı Askerleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "AP"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "dimbos",
    "name": "Dimbos Savaşı",
    "year": 1303,
    "commanderA": "Osman Bey",
    "commanderB": "Kestel & Adranos Tekfurları",
    "factionA": "Osmanlı Beyliği",
    "factionB": "Bizans Tekfur İttifakı",
    "mapCoords": {
      "x": 25,
      "y": 35
    },
    "causes": [
      "Osman Gazi'nin Koyunhisar zaferinden sonra Bursa ve Kestel ovalarının yolunu denetlemesi.",
      "Bölgedeki sınır tekfurlarının Osmanlı'nın ilerlemesini durdurmak için askeri birlik toplaması."
    ],
    "consequences": [
      "Kestel, Adranos ve Orhaneli tekfurlarından oluşan Bizans ittifak kuvvetleri kesin olarak mağlup edilmiştir.",
      "Osman Gazi'nin yeğeni Aydoğdu Bey bu savaşta kahramanca vuruşarak <b><u>şehit olmuştur</b></u>.",
      "Bursa'yı yakından çevreleyen kalelerin teslim olma süreci hızlanmıştır."
    ],
    "sultanQuote": "Aydoğdu'mun canı bu gazanın mührüdür. Tekfurların surları inancımız önünde dökülecektir! Hücum!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Osman Gazi",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "OG"
      },
      {
        "id": "a_sip",
        "name": "Gazi Alp Akıncıları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "GA"
      },
      {
        "id": "a_foot",
        "name": "Kuvva-i Aşiret",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "KA"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Tekfur Mihail",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "TM"
      },
      {
        "id": "b_kn",
        "name": "Bizans Sınır Atlısı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "BA"
      },
      {
        "id": "b_foot",
        "name": "Paralı Lejyonerler",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "PL"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "pelekanon",
    "name": "Pelekanon (Maltepe) Savaşı",
    "year": 1329,
    "commanderA": "Orhan Gazi",
    "commanderB": "İmparator III. Andronikos",
    "factionA": "Osmanlı Beyliği",
    "factionB": "Bizans İmparatorluğu (Doğu Roma)",
    "mapCoords": {
      "x": 24,
      "y": 30
    },
    "causes": [
      "Osmanlıların İznik'i çok sıkı şekilde kuşatması ve Bizans merkezinin doğu sınırındaki bu kadim şehre yardım göndermek istemesi.",
      "Orhan Gazi'nin Bizans ordusunu kıyıda yıkarak kuşatmayı tamamlamak istemesi."
    ],
    "consequences": [
      "Bizans ordusu yenilip İmparator yaralanmıştır. Bizans'ın Anadolu'daki <b><u>son savunma direnci kırılmıştır</b></u>.",
      "Kısa süre sonra 1331'de **İznik**, ardından **İzmit** fethedilmiştir.",
      "Boğaz kıyıları ve Kocaeli yarımadası tamamen Osmanlı hakimiyetine girmiştir."
    ],
    "sultanQuote": "Bizans'ın son çırpınışları Maltepe sahilinde son bulmuştur. İznik artık ebedi başkent fethimizdir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Orhan Gazi",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "OG"
      },
      {
        "id": "a_sip",
        "name": "Osmanlı Süvari Tugayı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "OS"
      },
      {
        "id": "a_foot",
        "name": "Yaya ve Müsellem",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "YM"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "III. Andronikos",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "AN"
      },
      {
        "id": "b_kn",
        "name": "Bizans Katafrakt Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "KC"
      },
      {
        "id": "b_foot",
        "name": "Saray Altı Mızraklısı",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "AM"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "sazlidere",
    "name": "Sazlıdere Savaşı",
    "year": 1363,
    "commanderA": "Lala Şahin Paşa & I. Murad",
    "commanderB": "Bizans-Bulgar Müttefik Komutanı",
    "factionA": "Osmanlı Devleti",
    "factionB": "Bizans ve Bulgar Sınır Güçleri",
    "mapCoords": {
      "x": 14,
      "y": 22
    },
    "causes": [
      "I. Murad'ın Balkan yönelimli fetih politikasıyla Edirne'yi Osmanlı mülkü yapmak ve Bizans'ın kara bağlantısını koparmak istemesi."
    ],
    "consequences": [
      "Edirne fethedilmiş ve kısa sürede <b><u>Osmanlı devletinin yeni başkenti</b></u> yapılmıştır.",
      "Balkanlarda süratle ilerleyen Türk akıncıları için muhteşem bir stratejik üs elde edilmiştir.",
      "Bizans tamamen çevre koalisyonlarından tecrit edilmiştir."
    ],
    "sultanQuote": "Sazlıdere'de dalgalanan gazamız Edirne fethinin kapısı oldu. Bu ulu şehir şerefle taşıyacaktır tahtımızı!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Lala Şahin Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "LŞ"
      },
      {
        "id": "a_sip",
        "name": "Rumeli Akıncı Atlısı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "RA"
      },
      {
        "id": "a_foot",
        "name": "Azap Gönüllüleri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AG"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Dük İonnes",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "Dİ"
      },
      {
        "id": "b_kn",
        "name": "Bulgar-Bizans Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "BS"
      },
      {
        "id": "b_foot",
        "name": "Balkan Mızraklıları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "BM"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "sirpsindigi",
    "name": "Sırpsındığı Savaşı",
    "year": 1364,
    "commanderA": "Hacı İlbeyi",
    "commanderB": "Kral I. Lajos",
    "factionA": "Osmanlı Devleti",
    "factionB": "Büyük Haçlı İttifakı",
    "mapCoords": {
      "x": 13,
      "y": 23
    },
    "causes": [
      "Edirne'nin Türklerin eline geçmesi üzerine Papa V. Urbanus önderliğinde kurulan ilk büyük Haçlı ittifakı.",
      "Osmanlı akıncılarını Balkanlardan kesin olarak söküp atma hedefi."
    ],
    "consequences": [
      "Hacı İlbeyi komutasındaki sadece <b><u>10.000 kişilik öncü süvari birliği</b></u>, uykudaki devasa Haçlı ordusunu Meriç nehrinde ani baskınla darmadağın etmiştir.",
      "Bu savaş Osmanlı ile Haçlı orduları arasındaki <b><u>tarihteki ilk savaş ve zaferdir</b></u>.",
      "Meriç nehri tamamen Türk denetimine girmiş ve Balkan kapıları ardına kadar açılmıştır."
    ],
    "sultanQuote": "Gecenin karanlığı Meriç boyunda gafil düşmanı yuttu. İnanan az ordumuz, kibirli Hıristiyan sancaklarını sulara gömmüştür!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Hacı İlbeyi",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "Hİ"
      },
      {
        "id": "a_sip",
        "name": "Öncü Akıncı Süvarileri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "ÖS"
      },
      {
        "id": "a_foot",
        "name": "Gaziler Birliği",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "GB"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kral Lajos",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "KL"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Haçlı Şövalyeleri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "HŞ"
      },
      {
        "id": "b_foot",
        "name": "İttifak Sırp Piyadesi",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "SP"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "kosova1",
    "name": "I. Kosova Savaşı",
    "year": 1389,
    "commanderA": "Sultan I. Murad (Hüdavendigar)",
    "commanderB": "Lazar Hrebeljanović (Sırp)",
    "factionA": "Osmanlı Devleti",
    "factionB": "Balkan Koalisyonu (Sırp-Hırvat-Arnavut vb.)",
    "mapCoords": {
      "x": 4,
      "y": 18
    },
    "causes": [
      "Osmanlıların Balkanlardaki fütursuz ilerleyişini Ploşnik yenilgisiyle durdurabileceğini düşünen Haçlıların devasa bir ordu toplaması."
    ],
    "consequences": [
      "Haçlı ordusu Kosova ovasında tamamen imha edilmiştir.",
      "Tarihte **ilk kez** orduda ses ve korkutma amacıyla <b><u>ilkel top (topçu sınıfı)</b></u> bu meydan savaşında kullanılmıştır.",
      "Sultan I. Murad, savaş alanını gezerken yaralı Sırp Miloş Obiliç tarafından <b><u>şehit edilmiştir</b></u>. Savaş meydanında şehit olan <b><u>tek padişahtır</b></u>."
    ],
    "sultanQuote": "Rabbim! Ümmet-i Muhammed'i muzaffer kıl, bu canı yoluna feda etmeme izin ver! Gazalara can feda!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "I. Murad",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "M1"
      },
      {
        "id": "a_sip",
        "name": "Yıldırım Bayezid Sipahileri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "YB"
      },
      {
        "id": "a_foot",
        "name": "Azap ve Yeniçeriler",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AY"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kral Lazar",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "LA"
      },
      {
        "id": "b_kn",
        "name": "Ağır Sırp Süvarileri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "SS"
      },
      {
        "id": "b_foot",
        "name": "Balkan Müttefik Güçleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "BG"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "nigbolu",
    "name": "Niğbolu Savaşı",
    "year": 1396,
    "commanderA": "Yıldırım Bayezid",
    "commanderB": "Kral Sigismund",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Büyük Haçlı Ordusu (Fransa, Macaristan vb.)",
    "mapCoords": {
      "x": 8,
      "y": 14
    },
    "causes": [
      "Yıldırım Bayezid'in İstanbul'u sıkı şekilde kuşatması ve Bizans'ın batı dünyasından feryatla acil yardım istemesi.",
      "Osmanlılar Balkanlar'ı tamamen hakimiyetine alırken Avrupa şovalyelerinin bu yayılmayı ezmek istemesi."
    ],
    "consequences": [
      "Yıldırım Bayezid <b><u>büyük bir Haçlı ittifakını süratle bozguna uğratmıştır</b></u>.",
      "Abbasi Halifesi Yıldırım Bayezid'e <b><u>\"Sultan-ı İklim-i Rum\" (Anadolu Coğrafyasının Sultanı)</b></u> unvanını vermiştir.",
      "Bulgar Krallığı tamamen Osmanlı toprağı haline gelmiş ve Balkan hakimiyeti kesinleşmiştir.",
      "Anadolu beylikleri Osmanlı otoritesini tam olarak kabullenmeye başlamıştır."
    ],
    "sultanQuote": "Tuna nehri bilsin ki, bizim kılıcımız sadece vatan ve gaza sancağı için kalkar. Şövalyelerinizin zırhları imanımız karşısında kağıt gibidir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Yıldırım Bayezid",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "YB"
      },
      {
        "id": "a_sip",
        "name": "Rumeli Sipahileri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "RS"
      },
      {
        "id": "a_foot",
        "name": "Azap Yayaları (Pusucu)",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AY"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kral Sigismund",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "SG"
      },
      {
        "id": "b_kn",
        "name": "Fransız Ağır Şövalyeleri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "FŞ"
      },
      {
        "id": "b_foot",
        "name": "Bavyera Haçlı Piyadesi",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "BP"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "ankara",
    "name": "Ankara Savaşı",
    "year": 1402,
    "commanderA": "Yıldırım Bayezid",
    "commanderB": "Emir Timur (Timurlenk)",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Timurlular Devleti",
    "mapCoords": {
      "x": 46,
      "y": 48
    },
    "causes": [
      "Anadolu beyliklerinin beylerinin Timur'a; Celayiroğlu Ahmet Celayir ve Karakoyunlu Kara Yusuf'un ise Yıldırım Bayezid'e sığınması.",
      "Sarsıcı mektuplaşmalar ile iki Türk hükümdar arasındaki cihan hâkimiyeti rekabeti.",
      "İki tarafın da birbiri üzerinde tam üstünlük kurma arzusu."
    ],
    "consequences": [
      "Osmanlı Devleti yenilmiş ve <b><u>11 yıl sürecek olan Fetret Devri (Fasıla-i Saltanat)</b></u> başlamıştır.",
      "Anadolu Türk siyasi birliği (ATSB) büyük ölçüde bozulmuş, beylikler yeniden bağımsızlıklarını ilan etmiştir.",
      "İstanbul'un fethi yaklaşık <b><u>50 yıl gecikmiştir</b></u>.",
      "Bizans İmparatorluğu'nun ömrü uzamıştır."
    ],
    "sultanQuote": "Ey Timur, bilesin ki benim askerim şehadet şerbeti içmek için can atar! Senin fillerin bizim iman dolu sinelerimizi aşamaz!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Yıldırım Bayezid",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "YB"
      },
      {
        "id": "a_sip",
        "name": "Kapıkulu Sipahileri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "KS"
      },
      {
        "id": "a_foot",
        "name": "Azap ve Yeniçeri Alayları",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AY"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Emir Timur",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "ET"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Çağatay Süvarileri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "ÇS"
      },
      {
        "id": "b_foot",
        "name": "Zırhlı Savaş Filleri Alayı",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "SF"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "cali_bey",
    "name": "Çalı Bey Deniz Savaşı (İlk Deniz Muharebesi)",
    "year": 1416,
    "commanderA": "Çalı Bey & Çelebi Mehmed",
    "commanderB": "Amiral Pietro Loredan",
    "factionA": "Osmanlı Donanması",
    "factionB": "Venedik Cumhuriyeti Donanması",
    "mapCoords": {
      "x": 23,
      "y": 41
    },
    "causes": [
      "Venediklilerin Ege adalarında Osmanlı ticaret gemilerini sürekli yağmalayıp kışkırtması.",
      "Fetret devrinden yeni çıkan Osmanlı Devleti'nin Ege denizi ve Gelibolu sularında egemenlik tesisi amacıyla deniz varlığını hissettirmek istemesi."
    ],
    "consequences": [
      "Osmanlı Devleti tarihinin <b><u>ilk deniz savaşıdır</b></u>.",
      "Deniz savaş taktikleri ve kadırga idaresindeki tecrübesizlik sebebiyle Osmanlı donanması ağır mağlubiyet almış, komutan Çalı Bey kahramanca vuruşarak şehit olmuştur.",
      "Bu mağlubiyet Osmanlı'yı yıldırmamış, aksine Çelebi Mehmed'in Gelibolu tersanesini güçlendirmesine ve donanmayı millileştirmesine büyük ivme kazandırmıştır."
    ],
    "sultanQuote": "Denizlerin fırtınası Venedikliler şimdilik galip gelse de, bu hezimet Osmanlı leventlerinin şanlı uyanışının başlangıcıdır! Tersanelerimiz durmaksızın kükreyecektir!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","hills","hills","plain","plain","plain","plain","hills","hills","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Çalı Bey",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 130,
        "maxHp": 130,
        "faction": "A",
        "alive": true,
        "initials": "ÇB"
      },
      {
        "id": "a_sip",
        "name": "Gelibolu Leventleri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "GL"
      },
      {
        "id": "a_foot",
        "name": "Azap Deniz Piyadeleri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 140,
        "maxHp": 140,
        "faction": "A",
        "alive": true,
        "initials": "AD"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Pietro Loredan",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "PL"
      },
      {
        "id": "b_kn",
        "name": "Venedik Kalyon Savaşçıları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "VK"
      },
      {
        "id": "b_foot",
        "name": "Venedik Deniz Askerleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "VA"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "varna",
    "name": "Varna Savaşı",
    "year": 1444,
    "commanderA": "Sultan II. Murad / II. Mehmed",
    "commanderB": "Macar Kralı Vladislas & Hunyadi",
    "factionA": "Osmanlı Devleti",
    "factionB": "Müttefik Hristiyan Haçlı Gücü",
    "mapCoords": {
      "x": 11,
      "y": 16
    },
    "causes": [
      "Padişah II. Murad'ın tahtı 12 yaşındaki oğlu II. Mehmed'e (Fatih) bırakmasını zafiyet sayan Haçlıların Segedin antlaşmasını tek taraflı bozması.",
      "Avrupalıların Türkleri Balkanlardan atma amacıyla en güçlü sefer hücumunu başlatması."
    ],
    "consequences": [
      "Genç padişahın babasını bizzat ordunun başına çağırdığı meşhur celpnameden sonra II. Murad komutasındaki ordu zafer kazanmıştır.",
      "Kral Vladislas savaş sahnesinde can vermiş, Haçlılar ağır hezimete uğramıştır.",
      "Balkanlardaki Osmanlı varlığı kesinkes korunmuştur."
    ],
    "sultanQuote": "Eğer padişah siz iseniz, geliniz ve ordunuzun başına geçiniz! Yok eğer padişah ben isem, size emrediyorum; gelip orduma kumanda ediniz!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Sultan II. Murad",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "M2"
      },
      {
        "id": "a_sip",
        "name": "Yeniçeri Kıdemli Taburu",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "YK"
      },
      {
        "id": "a_foot",
        "name": "Eyalet Başıbözükleri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "EB"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kral Vladislas",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "VL"
      },
      {
        "id": "b_kn",
        "name": "Seçkin Leh ve Macar Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "LM"
      },
      {
        "id": "b_foot",
        "name": "Hunyadi'nin Piyadesi",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "HP"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "kosova2",
    "name": "II. Kosova Savaşı",
    "year": 1448,
    "commanderA": "Sultan II. Murad",
    "commanderB": "Hunyadi Yanoş",
    "factionA": "Osmanlı Devleti",
    "factionB": "Büyük İttifak Macar/Haçlı Kuvvvetleri",
    "mapCoords": {
      "x": 3,
      "y": 19
    },
    "causes": [
      "Hunyadi Yanoş'un Varna hezimetinin öcünü almak ve Türk varlığını Balkan coğrafyasından silmek için son bir haçlı koalisyonu örgütlemesi."
    ],
    "consequences": [
      "Osmanlı ordusu üç gün süren çetin meydan savaşında Haçlıları tamamen süpürerek galip gelmiştir.",
      "Bu zaferle, Haçlıların Türkleri Balkanlardan atma ümidi <b><u>kesinlikle tamamen yok olmuştur</b></u>.",
      "Osmanlı tamamen <b><u>taarruza</b></u>, Avrupa ise tamamen <b><u>savunmaya</b></u> çekilmiştir. (Balkanların ebedi Türk yurdu olduğu tescillenmiştir)."
    ],
    "sultanQuote": "Kosova kapıları, ikinci kez küffarın niyetine mezar olmuştur! Bizim sancağımız bu topraklarda kıyamete dek hür dalgalanacaktır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "II. Murad",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "M2"
      },
      {
        "id": "a_sip",
        "name": "Kapıkulu Tımarlısı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "KT"
      },
      {
        "id": "a_foot",
        "name": "Tüfekçi Muhafız",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TM"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Hunyadi Yanoş",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "HY"
      },
      {
        "id": "b_kn",
        "name": "Ağır Alman Zırhlısı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "AZ"
      },
      {
        "id": "b_foot",
        "name": "Transilvanya Piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "TP"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "feth",
    "name": "İstanbul'un Fethi",
    "year": 1453,
    "commanderA": "Fatih Sultan Mehmed",
    "commanderB": "İmparator XI. Konstantinos",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Doğu Roma (Bizans)",
    "mapCoords": {
      "x": 21,
      "y": 28
    },
    "causes": [
      "Bizans'ın Osmanlı şehzadelerini kışkırtması ve sık sık taht kavgalarına yol açması.",
      "Boğazların ve ticaret yollarının kontrolünü tam olarak ele geçirme mecburiyeti.",
      "Hz. Muhammed'in fethi müjdeleyen hadis-i şerifi."
    ],
    "consequences": [
      "Bizans İmparatorluğu yıkılmıştır. <b><u>Orta Çağ kapanmış, Yeni Çağ başlamıştır</u></b>.",
      "Osmanlı İmparatorluğu Kuruluş devrinden Yükselme devrine geçmiştir.",
      "Avrupa'ya giden bilim insanları Rönesans'ın başlamasına zemin hazırlamıştır.",
      "Fatih Sultan Mehmed \"Fatih\" (Fetheden) unvanını ve Kayser-i Rum sanını almıştır.",
      "Büyük surların toplarla yıkılacağı anlaşılarak Avrupa'da feodalite (derebeylik) zayıflamaya başlamıştır."
    ],
    "sultanQuote": "Hangi güç ve engel benim bu ulu gazamı durdurabilirmiş? Ya İstanbul beni alır, ya ben İstanbul'u alırım! Şahi topları surları yıksın, kadırgalar karadan denize indirilsin!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Fatih S. Mehmed",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "FM"
      },
      {
        "id": "a_yen",
        "name": "Yeniçeri Kıdemli Muhafızları",
        "type": "infantry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "YE"
      },
      {
        "id": "a_art",
        "name": "Şahi Dev Topçu Bataryaları",
        "type": "artillery",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "ŞH"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "XI. Konstantinos",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "KS"
      },
      {
        "id": "b_wall1",
        "name": "Theodosius Surları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "W1"
      },
      {
        "id": "b_foot",
        "name": "Giovanni Giustiniani",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "CA"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "otlukbeli",
    "name": "Otlukbeli Savaşı",
    "year": 1473,
    "commanderA": "Fatih Sultan Mehmed",
    "commanderB": "Akkoyunlu Uzun Hasan",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Akkoyunlu Devleti",
    "mapCoords": {
      "x": 74,
      "y": 44
    },
    "causes": [
      "Uzun Hasan'ın Osmanlı fetihlerini engellemek için batılı Hristiyan krallıklarla ittifak kurup ateşli silah talep etmesi.",
      "Doğu Anadolu ve İpek Yolu'nun kontrolünü ele geçirme mücadelesi."
    ],
    "consequences": [
      "Topçu ve ateşli silah teknolojisini mükemmel kullanan Fatih, Uzun Hasan'ı ağır bozguna uğratmıştır.",
      "Akkoyunlu Devleti gücünü kaybetmiş ve feci şekilde yıkılış sürecine girmiştir.",
      "Osmanlı'nın <b><u>Doğu Anadolu sınır emniyeti kesin bir emniyet çemberine</b></u> alınmıştır."
    ],
    "sultanQuote": "İki büyük Türk beğinin cengi adalet ve barutla mühürlendi. Doğu sınırlarımız artık güvendedir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Fatih S. Mehmed",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "FM"
      },
      {
        "id": "a_sip",
        "name": "Ateşli Yeniçeri Taburu",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "YT"
      },
      {
        "id": "a_foot",
        "name": "Havan Sahra Topçusu",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "HT"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Uzun Hasan",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "UH"
      },
      {
        "id": "b_kn",
        "name": "Türkmen Ağır Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "TS"
      },
      {
        "id": "b_foot",
        "name": "Akkoyunlu Yayaları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "AY"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "caldiran",
    "name": "Çaldıran Savaşı",
    "year": 1514,
    "commanderA": "Yavuz Sultan Selim",
    "commanderB": "Şah İsmail",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Safeviler Devleti",
    "mapCoords": {
      "x": 89,
      "y": 46
    },
    "causes": [
      "Şah İsmail'in Doğu Anadolu'da Şii propagandası ile devlet otoritesini bozacak Şahkulu ve benzeri isyanları kışkırtması.",
      "Yavuz Sultan Selim'in doğudaki bu büyük tehdidi tek seferle kökten yok etme kararlılığı."
    ],
    "consequences": [
      "Yavuz Sultan Selim, Safevileri Çaldıran Ovası'nda yenilgiye uğratmıştır.",
      "Doğu Anadolu ve Tebriz'e kadar olan <b><u>stratejik yollar ve sınırlar tamamen güvenceye alınmıştır</b></u>.",
      "İpek Yolu'nun doğu çıkış hattının denetimi büyük ölçüde Osmanlı kontrolüne geçmiştir."
    ],
    "sultanQuote": "Hırs sahibi Şah İsmail! Fitneni söndürmeye, Türkistan ve İslam birliğini bir kılmaya geldik. Çaldıran sahramız, adalet ve nizamın zaferine şahittir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Yavuz Sultan Selim",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "YS"
      },
      {
        "id": "a_yen",
        "name": "Tüfekli Yeniçeri Taburu",
        "type": "infantry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "YT"
      },
      {
        "id": "a_art",
        "name": "Osmanlı Sahra Topçu Bataryası3",
        "type": "artillery",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "ST"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Şah İsmail",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "Şİ"
      },
      {
        "id": "b_kn",
        "name": "Kızılbaş Atlı Süvarileri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "KS"
      },
      {
        "id": "b_foot",
        "name": "Safevi Yayaları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "SY"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "turnadag",
    "name": "Turnadağ Savaşı",
    "year": 1515,
    "commanderA": "Hadım Sinan Paşa (Yavuz'un Veziri)",
    "commanderB": "Bozkurt Bey (Dulkadir Beyi)",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Dulkadiroğulları Beyliği",
    "mapCoords": {
      "x": 58,
      "y": 64
    },
    "causes": [
      "Dulkadiroğullarının Osmanlı-Safevi savaşlarında tarafsız gibi görünüp ordu iaşesine engel çıkartması.",
      "Yavuz Sultan Selim'in Memlük seferi öncesi arkasını tamamen emniyete almak istemesi."
    ],
    "consequences": [
      "Dulkadiroğulları beyliği tamamen yenilerek Osmanlı'ya bağlanmıştır.",
      "<b><u>Anadolu Türk Siyasi Birliği (ATSB) KESİN OLARAK ve tamamen sağlanmıştır</b></u>.",
      "Memlük Devleti ile komşuluk ilişkileri çökmüş ve Mısır seferine doğrudan yol açılmıştır."
    ],
    "sultanQuote": "Turnadağ'ında inen sancak Anadolu'daki beyliklerin bitişidir. Tek gaye tek sancaktır artık!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Hadım Sinan Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "SP"
      },
      {
        "id": "a_sip",
        "name": "Osmanlı Merkez Alayı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "MA"
      },
      {
        "id": "a_foot",
        "name": "Garnizon Akıncıları",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "GA"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Bozkurt Bey",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "BB"
      },
      {
        "id": "b_kn",
        "name": "Dulkadir Türkmen Atlısı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "DT"
      },
      {
        "id": "b_foot",
        "name": "Beylik Aşiret Gücü",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "BG"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "mercidabik",
    "name": "Mercidabık Savaşı",
    "year": 1516,
    "commanderA": "Yavuz Sultan Selim",
    "commanderB": "Sultan Kansu Gavri",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Memlük Sultanlığı",
    "mapCoords": {
      "x": 62,
      "y": 82
    },
    "causes": [
      "Memlük devletinin doğu ve güney İslam liderliği rekabeti ve Safeviler ile iş birliği şüpheleri."
    ],
    "consequences": [
      "Memlük ordusu Halep yakınlarında mağlup edilmiş, Sultan Kansu Gavri savaşta vefat etmiştir.",
      "<b><u>Suriye, Lübnan ve Filistin</b></u> toprakları tamamen Osmanlı yönetimine girmiştir.",
      "Yavuz Sultan Selim, Ortadoğu'nun mutlak askeri hakimi haline gelmiştir."
    ],
    "sultanQuote": "Suriye ve Şam kapıları adaletimizle şereflendi. Yolumuz Mukaddes topraklaradır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Yavuz Sultan Selim",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "YS"
      },
      {
        "id": "a_sip",
        "name": "Osmanlı Tımarlısı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "OT"
      },
      {
        "id": "a_foot",
        "name": "Tüfekli Yeniçeriler",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TY"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kansu Gavri",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "KG"
      },
      {
        "id": "b_kn",
        "name": "Ağır Memlük Şövalyesi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "MŞ"
      },
      {
        "id": "b_foot",
        "name": "Arap Gönüllü Piyadesi",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "AP"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "ridaniye",
    "name": "Ridaniye Savaşı",
    "year": 1517,
    "commanderA": "Yavuz Sultan Selim",
    "commanderB": "Tumanbay (Memlük Sultanı)",
    "factionA": "Osmanlı İmparatorluğu (Sina Çölünü Aşan Ordu)",
    "factionB": "Memlük İmparatorluğu",
    "mapCoords": {
      "x": 48,
      "y": 92
    },
    "causes": [
      "Yavuz Sultan Selim'in kutsal toprakların (Hicaz) emniyetini kesinleştirmek ve Memlük devletini tümden ortadan kaldırarak halifelik ve İslam birliğini sağlamak istemesi."
    ],
    "consequences": [
      "Yavuz Sultan Selim, Sina çölünü süratle geçip Mukattam tepelerinin arkasından dolanarak düşman toplarını işlevsiz kılmıştır.",
      "Memlük Devleti tarihe karışmış; Kahire, Mısır ve kutsal şehirler **Mekke-Medine** Osmanlı'ya teslim olmuştur.",
      "<b><u>Halifelik makamı</b></u> Osmanlı hanedanına geçmiş, kutsal emanetler İstanbul'a nakledilmiştir.",
      "<b><u>Baharat Yolu tamamen Osmanlı'nın eline geçmiş</b></u> ve hazine tarihin en devasa seviyesine ulaşmıştır."
    ],
    "sultanQuote": "Biz kutsal beldelerin hakimi değil, ancak ve ancak hadimiyiz (hizmetçisiyiz)! Hilafet adaletin bekçisidir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Yavuz Sultan Selim",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "YS"
      },
      {
        "id": "a_sip",
        "name": "Sina Fatihleri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "SF"
      },
      {
        "id": "a_foot",
        "name": "Saray Kapıkulu Alayı",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "KA"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Sultan Tumanbay",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "TB"
      },
      {
        "id": "b_kn",
        "name": "Mısır Sabit Topçusu",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "ST"
      },
      {
        "id": "b_foot",
        "name": "Bedevi ve Memlük Alayı",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "BM"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "belgrad",
    "name": "Belgrad'ın Fethi",
    "year": 1521,
    "commanderA": "Kanuni Sultan Süleyman",
    "commanderB": "Ferdinand (Avusturya Sınır Muhafızı)",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Macaristan Krallığı ve Sırbistan Garnizonu",
    "mapCoords": {
      "x": 15,
      "y": 25
    },
    "causes": [
      "Macar krallığının yıllık vergiyi vermeyi kesmesi, Osmanlı elçisi Behram Çavuş'u katletmesi ve batı fetih güzergahını sabote etmesi.",
      "Sırbistan'ın kilit askeri ve coğrafi savunma kalesi niteliğindeki Belgrad'ın alınarak Orta Avrupa kapısının açılmak istenmesi."
    ],
    "consequences": [
      "Fatih Sultan Mehmed Han'ın kuşatıp da <b><u>alamadığı</b></u> iki önemli yerden biri olan (diğeri Rodos'tur) <b><u>Belgrad fethedilmiştir</b></u>.",
      "Sırbistan toprakları tamamen Osmanlı kontrolüne geçmiş ve Osmanlı Orta Avrupa fetihleri için mükemmel bir lojistik hareket üssü (üss-ü hareket) kazanmıştır.",
      "Osmanlı akıncıları ve topları Macaristan ve Avusturya sınırlarına doğrudan komşu ve tehdit haline gelmiştir."
    ],
    "sultanQuote": "Fatih dedemizin alamadığı Belgrad'ın burçlarında nihayet şerefli hilalimiz dalgalandı! Macar krallığı bilsin ki, bu fetih yaklaşan büyük fırtınanın ve ezici galebemizin ilk müjdecisidir!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","hills","hills","plain","plain","plain","plain","hills","hills","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Kanuni S. Süleyman",
        "type": "general",
        "x": 3,
        "y": 1,
        "hp": 160,
        "maxHp": 160,
        "faction": "A",
        "alive": true,
        "initials": "SÜ"
      },
      {
        "id": "a_sip",
        "name": "Anadolu Tımarlı Sipahileri",
        "type": "cavalry",
        "x": 4,
        "y": 3,
        "hp": 140,
        "maxHp": 140,
        "faction": "A",
        "alive": true,
        "initials": "TS"
      },
      {
        "id": "a_foot",
        "name": "Kazmacı ve Lağımcı Yeniçerileri",
        "type": "infantry",
        "x": 5,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "LY"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Garnizon Komutanı",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "GK"
      },
      {
        "id": "b_kn",
        "name": "Sırp Ağır Süvarileri",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "AS"
      },
      {
        "id": "b_foot",
        "name": "Belgrad Savunmacıları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "BS"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "mohac",
    "name": "Mohaç Meydan Muharebesi",
    "year": 1526,
    "commanderA": "Kanuni Sultan Süleyman",
    "commanderB": "II. Lajos (Louis II of Hungary)",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Macar Krallığı & Müttefikler",
    "mapCoords": {
      "x": 4,
      "y": 10
    },
    "causes": [
      "Fransa Kralı I. Fransuva'nın Alman İmparatoru Şarlken'e esir düşmesiyle annesinin Osmanlı'dan yardım istemesi.",
      "Macaristan'ın Osmanlı aleyhine ittifaklar kurması ve Şarlken'in Avrupa egemenliğini kırmak istenmesi."
    ],
    "consequences": [
      "Sadece <b><u>2 saat süren dünyanın en kısa süreli meydan savaşıdır</u></b>.",
      "Macar ordusu tamamen imha edilmiş, Macaristan Osmanlı korumasına (Habsburg rakibi) alınmıştır.",
      "Osmanlı orta Avrupa'daki en büyük gücü haline gelmiş ve Viyana sınırına dayanmıştır."
    ],
    "sultanQuote": "Bugün meydanda kükreyen her aslan yeni bir zafer yazacaktır. Ağır Macar süvarileri zırhlarıyla kibirlenir, lakin Osmanlı topçuları ve tüfekleri gururlarını alt edecektir. Hücum eyleyin sarsılmadan!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Kanuni S. Süleyman",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "SÜ"
      },
      {
        "id": "a_yen",
        "name": "Tüfekli Yeniçeri Taburları",
        "type": "infantry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "YT"
      },
      {
        "id": "a_sip",
        "name": "Tımarlı Sipahiler (Çevirme)",
        "type": "cavalry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TS"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kral II. Lajos",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "LJ"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Ağır Macar Şövalyesi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "M1"
      },
      {
        "id": "b_foot",
        "name": "Paralı Alman Piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "P1"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "viyana1",
    "name": "I. Viyana Kuşatması",
    "year": 1529,
    "commanderA": "Kanuni Sultan Süleyman",
    "commanderB": "Kont Salm & Arşidük Ferdinand",
    "factionA": "Osmanlı Ordusu",
    "factionB": "Avusturya & Kutsal Roma-Cermen Kuvvetleri",
    "mapCoords": {
      "x": 10,
      "y": 20
    },
    "causes": [
      "Ferdinand'ın Macar kraliyet tacını hırsla talep edip Budin'i işgal etmesi ve Mohaç'la kurulan Osmanlı nüfuzunu kırma çabası.",
      "Kanuni Sultan Süleyman'ın Habsburg hanedanlığının (Şarlken ve Ferdinand) gururunu kendi başkentinde kırıp Orta Avrupa'daki gücünü tescillemek istemesi."
    ],
    "consequences": [
      "Osmanlı ordusu tarihte ilk kez Avusturya başkenti olan <b><u>Viyana'yı kuşatmıştır</b></u>.",
      "Şehrin çok güçlü surlar barındırması, kuşatmanın kış mevsimine yakın <b><u>erken sonbahar / kış şartlarına rastlaması</b></u> ve lojistik engeller nedeniyle ağır kale kuşatma topları getirilemeyip <b><u>kuşatma kaldırılmıştır</b></u>.",
      "Habsburglar açık meydan muharebesine girmekten kaçınmış, Osmanlı ordusu ise coğrafi sınır uzunluğunun ve iklim şartlarının lojistik menzilini zorladığını ilk kez bizzat tecrübe etmiştir."
    ],
    "sultanQuote": "Avusturya surları ve kışın dondurucu ayazı şimdilik bizlere set çekse de, İslam ordusunun şanlı azmi her an bu kibirli surları aşacak azamettedir. Bu kuşatma biter lakin heybetimiz baki kalır!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","hills","hills","plain","plain","plain","plain","hills","hills","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Kanuni S. Süleyman",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "SÜ"
      },
      {
        "id": "a_sip",
        "name": "Akıncı Süvari Alayları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 140,
        "maxHp": 140,
        "faction": "A",
        "alive": true,
        "initials": "AS"
      },
      {
        "id": "a_foot",
        "name": "Yeniçeri Sipahiler Taburları",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 130,
        "maxHp": 130,
        "faction": "A",
        "alive": true,
        "initials": "YS"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kont Salm",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "KS"
      },
      {
        "id": "b_kn",
        "name": "Habsburg Zırhlı Muhafızları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "HM"
      },
      {
        "id": "b_foot",
        "name": "Müdafa Barikat Piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "MB"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "preveze",
    "name": "Preveze Deniz Savaşı",
    "year": 1538,
    "commanderA": "Barbaros Hayreddin Paşa",
    "commanderB": "Andrea Doria",
    "factionA": "Osmanlı Donanması",
    "factionB": "Haçlı Donanması",
    "mapCoords": {
      "x": 3,
      "y": 58
    },
    "causes": [
      "Barbaros Hayreddin Paşa komutasındaki Osmanlı Donanması'nın Ege ve Akdeniz'deki fetihlerinin Haçlıları rahatsız etmesi.",
      "Papa öncülüğünde Christian ittifakı kurulup Akdeniz'den Türk varlığını tamamen silmek istenmesi."
    ],
    "consequences": [
      "<b><u>Akdeniz bir Türk gölü haline gelmiştir</u></b>.",
      "Savaşın kazanıldığı tarih olan 28 Eylül günümüzde her yıl \"Türk Denizcilik Günü\" ve \"Donanma Günü\" olarak gururla kutlanır.",
      "Suriye, Mısır ve Kuzey Afrika deniz yolları Osmanlı güvencesine alınmıştır."
    ],
    "sultanQuote": "Denize hâkim olan cihana hâkim olur! Kadırgalarımız rüzgârsız havada dahi Haçlı kalyonlarını darmadağın etmeye kadirdir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Barbaros H. Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "BH"
      },
      {
        "id": "a_sip",
        "name": "Turgut Reis Forsaları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "TR"
      },
      {
        "id": "a_foot",
        "name": "Levent Tüfekçileri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "LV"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Amiral Andrea Doria",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "AD"
      },
      {
        "id": "b_kn",
        "name": "Ceneviz Dev Kalyonları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "DK"
      },
      {
        "id": "b_foot",
        "name": "Venedik Bahriyelileri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "VB"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "cerbe",
    "name": "Cerbe Deniz Savaşı",
    "year": 1560,
    "commanderA": "Piyale Paşa",
    "commanderB": "Giovanni Andrea Doria",
    "factionA": "Osmanlı Donanması",
    "factionB": "Birleşik Haçlı Donanması",
    "mapCoords": {
      "x": 2,
      "y": 88
    },
    "causes": [
      "Haçlıların Kuzey Afrika'daki Trablusgarp ve Cerbe kalesini Türklerden geri almak istemesi.",
      "Preveze sonrası kaybedilen prestiji tekrar kazanma gailesi."
    ],
    "consequences": [
      "Piyale Paşa ve Turgut Reis komutasındaki donanma Haçlı birleşik kuvvetlerini ağır hezimete uğratmıştır.",
      "<b><u>Akdeniz'deki Türk üstünlüğü en yüksek seviyeye ulaşmış, Batı Akdeniz suları tamamen kontrol altına alınmıştır</b></u>.",
      "Trablusgarp'ın Osmanlı kimliği tamamen pekişmiştir."
    ],
    "sultanQuote": "Cerbe suları haçlı kibirinin bir kez daha darmadağın olduğu yerdir. Mavi vatan donanmamızındır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Piyale Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "PP"
      },
      {
        "id": "a_sip",
        "name": "Turgut Reis Kalyonları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "TR"
      },
      {
        "id": "a_foot",
        "name": "Bahriye Savaşçıları",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "BS"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "G. Andrea Doria",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "GD"
      },
      {
        "id": "b_kn",
        "name": "İspanyol Galleonları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "SG"
      },
      {
        "id": "b_foot",
        "name": "Venedik Askerleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "VA"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "zigetvar",
    "name": "Zigetvar Seferi (Kanuni'nin Son Seferi)",
    "year": 1566,
    "commanderA": "Kanuni Sultan Süleyman (Sokullu Mehmed Paşa)",
    "commanderB": "Kont Nikola Zrinski",
    "factionA": "Osmanlı Ordusu",
    "factionB": "Habsburg / Hırvat Kale Muhafızları",
    "mapCoords": {
      "x": 12,
      "y": 23
    },
    "causes": [
      "Habsburgların Osmanlı egemenliğindeki Erdel (Transilvanya) topraklarına müdahale edip vergisini geciktirmesi ve sınır boylarında hırsızlık yapması.",
      "73 yaşındaki hasta padişah Kanuni'nin, askerlerdeki fütursuzluğu gidermek, disiplini tazelemek ve ordunun başında sefere çıkma şerefini baki kılmak istemesi."
    ],
    "consequences": [
      "<b><u>Kanuni Sultan Süleyman Han'ın hayattaki son seferidir</b></u>. Zigetvar kalesi fethedilmeden bir gün evvel çadırında vefat etmiştir.",
      "Ordu dağılmasın, askerde isyan veya yılgınlık çıkmasın diye Başvezir <b><u>Sokullu Mehmed Paşa, padişahın vefatını tam 48 gün boyunca gizlemiştir</b></u>. Ta ki yeni padişah II. Selim (Sarı Selim) Belgrad'a gelene değin.",
      "Zigetvar kalesi büyük başarıyla fethedilmiş, Kanuni'nin vefatıyla Osmanlı Devleti'nin en parlak 'Yükselme / Altın Çağ devri' sona ermiştir."
    ],
    "sultanQuote": "Bedenimiz yorgun, yaşımız kemale ermiş olsa da, Hakk rızası yolunda at sırtında can vermek bizim için en kutlu saadettir. Zigetvar düşecek, mülk-ü İslam payidar kalacaktır!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","hills","hills","plain","plain","plain","plain","hills","hills","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Sokullu Mehmed Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "SM"
      },
      {
        "id": "a_sip",
        "name": "Kanuni Muhafız Alayı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 140,
        "maxHp": 140,
        "faction": "A",
        "alive": true,
        "initials": "MS"
      },
      {
        "id": "a_foot",
        "name": "Eski Sipahiler ve Yeniçeriler",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 155,
        "maxHp": 155,
        "faction": "A",
        "alive": true,
        "initials": "ES"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Nikola Zrinski",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "NZ"
      },
      {
        "id": "b_kn",
        "name": "Zigetvar Habsburg Şövalyesi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "ZK"
      },
      {
        "id": "b_foot",
        "name": "Kale Hırvat Savunma Alayı",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "HS"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "kibris1571",
    "name": "Kıbrıs'ın Fethi ve İnebahtı Muharebesi",
    "year": 1571,
    "commanderA": "Lala Mustafa Paşa & Piyale Paşa",
    "commanderB": "Amiral Don Juan (Kutsal İttifak)",
    "factionA": "Osmanlı Donanması & Karacıları",
    "factionB": "Venedik Cumhuriyeti & Kutsal İttifak Haçlı Donanması",
    "mapCoords": {
      "x": 38,
      "y": 55
    },
    "causes": [
      "Venediklilerin elindeki Kıbrıs Adası'nın Osmanlı hac ve ticaret gemilerini tehdit eden vahşi korsan yuvası olması ve can güvenliğinin ortadan kalkması.",
      "Kıbrıs'ın fethi sonrası galeyana gelen Avrupa'da papanın önderliğinde çok büyük bir 'Kutsal İttifak' donanması toplanması."
    ],
    "consequences": [
      "Lala Mustafa Paşa komutasındaki kahraman gazilerce <b><u>Kıbrıs Adası fethedilmiştir (1571)</b></u>, Doğu Akdeniz tamamen emniyete alınmıştır.",
      "Bunu sindiremeyen Haçlı Donanması, Osmanlı Donanması'nı Yunanistan <b><u>İnebahtı Körfezi'nde yakarak imha etmiştir</b></u>. Donanmamızın tarihte ilk kez yakıldığı olaydır.",
      "Gazi Sokullu Mehmed Paşa, Venedik elçisine meşhur cevabını vermiştir: <i>'Biz Kıbrıs'ı alarak sizin sakalınızı tıraş ettiniz; siz İnebahtı'da donanmamızı yakarak kolumuzu kestiniz. Yakılan sakal daha gür çıkar, kesilen kol yerine gelmez.'</i>"
    ],
    "sultanQuote": "Kıbrıs'ın fethi Müslüman ticaretinin hürriyet senedidir! İnebahtı dumanı altında yanan her bir kadırgamızın yerine, koca denizleri fethedecek daha şanlı nice donanmalar inşa etmeye muktediriz!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","hills","hills","plain","plain","plain","plain","hills","hills","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Lala Mustafa Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 160,
        "maxHp": 160,
        "faction": "A",
        "alive": true,
        "initials": "LM"
      },
      {
        "id": "a_sip",
        "name": "Akdeniz Donanma Piyadesi",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 140,
        "maxHp": 140,
        "faction": "A",
        "alive": true,
        "initials": "DP"
      },
      {
        "id": "a_foot",
        "name": "Lefkoşa Muhasaracı Erleri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "LE"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Don Juan",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "DJ"
      },
      {
        "id": "b_kn",
        "name": "Kutsal İttifak Kalyoncuları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "SK"
      },
      {
        "id": "b_foot",
        "name": "Lefkoşa Muhafız Garnizonu",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "VG"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "hacova",
    "name": "Haçova Meydan Muharebesi",
    "year": 1596,
    "commanderA": "Sultan III. Mehmed / Cafer Paşa",
    "commanderB": "Arşidük Maximilian",
    "factionA": "Osmanlı İmparatorluğu (Eğri Fatihi)",
    "factionB": "Habsburg / Avusturya Birleşik Ordusu",
    "mapCoords": {
      "x": 5,
      "y": 11
    },
    "causes": [
      "Avusturya'nın Eğri ve Estergon kalelerini geri almak için başlattığı sefer.",
      "Sultan III. Mehmed'in ordunun başında sefere çıkması kararlılığı."
    ],
    "consequences": [
      "Savaşın başında Osmanlı gerilemiş ve ordugah yağmalanmıştır. Ancak <b><u>saray aşçıları ve hademelerinin dervişçe müdafaası (Kepçe Kazan Savaşı)</b></u> haçlıları şaşırtıp bozguna uğratmıştır.",
      "Sultan III. Mehmed zaferle birlikte 'Eğri Fatihi' unvanını almıştır.",
      "Osmanlı İmparatorluğu'nun tarihte <b><u>kazandığı son büyük meydan savaşıdır</b></u>."
    ],
    "sultanQuote": "Hademe ve aşçımızın kepçe ile kazandığı bu şanlı gün, sarsılan nizamımızın kudretini baki kılacaktır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "III. Mehmed",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "M3"
      },
      {
        "id": "a_sip",
        "name": "Akıncı Alayları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "AA"
      },
      {
        "id": "a_foot",
        "name": "Aşçı ve Kepçeliler Sınıfı",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AK"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Arş. Maximilian",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "AM"
      },
      {
        "id": "b_kn",
        "name": "Avusturya Ağır Zırhlısı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "AZ"
      },
      {
        "id": "b_foot",
        "name": "Habsburg Tüfekçileri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "HT"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "hotin",
    "name": "Hotin Seferi",
    "year": 1621,
    "commanderA": "Sultan II. Osman (Genç Osman)",
    "commanderB": "Jan Karol Chodkiewicz",
    "factionA": "Osmanlı Ordusu",
    "factionB": "Lehistan Krallığı",
    "mapCoords": {
      "x": 18,
      "y": 3
    },
    "causes": [
      "Lehistan'ın Boğdan / Moldova'nın iç işlerine sınır tecavüzleri yapması ve Türk kazaklar üzerindeki hakimiyeti sarsma arayışları."
    ],
    "consequences": [
      "Sert kış şartları ve Yeniçeri Ocağının disiplinsizliği, gayretsizliği sonucu kuşatma kaldırılarak sadece barış antlaşması imzalanabilmiştir.",
      "<b><u>II. Osman (Genç Osman) Yeniçeri Ocağı'nı tamamen kaldırma fikrini</b></u> ilk kez bu seferde tasarlamıştır.",
      "Yeniçeriler bu tasarımı haber alınca feci bir isyanla Genç Osman'ı şehit etmişlerdir."
    ],
    "sultanQuote": "Yeniçerinin derdi kavgayla değil, kesesiyledir! Bu çöken ocağı yıkarak öz Türkmen yiğitleriyle milli nizam kurmak her Türk hakanının vazifesidir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Genç Osman",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "GO"
      },
      {
        "id": "a_sip",
        "name": "Saray Yeniçerileri (İsteksiz)",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "YI"
      },
      {
        "id": "a_foot",
        "name": "Bağlı Sipahi Birliği",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "SB"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Hetman Jan",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "HJ"
      },
      {
        "id": "b_kn",
        "name": "Seçkin Kanatlı Polonya Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "KS"
      },
      {
        "id": "b_foot",
        "name": "Lehistan Muhafız alayı",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "LM"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "bagdat",
    "name": "Bağdat Seferi",
    "year": 1638,
    "commanderA": "Sultan IV. Murad (Bağdat Fatihi)",
    "commanderB": "Safevi Garnizon Liderleri",
    "factionA": "Osmanlı İmparatorluğu",
    "factionB": "Safevi Devleti",
    "mapCoords": {
      "x": 92,
      "y": 85
    },
    "causes": [
      "Safevilerin ata yadigarı Bağdat'ı tekrar ele geçirmesi üzerine IV. Murad'ın doğudaki Safevi tehdidini bitirmek ve Bağdat'ı almak için sefere çıkması."
    ],
    "consequences": [
      "IV. Murad, kırk günlük çetin kuşatma ile Bağdat'ı fethetmiş ve bizzat <b><u>'Bağdat Fatihi'</b></u> unvanıyla taçlanmıştır.",
      "Savaşın sonucunda 1639 yılında imzalanan <b><u>Kasr-ı Şirin Antlaşması</b></u> ile günümüz Türkiye-İran hudut sınırının temeli atılmıştır."
    ],
    "sultanQuote": "Bağdat gibi şehir, cihan gibi vatan bulunmaz! Bu şanlı belde ebediyen Osmanlı adaletinin mülküdür!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "IV. Murad",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "M4"
      },
      {
        "id": "a_sip",
        "name": "Zırhlı Sipahi Akıncıları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "ZA"
      },
      {
        "id": "a_foot",
        "name": "Murad'ın Demir Tüfekçileri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "MT"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Şah Safi Lideri",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "ŞS"
      },
      {
        "id": "b_kn",
        "name": "Safevi Saray Atlıları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "SA"
      },
      {
        "id": "b_foot",
        "name": "Kale Savunma Birliği",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "KS"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "viiyana",
    "name": "II. Viyana Kuşatması",
    "year": 1683,
    "commanderA": "Merzifonlu Kara Mustafa Paşa",
    "commanderB": "Kral Jan Sobieski",
    "factionA": "Osmanlı Donanması & Ordu Güçleri",
    "factionB": "Kutsal Roma İttifakı",
    "mapCoords": {
      "x": 2,
      "y": 5
    },
    "causes": [
      "Vezir Merzifonlu Kara Mustafa Paşa'nın hırsı ve Macar Tökeli İmre'nin yardım çağrısı neticesinde Avusturya'ya darbe vurulmak istenmesi."
    ],
    "consequences": [
      "Kuşatmanın uzaması ve Kırım hanının koruması gereken Tuna köprülerini tutmaması neticesinde yardıma koşan Leh kralının süvarileriyle ordu bozguna uğramıştır.",
      "Bu yenilgi, 16 yıl sürecek Kutsal İttifak savaşlarına ve 1699 **Karlofça Antlaşması'na** doğrudan yol açmıştır.",
      "Karlofça ile batıda ilk kez devasa topraklar kaybedilmiş ve <b><u>Gerileme Dönemi</b></u> fiilen başlamıştır.",
      "Türk ordularının II. Viyana ile başlayan tarihi geri çekilme süreci, Sakarya savaşına kadar sürmüştür."
    ],
    "sultanQuote": "Mustafa Paşa'nın hırsı Tuna boylarını keder etti. Geri çekilen bu şanlı sancak, inşallah bir gün tekrar parlayacaktır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Kara Mustafa Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "KP"
      },
      {
        "id": "a_sip",
        "name": "Osmanlı Kuşatma Topçusu",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "KT"
      },
      {
        "id": "a_foot",
        "name": "Tünelci Yeniçeriler",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TY"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kral Sobieski",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "KS"
      },
      {
        "id": "b_kn",
        "name": "Lehistan Winged Hussar",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "WH"
      },
      {
        "id": "b_foot",
        "name": "Avusturya Koruma Alayı",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "AK"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "prut",
    "name": "Prut Savaşı",
    "year": 1711,
    "commanderA": "Baltacı Mehmed Paşa",
    "commanderB": "Çar I. Petro (Büyük Petro)",
    "factionA": "Osmanlı Devleti & Kırım Hanlığı",
    "factionB": "Rus Çarlığı Ordusu",
    "mapCoords": {
      "x": 14,
      "y": 6
    },
    "causes": [
      "Poltava yenilgisinden sonra Osmanlı topraklarına sığınan İsveç kralı Demirbaş Şarl'ın kışkırtmaları.",
      "Osmanlığın Karlofça ile kaybettiği yerleri (özellikle Azak kalesini) Rusya'dan geri alma arzusu."
    ],
    "consequences": [
      "Baltacı Mehmed Paşa, Rus Çarı Petro ve ordusunu Prut bataklığında tamamen kıskaca alıp teslim alma durumuna getirmiştir.",
      "Yeniçerilere bütünüyle güvenemeyen Baltacı, Petro'nun teslim teklifini kabul ederek Prut barış antlaşmasını imzalamıştır.",
      "<b><u>Karlofça ile kaybedilen toprakların geri alınabileceği ÜMİDİ ilk kez bu zaferle doğmuştur</b></u>.",
      "Azak kalesi geri alınmış, sıcak deniz hayali kuran Çar geçici olarak durdurulmuştur."
    ],
    "sultanQuote": "Prut sularının bataklığında Çar Petro merhamet diledi. Kaybedilen mülkleri rüyada değil, kılıçla geri almanın vaktidir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Baltacı Mehmed Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "BP"
      },
      {
        "id": "a_sip",
        "name": "Kırım Hanatı Atlıları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "KA"
      },
      {
        "id": "a_foot",
        "name": "Kuşatmacı Azaplar",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "KA"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Çar Petro",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "CP"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Dragoon Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "DS"
      },
      {
        "id": "b_foot",
        "name": "Rus Kar piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "RP"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "belgrad1739",
    "name": "Belgrad Savaşları ve Antlaşması",
    "year": 1739,
    "commanderA": "Humbaracı Ahmet Paşa & I. Mahmut",
    "commanderB": "Avusturya Sınır Komutanı & Rus Generali",
    "factionA": "Osmanlı İmparatorluğu (Humbaracılar)",
    "factionB": "Avusturya Arşidüklüğü & Rus Çarlığı Birleşik Seferi",
    "mapCoords": {
      "x": 15,
      "y": 25
    },
    "causes": [
      "Avusturya ve Rusya'nın gizlice ittifak yaparak Osmanlı topraklarını balkanlardan paylaşma projesiyle topyekün saldırıya geçmesi.",
      "Lale Devri sonrasındaki düzensizlikleri fırsat bilip Osmanlı balkan ve kırım nüfuzunu tarih sahnesinden kazımak istemeleri."
    ],
    "consequences": [
      "Batı tarzı yapılan ilk askeri reformların meyvesi olan <b><u>Humbaracı Ahmet Paşa'nın (Comte de Bonneval) topçu ve humbaracı ocağı reformları</b></u> sayesinde ordu çarpıcı zaferler kazanmıştır.",
      "1739 Belgrad Antlaşması ile Belgrad, Avusturya'dan <b><u>geri alınmış</b></u> ve Karadeniz'in <b><u>Türk gölü olduğu son kez tescillenmiştir</b></u>.",
      "Osmanlı Devleti'nin 18. yüzyılda batıda elde ettiği <b><u>son büyük kazançlı zirve antlaşmasıdır</b></u>, bu anlaşmadan sonra balkan hattında 1768'e dek uzun bir barış dönemi başlamıştır."
    ],
    "sultanQuote": "Humbaracılarımızın ateşi kafirin kalbine korku saldı! Belgrad geri alındı, Karadeniz şanlı sancağımızın sularında bir defa daha Türk gölü olarak kükredi ey gaziler!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","hills","hills","plain","plain","plain","plain","hills","hills","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Humbaracı Ahmet Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "HA"
      },
      {
        "id": "a_sip",
        "name": "Nizam-ı Cedid Öncesi Tımar Süvarileri",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 130,
        "maxHp": 130,
        "faction": "A",
        "alive": true,
        "initials": "NS"
      },
      {
        "id": "a_foot",
        "name": "Islah Edilmiş Humbaracı Topçuları",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 160,
        "maxHp": 160,
        "faction": "A",
        "alive": true,
        "initials": "HT"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Avusturya Generali Wallis",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "GW"
      },
      {
        "id": "b_kn",
        "name": "Avusturya Ejderha Savaşçıları",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "AE"
      },
      {
        "id": "b_foot",
        "name": "Habsburg İttifak Piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "HI"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "cesme",
    "name": "Çeşme Baskını (Donanma Yangını)",
    "year": 1770,
    "commanderA": "Cezayirli Gazi Hasan Paşa",
    "commanderB": "Amiral Spiridov",
    "factionA": "Osmanlı Donanması",
    "factionB": "Rus Çarlığı Baltık Filosu",
    "mapCoords": {
      "x": 22,
      "y": 52
    },
    "causes": [
      "Osmanlı-Rus savaşı sürerken Baltık'tan yola çıkan Rus donanmasının Akdeniz'e sızıp Osmanlı donanmasını imha etme planı."
    ],
    "consequences": [
      "Çeşme limanında gafil avlanan Osmanlı donanması Rus kundakçı gemileriyle tamamen yakılmıştır. Bu, tarihte donanmamızın <b><u>yakıldığı 2. büyük olaydır (İnebahtı, Navarin ve Sinop ile birlikte)</b></u>.",
      "Savaşın sonunda acı bir darbe olarak 1774 **Küçük Kaynarca Antlaşması** imzalanmış ve **Kırım bağımsız olmuştur**.",
      "Türk ve Müslüman nüfusa sahip koca bir Karadeniz toprağı ilk kez elden uçmuştur."
    ],
    "sultanQuote": "Çeşme'de demirli gemilerimizin yanması gafletimizin narına şahittir! Kırım'ın kaybı kalbimizde onulmaz bir yara açtı!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Gazi Hasan Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "HP"
      },
      {
        "id": "a_sip",
        "name": "Liman Koruma Kadırgası",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "KK"
      },
      {
        "id": "a_foot",
        "name": "Akdeniz Leventi",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AL"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Amiral Spiridov",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "AS"
      },
      {
        "id": "b_kn",
        "name": "Baltık Dev Fırkateyni",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "BF"
      },
      {
        "id": "b_foot",
        "name": "Rus Deniz Piyadesi",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "RD"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "akka",
    "name": "Akka Kuşatması",
    "year": 1799,
    "commanderA": "Cezzar Ahmed Paşa",
    "commanderB": "Napolyon Bonapart",
    "factionA": "Osmanlı Devleti (Nizam-ı Cedit)",
    "factionB": "Fransız Doğu Sefer Ordusu",
    "mapCoords": {
      "x": 56,
      "y": 89
    },
    "causes": [
      "Napolyon'un İngiltere'nin doğu sömürge yollarını tıkamak için asilerce Mısır'ı işgal edip Suriye üzerinden Osmanlı'yı tümden yıkmak istemesi."
    ],
    "consequences": [
      "Akka kalesinde 80'lik ihtiyar <b><u>Cezzar Ahmed Paşa</b></u> idaresindeki çiçeği burnunda <b><u>Nizam-ı Cedit ordusu</b></u>, Napolyon'un yenilmez denilen ordusunu hüsrana uğratmıştır.",
      "Napolyon: 'O ihtiyara yenilmeseydim, tüm doğunun imparatoru olurdum' demiştir.",
      "Bu zafer Nizam-ı Cedit ordusunun <b><u>dünyadaki ilk ve tek büyük askeri zaferidir</b></u>."
    ],
    "sultanQuote": "Akka surları Napolyon'un kibirine mezar oldu. Cezzar paşamız ve yeni nizami ak askerlerimiz muzafferdir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Cezzar Ahmed Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "CP"
      },
      {
        "id": "a_sip",
        "name": "Nizam-ı Cedit Alayı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "NC"
      },
      {
        "id": "a_foot",
        "name": "Garnizon Akka Muhafazı",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "AM"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Napolyon Bonapart",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "NB"
      },
      {
        "id": "b_kn",
        "name": "Fransız Grenadier Birliği",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "FB"
      },
      {
        "id": "b_foot",
        "name": "Mısır Sefer Piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "SP"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "navarin",
    "name": "Navarin Baskını",
    "year": 1827,
    "commanderA": "Müşterek Osmanlı-Mısır Filosu",
    "commanderB": "Amiral Edward Codrington",
    "factionA": "Osmanlı-Mısır Donanması",
    "factionB": "İngiliz, Fransız ve Rus Birleşik Filosu",
    "mapCoords": {
      "x": 4,
      "y": 64
    },
    "causes": [
      "Yunan isyanının bastırılmasını istemeyen Avrupalı devletlerin tek taraflı müdahale ederek Osmanlı donanmasını gafil avlama isteği."
    ],
    "consequences": [
      "Navarin limanındaki Osmanlı ve Mısır donanması müttefik ateşiyle ansızın tamamen yakılmıştır. Bu, donanmamızın tarihte <b><u>yakıldığı 3. büyük olaydır</b></u>.",
      "Osmanlı'nın deniz koruması çökmüş ve 1829 Edirne Antlaşması ile **Yunanistan bağımsızlığını kazanmıştır** (Ayrılan ilk azınlık).",
      "İmparatorluğun dağılma sancakları yükselmiştir."
    ],
    "sultanQuote": "Dost görünümlü devletlerin kalleş baskını donanmamızı yutmuş, lakin bu mülk küllerinden daha gür doğmayı bilecektir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Osmanlı Kaptan-ı Deryası",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "KD"
      },
      {
        "id": "a_sip",
        "name": "Kıyı Bataryası (Navarin)",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "KB"
      },
      {
        "id": "a_foot",
        "name": "Liman Leventleri",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "LL"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Amiral Codrington",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "EC"
      },
      {
        "id": "b_kn",
        "name": "Kraliyet HMS Zırhlısı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "HZ"
      },
      {
        "id": "b_foot",
        "name": "Müttefik Muharip Bahriyeliler",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "MM"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "kirim",
    "name": "Kırım Savaşı",
    "year": 1853,
    "commanderA": "Ömer Paşa",
    "commanderB": "Prens Mensikov",
    "factionA": "Osmanlı İmparatorluğu (İttifak Destekli)",
    "factionB": "Rus İmparatorluğu Orduları",
    "mapCoords": {
      "x": 48,
      "y": 5
    },
    "causes": [
      "Rusya'nın kutsal yerler davasını bahane ederek 'Hasta Adam' gördüğü Osmanlı'yı tamamen paylaşmak ve boğazları ele geçirmek istemesi.",
      "Rusların Sinop limanındaki Osmanlı donanmasını yakarak (**yangınların 4. ve son olayı**) savaşı patlatması."
    ],
    "consequences": [
      "Osmanlı; müttefikleri İngiltere, Fransa ve Piyemonte ile birlikte Rusya'yı kesin hezimete uğratmıştır.",
      "Savaş masrafları için Osmanlı tarihinde <b><u>ilk kez dış borç (İngiltere'den) alınmıştır</b></u>.",
      "1856 Paris Antlaşması ile Osmanlı bir **Avrupa devleti kabul edilmiş**, toprak bütünlüğü Avrupa devletlerinin garantisine alınmıştır."
    ],
    "sultanQuote": "Donanmamız son kez Sinop'ta yandı lakin Kırım cephesinde Rus haddini bildirdik. Borç defterleri ise hazinemizin hüzün yaprağıdır.",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Ömer Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "ÖP"
      },
      {
        "id": "a_sip",
        "name": "İngiliz-Fransız Destek Süvarisi",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "İF"
      },
      {
        "id": "a_foot",
        "name": "Osmanlı Muharip Taburu",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "OM"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Prens Mensikov",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "PM"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Çarlık Alayı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "ÇA"
      },
      {
        "id": "b_foot",
        "name": "Sivastopol Garnizon Askeri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "SG"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "harb93",
    "name": "93 Harbi (1877-1878 Savaşı)",
    "year": 1877,
    "commanderA": "Gazi Osman Paşa / Gazi Ahmet Muhtar Paşa",
    "commanderB": "Arşidük Nicholas",
    "factionA": "Osmanlı Ordusu (Tabyalar)",
    "factionB": "Rus Çarlığı Sefer Orduları",
    "mapCoords": {
      "x": 10,
      "y": 19
    },
    "causes": [
      "Rusya'nın Panslavizm rüyasıyla Balkanlar ve Kafkasya üzerinden çok yönlü bir imha taarruzu başlatarak Osmanlı'yı tamamen yıkmak istemesi."
    ],
    "consequences": [
      "Plevne'de Gazi Osman Paşa'nın destansı savunmasına rağmen ne yazık ki yenilgiyle sonuçlanmıştır. Ruslar Yeşilköy'e kadar girmiştir.",
      "Berlin Antlaşması ile **Sırbistan, Karadağ ve Romanya bağımsız olmuş**, Kars-Ardahan-Batum Ruslara bırakılmıştır.",
      "Tarihi efsane tabyalarda Nene Hatun'un mücadelesi diller destan olmuştur."
    ],
    "sultanQuote": "Plevne sarsıldı, kafkaslar düştü, koca bir mülk gözyaşlarıyla bölündü! Gazi Osman Paşa'nın cansiperane müdafaası şerefli bir tesellidir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Gazi Osman Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "GO"
      },
      {
        "id": "a_sip",
        "name": "Plevne Savunma Atlısı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "PA"
      },
      {
        "id": "a_foot",
        "name": "Sihirli Tabya Alayı",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "ST"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Dük Nicholas",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "DN"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Rus Kazak Atlısı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "RK"
      },
      {
        "id": "b_foot",
        "name": "Panslavist Tugaylar",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "PT"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "domeke",
    "name": "Dömeke Meydan Muharebesi",
    "year": 1897,
    "commanderA": "Ethem Paşa",
    "commanderB": "Veliaht Prens Konstantin",
    "factionA": "Osmanlı İmparatorluğu (Nizamiye)",
    "factionB": "Yunanistan Krallığı Ordusu",
    "mapCoords": {
      "x": 5,
      "y": 48
    },
    "causes": [
      "Yunanlıların Girit'i ilhak etme girişimleri ve sınır tabyalarımıza saldırarak asiler kışkırtması."
    ],
    "consequences": [
      "Nizami askeri alaylarımız Yunan kuvvetlerini Dömeke sahasında tamamen imha etmiş ve Atina yolları açılmıştır.",
      "Osmanlı İmparatorluğu'nun tarihte <b><u>kazandığı son büyük meydan savaşı zaferidir</b></u>.",
      "Genç yaşta Manastır askeri lisesinde talebe olan **Mustafa Kemal bu savaşa katılmak için okuldan kaçmış** fakat yakalanmıştır. Savaş için: **'Gençliğimin en büyük hayaliydi, bu savaşa katılmayı çok istemiştim'** demiştir."
    ],
    "sultanQuote": "Dömeke ovasında dökülen her ter Atina önlerinde kılıcımızın gücüdür lakin masada diplomatik kuşatma gaza kılıcımızı durdurmaya muktedirdir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Ethem Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "EP"
      },
      {
        "id": "a_sip",
        "name": "Nizamiye Atlı Alayı",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "NA"
      },
      {
        "id": "a_foot",
        "name": "Gönüllüler Alayı",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "GA"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Prens Konstantin",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "PK"
      },
      {
        "id": "b_kn",
        "name": "Kraliyet Yunan Süvarisi",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "YS"
      },
      {
        "id": "b_foot",
        "name": "Yunan Piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "YP"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "trablusgarp",
    "name": "Trablusgarp Savaşı",
    "year": 1911,
    "commanderA": "Gazeteci Şerif Bey (Mustafa Kemal) & Enver Bey",
    "commanderB": "General Caneva",
    "factionA": "Osmanlı Subayları & Yerli Mücahitler",
    "factionB": "İtalya Krallığı İşgal Gücü",
    "mapCoords": {
      "x": 6,
      "y": 92
    },
    "causes": [
      "Siyasi birliğini geç kuran İtalya'nın sömürge edinmek için Osmanlı'nın savunmasız Trablusgarp (Libya) toprağına saldırması.",
      "Osmanlığın buraya karadan (Mısır işgali nedeniyle) ve denizden (donanma zayıflığı nedeniyle) yardım gönderememesi."
    ],
    "consequences": [
      "Mustafa Kemal, Enver Bey ve arkadaşları gizli yollarla sızıp yerli halkı örgütleyerek **Derne, Tobruk ve Bingazi'de** İtalyanları kıyıya hapsetmiştir.",
      "Bu mücadele Mustafa Kemal'in sömürgeciliğe karşı verdiği **ilk askeri zaferidir**.",
      "Balkan Savaşları patlak verince imzalanan **Uşi Antlaşması** ile Trablusgarp İtalyanlara bırakılmış, Kuzey Afrika'daki son toprak kaybedilmiştir."
    ],
    "sultanQuote": "Derne ve Tobruk'ta yerli halkı bir kılan mücahit subaylarımız sömürgeciye tokat atmıştır. Trablusgarp kalbimizin bükülmez acısıdır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Gazeteci Şerif (M.Kemal)",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "MŞ"
      },
      {
        "id": "a_sip",
        "name": "Enver Bey Bingazi Gücü",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "EB"
      },
      {
        "id": "a_foot",
        "name": "Kuvvay-i Senusiye Mücahidi",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "SM"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Gen. Caneva",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "CC"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı İtalyan Kruvazörü",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "İK"
      },
      {
        "id": "b_foot",
        "name": "İtalyan Deniz Tugayları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "İT"
      }
    ],
    "era": "Milli Mücadele"
  },
  {
    "id": "balkan",
    "name": "Balkan Savaşları",
    "year": 1912,
    "commanderA": "Edirne Fatihi Enver Paşa / Mustafa Kemal",
    "commanderB": "Birleşik Balkan Orduları Komutanı",
    "factionA": "Osmanlı Balkan Ordusu",
    "factionB": "Balkan Koalisyonu (Bulgar, Sırp, Yunan)",
    "mapCoords": {
      "x": 13,
      "y": 22
    },
    "causes": [
      "Rusya kışkırtması ve milliyetçilik akımıyla birleşen Balkan devletlerinin Türk varlığını Avrupa'dan atmak istemesi."
    ],
    "consequences": [
      "Maalesef feci bozgunla Edirne, Makedonya dâhil elden gitmiştir. Arnavutluk bağımsızlığını ilan eden **son Balkan devleti** olmuştur.",
      "II. Balkan Savaşı'nda müttefikler bölüşüm kavgasıyla birbirine girince, **Edirne Fatihi Enver Paşa** tarihi kenti geri almıştır.",
      "Mustafa Kemal **Gelibolu'da** görev almış, bu görev ona Çanakkale'deki askeri başarılara temel olacak coğrafya/topoğrafya tecrübesini vermiştir."
    ],
    "sultanQuote": "Rumeli mülkünün kaybı asırlık kederimiz oldu lakin Enver Paşa ile Edirne'yi yeniden sancağımıza sarmak tek muradımızdı!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Enver Paşa",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "EP"
      },
      {
        "id": "a_sip",
        "name": "Gelibolu Akıncı Müfrezesi",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "GM"
      },
      {
        "id": "a_foot",
        "name": "Başıbozuk Muhafızlar",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "BM"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kral Savov",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "KS"
      },
      {
        "id": "b_kn",
        "name": "Zırhlı Bulgar Tugayı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "ZB"
      },
      {
        "id": "b_foot",
        "name": "Balkan Sırp Piyadeleri",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "SP"
      }
    ],
    "era": "Milli Mücadele"
  },
  {
    "id": "canakkale",
    "name": "Çanakkale Savaşı (Cephesi)",
    "year": 1915,
    "commanderA": "Yarbay Mustafa Kemal / Liman Paşa",
    "commanderB": "General Ian Hamilton",
    "factionA": "Osmanlı İmparatorluğu (Mütehassis Birlikler)",
    "factionB": "İtilaf Devletleri (İngiltere, Fransa, Anzaklar)",
    "mapCoords": {
      "x": 20,
      "y": 32
    },
    "causes": [
      "İtilaf Devletleri'nin Osmanlı Başkenti İstanbul'u süratle işgal ederek Osmanlıyı savaş dışı bırakma arzusu.",
      "Rusya'da yaklaşmakta olan iç karışıkları ve kıtlığı önleyecek askeri yardımı Çanakkale Boğazı'nı aşarak ulaştırma isteği.",
      "Balkan uluslarını İtilaf kuvvetleri safına dahil ederek savaşı çabucak sonlandırma emeli."
    ],
    "consequences": [
      "İtilaf donanmaları ve müttefik kara kuvvetleri Çanakkale boğazı müdafaasıyla <b><u>kesin bir hüsrana uğramıştır</b></u>.",
      "<b><u>I. Dünya Savaşı'nın süresi en az 2 yıl uzamıştır</b></u>.",
      "Boğazlar kilitlenip yardım gidemediği için Çarlık Rusyası'nda 1917 <b><u>Bolşevik İhtilali çıkarak imparatorluk yıkılmış</b></u> ve Rusya savaştan çekilmiştir.",
      "<b><u>Mustafa Kemal Paşa'nın askeri dehası Anafartalar Kahramanı unvanıyla</b></u> tescillenmiş ve bu şeref kendisini Kurtuluş Savaşı'nın tartışmasız lideri haline getirmiştir."
    ],
    "sultanQuote": "Ben size taarruzu emretmiyorum, ölmeyi emrediyorum! Biz ölene kadar geçecek zaman içinde yerimize diğer kuvvetler geçecektir!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Yarbay Mustafa Kemal",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "MK"
      },
      {
        "id": "a_sip",
        "name": "Kahraman 57. Piyade Alayı",
        "type": "infantry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "57"
      },
      {
        "id": "a_art",
        "name": "Mecidiye Tabyası Sahil Topçusu",
        "type": "artillery",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "MT"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Gen. Ian Hamilton",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "IH"
      },
      {
        "id": "b_kn",
        "name": "İngiliz Zırhlı Queen Elizabeth",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "QE"
      },
      {
        "id": "b_foot",
        "name": "Müttefik Anzak Kolorduları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "AK"
      }
    ],
    "era": "Milli Mücadele"
  },
  {
    "id": "inonu1",
    "name": "I. İnönü Savaşı",
    "year": 1921,
    "commanderA": "Miralay İsmet Bey (İnönü)",
    "commanderB": "General Anastasios Papulas",
    "factionA": "TBMM Düzenli Ordusu",
    "factionB": "Yunan Krallığı İşgal Gücü",
    "mapCoords": {
      "x": 32,
      "y": 38
    },
    "causes": [
      "Yeni kurulan TBMM düzenli ordusunu henüz başında yok ederek Sevr'i kabul ettirmek ve Ankara'ya girmek isteyen Yunanlılar.",
      "Kuvayımilliyeci Çerkez Ethem isyanının yarattığı asayiş boşluğundan faydalanma isteği."
    ],
    "consequences": [
      "TBMM düzenli ordularının kazandığı **ilk büyük askeri zaferdir**.",
      "Milletin düzenli orduya güveni artmış; **Teşkilat-ı Esasiye Kanunu (1921 Anayasası) ve İstiklal Marşı** süratle kabul edilmiştir.",
      "Londra Konferansı toplanmış, Sovyet Rusya ile **Moskova Dostluk Antlaşması ve Afganistan Dostluk Antlaşması** imzalanmıştır. (Kodlama: **TALİM**)."
    ],
    "sultanQuote": "İnönü mevzilerinde parlayan azim ve gayret, yeni meclisimizin ve hür Türkiye'nin bükülmez harcıdır!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Miralay İsmet Bey",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "İB"
      },
      {
        "id": "a_sip",
        "name": "Fahrettin Altay Atlıları",
        "type": "cavalry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "FA"
      },
      {
        "id": "a_foot",
        "name": "TBMM Düzenli Alayı",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TB"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Gen. Papulas",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "GP"
      },
      {
        "id": "b_kn",
        "name": "Yunan Ağır Topçu Alayı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "YT"
      },
      {
        "id": "b_foot",
        "name": "Evzon Tugayları",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "ET"
      }
    ],
    "era": "Milli Mücadele"
  },
  {
    "id": "kutahya",
    "name": "Kütahya-Eskişehir Savaşları",
    "year": 1921,
    "commanderA": "İsmet İnönü & Fevzi Çakmak",
    "commanderB": "Kral Konstantin",
    "factionA": "TBMM Düzenli Ordusu",
    "factionB": "Yunan Krallığı Ağır Taarruz Ordusu",
    "mapCoords": {
      "x": 34,
      "y": 41
    },
    "causes": [
      "İnönü'de iki kez durdurulan Yunan ordusunun kralın bizzat gelmesiyle topyekün bir imha gücü toplayarak taarruza kalkması."
    ],
    "consequences": [
      "Eskişehir, Kütahya ve Afyon kaybedilmiştir. Bu savaş, Kurtuluş Savaşı'nda aldığımız **tek yenilgidir**.",
      "Ordunun tamamen kırılmasını önlemek için Mustafa Kemal Paşa emriyle ordu **Sakarya Nehri'nin doğusuna çekilmiştir**.",
      "TBMM'de büyük tartışmalar çıkmış ve yasama-yürütme yetkileri geniş haiz olarak Mustafa Kemal'e **Başkomutanlık** verilmiştir. Hemen ardından **Tekalif-i Milliye Emirleri** ilan edilmiştir.",
      "Savaş sürerken dahi Ankara'da eğitim davasına dair **Maarif Kongresi** bizzat toplanmıştır."
    ],
    "sultanQuote": "Mevzileri Sakarya gerisine çekmek akıllıca ve askeri bir tedbirdir. Yeniden güçlenip nizam bozacağız!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "İsmet İnönü Lider",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "İİ"
      },
      {
        "id": "a_foot",
        "name": "TBMM Geri Çekilen Tabur",
        "type": "infantry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "GÇ"
      },
      {
        "id": "a_art",
        "name": "Seke Sahra Topçu Grubu",
        "type": "artillery",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TG"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Kral Konstantin",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "KK"
      },
      {
        "id": "b_kn",
        "name": "Taze Yunan Zırhlısı",
        "type": "enemy_heavy",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "YZ"
      },
      {
        "id": "b_foot",
        "name": "Yunan Evzon Birliği",
        "type": "enemy_foot",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "EB"
      }
    ],
    "era": "Milli Mücadele"
  },
  {
    "id": "sakarya",
    "name": "Sakarya Meydan Muharebesi",
    "year": 1921,
    "commanderA": "Başkomutan Mustafa Kemal Paşa",
    "commanderB": "General Anastasios Papulas",
    "factionA": "Türkiye Büyük Millet Meclisi (Türk Ordusu)",
    "factionB": "Yunan Krallığı İşgal Ordusu",
    "mapCoords": {
      "x": 39,
      "y": 40
    },
    "causes": [
      "Kütahya-Eskişehir muharebelerinde Türk ordusunun hızlıca geri çekilmesi üzerine Yunanlıların Ankara'ya girip TBMM'yi tamamen kapatmak istemesi.",
      "Sevr Antlaşması hükümlerini Türk milletine zorla kabul ettirme hedefi."
    ],
    "consequences": [
      "Türk ordusunun 1683 II. Viyana Kuşatmasından beri süren <b><u>tarihi geri çekilişi Sakarya Meydan Muharebesi ile SONA ERMİŞTİR</b></u> (\"Yurt Kurtaran Savaş\").",
      "Mustafa Kemal Paşa'ya TBMM tarafından <b><u>\"Gazi\" unvanı ile \"Mareşallik\" rütbesi</b></u> tevcih olunmuştur.",
      "Savaş sathı müdafaa stratejisiyle kesin zafere ulaşmıştır.",
      "Fransızlarla imzalanan 1921 Ankara Antlaşması ile <b><u>Hatay hariç Güney sınırımız tamamen güvence altına alınmıştır</b></u>."
    ],
    "sultanQuote": "Hattı müdafaa yoktur, sathı müdafaa vardır. O satıh bütün vatandır! Vatanın her karış toprağı vatandaşın kanıyla ıslanmadıkça terk olunamaz! İleri!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Başkomutan Mustafa Kemal",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "MK"
      },
      {
        "id": "a_foot1",
        "name": "Kuvayımilliye Alayı",
        "type": "infantry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "KM"
      },
      {
        "id": "a_foot2",
        "name": "Düzenli Ordu Tugayı",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "DO"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Gen. Papulas",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "PP"
      },
      {
        "id": "b_inf1",
        "name": "Yunan Evzon Tugayı",
        "type": "enemy_foot",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "E1"
      },
      {
        "id": "b_cav",
        "name": "Kraliyet Suvari Birliği",
        "type": "enemy_heavy",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "Y1"
      }
    ],
    "era": "Milli Mücadele"
  },
  {
    "id": "buyuktaarruz",
    "name": "Büyük Taarruz (Başkomutanlık)",
    "year": 1922,
    "commanderA": "Mustafa Kemal Atatürk",
    "commanderB": "General Nikolaos Trikopis",
    "factionA": "Türkiye Büyük Millet Meclisi Ordusu",
    "factionB": "Yunan İşgal Kuvvetleri",
    "mapCoords": {
      "x": 31,
      "y": 45
    },
    "causes": [
      "Sakarya Meydan Muharebesi ile savunma safhasını bitiren Türk ordusunun Yunanları Anadolu'dan tamamen temizlemek istemesi.",
      "Misak-ı Milli sınırlarını kesin olarak gerçekleştirmek."
    ],
    "consequences": [
      "<b><u>Kurtuluş Savaşı'nın askeri safhası başarıyla sonlanmıştır</u></b>.",
      "Anadolu'daki Yunan işgali tamamen sona ermiş ve Mudanya Ateşkes Antlaşması'na zemin hazırlanmıştır.",
      "Yunan ordusu Başkomutanı Trikopis esir alınmıştır.",
      "Fevzi Çakmak Paşa'ya göstermiş olduğu üstün başarılardan ötürü \"Mareşallik\" rütbesi tevcih edilmiştir."
    ],
    "sultanQuote": "Ordular, ilk hedefiniz Akdeniz'dir, ileri!",
    "gridTerrain": [
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "hills",
        "hills",
        "plain",
        "plain",
        "plain",
        "plain",
        "hills",
        "hills",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ],
      [
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain",
        "plain"
      ]
    ],
    "initialA": [
      {
        "id": "a_gen",
        "name": "Başkomutan Mustafa Kemal",
        "type": "general",
        "x": 2,
        "y": 1,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "MK"
      },
      {
        "id": "a_foot1",
        "name": "Mehmetçik Birinci Ordu",
        "type": "infantry",
        "x": 3,
        "y": 3,
        "hp": 135,
        "maxHp": 135,
        "faction": "A",
        "alive": true,
        "initials": "M1"
      },
      {
        "id": "a_foot2",
        "name": "Mehmetçik İkinci Ordu",
        "type": "infantry",
        "x": 4,
        "y": 5,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "M2"
      }
    ],
    "initialB": [
      {
        "id": "b_gen",
        "name": "Gen. Trikopis",
        "type": "enemy_general",
        "x": 8,
        "y": 2,
        "hp": 110,
        "maxHp": 110,
        "faction": "B",
        "alive": true,
        "initials": "TK"
      },
      {
        "id": "b_inf1",
        "name": "Hırpalanmış Yunan Tümeyleri",
        "type": "enemy_foot",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "Y1"
      },
      {
        "id": "b_cav",
        "name": "Yunan Artçı Suvarileri",
        "type": "enemy_heavy",
        "x": 6,
        "y": 6,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "YA"
      }
    ],
    "era": "Milli Mücadele"
  },
  {
    "id": "31_mart",
    "name": "31 Mart Vakası",
    "year": 1909,
    "commanderA": "Mahmut Şevket Paşa & Kolağası Mustafa Kemal",
    "commanderB": "Hafız İsmail (İsyancı Lideri)",
    "factionA": "Meşrutiyet Yanlısı Hareket Ordusu",
    "factionB": "Monarşi Taraftarı İsyancı Avcı Taburları",
    "mapCoords": { "x": 28, "y": 35 },
    "causes": [
      "Osmanlı'nın ilk anayasası Kanun-ı Esasi'nin yeniden ilanı (II. Meşrutiyet) sonrası monarşi yanlılarının ve gerici odakların anayasal düzeni yıkıp mutlakıyeti getirmek istemesi.",
      "İttihat ve Terakki karşıtı gazetecilerin katledilmesiyle (Hasan Fehmi vb.) tırmanan toplumsal gerilim."
    ],
    "consequences": [
      "Selanik'ten yola çıkan ve ismini kurmay yüzbaşı **Kolağası Mustafa Kemal**'in koyduğu <b><u>Hareket Ordusu</b></u> isyanı kanlı bir şekilde bastırmıştır.",
      "Milli tarihimizde **Mustafa Kemal Atatürk'ün tarih sahnesine çıktığı ilk olaydır** ve Hareket Ordusu'na kurmay başkanlık yapmıştır.",
      "<b><u>II. Abdülhamid</b></u> isyandaki rolü ithamıyla meclis kararı vasıtasıyla tahttan indirilmiş (yerine V. Mehmed Reşat getirilmiş), Türk tarihinde **meclis kararıyla tahttan indirilen ilk padişah** olmuştur."
    ],
    "sultanQuote": "Meşru düzeni korumak ve tebaayı muhafaza etmek için vatan evlatlarının canını tehlikeye atmak hüsrandır. Meclis nizamı baki kalsın!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "m_kemal_31m",
        "name": "Kolağası Mustafa Kemal",
        "type": "general",
        "x": 2,
        "y": 4,
        "hp": 160,
        "maxHp": 160,
        "faction": "A",
        "alive": true,
        "initials": "MK"
      },
      {
        "id": "hareket_ordu",
        "name": "Hareket Ordusu Muhafızları",
        "type": "infantry",
        "x": 3,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "HO"
      }
    ],
    "initialB": [
      {
        "id": "avci_tabur",
        "name": "İsyancı Avcı Tabu",
        "type": "enemy_general",
        "x": 8,
        "y": 4,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "AT"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "bab_i_ali",
    "name": "Bâb-ı Âli Baskını",
    "year": 1913,
    "commanderA": "Enver Bey & Talat Bey (İttihatçılar)",
    "commanderB": "Kâmil Paşa (Sadrâzam)",
    "factionA": "Hükümeti Devirmek İsteyen İttihat ve Terakki",
    "factionB": "Mevcut Kamil Paşa Hükümeti Saray Muhafızları",
    "mapCoords": { "x": 28, "y": 35 },
    "causes": [
      "I. Balkan Savaşı'nda Edirne ve Trakya'nın Bulgaristan'a bırakılacağı dedikodularının yayılması.",
      "İttihat ve Terakki Cemiyeti'nin mevcut Kâmil Paşa hükümetinin zafiyetini fırsat bilerek darbe planlaması."
    ],
    "consequences": [
      "Enver Bey ve yanındaki silahlı subaylar hükümet binasını (Bâb-ı Âli) basarak Harbiye Nazırı Nazım Paşa'yı vurmuş ve Kâmil Paşa'yı **zorla istifaya zorlamıştır**.",
      "Türk tarihinin **ilk hükümet darbesidir**. Bu darbe ile İttihat ve Terakki Cemiyeti'nin mutlak egemenlik dönemi (Üç Paşalar Devri) resmen ve fiilen başlamıştır.",
      "Kâmil Paşa yerine sadrazamlığa Mahmud Şevket Paşa getirilmiş, padişah tamamen etkisiz bir sembol haline gelmiştir."
    ],
    "sultanQuote": "Devletin kapılarını silahla zorlayanlar, vatanın istikbalini namlularıyla esir almışlardır. Allah sonumuzu hayreylesin!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "enver_bab",
        "name": "Enver Bey Fedaileri",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 180,
        "maxHp": 180,
        "faction": "A",
        "alive": true,
        "initials": "EB"
      }
    ],
    "initialB": [
      {
        "id": "kamil_pasa_guard",
        "name": "Hükümet Konağı Muhafızları",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "KM"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "seyh_said",
    "name": "Şeyh Said İsyanı",
    "year": 1925,
    "commanderA": "Ali Fethi Okyar & İsmet İnönü Hükümeti",
    "commanderB": "Şeyh Said (Halkı Kışkırtan Asi)",
    "factionA": "Cumhuriyet Ordusu",
    "factionB": "Hilafet Yanlısı Şeyh Said Müritleri",
    "mapCoords": { "x": 48, "y": 44 },
    "causes": [
      "Hilafetin kaldırılması ve laik devrimler sonrasında doğu illerinde dini istismar eden ayrılıkçı ve gerici kalkışma hazırlığı.",
      "İngiltere'nin Musul sorununun kendi lehine çözülebilmesi amacıyla bölgedeki aşiretleri gizlice kışkırtıp silahlandırması."
    ],
    "consequences": [
      "İsyan sonucunda dönemin Başbakanı Ali Fethi Okyar istifa etmiş, yerine **İsmet İnönü kurulmuştur**.",
      "Ekstra asayiş ve sıkıyönetim tedbirleri getiren <b><u>Takrir-i Sükun Kanunu (1925)</b></u> çıkarılmış ve **İstiklal Mahkemeleri** kurulmuştur.",
      "Cumhuriyet tarihinin ilk muhalefet partisi olan **Terakkiperver Cumhuriyet Fırkası**, bu isyanla bağlantılı olduğu gerekçesiyle kapatılmıştır.",
      "Bu iç karmaşa nedeniyle Türkiye, Musul meselesinde İngiltere karşısında zayıf düşmüş ve **Musul, Ankara Antlaşması ile kaybedilmiştir**."
    ],
    "sultanQuote": "Cumhuriyet her hüsrana ve hıyanete karşı kudretini ve sabrını göstermeyi bilmiştir. Halkın inancını sömürenler adalet önünde yok olacaktır!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "inonu_said",
        "name": "Şark İstiklal Alayı",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 180,
        "maxHp": 180,
        "faction": "A",
        "alive": true,
        "initials": "Şİ"
      }
    ],
    "initialB": [
      {
        "id": "seyh_sa_asi",
        "name": "İsyancı Şeyh Said Müritleri",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "SA"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "ataturk_incidents",
    "name": "Bozkurt-Lotus ve Vagon-Li Olayları",
    "year": 1926,
    "commanderA": "Mahmut Esat Bozkurt (Adliye Vekili)",
    "commanderB": "Fransız Hukuk Heyeti ve Şirket Liderleri",
    "factionA": "Atatürk Hukuk ve Dil Devrimcileri",
    "factionB": "Kapitülasyon Alışkanlığı Olan Fransız Şirketleri",
    "mapCoords": { "x": 23, "y": 43 },
    "causes": [
      "**Bozkurt-Lotus Davası (1926)**: Ege Denizi'nde Fransız Lotus gemisi ile Türk Bozkurt gemisinin çarpışması ve Fransa'nın haksızca davayı uluslararası krize dönüştürmek istemesi.",
      "**Vagon-Li Olayı (1933)**: Fransız demiryolu yataklı vagon şirketinin, Türkçe konuşan bir Türk memura 'şirket diline saygısızlık' bahanesiyle ceza ve uzaklaştırma vermesi."
    ],
    "consequences": [
      "Adliye Vekili **Mahmut Esat Bey**, Lahey Adalet Divanı'nda Türkiye'yi temsil ederek davayı kazanmış ve soyadı kanununda bizzat Atatürk tarafından kendisine <b><u>'Bozkurt'</b></u> unvanı verilmiştir.",
      "Vagon-Li olayına tepki gösteren Türk üniversite öğrencileri şirketi basarak büyük protestolar yapmış, bu olay **'Vatandaş, Türkçe konuş!'** kampanyasının başlamasına yol açmıştır.",
      "Lehistan limanındaki ticarethaneleri ve demiryollarını millileştiren kararlar gibi genç Türkiye Cumhuriyeti'nin **milli bağımsızlığına, egemenliğine ve dil haysiyetine** verdiği önemi kanıtlamıştır."
    ],
    "sultanQuote": "Hukukumuz da dilimiz de bağımsızlığımızın mukaddes tapusudur, müstemleke memleketi olmadığımızı batı dünyası er geç öğrenecektir!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "mahmut_esat",
        "name": "Mahmut Esat Bozkurt",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 160,
        "maxHp": 160,
        "faction": "A",
        "alive": true,
        "initials": "ME"
      }
    ],
    "initialB": [
      {
        "id": "french_advocates",
        "name": "Fransız Hukukçular",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "FH"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "menemen",
    "name": "Menemen Olayı (Kubilay Vakası)",
    "year": 1930,
    "commanderA": "Mustafa Fehmi Kubilay (Şehit Asteğmen)",
    "commanderB": "Derviş Mehmet (Rejim Karşıtı Asi)",
    "factionA": "Türkiye Cumhuriyeti Ordusu",
    "factionB": "Tarikat Maskeli İrticai Grup",
    "mapCoords": { "x": 23, "y": 44 },
    "causes": [
      "Laik Cumhuriyet rejimini yıkmak ve hilafeti geri getirmek isteyen irticai eylemler.",
      "<b><u>Serbest Cumhuriyet Fırkası</b></u>'nın kendini feshetmesinden sonra ortaya çıkan siyasi boşluktan yararlanmak istenmesi."
    ],
    "consequences": [
      "Cumhuriyet tarihinin öğretmen-asker ilk devrim şehidi <b><u>Asteğmen Kubilay</b></u> ve bekçiler Hasan ile Şevki vahşice katledilmiştir.",
      "Menemen, Manisa ve Alaşehir'de <b><u>Sıkıyönetim</b></u> ilan edilmiş, failler <b><u>Divan-ı Harp (Askeri Mahkeme)</b></u> vasıtasıyla yargılanmıştır.",
      "Türkiye Cumhuriyeti'nde çok partili hayata geçiş denemeleri <b><u>kesintiye uğramış</b></u> ve demokrasiye bir süre ara verilmiştir."
    ],
    "sultanQuote": "Kubilay temiz kanı ile Cumhuriyet'in canlılığını tazelemiş ve korumuştur. Cumhuriyet gençliği Kubilay'ın mirasının bekçisidir!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "kubilay_gen",
        "name": "Asteğmen Kubilay",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 100,
        "maxHp": 100,
        "faction": "A",
        "alive": true,
        "initials": "KB"
      }
    ],
    "initialB": [
      {
        "id": "asi_dervis",
        "name": "Derviş Mehmet Grubu",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "DM"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "hatay",
    "name": "Hatay'ın Anavatana Katılması",
    "year": 1939,
    "commanderA": "Tayfur Sökmen (İlk Cumhurbaşkanı)",
    "commanderB": "Abdurrahman Melek (Başbakan)",
    "factionA": "Atatürk Diplomasisi & Türkiye",
    "factionB": "Suriye Mandatörü Fransa",
    "mapCoords": { "x": 44, "y": 49 },
    "causes": [
      "Atatürk'ün '<b><u>Kırk asırlık Türk yurdu düşman elinde kalamaz</b></u>' ve '<b><u>Hatay benim şahsi meselemdir</b></u>' diyerek konuyu diplomatik öncelik yapması.",
      "Fransa'nın Suriye üzerindeki manda yönetimini kaldırırken Hatay'ı Suriye'ye bırakmak istemesi."
    ],
    "consequences": [
      "Milletler Cemiyeti hazırladığı <b><u>Sandler Raporu</b></u> ile Hatay'ın nüfusunun Türk olduğunu tescil etmiş, 1938'de bağımsız <b><u>Hatay Cumhuriyeti</b></u> kurulmuştur.",
      "Cumhurbaşkanlığına <b><u>Tayfur Sökmen</b></u>, Meclis Başkanlığına Abdülfani Türkmen getirilmiştir.",
      "Hatay Meclisi 23 Haziran 1939'da oy birliğiyle <b><u>Anatava Katılma</b></u> kararı almış ve Türkiye'nin bir ili olmuştur."
    ],
    "sultanQuote": "Benim şahsi davam nihayete erdi, kırk asırlık Türk yurdu sancağının altında hürriyetine kavuştu!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "tayfur_s",
        "name": "Tayfur Sökmen Tugayı",
        "type": "general",
        "x": 2,
        "y": 3,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TS"
      }
    ],
    "initialB": [
      {
        "id": "french_mandate",
        "name": "Fransız Lejyonerler",
        "type": "enemy_general",
        "x": 8,
        "y": 3,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "FL"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "ww2_tr",
    "name": "II. Dünya Savaşı ve Türkiye Siyaseti",
    "year": 1943,
    "commanderA": "İsmet İnönü (Cumhurbaşkanı / Milli Şef)",
    "commanderB": "Churchill & Roosevelt & Stalin",
    "factionA": "Türkiye (Aktif Denge Diplomasisi)",
    "factionB": "Mühver ve Müttefik Güçler",
    "mapCoords": { "x": 35, "y": 41 },
    "causes": [
      "Mihver Devletleri (Almanya, İtalya, Japonya) ile Müttefik Devletler'in (İngiltere, ABD, SSCB) jeopolitik kilidi olan Türkiye'yi savaşa dahil etmek istemeleri.",
      "Türkiye'nin 14 milyonluk nüfusunu ve stratejik boğazlarını kıyıcı savaştan koruma gayesi."
    ],
    "consequences": [
      "Türkiye sırasıyla <b><u>Önlem Sözleşmeleri</b></u>, <b><u>Adana Konferansı</b></u> ve <b><u>Kahire Konferansları</b></u> ile müttefiklerin savaşa katılma baskılarını başarıyla ertelemiştir.",
      "Yıkımdan korunmak için içeride <b><u>Milli Korunma Kanunu</b></u>, tarım ürünlerine el koyma, <b><u>Varlık Vergisi</b></u> ve <b><u>Ekmek Karnesi</b></u> gibi ağır ekonomik tedbirler alınmıştır.",
      "Savaşın sonunda kurulacak olan <b><u>Birleşmiş Milletler (BM)</b></u> kurucu üyesi olabilmek için Şubat 1945'te Almanya ve Japonya'ya sembolik olarak savaş ilan edilmiştir."
    ],
    "sultanQuote": "Evet sizi ekmeksiz bıraktım ama babasız bırakmadım! Biz her fırtınada limanda kalmayı bilen bir gemiyiz.",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "inonu_milli",
        "name": "Milli Şef Karargahı",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 200,
        "maxHp": 200,
        "faction": "A",
        "alive": true,
        "initials": "MŞ"
      }
    ],
    "initialB": [
      {
        "id": "allied_press",
        "name": "İngiliz Diplomatik Heyeti",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 100,
        "maxHp": 100,
        "faction": "B",
        "alive": true,
        "initials": "İH"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "korea_war",
    "name": "Kore Savaşı ve NATO'ya Giriş",
    "year": 1950,
    "commanderA": "Tahsin Yazıcı (Tuğgeneral)",
    "commanderB": "Mao Zedong & Çin Gönüllüleri",
    "factionA": "Kore Türk Tugayı (Şimal Yıldızı)",
    "factionB": "Kuzey Kore & Çin Kızıl Ordusu",
    "mapCoords": { "x": 93, "y": 19 },
    "causes": [
      "İkinci Dünya Savaşı sonrası şekillenen Soğuk Savaş'ta, SSCB lideri Stalin'in Türkiye'den boğazlar ve toprak talebi ile oluşan büyük tehdit.",
      "Türkiye'nin güvenlik sigortası olarak gördüğü <b><u>NATO (Kuzey Atlantik Paktı)</b></u> teşkilatına üye olma kararlılığı."
    ],
    "consequences": [
      "General Tahsin Yazıcı komutasındaki 5090 kişilik <b><u>Türk Tugayı</b></u>, <b><u>Kunuri Muharebeleri</b></u>'nde destansı bir süngü taarruzu ile BM ordularını kuşatmadan kurtarmıştır.",
      "Savaşta 721 Türk askeri şehit düşmüş, bu hürriyet fedakarlığı vesilesiyle Türkiye 1952 yılında resmen <b><u>NATO</b></u>'ya kabul edilmiştir.",
      "Kore Cumhuriyeti ile sarsılmaz dostluk kurulmuş ve başkent Seul'de Türk Şehitlik Abidesi açılmıştır."
    ],
    "sultanQuote": "Kunuri'de yazılan destan, asil Türk askerinin dünyanın öbür ucunda dahi barış ve adalet için canını hiçe sayacağının şahididir!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "tahsin_y",
        "name": "Şimal Yıldızı Tugayı",
        "type": "general",
        "x": 2,
        "y": 4,
        "hp": 180,
        "maxHp": 180,
        "faction": "A",
        "alive": true,
        "initials": "ŞY"
      }
    ],
    "initialB": [
      {
        "id": "chin_red",
        "name": "Çin Kızıl Alayları",
        "type": "enemy_foot",
        "x": 8,
        "y": 4,
        "hp": 200,
        "maxHp": 200,
        "faction": "B",
        "alive": true,
        "initials": "KA"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "cyprus_1974",
    "name": "Kıbrıs Barış Harekatı",
    "year": 1974,
    "commanderA": "Bülent Ecevit & Necmettin Erbakan",
    "commanderB": "Nikos Sampson (Cunta Lideri)",
    "factionA": "Türk Silahlı Kuvvetleri (TSK)",
    "factionB": "Darbeci EOKA-B & Yunan Cuntası",
    "mapCoords": { "x": 38, "y": 55 },
    "causes": [
      "Kıbrıs Türk halkının can ve mal güvenliğini hedef alan EOKA-B terör örgütünün saldırıları ve adayı Yunanistan'a bağlama (<b><u>Enosis</b></u>) emeli.",
      "Cunta lideri Nikos Sampson'un darbe yaparak anayasal düzeni bozması, Türkiye Cumhuriyeti'nin garantörlük haklarını yürürlüğe koyması."
    ],
    "consequences": [
      "20 Temmuz 1974 sabahı Başbakan Bülent Ecevit ve Başbakan Yardımcısı Necmettin Erbakan koalisyonu kararıyla '<b><u>Ayşe Tatile Çıksın</b></u>' parolasıyla askeri çıkarma başlatılmıştır.",
      "Kıbrıs Türklerinin hakları korunmuş, Doğu Akdeniz'de stratejik dengeler perçinlenmiş ve ilerleyen süreçte <b><u>KKTC (Kuzey Kıbrıs Türk Cumhuriyeti)</b></u> kurulmuştur.",
      "ABD uyguladığı <b><u>Silah Ambargosu</b></u> ile Türkiye'yi zayıflatmak istemiş, buna reaksiyon olarak <b><u>ASELSAN</b></u>, HAVELSAN, ROKETSAN gibi yerli savunma sanayii devleri kurulmuştur."
    ],
    "sultanQuote": "Biz aslında savaş için değil, yalnız Türklere değil, Rumlara da barış getirmek için Kıbrıs'a gidiyoruz!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "tsk_navy",
        "name": "Kıbrıs Amfibi Tugayı",
        "type": "general",
        "x": 2,
        "y": 4,
        "hp": 220,
        "maxHp": 220,
        "faction": "A",
        "alive": true,
        "initials": "TS"
      }
    ],
    "initialB": [
      {
        "id": "eoka_b",
        "name": "EOKA-B Milliyetçileri",
        "type": "enemy_general",
        "x": 8,
        "y": 4,
        "hp": 160,
        "maxHp": 160,
        "faction": "B",
        "alive": true,
        "initials": "EO"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "cold_war",
    "name": "Truman Doktrini ve Marshall Planı",
    "year": 1947,
    "commanderA": "İsmet İnönü & Harry S. Truman",
    "commanderB": "Joseph Stalin (SSCB Lideri)",
    "factionA": "Türkiye & Batı Koalisyonu",
    "factionB": "SSCB / Demirperde Doğu Bloğu",
    "mapCoords": { "x": 34, "y": 41 },
    "causes": [
      "İkinci Dünya Savaşı'ndan galip ve süper güç olarak çıkan Sovyet Sosyalist Cumhuriyetler Birliği'nin Türkiye sınırına dayanıp <b><u>Kars ve Ardahan'ı istemesi, boğazlarda askeri üs</b></u> talep etmesi."
    ],
    "consequences": [
      "ABD Cumhurbaşkanı Truman'ın Kongre'de ilan ettiği <b><u>Truman Doktrini</b></u> ile Türkiye'ye 100 milyon USD askerî hibe aktarılarak Sovyet tehdidi püskürtülmüştür.",
      "Demokratik rejimlerin ekonomik çöküşle komünistleşmesini önlemek amacıyla yürürlüğe giren <b><u>Marshall Planı</b></u> ile Türkiye'ye hibe, tarım makineleri (traktör vb.) tahsis edilmiştir.",
      "Türkiye'nin tam olarak kapitalist serbest piyasa ve <b><u>Batı Bloğu (NATO)</b></u> şemsiyesine yerleşmesi kesinleşmiştir."
    ],
    "sultanQuote": "Millî sınırlarımızın her karış toprağı bağımsızlığımızın mukaddes tapusudur, emperyalist heveslere feda edilecek tek bir çakıl taşımız yoktur!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "republic_post",
        "name": "Ankara Merkez Muhafız Alayı",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "MK"
      }
    ],
    "initialB": [
      {
        "id": "soviet_border",
        "name": "Kafkas Kızıl Kolordusu",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 180,
        "maxHp": 180,
        "faction": "B",
        "alive": true,
        "initials": "SK"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "cuban_missile",
    "name": "Küba Füze Krizi ve Jüpiter Füzeleri",
    "year": 1962,
    "commanderA": "John F. Kennedy & Cemal Gürsel",
    "commanderB": "Nikita Kruşçev & Fidel Castro",
    "factionA": "ABD & Türkiye Cumhuriyeti (NATO)",
    "factionB": "SSCB & Küba Devrimci Gücü",
    "mapCoords": { "x": 23, "y": 44 },
    "causes": [
      "SSCB'nin Amerika'nın hemen burnunun ucundaki Küba adasına gizlice nükleer başlıklı rampalar yerleştirmesi.",
      "ABD'nin de daha önce Türkiye'nin İzmir Çiğli üssüne ucu Sovyet şehirlerini hedef alan <b><u>Jüpiter Nükleer Füzelerini</b></u> konuşlandırmış olması."
    ],
    "consequences": [
      "İki nükleer dev burun buruna gelmiş, dünya 13 günlük büyük nükleer kıyamet korkusu yaşamıştır.",
      "ABD Cumhurbaşkanı Kennedy, Türkiye Cumhuriyeti yetkililerine haber dahi vermeden <b><u>Jüpiter Füzelerini Sökmeyi</b></u> Sovyetlerin Küba'daki füzeleri çekmesi karşılığında taahhüt etmiştir.",
      "Bu tek taraflı karar Türk diplomatlarında '<b><u>güvenlik zafiyeti tartışmaları</b></u>' başlatarak çok yönlü ve ulusal çıkarları koruma odaklı yeni bir Türk dış politikasının temellerini atmıştır."
    ],
    "sultanQuote": "Müttefiklik, egemenliğimizden taviz vermek demek değildir. Kendi hududumuzu ve istikbalimizi koruyacak müstakil bir kudrete erişmeliyiz!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "izmir_cigli",
        "name": "İzmir Nükleer Çiğli Üssü",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 200,
        "maxHp": 200,
        "faction": "A",
        "alive": true,
        "initials": "JF"
      }
    ],
    "initialB": [
      {
        "id": "soviet_navy",
        "name": "Karadeniz Sovyet Donanması",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "SD"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "kursad_639",
    "name": "Kür Şad İhtilali ve Saray Baskını",
    "year": 639,
    "commanderA": "Kür Şad ve 39 Yiğiti",
    "commanderB": "İmparator Taizong (Tang)",
    "factionA": "Göktürk Bağımsızlık Fedaileri",
    "factionB": "Çin Tang İmparatorluğu Saray Muhafızları",
    "mapCoords": { "x": 90, "y": 15 },
    "causes": [
      "I. Göktürk Devleti'nin yıkılması sonrası Türk boylarının Çin boyunduruğuna girmesi ve asimile edilmeye çalışılması.",
      "Kür Şad ve arkadaşlarının Türk hakan soyunu kurtarıp bağımsızlığı ilan etmek için gizli and içmesi."
    ],
    "consequences": [
      "Kür Şad önderliğindeki <b><u>40 yiğit</b></u> Çin imparatorluk sarayını basarak tarihin en cesur <b><u>bağımsızlık ihtilalini</b></u> başlatmıştır.",
      "Çin imparatoru esir alınamamış ve Kür Şad ile yiğitleri sağanak yağmur altında Vey nehri kıyısında kahramanca vuruşarak <b><u>şehit düşmüşlerdir</b></u>.",
      "Bu olay, Türk milletinin <b><u>asla esir edilemeyeceğini</b></u> tüm dünyaya göstermiş ve <b><u>II. Göktürk (Kutluk) Devleti</b></u>'nin kurulmasına giden bağımsızlık meşalesini yakmıştır."
    ],
    "sultanQuote": "Gök yeleli bozkurtlarız, esaret zincirini kırarız! Can verir yurt vermeyiz, adımız dillerde ebedi istiklal kalır!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "kursad_char",
        "name": "Kür Şad Lider",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 200,
        "maxHp": 200,
        "faction": "A",
        "alive": true,
        "initials": "KŞ"
      }
    ],
    "initialB": [
      {
        "id": "tang_guard",
        "name": "Tang İmparatorluk Muhafızı",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "TM"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "serahs_1038",
    "name": "Serahs Savaşı",
    "year": 1038,
    "commanderA": "Tuğrul Bey & Çağrı Bey",
    "commanderB": "Sultan Mesud (Gazneliler)",
    "factionA": "Büyük Selçuklu Kurucu Beyliği",
    "factionB": "Gazne Devleti Sultan Ordusu",
    "mapCoords": { "x": 69, "y": 44 },
    "causes": [
      "Selçukluların Horasan bölgesinde kendilerine yurt edinme isteği.",
      "Gaznelilerin Selçuklu boylarını durdurup bölgeden sürmek amacıyla topyekün hücuma geçmesi."
    ],
    "consequences": [
      "Tuğrul ve Çağrı Beylerin parlak taktikleriyle Gazne ordusu kesin bir <b><u>yenilgiye uğratılmıştır</b></u>.",
      "Savaşın ardından Tuğrul Bey Nişabur'a girerek <b><u>kendi adına ilk hutbeyi okutmuş</b></u> ve Büyük Selçuklu Devleti'nin fiili bağımsızlığını ilan etmiştir.",
      "Gazne hakimiyeti sarsılmış ve tarafları iki yıl sonra yapılacak olan nihai <b><u>Dandanakan Savaşı</b></u>'na götüren süreci hızlandırmıştır."
    ],
    "sultanQuote": "Horasan toprakları boyumuzun helal yurdudur, Gazne filleri dahi Selçuklu cengaverlerinin adalet sancağını bükemez!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "tugrul_serahs",
        "name": "Tuğrul Bey",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "TB"
      }
    ],
    "initialB": [
      {
        "id": "mesud_serahs",
        "name": "Gazneli Komutan",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 130,
        "maxHp": 130,
        "faction": "B",
        "alive": true,
        "initials": "GK"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "plosnik_1387",
    "name": "Ploşnik Muharebesi (Balkan Mağlubiyeti)",
    "year": 1387,
    "commanderA": "Kula Şahin Paşa",
    "commanderB": "Prens Lazar (Sırbistan) & I. Tvrtko",
    "factionA": "Osmanlı Balkan Akıncıları",
    "factionB": "Sırp-Bosna Birleşik Krallık Ordusu",
    "mapCoords": { "x": 18, "y": 28 },
    "causes": [
      "Osmanlı akıncılarının Balkanların derinliklerine ilerleyerek Sırbistan ve Bosna sınırlarını zorlaması.",
      "Balkan krallıklarının birleşerek Osmanlı ilerleyişini ne pahasına olursa olsun durdurmak istemesi."
    ],
    "consequences": [
      "Dikkatsizce ilerleyen Osmanlı öncü kuvvetleri tuzağa düşürülerek balkanlardaki <b><u>ilk büyük yenilgisini</b></u> almıştır.",
      "Bu mağlubiyet Haçlı dünyasını cesaretlendirmiş ve Osmanlı'yı Balkanlardan tamamen atmak için büyük bir <b><u>Haçlı ittifakının kurulmasını</b></u> tetiklemiştir.",
      "İttifakın kurulması, nihai çarpışma olan şanlı <b><u>I. Kosova Savaşı</b></u>'na giden yolu açmıştır."
    ],
    "sultanQuote": "Gaza yolunda yenilgi de bir imtihandır, aslanlarımız balkan topraklarında şehit düştüyse intikamımız pek yakında ordumuzla Balkanları titretir!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "sahin_pasa",
        "name": "Kula Şahin Paşa",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 130,
        "maxHp": 130,
        "faction": "A",
        "alive": true,
        "initials": "KŞ"
      }
    ],
    "initialB": [
      {
        "id": "lazar_plos",
        "name": "Prens Lazar",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "PL"
      }
    ],
    "era": "Kuruluş"
  },
  {
    "id": "irakeyn_1534",
    "name": "Irakeyn Seferi (Bağdat'ın Fethi)",
    "year": 1534,
    "commanderA": "Kanuni Sultan Süleyman",
    "commanderB": "Şah Tahmasb (Safevi Devleti)",
    "factionA": "Osmanlı İmparatorluğu (Merkez Ordu)",
    "factionB": "Safevi Devleti Öncü Kuvvetleri",
    "mapCoords": { "x": 54, "y": 55 },
    "causes": [
      "Doğu sınırlarında Safevilerin Şii nüfuzunu yayması ve Osmanlı sınır beylerini kışkırtması.",
      "İki büyük Türk-İslam imparatorluğunun ipek yolu ve Irak hakimiyeti mücadelesi."
    ],
    "consequences": [
      "Kanuni'nin bizzat katıldığı <b><u>Irakeyn Seferi</b></u> spin-off'u ile ordumuz hem Tabriz'i hem de Abbasi halifeliğinin eski merkezi olan şanlı <b><u>Bağdat'ı fethetmiştir</b></u>.",
      "Tarihte ilk kez <b><u>Irak-ı Arap ve Irak-ı Acem</b></u> (iki Irak) Osmanlı hakimiyetine girerek Basra Körfezi yolu tamamen kontrol altına alınmıştır.",
      "Ulu şair <b><u>Fuzuli</b></u> fetihle beraber Osmanlı himayesine girmiş ve Kanuni'ye meşhur Bağdat kasidelerini sunmuştur."
    ],
    "sultanQuote": "Bağdat ki İslam davasının kadim beşiğidir; adaleti tesis etmek, mazlum tebaayı hak eylemek üzere şanlı sancağımızın sularına dahil oldu gaza mübarek ola!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "kanuni_irak",
        "name": "Sultan Süleyman",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 180,
        "maxHp": 180,
        "faction": "A",
        "alive": true,
        "initials": "SS"
      }
    ],
    "initialB": [
      {
        "id": "tahmasb_irak",
        "name": "Şah Tahmasb Temsilcisi",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "ŞT"
      }
    ],
    "era": "Yükselme"
  },
  {
    "id": "zenta_1697",
    "name": "Zenta Muharebesi (İkinci Viyana Sonrası Acı Yenilgi)",
    "year": 1697,
    "commanderA": "II. Mustafa & Elmas Mehmed Paşa",
    "commanderB": "Eugene von Savoy (Avusturya)",
    "factionA": "Osmanlı Sadrazamlık Ordusu",
    "factionB": "Habsburg Kutsal İttifak Ordusu",
    "mapCoords": { "x": 14, "y": 23 },
    "causes": [
      "II. Viyana bozgunu sonrasında devam eden 16 yıllık Kutsal İttifak Savaşlarını sonlandırmak üzere Padişah II. Mustafa'nın bizzat sefere çıkması.",
      "Habsburg İmparatorluğu'nun üstün askeri teknolojisiyle Osmanlı ordusunu tamamen durdurup Macaristan'ı ilhak etmek istemesi."
    ],
    "consequences": [
      "Tarihimizde nehir geçişi esnasında pusuya düşen Osmanlı ordusu ağır bir <b><u>mağlubiyet</b></u> almıştır; Sadrazam <b><u>Elmas Mehmed Paşa</b></u> mühür göğsünde vuruşarak şehit olmuştur.",
      "Padişahın sefere çıktığı ama yenildiği <b><u>son savaştır</b></u>; bu feci hezimet sonrasında Osmanlı, barış istemek zorunda kalmıştır.",
      "<b><u>1699 Karlofça Antlaşması</b></u>'na giden yolu mühürlemiştir. Osmanlı batıda ilk kez devasa miktarda toprak parçasını kaybetmiştir."
    ],
    "sultanQuote": "Ordumuz köprü üzerinde gafil sarsıldı, Elmas Paşa şehit olup mühür-ü hümayunumuz kafirin eline düştü. Yüreğimiz kor gibi yanar, gaza sancağımız derin bir mateme büründü!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "elmas_pasa",
        "name": "Elmas Mehmed Paşa",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "EP"
      }
    ],
    "initialB": [
      {
        "id": "savoy_eug",
        "name": "Prens Eugene",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 160,
        "maxHp": 160,
        "faction": "B",
        "alive": true,
        "initials": "ES"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "petervaradin_1716",
    "name": "Petervaradin Savaşı",
    "year": 1716,
    "commanderA": "Silahdar Ali Paşa (Şehit)",
    "commanderB": "Prens Eugene von Savoy",
    "factionA": "Osmanlı Sadrazamlık Ordusu",
    "factionB": "Avusturya Habsburg İmparatorluğu Ordusu",
    "mapCoords": { "x": 13, "y": 24 },
    "causes": [
      "Baltacı Mehmed Paşa'nın Prut başarısıyla cesaretlenen Osmanlı'nın, Karlofça ile kaybettiği Mora ve Belgrad gibi toprakları Avusturya'dan geri almak istemesi.",
      "Mora fethine tepki gösteren Avusturya'nın Osmanlı'ya savaş ilan etmesi."
    ],
    "consequences": [
      "<b><u>Silahdar Ali Paşa</b></u>'nın taarruzu başarısızlıkla sonuçlanmış, kendisi de cephede kahramanca vuruşurken <b><u>şehit olmuştur</b></u>.",
      "Bu yenilginin ardından stratejik öneme sahip <b><u>Belgrad kalesi elden çıkmış</b></u> ve Macaristan hattı tamamen çökmüştür.",
      "Yenilgi sonrasında Osmanlı barış imzalamak zorunda kalmış ve <b><u>1718 Pasarofça Antlaşması</b></u> ile gerilemeyi kabul ederek ünlü <b><u>Lale Devri (Batılılaşma)</b></u> dönemine girmiştir."
    ],
    "sultanQuote": "Giden Belgrad kederimizdir, şanlı Ali Paşa'mız şehadet şerbetini içti. Artık sulh her şeyden daha elzemdir tebaya rahat ettirmek vaktidir.",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "silahdar_p",
        "name": "Şehit Sadrazam Ali Paşa",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 130,
        "maxHp": 130,
        "faction": "A",
        "alive": true,
        "initials": "AP"
      }
    ],
    "initialB": [
      {
        "id": "savoy_pet",
        "name": "Amiral Prens Eugene",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "PE"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "nezip_1839",
    "name": "Nezip Savaşı (Kavalalı İbrahim Paşa İsyanı)",
    "year": 1839,
    "commanderA": "Hafız Mehmed Paşa",
    "commanderB": "Kavalalı İbrahim Paşa",
    "factionA": "Osmanlı Babıali Hükümet Ordusu",
    "factionB": "Mısır Eyaleti İsyan Ordusu",
    "mapCoords": { "x": 43, "y": 46 },
    "causes": [
      "Kütahya Antlaşması'ndan memnun kalmayan padişah II. Mahmud'un kendi valisi Kavalalı Mehmed Ali Paşa'yı kesin olarak yok etmek istemesi.",
      "Fransa destekli Mısır ordusunun Suriye sınırlarını aşarak Anadolu'ya girmesi."
    ],
    "consequences": [
      "Osmanlı ordusu dahi Prusyalı subay <b><u>Helmuth von Moltke</b></u>'nin askeri tavsiyelerini dinlemeyerek valisinin ordusuna feci şekilde yenilmiştir.",
      "Valisi karşısında ordusu yok olan kederli padişah <b><u>II. Mahmud</b></u> haber ulaşmadan vefat etmiş, yerine genç <b><u>Abdülmecid</b></u> tahta geçmiştir.",
      "Avrupa devletlerinin desteğini kazanıp Mısır meselesini masada çözmek isteyen Osmanlı, aynı yıl <b><u>Tanzimat Fermanı (1839)</b></u> fermanını ilan etmek zorunda kalmıştır."
    ],
    "sultanQuote": "Kendi valimiz karşısında ordumuzun perişan olması felaketlerin en büyüğüdür! Devlet-i Aliyye artık masada ve kanun önünde yenilenmekle ayakta kalacaktır.",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "hafiz_p",
        "name": "Komutan Hafız Paşa",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "A",
        "alive": true,
        "initials": "HP"
      }
    ],
    "initialB": [
      {
        "id": "kavalali_ib",
        "name": "İbrahim Paşa (Mısır)",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 170,
        "maxHp": 170,
        "faction": "B",
        "alive": true,
        "initials": "Kİ"
      }
    ],
    "era": "Klasik"
  },
  {
    "id": "basmaci_1921",
    "name": "Basmacı Hareketi ve Enver Paşa'nın Şehadeti",
    "year": 1921,
    "commanderA": "Enver Paşa & Ergaş Korbaşı",
    "commanderB": "Grigory Sokolnikov (Kızıl Ordu)",
    "factionA": "Türkistan Basmacı Mücahitleri",
    "factionB": "Kızıl Ordu (Bolşevikler)",
    "mapCoords": { "x": 77, "y": 35 },
    "causes": [
      "Rusya'da Çarlık rejiminin yıkılıp Bolşeviklerin iktidara gelmesinden sonra, Orta Asya Türk boylarının bağımsızlık arayışları.",
      "Rus Kızıl Ordusu'nun Türkistan'ı işgal edip yerel halkı asimile etmeye çalışması."
    ],
    "consequences": [
      "Hokand'da başlayan ve adını Ruslar tarafından küçümsemek için konan <b><u>Basmacı Hareketi</b></u>, Türkistan bağımsızlık mücadelesinin en zirve noktasıdır.",
      "İttihatçı lider <b><u>Enver Paşa</b></u> Türkistan'a bizzat geçerek hareketin liderliğini üstlenmiş ve Tacikistan'da kahramanca vuruşarak <b><u>şehit düşmüştür</b></u>.",
      "Lider eksikliği ve aşiretler arası bölünme nedeniyle hareket <b><u>zayıflayarak başarısız</b></u> olmuş, SSCB bölgedeki egemenliğini pekiştirmiştir."
    ],
    "sultanQuote": "Türkistan vatanımızdır! Şehid-i Mukaddes Enver Paşa'nın can verdiği bu kutsal topraklarda er geç hürriyet sancağı dalgalanacaktır!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "enver_basm",
        "name": "Enver Paşa Türkistan",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 160,
        "maxHp": 160,
        "faction": "A",
        "alive": true,
        "initials": "EP"
      }
    ],
    "initialB": [
      {
        "id": "kizil_ordu_bas",
        "name": "Kızıl Ordu Tugayı",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 180,
        "maxHp": 180,
        "faction": "B",
        "alive": true,
        "initials": "KO"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "great_depression_1929",
    "name": "1929 Büyük Buhranı ve Korumacı Ekonomi",
    "year": 1929,
    "commanderA": "Mustafa Kemal Atatürk & Celal Bayar",
    "commanderB": "Küresel Piyasa Spekülatörleri",
    "factionA": "Korumacı-Devletçi Türk Ekonomisi",
    "factionB": "Serbest Kapitalist Borsa Kriz Liderleri",
    "mapCoords": { "x": 35, "y": 41 },
    "causes": [
      "New York Borsası'nın çökmesiyle (Kara Perşembe) tüm dünyada sanayi, tarım ve finans piyasalarının felç olması.",
      "Genç Türkiye Cumhuriyeti'nin yerli tarım ve ticaret gelirlerini küresel iflas dalgasından muhafaza etme gayretleri."
    ],
    "consequences": [
      "Türkiye bu buhrana karşı liberalizmden uzaklaşarak <b><u>Devletçilik</b></u> ilkesini temel ekonomik model olarak uygulamaya sokmuştur.",
      "Dış ticarette nakit kaybını önlemek için <b><u>Clearing (Takas)</b></u> ve Barter yöntemleri geliştirilmiş, döviz çıkışı sıkı şekilde sınırlandırılmıştır.",
      "Bizzat Atatürk'ün talimatıyla <b><u>Milli İktisat ve Tasarruf Cemiyeti</b></u> kurularak <b><u>Yerli Malı</b></u> tüketimi kampanyaları tüm ülkede milli seferberliğe dönüştürülmüştür."
    ],
    "sultanQuote": "Ekonomik bağımsızlık, milli egemenliğimizin temelidir. Kendi yağımızla ciğerimizi kavuracak, küresel dalgalara boyun bükmeyeceğiz!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "celal_bay",
        "name": "Celal Bayar Ekonomi",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "CB"
      }
    ],
    "initialB": [
      {
        "id": "depression_spec",
        "name": "Kriz Spekülatörleri",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "KS"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "pearl_harbor_1941",
    "name": "Pearl Harbor Baskını",
    "year": 1941,
    "commanderA": "Amiral Isoroku Yamamoto",
    "commanderB": "Husband Kimmel (ABD)",
    "factionA": "Japon İmparatorluk Donanması",
    "factionB": "ABD Pasifik Donanma Muhafızları",
    "mapCoords": { "x": 98, "y": 45 },
    "causes": [
      "ABD'nin Japon yayılmacılığına karşı ağır petrol ambargosu uygulayarak Japonya'nın kaynak yollarını tıkaması.",
      "Japonya'nın ABD Pasifik filosunu tek bir büyük baskınla felç edip adalar bölgesinde sarsılmaz hakimiyet kurma emeli."
    ],
    "consequences": [
      "Japon uçak gemileri Hawaii'deki <b><u>Pearl Harbor üssüne</b></u> ani bir hava baskını düzenleyerek Amerikan donanmasına ağır darbe indirmiştir.",
      "Bu baskın, daha önce tarafsızlık kararı güden <b><u>ABD'nin fiilen II. Dünya Savaşı'na katılmasına</b></u> ve savaşı global nükleer aşamalara taşıyacak kıvılcıma yol açmıştır.",
      "Savaşın küreselleşmesi Ankara'nın diplomatik denge politikasını daha da zorlaştırmış ve müttefiklerin savaşa girmesi baskısını artırmıştır."
    ],
    "sultanQuote": "Uyuyan dev uyandı ve büyük bir öfkeyle doldu! Küresel denizler artık alevlerle ve nükleer sancılarla çalkalanacaktır.",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "yamamoto_adm",
        "name": "Amiral Yamamoto",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "IY"
      }
    ],
    "initialB": [
      {
        "id": "kimmel_adm",
        "name": "Pasifik Muhafız Birliği",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 140,
        "maxHp": 140,
        "faction": "B",
        "alive": true,
        "initials": "HK"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "stalingrad_1942",
    "name": "Stalingrad Muharebesi (İkinci Savaşın Dönüm Noktası)",
    "year": 1942,
    "commanderA": "Vasily Çuykov (Kızıl Ordu)",
    "commanderB": "Friedrich Paulus (Wehrmacht)",
    "factionA": "SSCB Kızıl Ordu Savunma Cephesi",
    "factionB": "Nazi Almanyası (6. Ordu)",
    "mapCoords": { "x": 48, "y": 16 },
    "causes": [
      "Almanya'nın Kafkasya petrol bölgelerine ulaşmak ve Sovyetlerin can damarı olan Volga nehrini tamamen kesmek istemesi.",
      "İki diktatörlüğün (Hitler ve Stalin) prestij davasına dönen adını taşıyan şehri savunma ve alma kararlılığı."
    ],
    "consequences": [
      "Dünya tarihinin <b><u>en kanlı sokak ve bina muharebeleri</b></u> yaşanmış, iki taraftan 2 milyona yakın can kaybı verilmiştir.",
      "Alman 6. Ordusu General Paulus ile birlikte tamamen kuşatılıp <b><u>teslim alınmış</b></u> ve Nazi Almanyası'nın doğudaki ilerleyişi kesin olarak durdurulmuştur.",
      "II. Dünya Savaşı'nın en büyük <b><u>taktiksel dönüm noktası</b></u> olup, bu andan itibaren Almanlar sürekli geri çekilmeye mahkum edilmiştir."
    ],
    "sultanQuote": "İnsanlığın en büyük yıkımı bu sokaklarda mühürlendi, Volga nehri kan rengi akarken zulmün ve istilanın mağlubiyeti yakındır ey dunya!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "cuykov_vas",
        "name": "Gen. Vasily Çuykov",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 170,
        "maxHp": 170,
        "faction": "A",
        "alive": true,
        "initials": "VÇ"
      }
    ],
    "initialB": [
      {
        "id": "paulus_gen",
        "name": "Gen. Friedrich Paulus",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 180,
        "maxHp": 180,
        "faction": "B",
        "alive": true,
        "initials": "FP"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "bandung_1955",
    "name": "Bandung Konferansı (Bağlantısızlar)",
    "year": 1955,
    "commanderA": "Nehru & Abdünnasır & Tito",
    "commanderB": "Doğu ve Batı Bloğu Süper Güçleri",
    "factionA": "Bağlantısızlar (Üçüncü Dünya Ülkeleri)",
    "factionB": "Nükleer Soğuk Savaş Kutupları",
    "mapCoords": { "x": 85, "y": 65 },
    "causes": [
      "Sömürgecilikten yeni kurtulan Asya ve Afrika ülkelerinin, ABD veya SSCB bloklarının hiçbirine girmeme arzusu.",
      "Bloklar arasındaki nükleer silahlanma yarışının dünyayı topyekün kıyamete sürükleme tehdidi."
    ],
    "consequences": [
      "Endonezya'nın Bandung kentinde 29 bağımsız ülke toplanmış ve tarihte <b><u>Bağlantısızlar Hareketi (Non-Aligned Movement)</b></u> adıyla anılacak blok açılmıştır.",
      "Konferans sonrasında emperyalizme karşı <b><u>'Barış içinde bir arada yaşamanın on ilkesi'</b></u> ilan edilmiş, sömürge karşıtlığı tescillenmiştir.",
      "Batılı devletler ve Sovyetler dışında kalan bu ülkeler uluslararası literatürde <b><u>'Üçüncü Dünya'</b></u> kavramı ile tanımlanmaya başlanmıştır."
    ],
    "sultanQuote": "Mazlum milletlerin sesleri sarayların ve füzelerin sesinden daha gür çıkacaktır. Ne batının ne doğunun tahakkümüne boyun eğmeyiz!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "nehru_lider",
        "name": "Cevahirlal Nehru",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "JN"
      }
    ],
    "initialB": [
      {
        "id": "bloc_leaders",
        "name": "Soğuk Savaş Elçisi",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 120,
        "maxHp": 120,
        "faction": "B",
        "alive": true,
        "initials": "SE"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "suez_crisis_1956",
    "name": "Süveyş Krizi ve Eisenhower Doktrini",
    "year": 1956,
    "commanderA": "Cemal Abdünnasır (Mısır)",
    "commanderB": "Anthony Eden (İngiltere) & Ben-Gurion",
    "factionA": "Mısır Cumhuriyeti Vatansever Ordusu",
    "factionB": "İngiltere - Fransa - İsrail İttifakı",
    "mapCoords": { "x": 44, "y": 70 },
    "causes": [
      "Mısır Cumhurbaşkanı Abdünnasır'ın, emperyalizmin simgesi sayılan Süveyş Kanalı'nı tek taraflı olarak <b><u>kamulaştırdığını</b></u> ilan etmesi.",
      "İngiltere, Fransa ve İsrail'in gizlice anlaşarak kanalı yeniden ele geçirmek üzere Mısır'a saldırması."
    ],
    "consequences": [
      "Savaşta batılılar galip gelse de ABD ve SSCB'nin sert diplomatik <b><u>tehdidi ve baskısıyla</b></u> işgali durdurup kanaldan çekilmek zorunda kalmışlardır.",
      "Ortadoğu'da oluşan Sovyet etkisini kırmak amacıyla Amerikan başkanı <b><u>Eisenhower Doktrini (1957)</b></u>'ni ilan etmiş ve Türkiye dahil Ortadoğu ülkelerine hibe yardımı başlatmıştır.",
      "İngiltere ve Fransa'nın dünya siyasetindeki süper güç rolleri kesin olarak sönümlenmiş, liderlik tamamen ABD'ye geçmiştir."
    ],
    "sultanQuote": "Mısır'ın kanalı Mısır halkınındır! Sömürge asrı bitmiştir, Ortadoğu'nun petrolü kendi öz evlatlarının kaderini çizecektir.",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "nasser_egy",
        "name": "Cemal Abdünnasır",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 160,
        "maxHp": 160,
        "faction": "A",
        "alive": true,
        "initials": "CA"
      }
    ],
    "initialB": [
      {
        "id": "EDEN_UK",
        "name": "Müttefik Baskın Gücü",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "MB"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "space_race_1957",
    "name": "Uzay Yarışı ve Sputnik-1",
    "year": 1957,
    "commanderA": "Sergey Korolyov (SSCB)",
    "commanderB": "Wernher von Braun (NASA)",
    "factionA": "Sovyetler Birliği Uzay Programı",
    "factionB": "ABD Havacılık ve Uzay Programı",
    "mapCoords": { "x": 58, "y": 12 },
    "causes": [
      "Soğuk Savaş kutuplaşmasında asıl teknolojik üstünlüğün uzayda hakimiyetle kanıtlanacağına dair küresel inanç.",
      "Devrimci roket teknolojileri üreten bilim insanlarının kıtalararası nükleer füzeler yerine uzayı hedeflemesi."
    ],
    "consequences": [
      "SSCB, 4 Ekim 1957'de dünyanın ilk insan yapımı yapay uydusu olan <b><u>Sputnik-1</b></u>'i başarıyla fırlatıp küresel liderliğe oturmuştur.",
      "Bu gelişme ABD'de 'Sputnik Krizine' yol açmış, acilen <b><u>NASA kurulmuş</b></u> ve bilimsel eğitim bütçeleri katlanarak artmıştır.",
      "Uzay rekabeti sırasıyla Laika (ilk köpek), Yuri Gagarin (uzaya ilk insan) ve nihayet ABD'nin 1969 <b><u>Apollo-11 ay inişiyle</b></u> doruk noktasına ulaşmıştır."
    ],
    "sultanQuote": "Sınırlarımızı aştık ve yıldızlara doğru süzüldük! Kozmos artık sadece göçebe ruhların düşü değil, insan aklının egemenlik sahasıdır.",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "korolyov_ser",
        "name": "Sergey Korolyov",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "A",
        "alive": true,
        "initials": "SK"
      }
    ],
    "initialB": [
      {
        "id": "braun_wern",
        "name": "Wernher von Braun",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "WB"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "asala_1975",
    "name": "ASALA Terörüyle Kararlı Mücadele",
    "year": 1975,
    "commanderA": "Türk Dışişleri Bakanlığı & MİT",
    "commanderB": "Agop Agopyan (ASALA Elebaşı)",
    "factionA": "Türkiye Cumhuriyeti Hariciyesi",
    "factionB": "ASALA Terör Hücre Elemanları",
    "mapCoords": { "x": 10, "y": 15 },
    "causes": [
      "1970'li yıllarda kökten milliyetçi Ermeni örgütlerinin, sözde tehcir iddialarını dünyaya yaymak için Türk diplomatlarına suikast serisine başlaması.",
      "ASALA terör örgütünün büyükelçiliklerimizi, konsolosluklarimizi bombalayarak küresel şantaj yürütmek istemesi."
    ],
    "consequences": [
      "31'i diplomat ve yakınları olmak üzere toplam <b><u>58 vatan evladı</b></u> bu alçak saldırılarda kahramanca şehit düşmüşlerdir.",
      "Türk istihbaratı ve özel operasyon birimleri yurt dışında Ermeni terör kamplarına karşı <b><u>kararlı bir karşı mücadele</b></u> başlatmıştır.",
      "1983'teki Paris <b><u>Orly Havalimanı bombalı saldırısı</b></u> sonrasında batılılar örgütün sivilleri katletmesine dayanamamış ve ASALA tüm ülkelerce dışlanarak tasfiye edilmiştir."
    ],
    "sultanQuote": "Aziz hariciyecilerimiz şerefimizdir, masum canlara kıyanların inleri sarsılacaktır! Vatan evlatlarının kanı yerde kalmayacaktır.",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "mit_opera",
        "name": "Milli İstihbarat Timi",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 200,
        "maxHp": 200,
        "faction": "A",
        "alive": true,
        "initials": "MT"
      }
    ],
    "initialB": [
      {
        "id": "asala_cell",
        "name": "ASALA Militan Başı",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 150,
        "maxHp": 150,
        "faction": "B",
        "alive": true,
        "initials": "AA"
      }
    ],
    "era": "Çağdaş Dünya"
  },
  {
    "id": "bosnia_1995",
    "name": "Bosna Savaşı ve Aliyah İzzetbegoviç",
    "year": 1995,
    "commanderA": "Aliyah İzzetbegoviç (Bilge Kral)",
    "commanderB": "Miloseviç & Ratko Mladiç (Sırp)",
    "factionA": "Bosna-Hersek Cumhuriyeti Müdafa Gücü",
    "factionB": "Yugoslav Sırp İşgal Orduları",
    "mapCoords": { "x": 12, "y": 28 },
    "causes": [
      "Yugoslavya'nın dağılma sürecine girmesiyle Sırpların etnik temizlik yaparak 'Büyük Sırbistan'ı' ilan etmek istemesi.",
      "Avrupa'nın sessizliği önünde müslüman Bosnalıların vatan haklarını korumak için Aliyah liderliğinde ayağa kalkması."
    ],
    "consequences": [
      "Tüm dünyanın gözü önünde vahşi bir <b><u>Srebrenitsa Soykırımı</b></u> yapılmış, on binlerce sivil katledilmiştir.",
      "<b><u>Bilge Kral Aliyah İzzetbegoviç</b></u>'in sarsılmaz liderliği ve askeri direnişi sayesinde Saraybosna kuşatması yarılmış ve Sırplara darbe indirilmiştir.",
      "Savaş, taraflar arasında imzalanan <b><u>1995 Dayton Antlaşması</b></u> ile resmen sonlandırılmış ve bağımsız, egemen, federal Bosna-Hersek tescillenmiştir."
    ],
    "sultanQuote": "Bizi toprağa gömdüler ama tohum olduğumuzu bilmiyorlardı! Asla unutmayın, ne yaparsanız yapın soykırımı unutturmayın!",
    "gridTerrain": [
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","mountain","mountain","plain","plain","plain","plain","mountain","mountain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"],
      ["plain","plain","plain","plain","plain","plain","plain","plain","plain","plain"]
    ],
    "initialA": [
      {
        "id": "aliyah_bilg",
        "name": "Bilge Kral Aliyah",
        "type": "general",
        "x": 3,
        "y": 4,
        "hp": 180,
        "maxHp": 180,
        "faction": "A",
        "alive": true,
        "initials": "Aİ"
      }
    ],
    "initialB": [
      {
        "id": "srb_general",
        "name": "Sırp Cunta Lideri",
        "type": "enemy_general",
        "x": 7,
        "y": 4,
        "hp": 170,
        "maxHp": 170,
        "faction": "B",
        "alive": true,
        "initials": "RM"
      }
    ],
    "era": "Çağdaş Dünya"
  }
];

// Coordinate translation utility for drawing a high-fidelity Afro-Eurasia battle map:
export const getBattleCoords = (id: string, defaultCoords: { x: number; y: number }) => {
  switch (id) {
    // 1. Central Asia & China (Far East)
    case 'paiteng': return { x: 92, y: 15 };
    case 'gobi': return { x: 88, y: 18 };
    case 'talas': return { x: 78, y: 28 };
    case 'dandanakana': return { x: 68, y: 42 };
    case 'katvan': return { x: 74, y: 35 };
    case 'kursad_639': return { x: 90, y: 15 };
    case 'serahs_1038': return { x: 69, y: 44 };

    // 2. Anatolia battles (centered on our scaled down Anatolia: x: 230 to 470, y: 130 to 240)
    case 'pasinler': return { x: 44, y: 38 };     // Erzurum
    case 'malazgirt': return { x: 47, y: 42 };    // Muş
    case 'miryokefalon': return { x: 31, y: 48 }; // Isparta/Konya
    case 'yassicemen': return { x: 42, y: 42 };   // Erzincan
    case 'kosedag': return { x: 39, y: 41 };     // Sivas
    case 'otlukbeli': return { x: 43, y: 41 };    // Erzincan border
    case 'ankara': return { x: 35, y: 41 };       // Ankara
    case 'koyunhisar': return { x: 30, y: 39 };   // Yalova/Bursa
    case 'dimbos': return { x: 29, y: 40 };       // Bursa
    case 'pelekanon': return { x: 30, y: 38 };    // Kocaeli
    case 'turnadag': return { x: 41, y: 47 };     // Kahramanmaraş
    case 'canakkale': return { x: 26, y: 39 };    // Çanakkale
    case 'inonu1': return { x: 32, y: 42 };       // Eskişehir (I. İnönü)
    case 'kutahya': return { x: 31, y: 43 };      // Kütahya
    case 'sakarya': return { x: 34, y: 42 };      // Sakarya/Ankara
    case 'buyuktaarruz': return { x: 30, y: 43 }; // Afyon/Kütahya
    case 'nezip_1839': return { x: 43, y: 46 };   // Nizip / Gaziantep in Anatolia

    // 3. Balkans & Europe (West / Northwest)
    case 'sazlidere': return { x: 26, y: 34 };    // Edirne
    case 'sirpsindigi': return { x: 25, y: 33 };  // near Edirne/Maritsa
    case 'kosova1': return { x: 18, y: 32 };     // Kosovo
    case 'kosova2': return { x: 17, y: 33 };     // Kosovo
    case 'nigbolu': return { x: 21, y: 28 };     // Bulgaria
    case 'varna': return { x: 22, y: 29 };       // Bulgaria
    case 'belgrad': return { x: 15, y: 25 };     // Belgrade (Serbia)
    case 'mohac': return { x: 12, y: 24 };       // Hungary
    case 'viyana1': return { x: 10, y: 20 };     // Vienna (Austria)
    case 'zigetvar': return { x: 12, y: 23 };    // Zigetvar (Hungary)
    case 'hacova': return { x: 13, y: 22 };      // Hungary/Austria border (Eğri)
    case 'viiyana': return { x: 10, y: 20 };     // Vienna (Austria)
    case 'hotin': return { x: 20, y: 15 };       // Ukraine
    case 'prut': return { x: 23, y: 12 };        // Moldova
    case 'belgrad1739': return { x: 15, y: 25 };  // Belgrade 1739 (Serbia)
    case 'girit': return { x: 22, y: 56 };       // Crete
    case 'navarin': return { x: 18, y: 50 };     // Greece Navarin
    case 'domeke': return { x: 19, y: 46 };      // Greece Domokos
    case 'balkan': return { x: 20, y: 32 };      // Balkan Region
    case 'feth': return { x: 28, y: 35 };         // İstanbul'un Fethi (Constantinople)
    case 'kirim': return { x: 35, y: 15 };        // Kırım Savaşı
    case 'harb93': return { x: 44, y: 35 };       // 93 Harbi
    case 'plosnik_1387': return { x: 18, y: 28 }; // Pločnik
    case 'zenta_1697': return { x: 14, y: 23 };   // Zenta Muharebesi
    case 'petervaradin_1716': return { x: 13, y: 24 }; // Petervaradin

    // 4. Middle East & North Africa (South / Southeast)
    case 'mercidabik': return { x: 48, y: 52 };   // Aleppo, Syria
    case 'ridaniye': return { x: 38, y: 76 };     // Cairo, Egypt
    case 'caldiran': return { x: 53, y: 43 };     // Iran Border/Chaldoran
    case 'bagdat': return { x: 55, y: 58 };       // Iraq
    case 'trablusgarp': return { x: 14, y: 82 };  // Tripoli, Libya
    case 'cerbe': return { x: 8, y: 76 };        // Tunisia
    case 'preveze': return { x: 14, y: 50 };      // Ionian Sea
    case 'cali_bey': return { x: 23, y: 41 };     // Aegean Sea / Gallipoli coastal
    case 'kibris1571': return { x: 38, y: 55 };   // Cyprus
    case 'akka': return { x: 45, y: 62 };        // Akka (Acre, Palestine)
    case 'cesme': return { x: 23, y: 43 };       // Çeşme coast
    case 'irakeyn_1534': return { x: 54, y: 55 }; // Iraq / Baghdad Campaign

    // 5. Çağdaş Türk ve Dünya Tarihi
    case '31_mart': return { x: 28, y: 35 };      // İstanbul
    case 'bab_i_ali': return { x: 28, y: 35 };    // İstanbul
    case 'seyh_said': return { x: 48, y: 44 };    // Doğu Anadolu / Diyarbakır
    case 'ataturk_incidents': return { x: 23, y: 44 }; // İzmir / Ege
    case 'menemen': return { x: 23, y: 44 };     // Menemen (İzmir)
    case 'hatay': return { x: 44, y: 49 };       // Hatay
    case 'ww2_tr': return { x: 35, y: 41 };      // Ankara / Turkey
    case 'korea_war': return { x: 93, y: 19 };    // Korea (Far East)
    case 'cyprus_1974': return { x: 38, y: 55 };  // Cyprus
    case 'cold_war': return { x: 34, y: 41 };     // Cold War (Ankara / Soviets)
    case 'cuban_missile': return { x: 23, y: 44 };// Izmir (Jupiter missiles)
    case 'basmaci_1921': return { x: 77, y: 35 }; // Central Asia / Turkestan
    case 'great_depression_1929': return { x: 35, y: 41 }; // Global / Turkey
    case 'pearl_harbor_1941': return { x: 98, y: 45 }; // Pacific Pearl Harbor
    case 'stalingrad_1942': return { x: 48, y: 16 };   // Stalingrad
    case 'bandung_1955': return { x: 85, y: 65 };      // Bandung, Indonesia
    case 'suez_crisis_1956': return { x: 44, y: 70 };  // Suez Canal, Egypt
    case 'space_race_1957': return { x: 58, y: 12 };   // USSR Space Program
    case 'asala_1975': return { x: 10, y: 15 };        // Paris, France
    case 'bosnia_1995': return { x: 12, y: 28 };       // Bosnia & Herzegovina

    default: return defaultCoords;
  }
};

export default function KpssMapGame({ isOpen, onClose, userProfile }: KpssMapGameProps) {
  const [activeTab, setActiveTab] = useState<'geo' | 'history'>('geo');
  const [mobileSec, setMobileSec] = useState<'map' | 'sim' | 'chat'>('map');
  const [isTopCollapsed, setIsTopCollapsed] = useState(false);
  const [isAtlasCollapsed, setIsAtlasCollapsed] = useState(false);

  useEffect(() => {
    if (activeTab === 'geo' && mobileSec === 'sim') {
      setMobileSec('map');
    }
  }, [activeTab, mobileSec]);
  
  // Visual Map Manipulation State
  const [zoomLevel, setZoomLevel] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const touchStartDist = useRef<number | null>(null);
  const touchStartZoom = useRef<number>(1);

  // --- GEOGRAPHY MAP STATE ---
  const [geoLayer, setGeoLayer] = useState<string>('mountains');
  const [selectedGeo, setSelectedGeo] = useState<GeoItem | null>(GEOGRAPHY_DATA[0]);
  const [geoSearchQuery, setGeoSearchQuery] = useState('');
  
  // --- HISTORY MAP STATE ---
  const [selectedBattle, setSelectedBattle] = useState<Battle>(HISTORICAL_BATTLES[0]);
  const [timelineYear, setTimelineYear] = useState<number>(HISTORICAL_BATTLES[0].year);
  const [historyEra, setHistoryEra] = useState<'Kuruluş' | 'Yükselme' | 'Milli Mücadele'>('Yükselme');
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [selectedEraFilter, setSelectedEraFilter] = useState<string>('all');
  const [isAllBattlesModalOpen, setIsAllBattlesModalOpen] = useState(false);
  const [isSimSelectorOpen, setIsSimSelectorOpen] = useState(true);
  const [activeHistorySubTab, setActiveHistorySubTab] = useState<'savaşlar' | 'padişahlar' | 'çağdaş'>('savaşlar');
  const [selectedRulerId, setSelectedRulerId] = useState<string>(OTTOMAN_RULERS[0].id);
  const [selectedContemporaryId, setSelectedContemporaryId] = useState<string>(CONTEMPORARY_STUDY[0].id);

  useEffect(() => {
    setTimelineYear(selectedBattle.year);
  }, [selectedBattle]);
  
  // --- SIMULATION STATE ---
  const [isSimulating, setIsSimulating] = useState(false);
  const [simStep, setSimStep] = useState(0);
  const [simUnits, setSimUnits] = useState<BattleUnit[]>([]);
  const [battleLogs, setBattleLogs] = useState<string[]>([]);
  const [simTacticApplied, setSimTacticApplied] = useState<string | null>(null);
  const [effectAnimations, setEffectAnimations] = useState<{ id: number; x: number; y: number; type: 'explosion' | 'slash' | 'bullet' }[]>([]);
  
  // --- CHAT WITH SIRCA COPILOT STATE ---
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'model'; text: string }[]>(() => [
    { role: 'model', text: 'Merhaba Yiğit KPSS Adayı! Ben **Sırça AI Harita Rehberi**. Sana hem coğrafi şekillerimizi, platolarımızı, madenlerimizi ezberletebilir hem de savaşlarımızın taktiklerini canlandırabilirim. Bana sorabilirsin, örneğin: *"Beni Kula volkanik tepelerine götür"* veya *"Mohaç muharebesini aç".*' }
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Reset simulation when selected battle changes
    resetSimulation();
  }, [selectedBattle]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // Zoom / Pan handlers
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const scale = e.deltaY < 0 ? 1.1 : 0.9;
    setZoomLevel(prev => Math.min(Math.max(prev * scale, 0.8), 5));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - panOffset.x, y: e.clientY - panOffset.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPanOffset({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      setIsDragging(true);
      const touch = e.touches[0];
      setDragStart({ x: touch.clientX - panOffset.x, y: touch.clientY - panOffset.y });
    } else if (e.touches.length === 2) {
      setIsDragging(false);
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      touchStartDist.current = dist;
      touchStartZoom.current = zoomLevel;

      const centerX = (t1.clientX + t2.clientX) / 2;
      const centerY = (t1.clientY + t2.clientY) / 2;
      setDragStart({ x: centerX - panOffset.x, y: centerY - panOffset.y });
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && isDragging) {
      const touch = e.touches[0];
      setPanOffset({
        x: touch.clientX - dragStart.x,
        y: touch.clientY - dragStart.y
      });
    } else if (e.touches.length === 2 && touchStartDist.current !== null) {
      if (e.cancelable) {
        e.preventDefault();
      }
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      const factor = dist / touchStartDist.current;
      const newZoom = Math.min(Math.max(touchStartZoom.current * factor, 0.8), 5);
      setZoomLevel(newZoom);

      const centerX = (t1.clientX + t2.clientX) / 2;
      const centerY = (t1.clientY + t2.clientY) / 2;
      setPanOffset({
        x: centerX - dragStart.x,
        y: centerY - dragStart.y
      });
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    touchStartDist.current = null;
  };

  const resetMapTransform = () => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  };

  // --- CO-PILOT CHAT DISPATCHER (Steering the Map via AI) ---
  const handleChatSend = async () => {
    if (!chatInput.trim() || isChatLoading) return;
    const text = chatInput;
    setChatInput('');
    setChatMessages(prev => [...prev, { role: 'user', text }]);
    setIsChatLoading(true);

    try {
      // Build context of current state
      const systemInstruction = `
        Sen "SIRÇA AI" KPSS Atlas ve Savaş Simülatörü Rehberisin. 
        Görevin: Öğrencilere coğrafya ve tarih konularını eğlenceli, akıldıcı ve KPSS odaklı anlatmaktır.
        COĞRAFYA KATMANLARI: mountains (dağlar), rivers (akarsular), plains (ovalar), plateaus (platolar), lk_golu (göller), mines (madenler), energy (enerji), massive (masifler), coast (kıyı tipleri).
        TARİH SAVAŞLARI: malazgirt, feth, mohac, sakarya, miryokefalon, ankara, preveze, buyuktaarruz.

        Öğrenci mesajını oku ve analiz et. Cevabında mutlaka hem sorusunu açıkla hem de haritanın oraya yönlenmesi için mesajın EN SONUNDA şu formatta komut ekle:
        Eğer coğrafya konusuysa: [COMMAND: COG_LAYER=katman_adi FOCUS_TARGET=hedef_id_veya_adi]
        Eğer tarih veya savaş konusuysa: [COMMAND: HIST_BATTLE=savas_id]

        KRİTİK FORMATLAMA KURALI (ASLA UNUTMA): 
        Öğreten metin içindeki olumsuz sınav kelimelerini (<b>değildir</b>, <u>yanlıştır</u>, <b><u>hangisidir</u></b>, vb.) ve Romen rakamlı öncülleri (<b><u>I-</u></b>, <b><u>II-</u></b>) mutlaka kalın ve altı çizili olarak formatla.
      `;

      const promptContext = `
        Kullanıcı Mesajı: "${text}"
        Şu anki Katman: ${geoLayer}
        Şu anki Savaş: ${selectedBattle.name} (${selectedBattle.id})
      `;

      const responseText = await callGeminiDirect([
        { role: 'user', parts: [{ text: promptContext }] }
      ], systemInstruction, 'gemini-3.5-flash');

      setChatMessages(prev => [...prev, { role: 'model', text: responseText }]);

      // Parse commands
      const commandMatch = responseText.match(/\[COMMAND:\s*([^\]]+)\]/);
      if (commandMatch) {
        const cmdParts = commandMatch[1].split(' ');
        let focusLayer = '';
        let focusTarget = '';
        let focusBattle = '';

        cmdParts.forEach(p => {
          if (p.startsWith('COG_LAYER=')) focusLayer = p.split('=')[1];
          if (p.startsWith('FOCUS_TARGET=')) focusTarget = p.split('=')[1];
          if (p.startsWith('HIST_BATTLE=')) focusBattle = p.split('=')[1];
        });

        if (focusLayer) {
          setGeoLayer(focusLayer);
          setActiveTab('geo');
          const found = GEOGRAPHY_DATA.find(g => 
            g.category === focusLayer && 
            (g.id.toLowerCase().includes(focusTarget.toLowerCase()) || 
             g.name.toLowerCase().includes(focusTarget.toLowerCase()))
          );
          if (found) {
            setSelectedGeo(found);
            // Autofocus coordinates with smooth transition
            setZoomLevel(1.8);
            setPanOffset({
              x: (50 - found.x) * 4 * 1.8,
              y: (40 - found.y) * 4 * 1.8
            });
          }
        } else if (focusBattle) {
          setActiveTab('history');
          const matchedBattle = HISTORICAL_BATTLES.find(b => b.id.toLowerCase().includes(focusBattle.toLowerCase()));
          if (matchedBattle) {
            setSelectedBattle(matchedBattle);
          }
        }
      }

    } catch (err: any) {
      console.error("Copilot AI error:", err);
      setChatMessages(prev => [...prev, { role: 'model', text: 'Hay aksi, küçük bir bağlantı sorunu var. Lütfen tekrar sorar mısın?' }]);
    } finally {
      setIsChatLoading(false);
    }
  };

  // --- COMBAT SIMULATION ENGINE ---
  const resetSimulation = () => {
    setIsSimulating(false);
    setSimStep(0);
    setSimUnits(JSON.parse(JSON.stringify(selectedBattle.initialA.concat(selectedBattle.initialB))));
    setSimTacticApplied(null);
    setBattleLogs([
      `GAZETECİ BÜLTENİ: Yıl ${selectedBattle.year < 0 ? `MÖ ${Math.abs(selectedBattle.year)}` : selectedBattle.year}. ${selectedBattle.factionA} ile ${selectedBattle.factionB} orduları savaş meydanına yerleşiyor!`,
      `Komutanlar hazır: ${selectedBattle.commanderA} vs ${selectedBattle.commanderB}.`
    ]);
  };

  const spawnAnimation = (x: number, y: number, type: 'explosion' | 'slash' | 'bullet') => {
    const aid = Date.now() + Math.random();
    setEffectAnimations(prev => [...prev, { id: aid, x, y, type }]);
    setTimeout(() => {
      setEffectAnimations(prev => prev.filter(e => e.id !== aid));
    }, 600);
  };

  const advanceSimulation = (tacticOverride?: 'turan' | 'barrage' | 'charge') => {
    if (simStep >= 5) {
      setBattleLogs(prev => [...prev, "SAVAŞ BİTTİ: Zafer Türk milletinindir! ÖSYM'de bu neden ve sonuçlara dikkat ediniz."]);
      return;
    }

    const nextStep = simStep + 1;
    setSimStep(nextStep);

    // Deep copy unit arrays
    let gridUnits = [...simUnits];

    // Helper to find a unit and modify
    const dealDamage = (targetType: string, isFactionA: boolean, amount: number, animType: 'explosion' | 'slash' | 'bullet') => {
      const target = gridUnits.find(u => u.faction === (isFactionA ? 'A' : 'B') && u.type === targetType && u.alive);
      if (target) {
        target.hp = Math.max(0, target.hp - amount);
        spawnAnimation(target.x, target.y, animType);
        if (target.hp <= 0) {
          target.alive = false;
          return `${target.name} bozguna uğradı (Saf dışı)!`;
        }
        return `${target.name} bir miktar enjoysuz kaldı (-${amount} Can).`;
      }
      return null;
    };

    let logMessage = '';

    if (tacticOverride === 'turan' || (nextStep === 1 && selectedBattle.id === 'malazgirt')) {
      setSimTacticApplied('Turan (Hilal / Kurt Kapanı) Taktiği');
      // Step 1: Sahte Ricat (Fake retreat)
      // Sipahiler and center move back. Enemies rush forward.
      gridUnits.forEach(u => {
        if (u.faction === 'A' && (u.type === 'cavalry' || u.type === 'general')) {
          u.x = Math.max(1, u.x - 1);
        }
        if (u.faction === 'B') {
          u.x = Math.max(3, u.x - 2); // Rushes into the hollow center!
        }
      });
      logMessage = `DAKİKA 15: Sultan sahte ricat (geri çekilme) emri başlattı. ${selectedBattle.commanderB} zafer çığlıklarıyla hücuma geçiyor ve ovaya çekiliyor!`;
    } 
    else if (tacticOverride === 'barrage' || nextStep === 2) {
      setSimTacticApplied('Osmanlı Topçu Baraj Ateşi');
      // Deal heavy damage to center enemy foot/heavy
      const dmg1 = dealDamage('enemy_heavy', false, 50, 'explosion');
      const dmg2 = dealDamage('enemy_foot', false, 40, 'bullet');
      logMessage = `DAKİKA 35: Topçu bataryalarımız baraj ateşine başladı! Savaş gürültüsü yeri göğü inletiyor. ${dmg1 || ''} ${dmg2 || ''}`;
    } 
    else if (nextStep === 3) {
      setSimTacticApplied('Hilal Kıskacı Kapatılıyor');
      // Flanks wrap around. Sipahis reposition behind enemies.
      gridUnits.forEach(u => {
        if (u.faction === 'A' && u.type === 'cavalry') {
          u.x = 7; // Moving behind!
          u.y = u.id.includes('1') ? 1 : 5; // reposition
        }
      });
      const hit = dealDamage('enemy_heavy', false, 40, 'slash');
      logMessage = `DAKİKA 60: Hilal Kapanıyor! Yan kollar pusu yerlerinden çıkarak düşmanı kuşattı! ${hit || ''}`;
    } 
    else if (nextStep === 4) {
      setSimTacticApplied('Genel Kıskançlık / Bozguncu Hücum');
      // Massive clash!
      const hit1 = dealDamage('enemy_general', false, 80, 'slash');
      const hit2 = dealDamage('enemy_heavy', false, 80, 'slash');
      logMessage = `DAKİKA 80: Karar anı! Türk ordularının amansız baskısı karşısında düşman hatları çökmeye başladı. ${hit1 || ''} ${hit2 || ''}`;
    } 
    else {
      setSimTacticApplied('Büyük Zafer / Sultan Teşekkürü');
      // Victory! Enemy general captures or flees
      const enemyGen = gridUnits.find(u => u.faction === 'B' && u.type === 'enemy_general');
      if (enemyGen) {
        enemyGen.alive = false;
        enemyGen.hp = 0;
      }
      logMessage = `ZAFER BÜLTENİ: Savaş kesin Türk zaferiyle sonuçlandı! ${selectedBattle.commanderB} mağlup ve esir düşmüştür.`;
    }

    setSimUnits(gridUnits);
    setBattleLogs(prev => [...prev, logMessage]);
  };

  // Run automatically when "Oynat" is active
  useEffect(() => {
    let timer: any;
    if (isSimulating) {
      timer = setInterval(() => {
        if (simStep < 5) {
          advanceSimulation();
        } else {
          setIsSimulating(false);
        }
      }, 3500);
    }
    return () => clearInterval(timer);
  }, [isSimulating, simStep]);

  // Filtering list based on search queries
  const filteredGeoList = GEOGRAPHY_DATA.filter(g => 
    g.category === geoLayer && 
    (g.name.toLowerCase().includes(geoSearchQuery.toLowerCase()) || 
     g.kpssFact.toLowerCase().includes(geoSearchQuery.toLowerCase()))
  );

  const filteredBattleList = HISTORICAL_BATTLES.filter(b => 
    b.name.toLowerCase().includes(historySearchQuery.toLowerCase()) ||
    b.commanderA.toLowerCase().includes(historySearchQuery.toLowerCase()) || 
    b.commanderB.toLowerCase().includes(historySearchQuery.toLowerCase())
  );

  const focusItem = (item: any, isBattle: boolean) => {
    setIsTopCollapsed(false);
    setIsAtlasCollapsed(false);
    if (!isBattle) {
      setActiveTab('geo');
      setSelectedGeo(item);
      setGeoLayer(item.category);
      setZoomLevel(2.2);
      setPanOffset({
        x: 400 - (item.x * 8.0) * 2.2,
        y: 200 - (item.y * 4.0) * 2.2
      });
      if (mobileSec !== 'map' && mobileSec !== 'sim') {
        setMobileSec('map');
      }
    } else {
      setActiveTab('history');
      setSelectedBattle(item);
      setZoomLevel(2.0);
      const coords = getBattleCoords(item.id, item.mapCoords);
      setPanOffset({
        x: 400 - (coords.x * 8.0) * 2.0,
        y: 200 - (coords.y * 4.0) * 2.0
      });
      if (mobileSec !== 'map' && mobileSec !== 'sim') {
        setMobileSec('map');
      }
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-neutral-950 z-[9999] flex flex-col md:flex-row text-neutral-100 select-none overflow-hidden pb-14 md:pb-0"
      >
        
        {/* ==========================================
            LEFT PANEL: ATLAS SECTOR, MAP VIEWPORT
            ========================================== */}
        <div className="flex-1 flex flex-col relative overflow-hidden h-full border-r border-neutral-800">
          
          {/* Header row */}
          <div className="p-4 bg-neutral-900/80 border-b border-neutral-800 flex items-center justify-between z-10 shrink-0">
            <div className="flex items-center space-x-3">
              <Compass className="w-6 h-6 text-indigo-400 rotate-12 transition-transform" />
              <div>
                <h1 className="text-md md:text-lg font-black uppercase tracking-tight text-white flex items-center gap-1.5">
                  <span>KPSS Coğrafya & Tarih Atlası</span>
                  <span className="text-[9px] bg-indigo-500 text-white font-black px-1.5 py-0.5 rounded-md animate-pulse">Sırça AI</span>
                </h1>
                <p className="text-[10px] text-neutral-400 font-bold uppercase tracking-wider">Canlı Simülasyon, Taktik Analiz ve Görsel Ezber Kartı</p>
              </div>
            </div>

            {/* Close Button on mobile */}
            <button 
              onClick={onClose}
              className="p-2 bg-neutral-800 hover:bg-neutral-700 hover:text-white rounded-full transition-all md:hidden cursor-pointer"
            >
              <X className="w-5 h-5 text-neutral-400" />
            </button>
          </div>

          {/* Toggle Tabs Between Geo & History */}
          <div className={`bg-neutral-900 border-b border-neutral-800 flex p-1 shrink-0 ${
            (mobileSec === 'chat' || isTopCollapsed) ? 'hidden md:flex' : 'flex'
          }`}>
            <button 
              onClick={() => { setActiveTab('geo'); resetMapTransform(); }}
              className={`flex-1 py-2 text-xs font-black uppercase tracking-widest text-center rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeTab === 'geo' 
                  ? 'bg-gradient-to-r from-indigo-600 to-sky-600 text-white shadow-md' 
                  : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800'
              }`}
            >
              <Compass className="w-4 h-4" />
              <span>COĞRAFYA ATLASI</span>
            </button>
            <button 
              onClick={() => { setActiveTab('history'); resetMapTransform(); }}
              className={`flex-1 py-2 text-xs font-black uppercase tracking-widest text-center rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeTab === 'history' 
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md' 
                  : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800'
              }`}
            >
              <Sword className="w-4 h-4" />
              <span>TARİH & SAVAŞ ATLASI</span>
            </button>
          </div>

          {/* Atlas Control Shutter mechanical toggle bar (Dükkan Kepengi Mantığı) */}
          <div className={`bg-neutral-900 border-b border-neutral-800 px-4 py-1.5 flex items-center justify-between md:hidden shrink-0 ${
            (mobileSec === 'chat' || isTopCollapsed) ? 'hidden' : 'flex'
          }`}>
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full animate-pulse ${activeTab === 'geo' ? 'bg-indigo-500' : 'bg-emerald-500'}`} />
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400">
                {activeTab === 'geo' ? 'Coğrafya Katman & Detay' : 'Tarih Dönem & Savaş Seçimi'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsAtlasCollapsed(!isAtlasCollapsed)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-neutral-950 border border-neutral-800 hover:bg-neutral-800 rounded-xl text-[9px] font-black uppercase tracking-wider text-indigo-400 font-sans cursor-pointer transition-all"
            >
              {isAtlasCollapsed ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
                  <span>KONTROLLERİ AÇ</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5 text-indigo-400" />
                  <span>KAPAT (HARİTAYI BÜYÜT)</span>
                </>
              )}
            </button>
          </div>

          {/* MANUAL SEARCH & LAYER MANAGER */}
          <div className={`bg-neutral-905/70 border-b border-neutral-800 p-2.5 flex flex-col gap-2 ${
            (mobileSec === 'map' && !isTopCollapsed && !isAtlasCollapsed) 
              ? 'flex flex-1 max-h-[210px] sm:max-h-[280px] overflow-y-auto md:max-h-none md:shrink-0' 
              : 'hidden md:flex'
          }`}>
            {activeTab === 'geo' ? (
              <div className="flex flex-col gap-1.5">
                {/* Horizontal scroll list of layers */}
                <div className="flex gap-1 overflow-x-auto py-1 no-scrollbar select-none">
                  {[
                    { id: 'mountains', label: '🏔️ Dağlar' },
                    { id: 'rivers', label: '🌊 Akarsular' },
                    { id: 'plains', label: '🌾 Ovalar' },
                    { id: 'plateaus', label: '⛰️ Platolar' },
                    { id: 'lk_golu', label: '💧 Göller' },
                    { id: 'mines', label: '⛏️ Madenler' },
                    { id: 'energy', label: '⚡ Enerji' },
                    { id: 'massive', label: '🧱 Masif' },
                    { id: 'coast', label: '🏖️ Kıyılar' }
                  ].map(layer => (
                    <button
                      key={layer.id}
                      onClick={() => {
                        setGeoLayer(layer.id);
                        const firstItem = GEOGRAPHY_DATA.find(x => x.category === layer.id);
                        if (firstItem) {
                          focusItem(firstItem, false);
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase transition-all shrink-0 cursor-pointer border ${
                        geoLayer === layer.id 
                          ? 'bg-gradient-to-r from-indigo-600 to-sky-650 text-white border-indigo-500 shadow-md shadow-indigo-500/20' 
                          : 'bg-neutral-950/60 border-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-800'
                      }`}
                    >
                      {layer.label}
                    </button>
                  ))}
                </div>

                {/* Compact Search overlay row */}
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                  <input
                    type="text"
                    value={geoSearchQuery}
                    onChange={(e) => setGeoSearchQuery(e.target.value)}
                    placeholder="Maddesel coğrafi unsur ara (örn: Erciyes, Fırat...)"
                    className="w-full bg-neutral-950/80 border border-neutral-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-neutral-200 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all placeholder:text-neutral-500 font-bold"
                  />
                  {geoSearchQuery.trim() !== '' && (
                    <div className="absolute top-full left-0 right-0 bg-neutral-950 border border-neutral-800 rounded-xl mt-1 max-h-[160px] overflow-y-auto p-1.5 space-y-1 z-50 shadow-2xl">
                      {GEOGRAPHY_DATA.filter(g =>
                        g.name.toLowerCase().includes(geoSearchQuery.toLowerCase()) ||
                        g.kpssFact.toLowerCase().includes(geoSearchQuery.toLowerCase())
                      ).map(item => (
                        <button
                          key={item.id}
                          onClick={() => {
                            focusItem(item, false);
                            setGeoSearchQuery('');
                          }}
                          className="w-full text-left p-1.5 hover:bg-indigo-950/40 rounded-lg text-xs font-black text-neutral-200 hover:text-white flex items-center justify-between border border-transparent hover:border-indigo-900/40 cursor-pointer"
                        >
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-rose-500 animate-bounce" />
                            <span>{item.name}</span>
                          </span>
                          <span className="text-[9px] bg-neutral-900 text-neutral-400 px-1.5 py-0.5 rounded uppercase font-mono">{item.category}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 font-sans">
                {/* 1. ERA FILTER / NAVIGATOR PILLS */}
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Tarihsel Dönem Hızlı Seçim</span>
                  <div className="flex gap-1 overflow-x-auto pb-1 no-scrollbar select-none">
                    {[
                      { name: 'Tüm Dönemler', filter: 'all' },
                      { name: 'İlk Türk Devletleri', filter: 'İlk Türk Devletleri' },
                      { name: 'Selçuklu Devleti', filter: 'Selçuklu Devleti' },
                      { name: 'Osmanlı Devleti', filter: 'Osmanlı Devleti' },
                      { name: 'Milli Mücadele', filter: 'Milli Mücadele' },
                      { name: 'Çağdaş Dünya', filter: 'Çağdaş Dünya' }
                     ].map(eraItem => {
                      const isActive = selectedEraFilter === eraItem.filter;
                      return (
                        <button
                          key={eraItem.filter}
                          type="button"
                          onClick={() => {
                            setSelectedEraFilter(eraItem.filter);
                            if (eraItem.filter !== 'all') {
                              const found = HISTORICAL_BATTLES.find(b => matchEraFilter(b, eraItem.filter));
                              if (found) focusItem(found, true);
                            } else {
                              focusItem(HISTORICAL_BATTLES[0], true);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase transition-all shrink-0 cursor-pointer border ${
                            isActive
                              ? 'bg-gradient-to-r from-emerald-600 to-teal-650 text-white border-emerald-500 shadow-sm'
                              : 'bg-neutral-900/60 border-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-800'
                          }`}
                        >
                          {eraItem.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. DYNAMIC YEAR SLIDER */}
                <div className="bg-neutral-900/40 border border-neutral-800/60 rounded-xl p-2.5 flex flex-col gap-1.5 shadow-inner">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest flex items-center gap-1">
                      <Compass className="w-3 h-3 text-emerald-400 animate-spin" style={{ animationDuration: '6s' }} />
                      <span>Kronolojik Zaman Çizelgesi</span>
                    </span>
                    <span className="text-xs font-black font-mono text-emerald-400 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-900/30">
                      Yıl: {timelineYear < 0 ? `MÖ ${Math.abs(timelineYear)}` : timelineYear}
                    </span>
                  </div>

                  <div className="relative pt-1">
                    <input
                      type="range"
                      min={-200}
                      max={1980}
                      value={timelineYear}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        setTimelineYear(val);
                        const closest = HISTORICAL_BATTLES.reduce((prev, curr) => {
                          return Math.abs(curr.year - val) < Math.abs(prev.year - val) ? curr : prev;
                        });
                        if (closest.id !== selectedBattle.id) {
                          focusItem(closest, true);
                        }
                      }}
                      className="w-full h-1.5 bg-neutral-950 rounded-lg appearance-none cursor-pointer accent-emerald-500 focus:outline-none"
                    />
                    <div className="flex justify-between text-[9px] font-bold text-neutral-500 font-mono mt-1 px-1">
                      <span>MÖ 200 (Hun)</span>
                      <span>1071 (Malazgirt)</span>
                      <span>1453 (İstanbul)</span>
                      <span>1974 (Kıbrıs)</span>
                    </div>
                  </div>
                </div>

                {/* 3. INTERACTIVE CLICKABLE YEAR POINTS (NODE TIMELINE) */}
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Tıklanabilir Zaman Noktaları ({HISTORICAL_BATTLES.length} Savaş)</span>
                  <div className="flex items-center gap-2 overflow-x-auto py-2 px-1 bg-neutral-950/80 border border-neutral-850 rounded-xl no-scrollbar select-none relative">
                    <div className="absolute left-4 right-4 top-[25px] h-[2px] bg-neutral-850 z-0 pointer-events-none" />
                    
                    {HISTORICAL_BATTLES.map((bat, idx) => {
                      const isSelected = selectedBattle.id === bat.id;
                      return (
                        <div key={bat.id} className="flex flex-col items-center shrink-0 w-12 z-10 relative">
                          <span className="text-[8px] font-mono text-neutral-500 mb-1 font-bold">
                            #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => focusItem(bat, true)}
                            className={`w-7 h-7 rounded-full flex items-center justify-center font-mono text-[9px] font-black tracking-tighter transition-all cursor-pointer border-2 z-10 ${
                              isSelected
                                ? 'bg-emerald-500 text-neutral-950 border-white scale-120 shadow-md shadow-emerald-500/40 ring-4 ring-emerald-500/20'
                                : 'bg-neutral-900 text-neutral-300 border-neutral-800 hover:border-neutral-500 hover:scale-110'
                            }`}
                            title={`${bat.name} (${bat.year < 0 ? `MÖ ${Math.abs(bat.year)}` : bat.year})`}
                          >
                            {bat.year < 0 ? `MÖ${Math.abs(bat.year)}` : bat.year}
                          </button>
                          <span className={`text-[8px] mt-1 max-w-[48px] text-center truncate font-bold ${
                            isSelected ? 'text-emerald-400 font-black' : 'text-neutral-500'
                          }`}>
                            {bat.name.split(' ')[0]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 3.5. GROUPED RULER WAR LIST TREE (Monarch/Leader Groupings & Interactive Live Search) */}
                <div className="flex flex-col gap-2 bg-neutral-900 border border-neutral-800 rounded-2xl p-3 shadow-xl">
                  {/* Header containing title and 'TÜMÜ' reset trigger */}
                  <div className="flex items-center justify-between pb-2 border-b border-neutral-800/80 mb-2">
                    <span className="text-[10px] font-black text-amber-400 uppercase tracking-widest flex items-center gap-1.5 pb-0.5">
                      <span className="text-sm">👑</span>
                      <span>PADİŞAH & HAKAN SAVAŞLARI</span>
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsAllBattlesModalOpen(true)}
                        className="text-[9px] font-black tracking-widest text-emerald-400 bg-emerald-950/60 hover:bg-emerald-500 hover:text-neutral-950 border border-emerald-900/50 px-2.5 py-1 rounded-lg uppercase cursor-pointer transition-all transition-duration-200"
                      >
                        📊 TÜM SAVAŞLAR LİSTESİ ({HISTORICAL_BATTLES.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEraFilter('all');
                          setHistorySearchQuery('');
                        }}
                        className="text-[9px] font-black tracking-widest text-neutral-400 bg-neutral-950/80 hover:bg-neutral-800 hover:text-white border border-neutral-800 hover:border-neutral-700 px-2 py-1 rounded-lg uppercase cursor-pointer transition-all transition-duration-200"
                      >
                        TÜMÜ
                      </button>
                    </div>
                  </div>

                  {/* Scrollable list of battles grouped by Monarchs */}
                  <div className="flex flex-col gap-3.5 max-h-[260px] overflow-y-auto no-scrollbar pr-1">
                    {(() => {
                      const filteredBattles = HISTORICAL_BATTLES.filter(b => {
                        const matchesEra = matchEraFilter(b, selectedEraFilter);
                        const query = historySearchQuery.trim().toLowerCase();
                        if (query === '') return matchesEra;
                        return b.name.toLowerCase().includes(query) ||
                               b.commanderA.toLowerCase().includes(query) ||
                               b.commanderB.toLowerCase().includes(query);
                      });

                      const groupedBattles: { [leader: string]: Battle[] } = {};
                      filteredBattles.forEach(bat => {
                        const leader = getBattleLeader(bat);
                        if (!groupedBattles[leader]) {
                          groupedBattles[leader] = [];
                        }
                        groupedBattles[leader].push(bat);
                      });

                      const leaders = Object.keys(groupedBattles);
                      if (leaders.length === 0) {
                        return (
                          <div className="text-center py-6 text-neutral-500 text-[10px] italic">
                            Eşleşen savaş bulunamadı.
                          </div>
                        );
                      }

                      return leaders.map(leader => (
                        <div key={leader} className="flex flex-col gap-1.5">
                          {/* Period / Ruler Indicator matching screenshot exactly */}
                          <div className="text-[10px] font-black text-amber-500 uppercase tracking-wider flex items-center gap-1.5 pt-1.5 select-none">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                            <span>{leader.toUpperCase()}</span>
                          </div>
                          
                          {/* Rounded Battle Cards with inline borders */}
                          <div className="grid grid-cols-1 gap-1.5 pl-3 border-l-2 border-neutral-800/60">
                            {groupedBattles[leader].map(bat => {
                              const isSelected = selectedBattle.id === bat.id;
                              return (
                                <button
                                  key={bat.id}
                                  type="button"
                                  onClick={() => focusItem(bat, true)}
                                  className={`w-full text-left p-2 rounded-xl text-xs flex items-center justify-between transition-all group/bat border cursor-pointer ${
                                    isSelected
                                      ? 'bg-amber-500/10 text-amber-300 border-amber-500/40 shadow-md font-black ring-1 ring-amber-500/20'
                                      : 'bg-neutral-950/40 text-neutral-300 border-neutral-850 hover:bg-neutral-800/40 hover:border-neutral-700'
                                  }`}
                                >
                                  <span className="flex items-center gap-1.5 overflow-hidden">
                                    <Sword className={`w-3.5 h-3.5 shrink-0 transition-transform group-hover/bat:scale-110 ${
                                      isSelected ? 'text-amber-400 rotate-45' : 'text-neutral-500 group-hover/bat:text-amber-400'
                                    }`} />
                                    <span className="truncate">{bat.name}</span>
                                  </span>
                                  <span className="text-[9px] font-mono font-bold text-neutral-500 bg-neutral-950/80 px-1.5 py-0.5 rounded-md border border-neutral-800/30 shrink-0">
                                    {bat.year < 0 ? `MÖ ${Math.abs(bat.year)}` : bat.year}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ));
                    })()}
                  </div>

                  {/* 4. SEAMLESS INLINE KPSS WAR SEARCH INPUT */}
                  <div className="relative mt-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
                    <input
                      type="text"
                      value={historySearchQuery}
                      onChange={(e) => setHistorySearchQuery(e.target.value)}
                      placeholder="KPSS tarih savaşı ara (örn: Malazgirt, Mohaç...)"
                      className="w-full bg-neutral-950/80 border border-neutral-800 rounded-xl pl-9 pr-3 py-2 text-xs text-neutral-200 outline-none focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/25 transition-all placeholder:text-neutral-500 font-bold"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* MAP CANVAS VIEWPORT */}
          <div 
            ref={mapContainerRef}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`bg-[#12131a] relative overflow-hidden items-center justify-center cursor-grab active:cursor-grabbing ${
              (mobileSec === 'map' && !isTopCollapsed) 
                ? isAtlasCollapsed 
                  ? 'flex flex-1 h-full w-full relative' 
                  : 'flex h-[230px] sm:h-[300px] md:h-auto md:flex-1 shrink-0 md:shrink w-full relative' 
                : 'hidden md:flex h-0 md:flex-1'
            }`}
          >
            {/* Grid background lines */}
            <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff03_1px,transparent_1px),linear-gradient(to_bottom,#ffffff03_1px,transparent_1px)] bg-[size:24px_24px] pointer-events-none" />

            {/* Transformable Inner Area */}
            <div 
              style={{
                transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomLevel})`,
                transition: isDragging ? 'none' : 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
                transformOrigin: 'center center'
              }}
              className="w-[800px] h-[400px] relative select-none shrink-0"
              onClick={(e) => {
                // If clicking map background, deselect to prevent UI clutter
                if (e.target === e.currentTarget) {
                  // setSelectedGeo(null);
                }
              }}
            >
              
              {/* === ACTIVE TAB: GEOGRAPHY (TURKEY MAP) === */}
              {activeTab === 'geo' && (
                <svg viewBox="0 0 800 400" className="w-[800px] h-[400px] drop-shadow-[0_10px_35px_rgba(0,0,0,0.6)]">
                  <defs>
                    <linearGradient id="turkeyLandGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#151726" />
                      <stop offset="50%" stopColor="#1a1c2d" />
                      <stop offset="100%" stopColor="#131422" />
                    </linearGradient>
                    <radialGradient id="oceanGrad" cx="50%" cy="50%" r="70%">
                      <stop offset="0%" stopColor="#080911" />
                      <stop offset="100%" stopColor="#020306" />
                    </radialGradient>
                    <radialGradient id="lakeGrad" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="#0284c7" />
                      <stop offset="100%" stopColor="#0369a1" />
                    </radialGradient>
                    <filter id="glowAlpha">
                      <feGaussianBlur stdDeviation="3" result="blur" />
                      <feComposite in="SourceGraphic" in2="blur" operator="over" />
                    </filter>
                  </defs>

                  {/* Ocean Base */}
                  <rect x="0" y="0" width="800" height="400" fill="url(#oceanGrad)" rx="16" />
                  
                  {/* Sea Labels */}
                  <text x="350" y="45" fill="#2d3748" className="text-[11px] font-black tracking-[0.3em] uppercase italic pointer-events-none select-none">KARADENİZ / BLACK SEA</text>
                  <text x="45" y="220" fill="#2d3748" className="text-[11px] font-black tracking-[0.2em] uppercase italic pointer-events-none select-none">EGE DENİZİ</text>
                  <text x="400" y="375" fill="#2d3748" className="text-[11px] font-black tracking-[0.2em] uppercase italic pointer-events-none select-none">AKDENİZ / MEDITERRANEAN</text>
                  <text x="110" y="105" fill="#232d3d" className="text-[8px] font-bold tracking-widest uppercase italic pointer-events-none select-none">MARMARA</text>

                  {/* Geopolitical Neighbor Outlines for authentic map feel */}
                  {/* Bulgaria/Greece */}
                  <path d="M 0,90 L 40,95 L 45,115 L 0,130 Z" fill="#0d0e14" opacity="0.4" stroke="#1f2937" strokeWidth="1" />
                  {/* Syria/Iraq */}
                  <path d="M 480,360 L 510,318 L 795,307 L 800,400 L 480,400 Z" fill="#0d0e14" opacity="0.4" stroke="#1f2937" strokeWidth="1" />
                  {/* Georgia/Armenia/Iran */}
                  <path d="M 730,110 L 780,155 L 765,190 L 795,235 L 780,275 L 800,270 L 800,100 Z" fill="#0d0e14" opacity="0.4" stroke="#1f2937" strokeWidth="1" />

                  {/* REGION LABELS UNDERLAY (Authentic KPSS Guide) */}
                  <g fill="#1f2438" className="text-[9px] font-black tracking-[0.15em] select-none uppercase pointer-events-none">
                    <text x="90" y="94" opacity="0.5">MARMARA BÖLGESİ</text>
                    <text x="105" y="190" opacity="0.5">EGE BÖLGESİ</text>
                    <text x="260" y="315" opacity="0.45">AKDENİZ BÖLGESİ</text>
                    <text x="350" y="210" opacity="0.5">İÇ ANADOLU BÖLGESİ</text>
                    <text x="460" y="130" opacity="0.45">KARADENİZ BÖLGESİ</text>
                    <text x="640" y="175" opacity="0.5">DOĞU ANADOLU</text>
                    <text x="610" y="280" opacity="0.45">GÜNEYDOĞU ANADOLU</text>
                  </g>

                  {/* KPSS Region Boundary Dashed Outlines */}
                  <g stroke="#3730a3" strokeWidth="1.2" strokeDasharray="3,4" opacity="0.25" pointerEvents="none">
                    {/* Marmara Division Line */}
                    <path d="M 180,105 C 190,140 210,130 200,165 L 140,165" />
                    {/* Aegean Division Line */}
                    <path d="M 200,165 C 230,200 210,230 200,270 L 155,270" />
                    {/* Mediterranean Northern Boundary Line */}
                    <path d="M 200,270 C 260,260 300,290 350,290 C 400,290 440,250 510,270 C 530,280 560,314 560,314" />
                    {/* Black Sea Region Boundary Line */}
                    <path d="M 200,165 C 250,150 320,160 380,155 C 440,150 500,160 560,165 C 620,170 700,160 770,180" />
                    {/* Southeast/East Anatolia Boundary Line */}
                    <path d="M 510,270 C 560,260 620,255 700,250 C 740,245 790,260 790,260" />
                  </g>

                  {/* High Fidelity Thrace Landmass */}
                  <path 
                    d="M 50,110 C 55,80 100,75 140,85 C 160,90 170,105 180,105 C 175,115 165,120 155,120 C 140,118 115,124 100,132 C 85,125 75,125 70,140 C 65,130 50,120 50,110 Z" 
                    fill="url(#turkeyLandGrad)" 
                    stroke="#4338ca" 
                    strokeWidth="2.2"
                    className="transition-all duration-300"
                  />

                  {/* High Fidelity Anatolian Landmass */}
                  <path 
                    d="M 183,111 C 190,111 230,95 280,100 C 330,105 350,90 410,95 C 450,95 470,70 490,75 C 500,80 520,100 550,92 C 580,85 610,115 670,115 C 730,115 750,105 775,135 C 790,150 795,170 780,195 C 795,225 790,265 795,295 C 795,310 770,305 750,300 C 720,295 670,300 630,295 C 590,290 570,320 540,305 C 510,295 490,290 490,320 C 490,340 480,360 470,355 C 465,340 450,295 420,295 C 380,295 365,335 340,335 C 315,335 295,305 275,305 C 245,305 225,320 205,310 C 185,300 175,325 155,320 C 145,315 130,295 120,295 C 110,295 105,275 105,255 C 105,235 95,230 85,210 C 80,195 90,185 90,170 C 90,150 100,140 105,138 C 115,132 140,135 155,135 C 165,135 178,125 183,111 Z" 
                    fill="url(#turkeyLandGrad)" 
                    stroke="#4338ca" 
                    strokeWidth="2.2"
                    className="transition-all duration-300"
                  />

                  {/* Sea of Marmara Cutout */}
                  <path 
                    d="M 108,122 C 122,118 148,118 168,124 C 158,131 138,131 118,126 Z" 
                    fill="url(#oceanGrad)" 
                    stroke="#2e3a59" 
                    strokeWidth="1.2"
                  />

                  {/* Draw beautiful realistic lakes inside Turkey */}
                  {/* Van Gölü */}
                  <path 
                    d="M 688,198 C 696,192 712,192 718,200 C 723,210 715,220 702,218 C 690,217 685,208 688,198 Z" 
                    fill="url(#lakeGrad)" 
                    stroke="#0ea5e9" 
                    strokeWidth="1.5" 
                    className="animate-pulse" 
                    filter="url(#glowAlpha)"
                  />
                  <text x="693" y="193" fill="#38bdf8" className="text-[7.5px] font-extrabold select-none pointer-events-none">Van G.</text>

                  {/* Tuz Gölü */}
                  <path 
                    d="M 338,212 C 344,208 356,208 362,214 C 362,222 352,230 342,228 C 334,225 334,218 338,212 Z" 
                    fill="#e0f2fe" 
                    stroke="#7dd3fc" 
                    strokeWidth="1" 
                    opacity="0.9"
                  />
                  <text x="339" y="207" fill="#7dd3fc" className="text-[7.5px] font-extrabold select-none pointer-events-none">Tuz G.</text>

                  {/* Göller Yöresi (Beyşehir/Eğirdir) */}
                  <ellipse cx="230" cy="280" rx="4" ry="6" fill="url(#lakeGrad)" stroke="#38bdf8" strokeWidth="0.8" />
                  <ellipse cx="218" cy="270" rx="3" ry="5" fill="url(#lakeGrad)" stroke="#38bdf8" strokeWidth="0.8" />
                  <text x="205" y="260" fill="#38bdf8" className="text-[6px] font-black select-none pointer-events-none">Göller Yöresi</text>

                  {/* Draw major rivers as smooth gradient paths */}
                  {geoLayer === 'rivers' && (
                    <g opacity="0.95" className="animate-pulse">
                      {/* Kizilirmak */}
                      <path d="M 680 240 Q 600 180 540 160 T 450 210 T 500 280 T 554 134" fill="none" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
                      {/* Firat */}
                      <path d="M 660 170 Q 730 250 710 290 T 750 330 L 790 380" fill="none" stroke="#0ea5e9" strokeWidth="3.5" strokeLinecap="round" />
                      {/* Dicle */}
                      <path d="M 760 210 Q 800 270 820 310 T 850 360" fill="none" stroke="#0ea5e9" strokeWidth="3" strokeLinecap="round" />
                      {/* Sakarya nehr */}
                      <path d="M 330 270 Q 310 220 320 180 T 280 160" fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
                    </g>
                  )}

                  {/* Fault lines/Plains contour underlays (TAKKE, etc) */}
                  {geoLayer === 'plains' && (
                    <g opacity="0.35">
                      {/* Konya Basin */}
                      <ellipse cx="340" cy="240" rx="60" ry="30" fill="#eab308" filter="url(#glowAlpha)" />
                      {/* Cukurova Delta */}
                      <ellipse cx="420" cy="300" rx="35" ry="20" fill="#10b981" filter="url(#glowAlpha)" />
                      {/* Bafra/Carsamba layout */}
                      <ellipse cx="550" cy="98" rx="14" ry="8" fill="#10b981" />
                      <ellipse cx="585" cy="118" rx="12" ry="8" fill="#10b981" />
                    </g>
                  )}
                </svg>
              )}

              {/* === ACTIVE TAB: HISTORY (REGIONAL MAP + EMPIRES) === */}
              {activeTab === 'history' && (
                <svg viewBox="0 0 800 400" className="w-[800px] h-[400px] drop-shadow-[0_10px_35px_rgba(0,0,0,0.6)]">
                  <defs>
                    {/* Dynamic colors for historical era themes */}
                    <linearGradient id="historyOttomanGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#064e3b" />
                      <stop offset="50%" stopColor="#065f46" />
                      <stop offset="100%" stopColor="#111827" />
                    </linearGradient>
                    <linearGradient id="historySeljukGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#1e3a8a" />
                      <stop offset="50%" stopColor="#1e40af" />
                      <stop offset="100%" stopColor="#111827" />
                    </linearGradient>
                    <linearGradient id="historyNationalGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#7f1d1d" />
                      <stop offset="50%" stopColor="#991b1b" />
                      <stop offset="100%" stopColor="#111827" />
                    </linearGradient>
                    <radialGradient id="oceanGradHist" cx="50%" cy="50%" r="70%">
                      <stop offset="0%" stopColor="#080911" />
                      <stop offset="100%" stopColor="#020306" />
                    </radialGradient>
                    <linearGradient id="historyRegionGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#1e2030" />
                      <stop offset="100%" stopColor="#11121a" />
                    </linearGradient>
                    <marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 0 L 10 5 L 0 10 z" fill="#ef4444" />
                    </marker>
                  </defs>

                  {/* Ocean Base */}
                  <rect x="0" y="0" width="800" height="400" fill="url(#oceanGradHist)" rx="16" />

                  {/* Sea Labels */}
                  <text x="260" y="110" fill="#2d3748" className="text-[9px] font-black tracking-[0.3em] uppercase italic pointer-events-none select-none">KARADENİZ / BLACK SEA</text>
                  <text x="145" y="180" fill="#2d3748" className="text-[8px] font-black tracking-[0.2em] uppercase italic pointer-events-none select-none">EGE DENİZİ</text>
                  <text x="280" y="290" fill="#2d3748" className="text-[9px] font-black tracking-[0.2em] uppercase italic pointer-events-none select-none">AKDENİZ / MEDITERRANEAN</text>
                  <text x="525" y="125" fill="#2d3748" className="text-[7px] font-black tracking-[0.2em] uppercase italic pointer-events-none select-none" transform="rotate(-90 525 125)">HAZAR DENİZİ</text>

                  {/* === Afro-Eurasia Landmass System (Educational Atlas Background) === */}
                  {/* 1. Europe & Balkans (West / Northwest) */}
                  <path 
                    d="M 0,0 L 220,0 L 220,50 C 200,60 190,70 170,80 C 160,95 140,110 130,120 L 100,120 C 90,130 95,145 80,150 C 65,145 60,130 50,125 C 40,130 35,145 25,145 L 0,180 Z" 
                    fill="url(#historyRegionGrad)" 
                    stroke="#1e293b" 
                    strokeWidth="1.5"
                    opacity="0.85"
                  />
                  
                  {/* 2. Thrace Bridge (Trakya) */}
                  <path 
                    d="M 140,110 C 145,115 155,115 165,110 C 175,112 180,120 185,123 C 175,128 165,130 155,138 C 140,135 138,125 140,110 Z"
                    fill="url(#historyRegionGrad)" 
                    stroke="#1e293b" 
                    strokeWidth="1.5"
                  />

                  {/* 3. Anatolia (Turkey - Scaled down to center in Afro-Eurasia context) */}
                  <path 
                    d="M 230,140 C 245,135 275,130 305,135 C 335,140 365,130 395,135 C 415,135 425,125 435,125 C 445,135 455,150 470,145 C 490,155 500,180 490,195 C 500,210 495,230 500,245 C 485,250 470,245 455,242 Q 435,240 420,245 T 390,245 C 370,245 355,260 340,260 C 320,260 305,245 285,245 C 265,245 245,250 230,240 C 225,235 215,225 210,225 C 205,215 212,205 212,195 C 212,185 208,175 210,165 C 215,160 225,150 230,140 Z"
                    fill={
                      selectedBattle.id === 'malazgirt' || selectedBattle.id === 'miryokefalon' ? 'url(#historySeljukGrad)' :
                      selectedBattle.id === 'feth' || selectedBattle.id === 'mohac' || selectedBattle.id === 'ankara' || selectedBattle.id === 'preveze' ? 'url(#historyOttomanGrad)' :
                      'url(#historyNationalGrad)'
                    } 
                    stroke={
                      selectedBattle.id === 'malazgirt' || selectedBattle.id === 'miryokefalon' ? '#3b82f6' :
                      selectedBattle.id === 'feth' || selectedBattle.id === 'mohac' || selectedBattle.id === 'ankara' || selectedBattle.id === 'preveze' ? '#10b981' :
                      '#ef4444'
                    } 
                    strokeWidth="2.2"
                  />

                  {/* 4. Northern Steppes / Ukraine / Crimea (North) */}
                  <path 
                    d="M 220,0 L 800,0 L 800,90 C 760,110 740,115 720,105 C 700,95 650,110 600,105 C 550,100 500,90 480,72 C 460,75 420,80 390,75 C 370,70 340,90 320,85 Q 260,102 220,100 Z"
                    fill="url(#historyRegionGrad)" 
                    stroke="#1e293b" 
                    strokeWidth="1.5"
                    opacity="0.85"
                  />

                  {/* 5. Middle East / Syria / Iraq / Arabia (Southeast) */}
                  <path 
                    d="M 435,245 C 455,240 475,245 485,260 T 515,290 T 545,310 L 585,320 L 575,400 L 410,400 T 435,245 Z"
                    fill="url(#historyRegionGrad)" 
                    stroke="#1e293b" 
                    strokeWidth="1.5"
                    opacity="0.85"
                  />

                  {/* 6. Persia / Caucasus (East) */}
                  <path 
                    d="M 500,145 L 535,140 L 530,165 L 555,175 L 565,190 L 610,220 L 590,260 L 500,250 Z"
                    fill="url(#historyRegionGrad)" 
                    stroke="#1e293b" 
                    strokeWidth="1.5"
                    opacity="0.85"
                  />

                  {/* 7. Turkestan / Central Asia (Northeast) */}
                  <path 
                    d="M 500,30 L 650,20 L 710,35 L 730,110 L 700,180 L 610,210 L 500,170 Z"
                    fill="url(#historyRegionGrad)" 
                    stroke="#1e293b" 
                    strokeWidth="1.5"
                    opacity="0.85"
                  />

                  {/* 8. East Asia / China & Mongolia (Far East) */}
                  <path 
                    d="M 710,15 L 800,5 L 800,240 L 730,250 C 715,200 715,120 710,15 Z"
                    fill="url(#historyRegionGrad)" 
                    stroke="#1e293b" 
                    strokeWidth="1.5"
                    opacity="0.85"
                  />

                  {/* 9. Egypt & Libya (South & Southwest Africa) */}
                  <path 
                    d="M 0,330 C 50,330 90,320 120,295 C 130,295 145,315 155,320 C 175,325 185,300 205,310 C 225,320 245,305 275,305 C 295,305 315,335 340,335 C 365,335 380,295 410,295 L 420,295 L 410,400 L 0,400 Z"
                    fill="url(#historyRegionGrad)" 
                    stroke="#1e293b" 
                    strokeWidth="1.5"
                    opacity="0.85"
                  />

                  {/* Atlas Geographical Regional Labels */}
                  <g fill="#475569" className="text-[7.5px] font-black tracking-[0.15em] select-none uppercase pointer-events-none opacity-60">
                    <text x="50" y="40">AVRUPA / BALKANLAR</text>
                    <text x="320" y="40">KIRIM / UKRAYNA</text>
                    <text x="270" y="195" fill="#94a3b8" opacity="0.8" className="text-[9px]">ANADOLU</text>
                    <text x="50" y="370">KUZEY AFRİKA / LİBYA</text>
                    <text x="310" y="380">MISIR</text>
                    <text x="470" y="330">ORTA DOĞU / ARABİSTAN</text>
                    <text x="530" y="210">İRAN / PERSİA</text>
                    <text x="610" y="100">ORTA ASYA / TÜRKİSTAN</text>
                    <text x="735" y="120" transform="rotate(90 735 120)">ÇİN / DOĞU ASYA</text>
                  </g>

                  {/* Visual Lakes in History Tab */}
                  {/* Van Gölü */}
                  <ellipse cx="460" cy="190" rx="6" ry="4" fill="#1e293b" opacity="0.6" stroke="#334155" strokeWidth="1" />
                  {/* Tuz Gölü */}
                  <ellipse cx="320" cy="195" rx="8" ry="5" fill="#1e293b" opacity="0.6" stroke="#334155" strokeWidth="1" />

                  {/* Battle Lines & Arrows */}
                  <g opacity="0.9">
                    {selectedBattle.id === 'malazgirt' && (
                      <g>
                        {/* Cavalry lines */}
                        <path d="M 440 168 Q 410 155 385 168" fill="none" stroke="#60a5fa" strokeWidth="3.5" markerEnd="url(#arrow)" strokeDasharray="5" />
                        <text x="390" y="148" fill="#93c5fd" className="text-[9px] font-black tracking-wide">SELÇUKLU AKINCILARI</text>
                      </g>
                    )}
                    {selectedBattle.id === 'feth' && (
                      <g>
                        {/* Navy over land bypass */}
                        <path d="M 230 144 Q 242 153 252 144" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeDasharray="4" />
                        <text x="205" y="132" fill="#4ade80" className="text-[9px] font-bold">KADIRGALAR KARADAN YÜRÜTÜLDÜ</text>
                      </g>
                    )}
                    {selectedBattle.id === 'miryokefalon' && (
                      <g>
                        <path d="M 270 185 Q 260 190 252 195" fill="none" stroke="#60a5fa" strokeWidth="3" markerEnd="url(#arrow)" strokeDasharray="3" />
                        <text x="180" y="212" fill="#93c5fd" className="text-[9px] font-black uppercase tracking-wider">BİZANS GEÇİTTE PUSUYA DÜŞÜRÜLDÜ</text>
                      </g>
                    )}
                    {selectedBattle.id === 'preveze' && (
                      <g>
                        <circle cx="112" cy="200" r="15" fill="none" stroke="#0ea5e9" strokeWidth="2" strokeDasharray="4" className="animate-pulse" />
                        <text x="135" y="202" fill="#38bdf8" className="text-[9px] font-black uppercase tracking-wider">HAÇLI DONANMASI KUŞATILDI</text>
                      </g>
                    )}
                    {selectedBattle.id === 'buyuktaarruz' && (
                      <g>
                        <path d="M 240 172 L 205 188" fill="none" stroke="#f87171" strokeWidth="3.5" markerEnd="url(#arrow)" />
                        <text x="175" y="160" fill="#fca5a5" className="text-[9px] font-black uppercase tracking-wider">ORDULAR! İLK HEDEFİNİZ AKDENİZDİR!</text>
                      </g>
                    )}
                    {selectedBattle.id === 'cyprus_1974' && (
                      <g>
                        {/* Tactical paratrooper release circle and amphibious landing vector on Cyprus map coords */}
                        <circle cx="340" cy="225" r="18" fill="none" stroke="#22c55e" strokeWidth="1.5" strokeDasharray="3" className="animate-spin" style={{ animationDuration: '4s' }} />
                        <path d="M 340 190 L 340 215" fill="none" stroke="#10b981" strokeWidth="3" markerEnd="url(#arrow)" />
                        <text x="350" y="210" fill="#a7f3d0" className="text-[9px] font-black tracking-widest leading-none">AYŞE TATİLE ÇIKSIN! (BR GÜCÜ LANDING)</text>
                      </g>
                    )}
                    {selectedBattle.id === 'hatay' && (
                      <g>
                        <circle cx="396" cy="196" r="12" fill="none" stroke="#e11d48" strokeWidth="2.5" strokeDasharray="4" className="animate-pulse" />
                        <text x="415" y="198" fill="#fda4af" className="text-[9.5px] font-black uppercase tracking-wide">ATATÜRK'ÜN ŞAHSİ MESELESİ ANAVATANDA!</text>
                      </g>
                    )}
                    {selectedBattle.id === 'korea_war' && (
                      <g>
                        <path d="M 720 100 Q 770 120 830 148" fill="none" stroke="#f59e0b" strokeWidth="3.5" markerEnd="url(#arrow)" />
                        <text x="730" y="138" fill="#fcd34d" className="text-[9.5px] font-black uppercase tracking-widest leading-none">ŞİMAL YILDIZI TUGAYI KORE SEFERİ (1950)</text>
                      </g>
                    )}
                  </g>
                </svg>
              )}

              {/* ==========================================
                  DIME DOT / MARKER INJECTIONS (Interactions)
                  ========================================== */}
              {activeTab === 'geo' && GEOGRAPHY_DATA.map(item => {
                const isActive = selectedGeo?.id === item.id;
                const matchesLayer = item.category === geoLayer;
                if (!matchesLayer) return null;

                // Color coding dots based on subType
                let dotColor = 'bg-indigo-500 shadow-indigo-500/50 border-indigo-300';
                if (item.subType === 'Volcanic') dotColor = 'bg-red-500 shadow-red-500/50 border-red-300';
                if (item.subType === 'Delta') dotColor = 'bg-emerald-500 shadow-emerald-500/50 border-emerald-300';
                if (item.subType === 'Karstic') dotColor = 'bg-amber-500 shadow-amber-500/50 border-amber-300';
                if (item.category === 'mines') dotColor = 'bg-neutral-400 shadow-neutral-400/50 border-white';
                if (item.category === 'energy') dotColor = 'bg-cyan-400 shadow-cyan-400/50 border-cyan-200';

                return (
                  <button
                    key={item.id}
                    onClick={() => setSelectedGeo(item)}
                    style={{ left: `${item.x}%`, top: `${item.y}%` }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 w-5 h-5 flex items-center justify-center cursor-pointer transition-all hover:scale-130 active:scale-95 group z-20 ${dotColor} ${
                      isActive ? 'scale-125 border-white ring-4 ring-indigo-500/40 animate-pulse' : ''
                    }`}
                  >
                    {/* Tiny pulsing core */}
                    <span className="w-1.5 h-1.5 bg-white rounded-full" />
                    
                    {/* Tooltip on hover */}
                    <span className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-neutral-900 border border-neutral-800 text-white font-black text-[9px] px-2 py-1 rounded shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none capitalize tracking-wide z-30">
                      {item.name} {item.subType ? `(${item.subType})` : ''}
                    </span>
                  </button>
                );
              })}

              {activeTab === 'history' && HISTORICAL_BATTLES.filter(item => matchEraFilter(item, selectedEraFilter)).map(item => {
                const isActive = selectedBattle.id === item.id;
                const coords = getBattleCoords(item.id, item.mapCoords);
                return (
                  <button
                    key={item.id}
                    onClick={() => focusItem(item, true)}
                    style={{ left: `${coords.x}%`, top: `${coords.y}%` }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 bg-gradient-to-tr from-amber-600 to-red-600 border-2 border-white rounded-full w-8 h-8 flex items-center justify-center cursor-pointer shadow-xl transition-all hover:scale-125 active:scale-90 group z-20 ${
                      isActive ? 'scale-125 ring-4 ring-amber-500/50 ring-offset-2 ring-offset-neutral-950 animate-bounce' : ''
                    }`}
                  >
                    <Sword className="w-4 h-4 text-white" />
                    
                    {/* Hover tooltip */}
                    <span className="absolute bottom-10 left-1/2 -translate-x-1/2 bg-neutral-900 border border-neutral-800 text-white font-black text-[10px] px-2.5 py-1.5 rounded shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none uppercase tracking-wider z-30">
                      {item.name} ({item.year < 0 ? `MÖ ${Math.abs(item.year)}` : item.year})
                    </span>
                  </button>
                );
              })}

            </div>

            {/* FLOATING CORNER ZOOM CONTROL BUTTONS */}
            <div className="absolute bottom-4 left-4 bg-neutral-900/90 border border-neutral-800 rounded-2xl p-1.5 flex items-center space-x-1 shadow-2xl z-20">
              <button 
                onClick={() => setZoomLevel(prev => Math.min(prev + 0.25, 4))}
                className="p-2 hover:bg-neutral-800 rounded-xl transition-all cursor-pointer"
                title="Yakınlaştır"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button 
                onClick={() => setZoomLevel(prev => Math.max(prev - 0.25, 0.8))}
                className="p-2 hover:bg-neutral-800 rounded-xl transition-all cursor-pointer"
                title="Uzaklaştır"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button 
                onClick={resetMapTransform}
                className="text-[10px] font-black uppercase text-neutral-400 hover:text-white px-2 py-1 hover:bg-neutral-800 rounded-lg transition-all cursor-pointer"
              >
                Reset
              </button>
            </div>

            {/* CURRENT STATUS GLANCE OVERLAY */}
            <div className="absolute top-4 left-4 bg-neutral-900/80 border border-neutral-800 rounded-full px-4 py-1.5 text-[10px] font-black uppercase tracking-widest text-neutral-300 pointer-events-none flex items-center space-x-2">
              <span className="w-2 h-2 bg-emerald-500 rounded-full animate-ping" />
              <span>
                {activeTab === 'geo' 
                  ? `Etkin Katman: ${geoLayer}` 
                  : `Etkin Savaş: ${selectedBattle.name} (${selectedBattle.year < 0 ? `MÖ ${Math.abs(selectedBattle.year)}` : selectedBattle.year})`
                }
              </span>
            </div>

            {/* FLOATING SELECTED ITEM DETAILS CARD FOR MOBILE (User requests #2 / #3 fulfilled!) */}
            <div className="absolute bottom-16 left-4 right-4 bg-neutral-950/95 border border-[#2d1b44] rounded-2xl p-3.5 shadow-2xl backdrop-blur-md select-text hidden md:hidden z-30 pointer-events-auto">
              {activeTab === 'geo' ? (
                selectedGeo ? (
                  <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] font-black uppercase text-indigo-400 bg-indigo-950/80 px-2 py-0.5 rounded border border-indigo-900/50">
                        {selectedGeo.category} - {selectedGeo.subType || 'Genel'}
                      </span>
                      <h4 className="text-xs font-black text-white">{selectedGeo.name}</h4>
                    </div>
                    <p className="text-[10.5px] text-neutral-300 leading-snug">{selectedGeo.kpssFact}</p>
                    {selectedGeo.mnemonic && (
                      <div className="p-1.5 bg-indigo-950/40 border border-indigo-900/30 rounded-lg text-[10px] font-bold text-indigo-300">
                        🎯 Kodlama: {selectedGeo.mnemonic}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-2 text-neutral-400 font-bold text-[10px] uppercase">
                    Haritadan bir noktaya dokunun
                  </div>
                )
              ) : (
                selectedBattle ? (
                  <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] font-black uppercase text-rose-400 bg-rose-950/80 px-2.5 py-0.5 rounded">
                        {selectedBattle.year < 0 ? `MÖ ${Math.abs(selectedBattle.year)}` : selectedBattle.year} - {selectedBattle.era}
                      </span>
                      <h4 className="text-xs font-black text-white">{selectedBattle.name}</h4>
                    </div>
                    <p className="text-[10.5px] font-semibold italic text-rose-100 bg-neutral-900/40 p-2 rounded">
                      "{selectedBattle.sultanQuote}"
                    </p>
                    <div className="text-[10.5px] text-neutral-300">
                      <span className="font-bold text-white">Soru & Sonuç:</span> 
                      <span className="text-amber-100 pl-1" dangerouslySetInnerHTML={{ __html: formatExamText(selectedBattle.consequences[0]) }} />
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-2 text-neutral-400 font-bold text-[10px] uppercase">
                    Savaş noktasına dokunun
                  </div>
                )
              )}
            </div>

          </div>

          {/* ==========================================
              BOTTOM MINI PANEL: THE TACTICAL COMBAT SIMULATOR (Only shown on History Tab)
              ========================================== */}
          {activeTab === 'history' && (
            <div className={`bg-neutral-950 border-t border-neutral-800 p-4 overflow-y-auto ${
              (mobileSec === 'sim' && !isTopCollapsed) ? 'flex-1 h-full max-h-none' : 'shrink-0 max-h-[340px] overflow-y-auto hidden md:block'
            }`}>
              <div className="flex flex-col md:flex-row items-stretch gap-4">
                
                {/* Savaş Seçici Yan Panel */}
                {isSimSelectorOpen && (
                  <div className="w-full md:w-[280px] bg-neutral-900 border border-neutral-800 rounded-2xl p-3 flex flex-col justify-between shrink-0">
                    <div className="space-y-2 flex flex-col h-full overflow-hidden">
                      
                      {/* Interactive KPSS Mode Sub-Tabs */}
                      <div className="flex gap-1 p-1 bg-neutral-950/80 border border-neutral-850 rounded-xl mb-1 shrink-0 select-none">
                        {[
                          { id: 'savaşlar', label: '⚔️ Savaşlar' },
                          { id: 'padişahlar', label: '👑 Padişah' },
                          { id: 'çağdaş', label: '🌍 Çağdaş' }
                        ].map((sub) => {
                          const isSubActive = activeHistorySubTab === sub.id;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => setActiveHistorySubTab(sub.id as any)}
                              className={`flex-1 text-[9.5px] font-black tracking-wide py-1.5 rounded-lg transition-all duration-150 cursor-pointer text-center ${
                                isSubActive
                                  ? 'bg-amber-500 text-neutral-950 font-black shadow-md'
                                  : 'text-neutral-400 hover:text-white hover:bg-neutral-900/60'
                              }`}
                            >
                              {sub.label}
                            </button>
                          );
                        })}
                      </div>

                      {activeHistorySubTab === 'savaşlar' && (
                        <>
                          {/* Search Bar */}
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="Savaşlarda ara..."
                              value={historySearchQuery}
                              onChange={(e) => setHistorySearchQuery(e.target.value)}
                              className="w-full bg-neutral-950 text-white text-[11px] font-bold pl-2.5 pr-8 py-1.5 rounded-xl border border-neutral-800 focus:outline-none focus:border-amber-500/50"
                            />
                            {historySearchQuery && (
                              <button
                                type="button"
                                onClick={() => setHistorySearchQuery('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-white text-[10px]"
                              >
                                ✕
                              </button>
                            )}
                          </div>

                          {/* Period Era Pill Selection Row */}
                          <div className="flex gap-1 overflow-x-auto no-scrollbar py-0.5 shrink-0">
                            {['all', 'İlk Türk Devletleri', 'Selçuklu Devleti', 'Osmanlı Devleti', 'Milli Mücadele', 'Çağdaş Dünya'].map(era => {
                              const isSelected = selectedEraFilter === era;
                              return (
                                <button
                                  key={era}
                                  type="button"
                                  onClick={() => setSelectedEraFilter(era)}
                                  className={`text-[9px] font-black tracking-wide shrink-0 px-2.5 py-1 rounded-lg uppercase transition-all duration-150 border cursor-pointer ${
                                    isSelected
                                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30 font-black'
                                      : 'bg-neutral-950/65 text-neutral-400 border-neutral-800 hover:bg-neutral-850'
                                  }`}
                                >
                                  {era === 'all' ? 'Tümü' : era.replace(' Devleti', '')}
                                </button>
                              );
                            })}
                          </div>

                          {/* Clickable Timeline Year Points Grid */}
                          <div className="flex flex-col gap-1 border-t border-neutral-850/60 pt-1.5 shrink-0">
                            <div className="text-[9px] font-black text-rose-400 uppercase tracking-widest flex items-center gap-1 select-none">
                              <Clock className="w-2.5 h-2.5 text-rose-500" />
                              <span>Zaman Noktaları</span>
                            </div>
                            <div className="flex gap-1 overflow-x-auto no-scrollbar py-1">
                              {HISTORICAL_BATTLES.filter(b => matchEraFilter(b, selectedEraFilter)).map(bat => {
                                const isSelected = selectedBattle.id === bat.id;
                                return (
                                  <button
                                    key={bat.id}
                                    type="button"
                                    onClick={() => focusItem(bat, true)}
                                    className={`text-[9.5px] font-mono shrink-0 px-2 py-0.5 rounded border transition-all cursor-pointer ${
                                      isSelected
                                        ? 'bg-amber-500 text-neutral-950 border-amber-450 font-black scale-105'
                                        : 'bg-neutral-950 text-neutral-400 border-neutral-850 hover:bg-neutral-800'
                                    }`}
                                  >
                                    {bat.year < 0 ? `MÖ ${Math.abs(bat.year)}` : bat.year}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Grouped Ruler War List Tree */}
                          <div className="flex-1 overflow-y-auto max-h-[140px] md:max-h-[180px] no-scrollbar space-y-1.5 border-t border-neutral-850/60 pt-1.5">
                            {(() => {
                              const filteredBattles = HISTORICAL_BATTLES.filter(b => {
                                const matchesEra = matchEraFilter(b, selectedEraFilter);
                                const query = historySearchQuery.trim().toLowerCase();
                                if (query === '') return matchesEra;
                                return b.name.toLowerCase().includes(query) ||
                                       b.commanderA.toLowerCase().includes(query) ||
                                       b.commanderB.toLowerCase().includes(query);
                              });

                              const groupedBattles: { [leader: string]: Battle[] } = {};
                              filteredBattles.forEach(bat => {
                                const leader = getBattleLeader(bat);
                                if (!groupedBattles[leader]) {
                                  groupedBattles[leader] = [];
                                }
                                groupedBattles[leader].push(bat);
                              });

                              const leaders = Object.keys(groupedBattles);
                              if (leaders.length === 0) {
                                return <div className="text-center py-2 text-[10px] text-neutral-500 italic">Eşleşen savaş bulunamadı.</div>;
                              }

                              return leaders.map(leader => (
                                <div key={leader} className="flex flex-col gap-0.5">
                                  <div className="text-[9px] font-black text-amber-500 uppercase tracking-widest flex items-center gap-1 select-none">
                                    <span className="w-1 h-1 rounded-full bg-amber-500" />
                                    <span>{leader}</span>
                                  </div>
                                  <div className="grid grid-cols-1 gap-1 pl-1 border-l border-neutral-800/80">
                                    {groupedBattles[leader].map(bat => {
                                      const isSelected = selectedBattle.id === bat.id;
                                      return (
                                        <button
                                          key={bat.id}
                                          type="button"
                                          onClick={() => focusItem(bat, true)}
                                          className={`w-full text-left px-2 py-1 rounded-lg text-[10.5px] flex items-center justify-between transition-all border cursor-pointer ${
                                            isSelected
                                              ? 'bg-amber-500/10 text-amber-300 border-amber-500/40 shadow-sm font-black'
                                              : 'bg-neutral-950/40 text-neutral-300 border-neutral-850 hover:bg-neutral-800/40 hover:border-neutral-700'
                                          }`}
                                        >
                                          <span className="truncate">{bat.name}</span>
                                          <span className="text-[8px] font-mono font-bold text-neutral-500 shrink-0">
                                            {bat.year < 0 ? `MÖ ${Math.abs(bat.year)}` : bat.year}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ));
                            })()}
                          </div>
                        </>
                      )}

                      {activeHistorySubTab === 'padişahlar' && (
                        <div className="flex-1 overflow-y-auto max-h-[220px] md:max-h-[260px] no-scrollbar space-y-1.5 border-t border-neutral-850/60 pt-1.5">
                          <div className="text-[9px] font-black text-amber-500 uppercase tracking-widest mb-1">
                            👑 Osmanlı Hükümdarları
                          </div>
                          <div className="grid grid-cols-1 gap-1">
                            {OTTOMAN_RULERS.map(ruler => {
                              const isSelected = selectedRulerId === ruler.id;
                              return (
                                <button
                                  key={ruler.id}
                                  type="button"
                                  onClick={() => setSelectedRulerId(ruler.id)}
                                  className={`w-full text-left px-2.5 py-1.5 rounded-xl text-[10.5px] flex flex-col gap-0.5 transition-all border cursor-pointer ${
                                    isSelected
                                      ? 'bg-amber-500/10 text-amber-300 border-amber-500/45 font-black shadow-sm'
                                      : 'bg-neutral-950/40 text-neutral-300 border-neutral-850 hover:bg-neutral-800/40'
                                  }`}
                                >
                                  <div className="flex items-center justify-between w-full">
                                    <span className="font-extrabold truncate">{ruler.name}</span>
                                    <span className="text-[7.5px] font-normal tracking-wide bg-neutral-800 text-neutral-400 px-1 py-0.5 rounded uppercase font-sans shrink-0">
                                      {ruler.period}
                                    </span>
                                  </div>
                                  <span className="text-[8px] font-mono text-neutral-500">
                                    {ruler.years}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {activeHistorySubTab === 'çağdaş' && (
                        <div className="flex-1 overflow-y-auto max-h-[220px] md:max-h-[260px] no-scrollbar space-y-1.5 border-t border-neutral-850/60 pt-1.5">
                          <div className="text-[9px] font-black text-rose-400 uppercase tracking-widest mb-1 font-sans">
                            🌍 Çağdaş Dünya Tarihi
                          </div>
                          <div className="grid grid-cols-1 gap-1">
                            {CONTEMPORARY_STUDY.map(section => {
                              const isSelected = selectedContemporaryId === section.id;
                              return (
                                <button
                                  key={section.id}
                                  type="button"
                                  onClick={() => setSelectedContemporaryId(section.id)}
                                  className={`w-full text-left px-2.5 py-1.5 rounded-xl text-[10.5px] flex flex-col gap-0.5 transition-all border cursor-pointer ${
                                    isSelected
                                      ? 'bg-rose-500/10 text-rose-400 border-rose-500/40 font-black shadow-sm'
                                      : 'bg-neutral-950/40 text-neutral-300 border-neutral-850 hover:bg-neutral-800/40'
                                  }`}
                                >
                                  <span className="font-extrabold truncate leading-tight">{section.title}</span>
                                  <span className="text-[8px] text-neutral-500 truncate mt-0.5 font-medium">
                                    {section.subtitle}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                    </div>
                  </div>
                )}
                
                {/* Tactical Mini grid board */}
                <div className="flex-1 bg-neutral-900 rounded-2xl border border-neutral-800 p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-neutral-800 flex-wrap gap-2">
                    <span className="text-[11px] font-black text-amber-500 uppercase tracking-widest flex items-center gap-1.5">
                      <Sword className="w-3.5 h-3.5" />
                      <span>Savaş Alanı Taktik Canlandırması (Simülatör)</span>
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setIsSimSelectorOpen(!isSimSelectorOpen)}
                        className={`text-[9.5px] font-black tracking-widest px-2.5 py-1 rounded-lg uppercase cursor-pointer transition-all duration-200 border ${
                          isSimSelectorOpen 
                            ? 'text-amber-300 bg-amber-950/70 border-amber-500/40' 
                            : 'text-neutral-400 bg-neutral-950 hover:bg-neutral-800 hover:text-white border border-neutral-800'
                        }`}
                      >
                        {isSimSelectorOpen ? '🗺️ Seçiciyi Kapat' : '🗺️ Hızlı Savaş Seçici'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsAllBattlesModalOpen(true)}
                        className="text-[9.5px] font-black tracking-widest text-emerald-400 bg-emerald-950/60 hover:bg-emerald-500 hover:text-neutral-950 border border-emerald-900/50 px-2.5 py-1 rounded-lg uppercase cursor-pointer transition-all duration-200"
                      >
                        📊 TÜM SAVAŞLAR LİSTESİ ({HISTORICAL_BATTLES.length})
                      </button>
                      <span className="text-[9px] text-neutral-400 font-mono hidden sm:inline">Düzlem: 10 X 8 Izgara</span>
                    </div>
                  </div>

                  {/* Render simulated grid unit positions */}
                  <div 
                    style={{ gridTemplateColumns: 'repeat(10, 1fr)', gridTemplateRows: 'repeat(8, 1fr)' }}
                    className="grid gap-1 bg-neutral-950/80 border border-neutral-800 p-2.5 rounded-xl aspect-[10/4] relative overflow-hidden"
                  >
                    {/* Battle ground effects / explosions */}
                    {effectAnimations.map(eff => (
                      <div 
                        key={eff.id}
                        style={{ left: `${eff.x * 10}%`, top: `${eff.y * 12.5}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none flex items-center justify-center"
                      >
                        {eff.type === 'explosion' ? (
                          <span className="w-10 h-10 bg-orange-500 rounded-full animate-ping opacity-75 border-4 border-yellow-300" />
                        ) : eff.type === 'slash' ? (
                          <span className="w-8 h-8 rounded-full border-t-4 border-r-4 border-white rotate-45 animate-spin" />
                        ) : (
                          <span className="w-4 h-4 bg-yellow-400 rounded-full animate-bounce" />
                        )}
                      </div>
                    ))}

                    {/* Render units */}
                    {simUnits.map(unit => {
                      if (!unit.alive) return null;
                      const isFactionA = unit.faction === 'A';
                      const colorClass = isFactionA 
                        ? 'bg-emerald-600 hover:bg-emerald-500 border-white text-white' 
                        : 'bg-red-800 hover:bg-red-700 border-yellow-500 text-yellow-300';
                      
                      return (
                        <div
                          key={unit.id}
                          style={{ gridColumn: unit.x + 1, gridRow: unit.y + 1 }}
                          className={`rounded-lg border text-[8px] font-black uppercase text-center flex flex-col items-center justify-center p-1 cursor-pointer select-none shadow-lg transform active:scale-95 transition-all ${colorClass}`}
                        >
                          <span className="truncate w-full font-mono">{unit.name.split(' ')[0]}</span>
                          {/* Mini HP indicator */}
                          <div className="w-full bg-neutral-900 h-1 rounded overflow-hidden mt-0.5 max-w-[24px]">
                            <div 
                              className={`h-full ${isFactionA ? 'bg-emerald-400' : 'bg-red-400'}`} 
                              style={{ width: `${(unit.hp / unit.maxHp) * 100}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Battle Controls Row */}
                  <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-neutral-850">
                    <div className="flex items-center gap-1.5">
                      <button 
                        onClick={resetSimulation}
                        className="p-1.5 bg-neutral-800 hover:bg-neutral-700 rounded-xl transition-all cursor-pointer flex items-center gap-1 text-[10px] uppercase font-black"
                        title="Simülasyon sıfırla"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>
                      <button 
                        onClick={() => setIsSimulating(!isSimulating)}
                        className={`p-1.5 rounded-xl transition-all cursor-pointer flex items-center gap-1 text-[10px] uppercase font-black ${
                          isSimulating ? 'bg-amber-600 text-white' : 'bg-emerald-600 text-white hover:bg-emerald-500'
                        }`}
                      >
                        {isSimulating ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        <span>{isSimulating ? 'Durdur' : 'Yürüt (Otomatik)'}</span>
                      </button>
                    </div>

                    {/* Active Tactic Overlay */}
                    {simTacticApplied && (
                      <span className="text-[10px] font-black text-indigo-400 bg-indigo-950/80 px-2 py-1 rounded-md animate-pulse">
                        {simTacticApplied}
                      </span>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button 
                        type="button"
                        onClick={() => advanceSimulation('turan')}
                        className="p-1.5 bg-neutral-800 hover:bg-neutral-700 rounded-xl transition-all cursor-pointer text-[9px] uppercase font-bold"
                      >
                        Turan Taktiği
                      </button>
                      <button 
                        type="button"
                        onClick={() => advanceSimulation('barrage')}
                        className="p-1.5 bg-neutral-800 hover:bg-neutral-700 rounded-xl transition-all cursor-pointer text-[9px] uppercase font-bold"
                      >
                        Topçu Ateşi
                      </button>
                      <button 
                        type="button"
                        onClick={() => advanceSimulation()}
                        disabled={simStep >= 5}
                        className="p-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-xl transition-all cursor-pointer text-[10px] uppercase font-black"
                      >
                        Sıradaki Hamle &gt;
                      </button>
                    </div>
                  </div>

                </div>

                {/* Gazeteci Canlı Haber Stream ticker */}
                <div className="w-full md:w-[260px] bg-neutral-900 border border-neutral-855 rounded-2xl p-3 flex flex-col justify-between">
                  <span className="text-[10px] font-black text-rose-500 uppercase tracking-widest flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>GAZETECİ CANLI RAPORU</span>
                  </span>
                  <div className="flex-1 overflow-y-auto font-black text-[10.5px] text-neutral-300 space-y-1.5 h-[80px] pr-1.5 whitespace-normal leading-tight mt-1.5 no-scrollbar scroll-smooth">
                    {battleLogs.slice(-4).map((log, lidx) => (
                      <div key={lidx} className="border-l border-neutral-800 pl-1.5 py-0.5">
                        <span dangerouslySetInnerHTML={{ __html: log }} />
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            </div>
          )}
          <div className={`p-4 bg-neutral-950 border-b border-neutral-800 flex items-center justify-between z-10 shrink-0 ${
            mobileSec === 'chat' ? 'hidden md:flex' : 'flex'
          }`}>
            <div className="flex items-center space-x-2">
              <h2 className="text-xs font-black uppercase tracking-widest text-neutral-400">KPSS Detay & Sırça AI Rehberi</h2>
              <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-wider md:hidden ${
                isTopCollapsed ? 'bg-indigo-950 text-indigo-400 border border-indigo-900/40 animate-pulse' : 'bg-neutral-900 text-neutral-500'
              }`}>
                {isTopCollapsed ? 'Detay Odaklı' : 'Tam Ekran'}
              </span>
            </div>

            <div className="flex items-center space-x-2">
              {/* Shutter mechanical drawer button */}
              <button
                type="button"
                onClick={() => setIsTopCollapsed(!isTopCollapsed)}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 rounded-xl text-[9px] font-black uppercase tracking-wider text-indigo-400 transition-all cursor-pointer md:hidden"
                style={{ contentVisibility: 'auto' }}
              >
                {isTopCollapsed ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Haritayı Aç</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Haritayı Kapat</span>
                  </>
                )}
              </button>

              <button 
                onClick={onClose}
                className="p-2 bg-neutral-800 hover:bg-neutral-700 hover:text-white rounded-full transition-all hidden md:block cursor-pointer"
              >
                <X className="w-4 h-4 text-neutral-400" />
              </button>
            </div>
          </div>

          {/* MAIN DETAIL SECTION */}
          <div 
            onScroll={(e) => {
              const scrollTop = e.currentTarget.scrollTop;
              if (scrollTop > 25 && !isTopCollapsed) {
                setIsTopCollapsed(true);
              } else if (scrollTop === 0 && isTopCollapsed) {
                setIsTopCollapsed(false);
              }
            }}
            className={`p-4 border-b border-neutral-800 bg-neutral-950 overflow-y-auto select-text ${
              mobileSec === 'chat' ? 'hidden md:block' : 'block'
            } ${
              isTopCollapsed 
                ? 'flex-1 h-full max-h-none' 
                : mobileSec === 'map' 
                  ? 'flex-1 min-h-[160px] md:max-h-[380px] md:shrink-0' 
                  : 'shrink-0 max-h-[180px] md:max-h-[380px]'
            }`}
          >
            
            {/* === TAB CONTENT: GEOGRAPHY === */}
            {activeTab === 'geo' && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-black text-indigo-400 bg-indigo-950/80 px-2 py-0.5 rounded uppercase tracking-wider">
                    {selectedGeo?.category} - {selectedGeo?.subType || 'Genel'}
                  </span>
                  {selectedGeo?.id && (
                    <span className="text-[10px] text-neutral-500 font-bold">Ref: #{selectedGeo.id}</span>
                  )}
                </div>

                {selectedGeo ? (
                  <div className="space-y-2">
                    <h3 className="text-md font-black text-white uppercase tracking-tight flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-rose-500 animate-bounce" />
                      <span>{selectedGeo.name}</span>
                    </h3>
                    <p className="text-xs text-neutral-300 leading-snug">{selectedGeo.kpssFact}</p>
                    
                    {selectedGeo.mnemonic && (
                      <div className="p-2 bg-indigo-950/40 border border-indigo-900/50 rounded-lg">
                        <span className="text-[9px] font-black text-indigo-300 uppercase tracking-widest block mb-0.5">🎯 KPSS Ezber Kodlama (Mnemonic):</span>
                        <p className="text-xs font-bold text-indigo-200">{selectedGeo.mnemonic}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-6 text-neutral-500 font-bold text-xs">
                    Katmandan bir coğrafi işaretçiyi seçerek KPSS bilgilerine ve ezber kodlarına ulaşın.
                  </div>
                )}
              </div>
            )}

            {/* === TAB CONTENT: HISTORY === */}
            {activeTab === 'history' && activeHistorySubTab === 'savaşlar' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-rose-400 bg-rose-950/80 px-2.5 py-0.5 rounded uppercase tracking-widest">
                    {selectedBattle.era} dönemi - {selectedBattle.year < 0 ? `MÖ ${Math.abs(selectedBattle.year)}` : selectedBattle.year}
                  </span>
                  <span className="text-[10px] text-amber-500 font-black flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5" />
                    <span>SAVAŞ MEYDANI</span>
                  </span>
                </div>

                <h3 className="text-md font-black text-white uppercase tracking-tight flex items-center gap-1.5">
                  <Sword className="w-4 h-4 text-amber-500 animate-pulse" />
                  <span>{selectedBattle.name}</span>
                </h3>

                <div className="text-xs text-neutral-300 space-y-1 bg-neutral-900/50 p-2.5 rounded-xl border border-neutral-805 leading-snug">
                  <div><span className="font-extrabold text-[#fda4af]">Türk Komutan:</span> <span className="text-white font-black">{selectedBattle.commanderA}</span> ({selectedBattle.factionA})</div>
                  <div className="border-t border-neutral-800/40 pt-1 mt-1"><span className="font-extrabold text-neutral-400">Karşı Güç / Komutan:</span> <span className="text-neutral-200 font-bold">{selectedBattle.commanderB}</span> ({selectedBattle.factionB})</div>
                </div>

                {/* Kazanan & Antlaşma / KPSS Önemi */}
                {(() => {
                  const info = getBattleAdditionalInfo(selectedBattle);
                  return (
                    <div className="grid grid-cols-1 gap-2 my-1 select-text">
                      <div className="bg-emerald-950/30 border border-emerald-900/40 p-2.5 rounded-xl text-[11px] leading-snug">
                        <span className="font-black text-emerald-400 block mb-0.5">🏆 ZAFER / KAZANAN TARAF (KPSS):</span>
                        <span className="text-emerald-100 font-bold" dangerouslySetInnerHTML={{ __html: formatExamText(info.winner) }} />
                      </div>
                      <div className="bg-amber-950/20 border border-amber-900/40 p-2.5 rounded-xl text-[11px] leading-snug">
                        <span className="font-black text-amber-400 block mb-0.5">📜 YAPILAN ANTLAŞMA / SİYASİ SONUÇ:</span>
                        <span className="text-amber-100 font-bold font-medium" dangerouslySetInnerHTML={{ __html: formatExamText(info.treaty) }} />
                      </div>
                    </div>
                  );
                })()}

                {/* Sultan voice quote panel */}
                <div className="p-2.5 bg-rose-950/10 border border-rose-900/30 rounded-xl relative overflow-hidden group">
                  <div className="absolute top-0 right-0 p-1">
                    <Volume2 className="w-3.5 h-3.5 text-rose-400/50 group-hover:text-rose-400 cursor-pointer" />
                  </div>
                  <span className="text-[8.5px] font-black text-rose-300 uppercase tracking-widest block mb-1">
                    {selectedBattle.commanderA} KPSS Nutku:
                  </span>
                  <p className="text-[11px] font-semibold italic text-rose-200 leading-snug">
                    "{selectedBattle.sultanQuote}"
                  </p>
                </div>

                {/* Causes & Consequences */}
                <div className="space-y-2 mt-2">
                  <div className="border-t border-neutral-800 pt-2">
                    <span className="text-[9.5px] font-black text-neutral-400 uppercase tracking-wider block mb-1">SAVAŞIN SEBEPLERİ (KPSS):</span>
                    <ul className="list-disc list-inside text-[11px] text-neutral-300 space-y-0.5 pl-1">
                      {selectedBattle.causes.map((c, idx) => (
                        <li key={idx} className="leading-tight" dangerouslySetInnerHTML={{ __html: formatExamText(c) }} />
                      ))}
                    </ul>
                  </div>
                  <div className="border-t border-neutral-800 pt-2">
                    <span className="text-[9.5px] font-black text-amber-400 uppercase tracking-wider block mb-1">SAVAŞIN SONUÇLARI (KPSS GÖZÜYLE):</span>
                    <ul className="list-disc list-inside text-[11px] text-amber-100 space-y-0.5 pl-1">
                      {selectedBattle.consequences.map((c, idx) => (
                        <li key={idx} className="leading-tight" dangerouslySetInnerHTML={{ __html: formatExamText(c) }} />
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'history' && activeHistorySubTab === 'padişahlar' && (() => {
              const ruler = OTTOMAN_RULERS.find(r => r.id === selectedRulerId) || OTTOMAN_RULERS[0];
              return (
                <div className="space-y-3 select-text animate-[fadeIn_0.2s_ease-out]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black text-amber-400 bg-amber-950/80 px-2.5 py-0.5 rounded uppercase tracking-widest">
                      {ruler.period} DÖNEMİ - {ruler.years}
                    </span>
                    <span className="text-[10px] text-amber-500 font-black flex items-center gap-1 uppercase tracking-wider">
                      <Shield className="w-3.5 h-3.5" />
                      <span>Sultan Detayı</span>
                    </span>
                  </div>

                  <h3 className="text-md font-black text-white uppercase tracking-tight flex items-center gap-1.5 border-b border-neutral-850 pb-1.5">
                    👑 <span>{ruler.name}</span>
                  </h3>

                  {/* Keywords Pill Grid */}
                  <div className="flex flex-wrap gap-1 py-0.5">
                    {ruler.keywords.map((word, idx) => (
                      <span key={idx} className="text-[9px] font-black bg-neutral-900 border border-neutral-800 px-2.5 py-0.5 rounded-md text-amber-300">
                        #{word}
                      </span>
                    ))}
                  </div>

                  {/* Achievements */}
                  <div className="space-y-3 mt-2">
                    <div>
                      <span className="text-[9.5px] font-black text-neutral-400 uppercase tracking-wider block mb-1">DÖNEMİN KPSS KİLOMETRE TAŞLARI (BAŞARILAR):</span>
                      <ul className="list-disc list-inside text-xs text-neutral-300 space-y-1.5 pl-1 leading-relaxed">
                        {ruler.achievements.map((item, idx) => (
                          <li key={idx} className="leading-snug" dangerouslySetInnerHTML={{ __html: formatExamText(item) }} />
                        ))}
                      </ul>
                    </div>

                    {/* Critical Examination Notes */}
                    <div className="border-t border-neutral-850 pt-2.5">
                      <span className="text-[9.5px] font-black text-amber-400 uppercase tracking-wider block mb-1">⚠️ KRİTİK KPSS DAĞILIM VE SINAV MATRİSİ:</span>
                      <ul className="list-disc list-inside text-xs text-neutral-200 space-y-1.5 pl-1 leading-relaxed">
                        {ruler.kpssNotes.map((note, idx) => (
                          <li key={idx} className="leading-snug bg-amber-950/15 border-l-2 border-amber-500 pl-2.5 py-1.5 rounded" dangerouslySetInnerHTML={{ __html: formatExamText(note) }} />
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              );
            })()}

            {activeTab === 'history' && activeHistorySubTab === 'çağdaş' && (() => {
              const contemporary = CONTEMPORARY_STUDY.find(c => c.id === selectedContemporaryId) || CONTEMPORARY_STUDY[0];
              return (
                <div className="space-y-3 select-text animate-[fadeIn_0.2s_ease-out]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black text-rose-400 bg-rose-950/80 px-2.5 py-0.5 rounded uppercase tracking-widest">
                      Çağdaş Dünya ve Türk Tarihi
                    </span>
                    <span className="text-[10px] text-rose-500 font-black flex items-center gap-1 uppercase tracking-wider font-sans">
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Çağdaş KPSS</span>
                    </span>
                  </div>

                  <h3 className="text-md font-black text-white uppercase tracking-tight flex items-center gap-1.5">
                    🌍 <span>{contemporary.title}</span>
                  </h3>
                  <p className="text-[11px] font-medium text-neutral-400 tracking-wide mt-[-2px] italic border-b border-neutral-850 pb-1.5">{contemporary.subtitle}</p>

                  <div className="space-y-3 overflow-y-auto max-h-[340px] no-scrollbar">
                    {contemporary.details.map((section, idx) => (
                      <div key={idx} className="space-y-1 bg-neutral-900/30 p-2.5 rounded-xl border border-neutral-805">
                        <span className="text-[10px] font-black text-emerald-400 block border-b border-emerald-900/40 pb-0.5 uppercase mb-1">
                          📌 {section.sectionTitle}
                        </span>
                        <ul className="list-disc list-inside text-xs text-neutral-300 space-y-1.5 pl-1 leading-relaxed">
                          {section.bulletPoints.map((bp, bpIdx) => (
                            <li key={bpIdx} className="leading-snug pl-0.5" dangerouslySetInnerHTML={{ __html: formatExamText(bp) }} />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

          </div>

          {/* CHAT WITH SIRCA AI COPILOT */}
          <div className={`flex-1 flex flex-col overflow-hidden bg-neutral-950 ${
            mobileSec === 'chat' ? 'flex' : 'hidden md:flex'
          }`}>
            {/* Chat header */}
            <div className="px-4 py-2 border-b border-neutral-800 bg-neutral-900/40 flex items-center justify-between shrink-0">
              <span className="text-[9px] font-black text-indigo-400 uppercase tracking-widest flex items-center gap-1.5 animate-pulse">
                <Sparkles className="w-3 h-3 text-indigo-400" />
                <span>CANLI SOHBET & HARİTA SÜRÜCÜ</span>
              </span>
              <span className="text-[8px] text-neutral-500 font-mono">Model: Gemini 3.5 Flash</span>
            </div>

            {/* Chat Stream Messages (Rule 8 scroll bottom) */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 scroll-smooth select-text">
              {chatMessages.map((msg, idx) => {
                const isModel = msg.role === 'model';
                return (
                  <div key={idx} className={`flex items-start gap-2.5 ${isModel ? 'justify-start' : 'justify-end'}`}>
                    {isModel && (
                      <div className="w-7 h-7 bg-indigo-600 rounded-full flex items-center justify-center shrink-0 shadow-lg shadow-indigo-600/20">
                        <Bot className="w-4 h-4 text-white" />
                      </div>
                    )}
                    
                    <div className={`p-3 rounded-2xl max-w-[85%] text-xs font-semibold leading-relaxed shadow-sm ${
                      isModel 
                        ? 'bg-neutral-900 border border-neutral-800 text-neutral-100' 
                        : 'bg-indigo-600 text-white rounded-br-none'
                    }`}>
                      <span dangerouslySetInnerHTML={{ __html: formatExamText(msg.text) }} />
                    </div>

                    {!isModel && (
                      <div className="w-7 h-7 bg-neutral-800 rounded-full flex items-center justify-center shrink-0">
                        <User className="w-4 h-4 text-neutral-300" />
                      </div>
                    )}
                  </div>
                );
              })}
              {isChatLoading && (
                <div className="flex items-start gap-2.5">
                  <div className="w-7 h-7 bg-indigo-600 rounded-full flex items-center justify-center shrink-0">
                    <Loader2 className="w-4 h-4 text-white animate-spin" />
                  </div>
                  <div className="bg-neutral-905 border border-neutral-800 p-3 rounded-2xl max-w-[80%] text-xs text-indigo-400 font-black animate-pulse">
                    Sırça AI Atlası tarıyor...
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Input Form with suppression of autofill (Rule 9) */}
            <form 
              onSubmit={(e) => { e.preventDefault(); handleChatSend(); }}
              className="p-3 bg-neutral-900 border-t border-neutral-800 flex gap-2 shrink-0"
              autoComplete="off"
            >
              <input 
                type="text"
                autoComplete="off"
                name="anon_kpss_atlas_chat"
                id="anon_kpss_atlas_chat"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Örn: Erciyes dağını göster..."
                className="flex-1 bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-200 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all"
              />
              <button 
                type="submit"
                disabled={!chatInput.trim() || isChatLoading}
                className="p-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-xl transition-all cursor-pointer shadow-lg shadow-indigo-600/10 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>

          </div>

        </div>

        {/* BOTTOM NAVIGATION SEGMENTED PILOT CORE BAR FOR MOBILE (Rule 13 high performance tap targets) */}
        <div className="fixed bottom-0 left-0 right-0 h-14 bg-neutral-900 border-t border-neutral-805 flex items-center justify-around px-3 py-1.5 z-[9999] md:hidden gap-2">
          <button
            onClick={() => { setMobileSec('map'); setIsTopCollapsed(false); }}
            className={`flex-1 flex flex-col items-center justify-center py-1 rounded-xl transition-all h-11 cursor-pointer ${
              mobileSec === 'map' ? 'bg-indigo-950/80 text-indigo-400 border border-indigo-900/40' : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Compass className="w-4 h-4" />
            <span className="text-[8.5px] font-black uppercase mt-0.5">Atlas Harita</span>
          </button>

          {activeTab === 'history' && (
            <button
              onClick={() => { setMobileSec('sim'); setIsTopCollapsed(false); }}
              className={`flex-1 flex flex-col items-center justify-center py-1 rounded-xl transition-all h-11 cursor-pointer ${
                mobileSec === 'sim' ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-900/40' : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Sword className="w-4 h-4" />
              <span className="text-[8.5px] font-black uppercase mt-0.5">Simülatör</span>
            </button>
          )}

          <button
            onClick={() => { setMobileSec('chat'); setIsTopCollapsed(false); }}
            className={`flex-1 flex flex-col items-center justify-center py-1 rounded-xl transition-all h-11 cursor-pointer ${
              mobileSec === 'chat' ? 'bg-sky-950/80 text-sky-400 border border-sky-900/40' : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Bot className="w-4 h-4" />
            <span className="text-[8.5px] font-black uppercase mt-0.5">Sırça AI</span>
          </button>
        </div>

        {/* ==========================================
            FULLSCREEN INTERACTIVE KPSS HISTORICAL WAR SELECTOR DIALOG
            ========================================== */}
        {isAllBattlesModalOpen && (
          <div className="fixed inset-0 bg-neutral-950/95 backdrop-blur-md z-[99999] flex items-center justify-center p-3">
            <div className="bg-neutral-900 border border-neutral-800 rounded-2xl w-full max-w-2xl h-[85vh] flex flex-col overflow-hidden shadow-2xl relative">
              
              {/* Modal Header */}
              <div className="p-4 border-b border-neutral-800 bg-neutral-950/40 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <span className="text-xl">👑</span>
                  <div>
                    <h3 className="text-sm font-black text-amber-500 uppercase tracking-widest leading-none">Tüm KPSS Savaşları Atlası</h3>
                    <p className="text-[10px] text-neutral-400 font-bold uppercase mt-1">73 Kronolojik Savaş Çizelgesi ve Canlandırma Listesi</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAllBattlesModalOpen(false)}
                  className="p-2 bg-neutral-805 hover:bg-neutral-700 rounded-full cursor-pointer transition-all"
                >
                  <X className="w-4 h-4 text-neutral-400 hover:text-white" />
                </button>
              </div>

              {/* Search & Era filter rows in modal */}
              <div className="p-3 bg-neutral-950/20 border-b border-neutral-800 shrink-0 flex flex-col gap-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
                  <input
                    type="text"
                    value={historySearchQuery}
                    onChange={(e) => setHistorySearchQuery(e.target.value)}
                    placeholder="KPSS tarih savaşı ara (örn: Malazgirt, Mohaç, Trablusgarp...)"
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl pl-9 pr-3.5 py-2 text-xs text-neutral-200 outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 transition-all font-bold"
                  />
                </div>

                <div className="flex gap-1.5 overflow-x-auto py-1 no-scrollbar select-none">
                  {[
                    { name: 'Tüm Dönemler', filter: 'all' },
                    { name: 'İlk Türk Devletleri', filter: 'İlk Türk Devletleri' },
                    { name: 'Selçuklu Devleti', filter: 'Selçuklu Devleti' },
                    { name: 'Osmanlı Devleti', filter: 'Osmanlı Devleti' },
                    { name: 'Milli Mücadele', filter: 'Milli Mücadele' },
                    { name: 'Çağdaş Dünya', filter: 'Çağdaş Dünya' }
                  ].map(eraItem => {
                    const isActive = selectedEraFilter === eraItem.filter;
                    return (
                      <button
                        key={eraItem.filter}
                        type="button"
                        onClick={() => setSelectedEraFilter(eraItem.filter)}
                        className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all shrink-0 cursor-pointer border ${
                          isActive
                            ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-neutral-955 border-amber-400 font-black shadow-md shadow-amber-500/10 shadow-neutral-950/10'
                            : 'bg-neutral-950/40 border-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-800'
                        }`}
                      >
                        {eraItem.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable grid list grouping by Monarchs */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4 no-scrollbar">
                {(() => {
                  const filteredBattles = HISTORICAL_BATTLES.filter(b => {
                    const matchesEra = matchEraFilter(b, selectedEraFilter);
                    const query = historySearchQuery.trim().toLowerCase();
                    if (query === '') return matchesEra;
                    return b.name.toLowerCase().includes(query) ||
                           b.commanderA.toLowerCase().includes(query) ||
                           b.commanderB.toLowerCase().includes(query);
                  });

                  const groupedBattles: { [leader: string]: Battle[] } = {};
                  filteredBattles.forEach(bat => {
                    const leader = getBattleLeader(bat);
                    if (!groupedBattles[leader]) {
                      groupedBattles[leader] = [];
                    }
                    groupedBattles[leader].push(bat);
                  });

                  const leaders = Object.keys(groupedBattles);
                  if (leaders.length === 0) {
                    return (
                      <div className="text-center py-10 text-neutral-500 text-sm italic">
                        Eşleşen savaş bulunamadı. Lütfen aramayı değiştirin.
                      </div>
                    );
                  }

                  return leaders.map(leader => (
                    <div key={leader} className="flex flex-col gap-2 bg-neutral-955 p-3 rounded-xl border border-neutral-800/40">
                      <div className="text-[11px] font-black text-amber-500 uppercase tracking-widest flex items-center gap-1.5 pb-1 border-b border-neutral-800/30">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                        <span>{leader.toUpperCase()}</span>
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {groupedBattles[leader].map(bat => {
                          const isSelected = selectedBattle.id === bat.id;
                          return (
                            <button
                              key={bat.id}
                              type="button"
                              onClick={() => {
                                focusItem(bat, true);
                                setIsAllBattlesModalOpen(false);
                              }}
                              className={`w-full text-left p-3 rounded-xl text-xs flex items-center justify-between transition-all group/bat border cursor-pointer min-h-[44px] ${
                                isSelected
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/50 shadow-md font-black ring-1 ring-amber-500/25'
                                  : 'bg-neutral-950/40 text-neutral-300 border-neutral-850 hover:bg-neutral-800/40 hover:border-neutral-700'
                              }`}
                            >
                              <span className="flex items-center gap-2 overflow-hidden">
                                <Sword className={`w-3.5 h-3.5 shrink-0 transition-transform group-hover/bat:scale-110 ${
                                  isSelected ? 'text-amber-400 rotate-45' : 'text-neutral-500 group-hover/bat:text-amber-400'
                                }`} />
                                <span className="truncate">{bat.name}</span>
                              </span>
                              <span className="text-[9px] font-mono font-bold text-neutral-500 bg-neutral-950/80 px-1.5 py-0.5 rounded border border-neutral-800/30 shrink-0">
                                {bat.year < 0 ? `MÖ ${Math.abs(bat.year)}` : bat.year}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ));
                })()}
              </div>

            </div>
          </div>
        )}

      </motion.div>
    </AnimatePresence>
  );
}
