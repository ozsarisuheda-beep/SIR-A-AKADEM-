export interface OttomanRuler {
  id: string;
  name: string;
  period: 'Kuruluş' | 'Yükselme' | 'Duraklama' | 'Gerileme' | 'Dağılma';
  years: string;
  keywords: string[];
  achievements: string[];
  kpssNotes: string[];
}

export interface ContemporarySection {
  id: string;
  title: string;
  subtitle: string;
  details: {
    sectionTitle: string;
    bulletPoints: string[];
  }[];
}

export const OTTOMAN_RULERS: OttomanRuler[] = [
  {
    id: 'osman_bey',
    name: 'Osman Bey (Fahrüddin)',
    period: 'Kuruluş',
    years: '1299 - 1326',
    keywords: ['Fahrüddin', 'İlk para (Bakır)', 'İlk Kadı ataması (Dursun Fakih)', 'Ahi desteği (Şeyh Edebali)', 'Koyunhisar (Bapheus) Savaşı'],
    achievements: [
      'Aşiretten Beylik aşamasına geçiş tamamlanmıştır.',
      'Şeyh Edebali’nin kızı Bala Hatun ile evlenerek **Ahilerin dini ve ekonomik desteğini** arkasına almıştır.',
      'Bizans ile yapılan ilk savaş olan <b><u>Koyunhisar (Bapheus) Savaşı’nı</b></u> kazanmıştır.',
      'İlk Osmanlı vergisi olan <b><u>"Bac-ı Bazar" (Pazar vergisi)</b></u> bu dönemde alınmaya başlanmıştır.'
    ],
    kpssNotes: [
      '<b><u>Dursun Fakih</b></u>, Osman Bey adına ilk hutbeyi Karacahisar’da okuyarak ilk Osmanlı kadısı olmuştur.',
      'Feth edilen yerler gaza anlayışına göre savaşan beylere dirlik olarak verilmiştir (Kılıç hakkı).'
    ]
  },
  {
    id: 'orhan_bey',
    name: 'Orhan Bey (İhtiyarüddin)',
    period: 'Kuruluş',
    years: '1326 - 1362',
    keywords: ['İhtiyarüddin', 'Sultan unvanı', 'İlk divan teşkilatı', 'İlk düzenli ordu (Yaya ve Müsellem)', 'Karesioğulları Beyliği', 'Çimpe Kalesi'],
    achievements: [
      'Sınırları aşiretten devlete taşımış, **eyalet ve düzenli idari/askeri yapıları** kurmuştur.',
      'Bursa’yı fethederek başkent yapmış, ardından <b><u>Pelekanon (Maltepe) Savaşı</b></u> ile Bizans’ın Anadolu bağlantısını koparmıştır.',
      '<b><u>Karesioğulları Beyliği’ni</b></u> alarak Anadolu Türk siyasi birliğini kurma yolundaki ilk adımı atmış ve **Osmanlı denizciliğe başlamıştır**.',
      'Bizans’a taht mücadelelerinde yardım mukabilinde Rumeli’ndeki ilk toprak parçası olan <b><u>Çimpe Kalesi’ni</b></u> almıştır.'
    ],
    kpssNotes: [
      'Osmanlı tarihinde **Sultan / Hakan** unvanını kullanan ilk hükümdardır.',
      'İlk gümüş para basılmış, ilk medrese (İznik Orhaniyesi) açılmış, ilk vakıf teşkilatı kurulmuştur.'
    ]
  },
  {
    id: 'murad_i',
    name: 'I. Murad (Hüdavendigar)',
    period: 'Kuruluş',
    years: '1362 - 1389',
    keywords: ['Hüdavendigar', 'Sancaktan yetişen ilk sultan', 'Pençik Sistemi', 'Yeniçeri Ocağı', 'Rumeli Beylerbeyliği', 'I. Kosova'],
    achievements: [
      'Sazlıdere Savaşı ile Edirne\'yi fethedip yeni başkent yapmıştır.',
      'Sırpsındığı, Çirmen ve I. Kosova savaşlarıyla Haçlıları bozguna uğratmış, Balkanlar\'daki egemenliği kesinleştirmiştir.',
      'Veraset sistemini <b><u>"Devlet, padişah ve oğullarınındır"</b></u> şeklinde daraltarak merkezi otoriteyi güçlendirmiştir.',
      'İlk defa **Rumeli Beylerbeyliği** kurulmuş (merkezi Manastır), ilk defa **Defterdarlık (Maliye)** ve **Kazaskerlik** müesseseleri ihdas edilmiştir.'
    ],
    kpssNotes: [
      'Tarihte <b><u>savaş meydanında şehit edilen tek Osmanlı padişahıdır</b></u> (Sırp Miloş Obiliç tarafından).',
      'Kurduğu **Pençik/Devşirme** sistemi, Yeniçeri Ocağı’nın temelini atmıştır.'
    ]
  },
  {
    id: 'bayezid_i',
    name: 'I. Bayezid (Yıldırım)',
    period: 'Kuruluş',
    years: '1389 - 1402',
    keywords: ['Yıldırım', 'Sultan-ı İklim-i Rum', 'İstanbul Kuşatması', 'Anadolu Hisarı', 'Niğbolu Savaşı', 'Ankara Savaşı', 'Fetret Devri'],
    achievements: [
      'Anadolu beyliklerinin çoğunu ilhak ederek Anadolu Türk siyasi birliğini geniş ölçüde sağlayan ilk padişahtır.',
      '<b><u>Niğbolu Savaşı’nda</b></u> büyük Haçlı ittifakını eritmiş, Abbasî halifesinden <b><u>"Sultan-ı İklim-i Rum" (Anadolu Sultanı)</b></u> unvanını almıştır.',
      'İstanbul’u dört kez kuşatmış, kuşatmaları kolaylaştırmak amacıyla <b><u>Anadolu Hisarı’nı (Güzelcehisar)</b></u> yaptırmıştır.',
      '1402 <b><u>Ankara Savaşı’nda</b></u> Timur’a esir düşmüş, ülkede 11 yıl sürecek olan <b><u>Fetret Devri</b></u> başlamıştır.'
    ],
    kpssNotes: [
      'Veraset karmaşasıyla Osmanlı’nın yıkılma tehlikesi geçirdiği Fetret Devri’ne (1402-1413) girilmiştir.',
      '**Anadolu Beylerbeyliği** (merkezi Kütahya) ilk kez bu dönemde kurulmuştur.'
    ]
  },
  {
    id: 'mehmed_i',
    name: 'I. Mehmed (Çelebi)',
    period: 'Kuruluş',
    years: '1413 - 1421',
    keywords: ['Devletin İkinci Kurucusu', 'Fetret Sonrası İmar', 'Şeyh Bedreddin İsyanı', 'Düzmece Mustafa', 'Venedik Deniz Savaşı'],
    achievements: [
      'Fetret Devri’ne son verip taht kavgalarından başarıyla çıkarak devleti derleyip topladığı için <b><u>Osmanlı’nın ikinci kurucusu</b></u> kabul edilir.',
      'Ülke tarihindeki ilk dini-sosyal içerikli isyan olan <b><u>Şeyh Bedreddin İsyanı’nı</b></u> bastırmıştır.',
      'Venediklilerle ilk deniz savaşı olan <b><u>"Çalı Bey Savaşı"</b></u> yapılmış ancak tecrübe yetersizliği nedeniyle kaybedilmiştir.',
      'Kardeşi Mustafa Çelebi’nin başlattığı **Düzmece Mustafa** isyanını bastırarak merkezi gücü konsolide etmiştir.'
    ],
    kpssNotes: [
      'Timur’un Semerkand’a götürdüğü Şehzade Mustafa geri dönerek taht iddiasında bulunmuş ve "Düzmece" adıyla anılmıştır.'
    ]
  },
  {
    id: 'murad_ii',
    name: 'II. Murad (Ebu’l Hayrat)',
    period: 'Kuruluş',
    years: '1421 - 1451',
    keywords: ['Ebu’l Hayrat', 'Kendi rızasıyla tahttan inen ilk sultan', 'Edirne-Segedin Antlaşması', 'Varna Savaşı', 'II. Kosova Savaşı'],
    achievements: [
      'Haçlılarla imzalanan ilk barış antlaşması olan <b><u>Edirne-Segedin Antlaşması’ndan (1444)</b></u> sonra tahtı 12 yaşındaki oğlu II. Mehmed’e bırakmıştır.',
      'Haçlıların antlaşmayı bozması üzerine tekrar ordunun başına geçmiş, 1444 <b><u>Varna Savaşı’nda</b></u> Haçlıları imha etmiştir.',
      '1448 <b><u>II. Kosova Savaşı’nı</b></u> kazanarak **Balkanlar’ın kesin ve ebedi bir Türk yurdu** olduğunu tüm dünyaya kanıtlamıştır.',
      'Yeniçerilerin ilk isyanı olan <b><u>Buçuktepe İsyanı</b></u> bu dönemde patlak vermiş ve uzlaşmayla bastırılmıştır.'
    ],
    kpssNotes: [
      '**Ebu’l Hayrat** (Hayır Babası) olarak bilinir. Hayrat vakıfları kurmuş, ilim adamlarına ve sanata büyük değer vermiştir.',
      'Devşirme sistemini ilk defa kanunlaştırarak yasal bir nizama bağlamıştır.'
    ]
  },
  {
    id: 'fatih_sultan_mehmed',
    name: 'II. Mehmed (Fatih Sultan Mehmed)',
    period: 'Yükselme',
    years: '1451 - 1481',
    keywords: ['Fatih', 'Kayser-i Rum', 'İstanbul’un Fethi', 'Kanunname-i Âli Osman', 'Topkapı Sarayı', 'Sahn-ı Seman Medresesi', 'Otlukbeli Savaşı'],
    achievements: [
      '29 Mayıs 1453’te **İstanbul’u fethederek** Orta Çağ’ı kapatıp Yeni Çağ’ı açmış, Doğu Roma (Bizans) İmparatorluğu’na son vermiştir.',
      'Bizans’ın yeniden dirilme umutlarını söndürmek için <b><u>Trabzon Rum İmparatorluğu’nu</b></u> ve Mora Despotluğu’nu ortadan kaldırmıştır.',
      'Osmanlı’nın ilk anayasası/kodifikasyonu sayılan <b><u>Kanunname-i Âli Osman’ı</b></u> yürürlüğe koymuş, **kardeş katli ve müsadereyi** yasallaştırmıştır.',
      'Sırbistan, Bosna, Hersek, Arnavutluk, Eflak, Boğdan, Kırım, Amasra, Sinop, Trabzon ve Ege Adaları’nı fethederek devleti cihan imparatorluğuna dönüştürmüştür.'
    ],
    kpssNotes: [
      'Kendisine Bizans mirası dolayısıyla <b><u>"Kayser-i Rum" (Roma İmparatoru)</b></u> unvanını vermiştir.',
      'Osmanlı’da ilk altın para (Sultani / Hasene) bu dönemde basılmıştır.',
      'Enderun Mektebi Topkapı Sarayı’na taşınmış ve devlet adamı yetiştiren ana merkez olmuştur.'
    ]
  },
  {
    id: 'bayezid_ii',
    name: 'II. Bayezid (Adlî)',
    period: 'Yükselme',
    years: '1481 - 1512',
    keywords: ['Cem Sultan Olayı', 'Şahkulu İsyanı', 'Küçük Kıyamet Depremi', 'Kemal Reis', 'Karamanoğulları’nın sonu'],
    achievements: [
      '<b><u>Cem Sultan Olayı</b></u> nedeniyle saltanatının ilk yılları pasif geçmiş, iç mesele dış sorun haline gelmiştir.',
      'Sapienza ve İnebahtı fetihlerini yapmış, denizlerde <b><u>Kemal Reis</b></u> gibi reisleri Osmanlı himayesine almıştır.',
      '1509\'da İstanbul\'u sarsan ve <b><u>"Küçük Kıyamet" (Kıyamet-i Sugra)</b></u> olarak anılan büyük deprem bu dönemde gerçekleşmiştir.',
      'Alevî/Safevi kökenli <b><u>Şahkulu İsyanı</b></u> bastırılmıştır ancak bu isyanın yarattığı otorite zafiyeti oğlu Selim\'in (Yavuz) isyan etmesine yol açmıştır.'
    ],
    kpssNotes: [
      'Memlükler ile ilk savaşlar bu dönemde başlamıştır (Cem Sultan’ı desteklemeleri ve Hicaz su yolları meselesi yüzünden).',
      'Fatih döneminde fethi yarım kalan Hersek ve Amasra bu dönemde tam hakimiyete alınmıştır.'
    ]
  },
  {
    id: 'yavuz_sultan_selim',
    name: 'I. Selim (Yavuz)',
    period: 'Yükselme',
    years: '1512 - 1520',
    keywords: ['Yavuz', 'Hadimü’l-Haremeyni’ş-Şerifeyn', 'Mukaddes Emanetler', 'Hilafetin Geçişi', 'Çaldıran Savaşı', 'Mercidabık & Ridaniye'],
    achievements: [
      'Tahtta kaldığı 8 yılda devlet hazinesini ağzına kadar altınla doldurarak **hazine mührünü ebediyen mühürlemiştir**.',
      'Bizans/Safevi Şah İsmail ittifakını 1514 <b><u>Çaldıran Savaşı’nda</b></u> topçu ateşi üstünlüğüyle ezmiş, Şii tehdidini doğudan uzaklaştırmıştır.',
      '1515 <b><u>Turnadağ Savaşı</b></u> ile **Dulkadiroğulları Beyliği’ne** son vererek Anadolu Türk siyasi birliğini kesin olarak ve tek elden sağlamıştır.',
      '1516 <b><u>Mercidabık</b></u> ve 1517 <b><u>Ridaniye Savaşları</b></u> ile Memlük Devleti’ni yıkarak Suriye, Filistin ve Mısır’ı ele geçirmiş, **Mukaddes Emanetleri İstanbul’a getirmiş ve Hilafeti üstlenmiştir**.'
    ],
    kpssNotes: [
      'Kendisine <b><u>"Hadimü’l-Haremeyni’ş-Şerifeyn" (Mekke ve Medine’nin hizmetkârı)</b></u> unvanını seçmiştir.',
      'Baharat Yolu tamamen Osmanlı denetimine girmiştir.'
    ]
  },
  {
    id: 'kanuni_sultan_suleyman',
    name: 'I. Süleyman (Kanuni)',
    period: 'Yükselme',
    years: '1520 - 1566',
    keywords: ['Muhteşem Süleyman', 'En uzun süre tahtta kalan hükümdar', 'Mohaç Savaşı', 'Zigetvar Seferi', 'Preveze Deniz Zaferi', 'Kapitülasyonlar'],
    achievements: [
      '46 yıllık saltanatıyla Osmanlı tarihinin en uzun süre tahtta kalan hakanıdır.',
      'Tarihin en kısa meydan muharebesi olan ve 2 saat süren 1526 <b><u>Mohaç Meydan Savaşı</b></u> ile Macar Krallığı’nı tarihten silmiştir.',
      '**Preveze Deniz Zaferi** (28 Eylül 1538 - Barbaros öncülüğünde) ile **Akdeniz bir Türk gölü** haline gelmiştir. Bu tarih günümüzde Türk Deniz Kuvvetleri Günü kabul edilir.',
      'Fransızlara ticari imtiyaz ve hukuki kolaylık sağlayan ilk geniş kapsamlı <b><u>Kapitülasyonları</b></u> tanıyarak Avrupa Hristiyan birliğini bölmüştür.'
    ],
    kpssNotes: [
      'Son seferi olan 1566 <b><u>Zigetvar Seferi’nde</b></u> çadırında vefat etmiş, vefatı ordudan geçici olarak gizlenmiştir.',
      'Safevilerle imzalanan ilk resmi antlaşma olan 1555 <b><u>Amasya Antlaşması</b></u> bu dönemdedir.'
    ]
  },
  {
    id: 'sokullu_period',
    name: 'Sokullu Mehmed Paşa Dönemi',
    period: 'Yükselme',
    years: '1564 - 1579',
    keywords: ['Sokullu Mehmed Paşa', 'Kıbrıs’ın Fethi', 'İnebahtı Bozgunu', 'Süveyş Kanalı Projesi', 'Don-Volga Projesi'],
    achievements: [
      'Üç padişaha (Kanuni, II. Selim, III. Murad) sadrazamlık yaparak yükselme dönemi ihtişamını sürdürmüştür.',
      '1571\'de Lala Mustafa Paşa komutasında <b><u>Kıbrıs fethedilmiştir</b></u>. Bunun üzerine Haçlılar Osmanlı donanmasını <b><u>İnebahtı\'da yakmıştır</b></u>.',
      'Karadeniz ile Hazar Denizi\'ini birleştirmeyi hedefleyen <b><u>Don-Volga Kanalı Projesi</b></u> ve Akdeniz ile Kızıldeniz\'i bağlamayı hedefleyen <b><u>Süveyş Kanalı Projesi</b></u> planlanmış ancak tamamlanamamıştır.',
      'Yemen, Tunus ve Sakız Adası Osmanlı topraklarına katılmıştır.'
    ],
    kpssNotes: [
      'Sokullu’nun ölümü (1579), Osmanlı tarihinde <b><u>Yükselme Dönemi’nin sonu ve Duraklama Dönemi’nin başlangıcı</b></u> kabul edilir.',
      'İnebahtı\'da donanmanın yakılması üzerine yaptığı ünlü savunma: "Siz Kıbrıs\'ı alarak bizim sakalımızı tıraş ettiniz; biz ise İnebahtı\'da sizin kolunuzu kestik." ve "Yakılan sakal daha gür çıkar, kesilen kol yerine gelmez."'
    ]
  },
  {
    id: 'mehmed_iii',
    name: 'III. Mehmed (Eğri Fatihi)',
    period: 'Duraklama',
    years: '1595 - 1603',
    keywords: ['Eğri Fatihi', 'Haçova Meydan Savaşı', 'Sancaktan yetişen son hükümdar', 'Kanise Kahramanı Tiryak Hasan Paşa'],
    achievements: [
      'Ordunun başında Avusturya seferine bizzat katılarak <b><u>Eğri Kalesi’ni</b></u> fethetmiş ve <b><u>"Eğri Fatihi"</b></u> unvanını almıştır.',
      'Avusturya\'ya karşı Osmanlı\'nın kazandığı son büyük meydan savaşı olan 1596 <b><u>Haçova Meydan Muharebesi’ni</b></u> yönetmiş ve zafer kazanmıştır.',
      'Tiryak Hasan Paşa\'nın destansı savunması ile bilinen **Kanije Savunması** da bu dönemde Avusturya\'ya karşı başarıyla yapılmıştır.'
    ],
    kpssNotes: [
      'Osmanlı\'da <b><u>Sancaktan yetişerek tahta çıkan son padişahdır</b></u>. Ondan sonra sancağa çıkma usulü kaldırılmış, şimşirlik sistemi başlamıştır.'
    ]
  },
  {
    id: 'ahmed_i',
    name: 'I. Ahmed (Bahtî)',
    period: 'Duraklama',
    years: '1603 - 1617',
    keywords: ['Ekber ve Erşed', 'Kafes Usulü / Şimşirlik', 'Sultanahmet Camii', 'Celali İsyanları’nın bastırılması'],
    achievements: [
      'Veraset sistemini değiştirerek taht kavgalarını önlemek amacıyla hanedanın en yaşlı ve en olgun üyesinin tahta geçmesini öngören <b><u>Ekber ve Erşed Sistemi’ni</b></u> getirmiştir.',
      'Şehzadelerin sancağa çıkma mecburiyetini kaldırarak sarayda gözetim altında tutuldukları <b><u>Kafes Usulü’nü (Şimşirlik)</b></u> başlatmıştır.',
      'Mimar Sedefkar Mehmed Ağa\'ya İstanbul\'un simgesi olan ve Avrupalılarca **Mavi Cami (Blue Mosque)** olarak bilinen <b><u>Sultanahmet Camii’ni</b></u> yaptırmıştır.',
      'Anadolu’yu kasıp kavuran Celali (Canbolatoğlu, Kalenderoğlu) isyanlarını sadrazamı Kuyucu Murad Paşa vasıtasıyla sertçe bastırmıştır.'
    ],
    kpssNotes: [
      '<b><u>Ekber ve Erşed</b></u> sistemi ile veraset sistemi Osmanlı tarihinde son kez kesin bir kurala bağlanmış oldu.'
    ]
  },
  {
    id: 'osman_ii',
    name: 'II. Osman (Genç Osman)',
    period: 'Duraklama',
    years: '1618 - 1622',
    keywords: ['Genç Osman', 'Hotin Seferi', 'İlk radikal reformist', 'Yeniçeri Ocağını kaldırma fikri', 'Saray dışı evlilik'],
    achievements: [
      'Lehistan üzerine yapılan <b><u>Hotin Seferi’nde</b></u> yeniçerilerin gayretsizliğini görerek **Yeniçeri Ocağı\'nı kaldırmaya karar veren ilk padişah** olmuştur.',
      'Saray dışından (Şeyhülislamın kızıyla) evlenerek saray geleneklerini kırmış, sarayı halkla bütünleştirmeye çalışmıştır.',
      'Şeyhülislamın fetva verme dışındaki siyasi ve idari yetkilerini kısıtlayarak ilmiye sınıfının nüfuzunu kırmıştır.',
      'Başkenti Anadolu\'ya (Ankara veya Bursa\'ya) taşımayı ve tamamen Türklerden oluşan yeni bir ordu kurmayı planlamıştır.'
    ],
    kpssNotes: [
      'Yapacağı reformları haber alan yeniçeriler tarafından tahttan indirilmiş ve <b><u>Yedikule Zindanları’nda şehit edilmiştir</b></u> (Bu feci olay tarihte <b><u>"Hâile-i Osmaniye"</b></u> olarak anılır).'
    ]
  },
  {
    id: 'murad_iv',
    name: 'IV. Murad',
    period: 'Duraklama',
    years: '1623 - 1640',
    keywords: ['Bağdat Fatihi', 'İçki ve Tütün Yasakları', 'Koçi Bey & Katip Çelebi Risaleleri', 'Kasr-ı Şirin Antlaşması', 'Nef’i’nin İdamı'],
    achievements: [
      'Otoriter ve kararlı yapısıyla bilinir. Revan ve Bağdat seferlerini bizzat yönetmiş, Bağdat\'ı geri alarak <b><u>"Bağdat Fatihi"</b></u> unvanını kazanmıştır.',
      'Halkın toplandığı kahvehaneleri kapatmış; <b><u>içki, tütün ve gece sokağa çıkma yasakları</b></u> uygulayarak asayişi sağlamış, yangınları önlemiştir.',
      'Devletin kötüye gidiş nedenlerini araştırmak üzere tanzim ettirdiği **Koçi Bey Risalesi** ve **Katip Çelebi Risalesi** ile ilk kez bilimsel reform hazırlığı yaptırmıştır.',
      'İran ile imzalanan ve **bugünkü Türkiye-İran sınırını büyük ölçüde çizen** 1639 <b><u>Kasr-ı Şirin Antlaşması’nı</b></u> imzalamıştır.'
    ],
    kpssNotes: [
      'Dönemin hiciv üstadı **Nef\'i**, padişahın uyarısına rağmen devlet adamlarını hicvetmeye devam ettiği için bu dönemde idam edilmiştir.',
      'Osmanlı\'da şeyhülislam idam ettiren ilk hükümdardır (Şeyhülislam Ahizade Hüseyin Efendi).'
    ]
  },
  {
    id: 'mehmed_iv',
    name: 'IV. Mehmed (Avcı)',
    period: 'Duraklama',
    years: '1648 - 1687',
    keywords: ['Avcı Mehmed', 'Vakayı Vakvakiye (Çınar Vakası)', 'II. Viyana Kuşatması', 'Tarhuncu Ahmet Paşa', 'Köprülüler Restorasyonu'],
    achievements: [
      'Tarihte 6 yaşında tahta çıkan **en küçük padişahdır**. Saltanatının ilk yıllarında yönetim saray kadınlarının (Turhan Sultan) eline geçmiştir.',
      'Sadrazam **Tarhuncu Ahmet Paşa** vasıtasıyla Osmanlı tarihinin ilk <b><u>Modern Denk Bütçesi’ni</b></u> hazırlatmıştır.',
      'Köprülü Mehmet Paşa\'nın şartlar öne sürerek sadrazam olmasıyla Osmanlı\'da istikrarlı bir **Köprülüler Restorasyon Dönemi** başlamıştır.',
      'Sadrazam Merzifonlu Kara Mustafa Paşa komutasındaki ordunun başarısız olduğu 1683 <b><u>II. Viyana Kuşatması</b></u> bu dönemdedir.'
    ],
    kpssNotes: [
      '1656 yılında yeniçerilerin isyanı sonucu 30\'a yakın devlet adamının Sultanahmet Meydanı\'ndaki çınar ağacına asılması olayına <b><u>Vakayı Vakvakiye (Çınar Vakası)</b></u> denir.',
      'Avcılığa olan aşırı merakı sebebiyle kendisine <b><u>"Avcı"</b></u> unvanı verilmiştir.'
    ]
  },
  {
    id: 'ahmed_iii',
    name: 'III. Ahmed (Lale Devri Padişahı)',
    period: 'Gerileme',
    years: '1703 - 1730',
    keywords: ['Lale Devri', 'Nevşehirli Damat İbrahim Paşa', 'İlk özel matbaa', 'Çiçek Aşısı', 'Patrona Halil İsyanı'],
    achievements: [
      'Edirne Vakası ile tahta çıkmıştır. Sadrazamı Nevşehirli Damat İbrahim Paşa ile Osmanlı\'da barış, sanat ve yenileşme çağı olan <b><u>Lale Devri’ni (1718-1730)</b></u> yaşatmıştır.',
      'Avrupa\'daki gelişmeleri yakından takip etmek için Paris\'e geçici elçi olarak **Yirmisekiz Mehmet Çelebi** gönderilmiştir. Çelebi\'nin yazdığı <b><u>"Sefaretname"</b></u> batılılaşmanın ilk önemli belgesidir.',
      '<b><u>İbrahim Müteferrika ve Sait Efendi</b></u> tarafından 1727\'de ilk Osmanlı özel matbaası kurulmuş, basılan ilk kitap sözlük niteliğindeki Vankulu Lügati olmuştur.',
      'İlk kez **Çiçek Aşısı** tıp alanında uygulanmış, kütüphaneler açılmış, yangın söndürme için **Tulumbacılar Ocağı (itfaiye)** kurulmuştur.'
    ],
    kpssNotes: [
      'Lale Devri, zevk ve sefahat eleştirileriyle patlak veren 1730 <b><u>Patrona Halil İsyanı</b></u> ile kanlı bir şekilde son bulmuş, padişah tahttan indirilmiştir.',
      'Lale Devri\'nde askeri alanda hiçbir yenilik yapılmamış, tamamen sosyal, beşeri ve fikri inkılaplar yapılmıştır.'
    ]
  },
  {
    id: 'selim_iii',
    name: 'III. Selim (İlhamî)',
    period: 'Gerileme',
    years: '1789 - 1807',
    keywords: ['Nizam-ı Cedit', 'İrad-ı Cedit Hazinesi', 'Kalıcı Elçilik (Yusuf Agah Efendi)', 'Kabakçı Mustafa İsyanı', 'Meşveret Meclisleri'],
    achievements: [
      'Geniş kapsamlı ıslahatlar için devlet adamlarından raporlar (<b><u>"Layihalar"</b></u>) istemiş ve kararlar için <b><u>Meşveret Meclisi’ni</b></u> kurmuştur.',
      'Batı tarzında eğitim alan ve teçhiz edilen ilk düzenli ordu olan <b><u>Nizam-ı Cedit Ordusu’nu</b></u> kurmuştur.',
      'Nizam-ı Cedit’in masraflarını karşılamak amacıyla müstakil <b><u>İrad-ı Cedit Hazinesi’ni</b></u> teşkil etmiştir.',
      'Avrupa\'da ilk kalıcı/daimi elçiliği Londra’da açmış, ilk daimi büyükelçi olarak <b><u>Yusuf Agâh Efendi</b></u> görevlendirilmiştir.'
    ],
    kpssNotes: [
      'Fransız komutan Napolyon\'un Mısır\'ı işgalinde, Nizam-ı Cedit ordusu meşhur Cezzar Ahmet Paşa komutasında Akka\'da Fransızları yenilgiye uğratmıştır.',
      'Yeniçerilerin kışkırttığı 1807 <b><u>Kabakçı Mustafa İsyanı</b></u> ile ıslahatlar durmuş, III. Selim tahttan indirilip yerine IV. Mustafa getirilmiştir.'
    ]
  },
  {
    id: 'mahmud_ii',
    name: 'II. Mahmud (Adlî)',
    period: 'Dağılma',
    years: '1808 - 1839',
    keywords: ['Sened-i İttifak', 'Vaka-i Hayriye', 'Tımar Sisteminin Kaldırılması', 'Takvim-i Vekayi', 'Balta Limanı Sözleşmesi'],
    achievements: [
      'Hükümdarın yetkilerini tarihte ilk kez sınırlandıran ve ayanlarla imzalanan 1808 <b><u>Sened-i İttifak</b></u> bu dönemdedir (İlk demokratik adım).',
      'Devletin önündeki en büyük engel olan Yeniçeri Ocağı\'nı 1826 yılında top atışlarıyla ortadan kaldırmıştır (Tarihte <b><u>Vaka-i Hayriye - Hayırlı Olay</b></u> denir).',
      'Divan-ı Hümayun\'u kaldırarak yerine batı tarzı bakanlıklar yani **Nazırlıklar** kurmuş, memurlara maaş bağlayıp ceket, fes ve pantolon giyme zorunluluğu getirmiştir.',
      'Nüfusu tespit etmek ve askeri amaçlar doğrultusunda Osmanlı tarihinin <b><u>İlk Nüfus Sayımı’nı</b></u> (Sadece erkekler ve hayvanlar sayılmıştır) yaptırmıştır.'
    ],
    kpssNotes: [
      'İlk Türkçe resmi gazete olan <b><u>Takvim-i Vekayi</b></u> bu dönemde yayımlanmaya başlanmıştır.',
      'İngilizlerle imzalanan 1838 <b><u>Balta Limanı Ticaret Antlaşması</b></u> ile Osmanlı pazarları Avrupa\'nın açık pazarı haline gelmiş, esnaf birliği (lonca) çökmüştür.'
    ]
  },
  {
    id: 'abdulmecid',
    name: 'Sultan Abdülmecid',
    period: 'Dağılma',
    years: '1839 - 1861',
    keywords: ['Tanzimat Fermanı', 'Islahat Fermanı', 'İlk Kağıt Para (Kaime)', 'İlk Dış Borç', 'Kırım Savaşı', 'Gülhane Parkı'],
    achievements: [
      '3 Kasım 1839\'da Mustafa Reşit Paşa tarafından Gülhane Parkı\'nda okunan ve **Kanun Üstünlüğü** getiren <b><u>Tanzimat Fermanı’nı</b></u> ilan etmiştir.',
      '1856\'da Avrupalı devletlerin iç işlerine karışmasını önlemek ve gayrimüslimlere ekstra haklar vermek üzere <b><u>Islahat Fermanı’nı</b></u> yayımlamıştır.',
      '1853-1856 Kırım Savaşı esnasında Rus tehdidine karşı Osmanlı tarihinin <b><u>İlk Dış Borcu’nu</b></u> İngiltere\'den almıştır.',
      'Osmanlı\'nın ilk kağıt parası olan <b><u>"Kaime-i Mutebere" (Kaime)</b></u> ve ilk madeni parası Mecidiye bu dönemde basılmıştır.'
    ],
    kpssNotes: [
      'İlk özel gazete Tercüman-ı Ahval (Şinasi ve Agah Efendi) ve ilk telgraf hattı (İstanbul-Edirne-Şumnu) bu dönemde faaliyete geçmiştir.',
      'Tanzimat Fermanı ile padişah ilk kez kanun gücünün kendi gücünün üstünde olduğunu kabul etmiştir.'
    ]
  },
  {
    id: 'abdulaziz',
    name: 'Sultan Abdülaziz',
    period: 'Dağılma',
    years: '1861 - 1876',
    keywords: ['Avrupa seyahati', 'En büyük 3. donanma', 'Darüşşafaka', 'Şeker Ahmet Paşa', 'Memleket Sandıkları'],
    achievements: [
      'Osmanlı tarihinde **Avrupa devletlerine resmi seyahat düzenleyen ilk padişahdır**; borç para bulmak ve donanma yatırımlarını güçlendirmek için Paris, Londra, Viyana\'ya gitmiştir.',
      'Hazineden büyük paralar harcayarak Osmanlı donanmasını modernize etmiş ve **dünyanın üçüncü büyük deniz zırhlı donanmasını** kurmuştur.',
      'Ziraat Bankası\'nın temelini oluşturan ve çiftçiye kredi desteği sağlayan Mithat Paşa öncülüğündeki <b><u>Memleket Sandıkları’nı</b></u> kurmuştur.',
      'Saray darbesi çeteleri tarafından tahttan indirilmiş, ardından Feriye Sarayı\'nda bilekleri kesilmiş vaziyette şüpheli bir şekilde şehit bulunmuştur.'
    ],
    kpssNotes: [
      'Yoksul yetim çocukların eğitimi için bugün de etkin olan <b><u>Darüşşafaka</b></u> açılmıştır.',
      'Dünyaca ünlü ressamlarımızdan **Şeker Ahmet Paşa**, Osmanlı\'nın ilk resim sergisini bu dönemde açmıştır.'
    ]
  },
  {
    id: 'abdulhamid_ii',
    name: 'II. Abdülhamid',
    period: 'Dağılma',
    years: '1876 - 1909',
    keywords: ['Ulu Hakan', 'Kanun-ı Esasi', 'I. ve II. Meşrutiyet', '93 Harbi', 'Duyun-u Umumiye', 'Hicaz Demiryolu', 'Sanayi-i Nefise'],
    achievements: [
      '33 yıllık saltanatında, Osmanlı İmparatorluğu’nun parçalanmasını geciktirmek için **İslamcılık (Panislamizm)** politikasını yürütmüştür.',
      'İlk Osmanlı anayasası olan <b><u>Kanun-ı Esasi’yi (1876)</b></u> ilan ederek Meşrutiyet rejimini başlatmış, halka ilk defa seçme ve seçilme hakkı vermmiştir.',
      '1877-1878 <b><u>93 Harbi’nde</b></u> Rusya karşısında ağır bir yenilgi alınmış, Berlin Antlaşması ile Sırbistan, Karadağ ve Romanya bağımsız olmuştur.',
      'Devlet borçlarının ödenememesi üzerine ilan edilen **Muharrem Kararnamesi** ile dış borçlar idaresi olan <b><u>Duyun-u Umumiye</b></u> kurulmuş ve Osmanlı ekonomik bağımsızlığını kaybetmiştir.'
    ],
    kpssNotes: [
      'Eğitime çok önem verdiği için KPSS’de kendisine <b><u>"Maarifperver" (Eğitim Sever)</b></u> denir. Kız okulları, dilsiz okulları ve meslek okulları açmıştır.',
      'Osmanlı’nın son meydan savaşı zaferi olan 1897 <b><u>Dömeke Meydan Muharebesi</b></u> bu dönemde Yunanistan’a karşı kazanılmıştır.',
      'Alman iş birliğiyle inşa edilen <b><u>Hicaz Demiryolu</b></u> önemli bir kutsal projesidir.'
    ]
  }
];

export const CONTEMPORARY_STUDY: ContemporarySection[] = [
  {
    id: 'interwar_period',
    title: 'İki Savaş Arası Dönem Gelişmeleri (1918 - 1939)',
    subtitle: 'Kara Perşembe, Faşizmin Yükselişi, Bloklar ve Bilimsel Devrimler',
    details: [
      {
        sectionTitle: 'Küresel Siyasi ve Ekonomik Sarsıntılar',
        bulletPoints: [
          '**1929 Dünya Ekonomik Buhranı (Büyük Buhran / Kara Perşembe)**: New York borsasındaki ani çöküşle başlayan ve tüm dünyayı sarsan ekonomik krizdir. Türkiye bu krizden korunmak için **Korumacı-Devletçi** ekonomi modeline geçmiş, clearing (takas) sistemini uygulamış ve Yerli Malı kullanımını teşvik etmiştir.',
          '**Faşizmin Yükselişi**: İtalya\'da Benito Mussolini ve onun **Kara Gömlekliler** örgütü liderliğinde faşizm kurulmuş, Mussolini Akdeniz\'i <b><u>"Bizim Deniz" (Mare Nostrum)</b></u> olarak adlandırmıştır.',
          '**Nazizmin Yükselişi**: Almanya\'da Adolf Hitler liderliğinde nasyonal sosyalizm iktidara gelmiş, Versailles Antlaşması\'nın sınırlamalarını yırtarak <b><u>"Hayat Sahası" (Lebensraum)</b></u> yayılmacılığını ilan etmiştir.',
          '**Japonya’nın Emperyalizmi**: Japonya, Asya\'da batılı sömürgeleri atmak maskesiyle <b><u>"Asya Asyalılarındır" / "Doğu Asya Ortak Refah Sahası"</b></u> doktriniyle yayılmacılık başlatmış, Mançurya\'yı işgal etmiştir.'
        ]
      },
      {
        sectionTitle: 'Atatürk Dönemi Türk Dış Politikası ve Çok Taraflı Paktlar',
        bulletPoints: [
          '**Milletler Cemiyeti (Cemiyet-i Akvam - 1932)**: Türkiye barışçı dış politikasının tescili olarak İspanya’nın daveti ve Yunanistan’ın desteğiyle cemiyete üye olmuştur.',
          '**Balkan Antantı (1934)**: Batı sınırlarını korumak amacıyla Türkiye, Yunanistan, Yugoslavya ve Romanya arasında imzalanmıştır.',
          '**Montrö Boğazlar Sözleşmesi (1936)**: Boğazlar Komisyonu kaldırılarak boğazların egemenliği tamamen ve kayıtsız şartsız Türkiye Cumhuriyeti’ne geçmiştir.',
          '**Sadabat Paktı (1937)**: İtalya’nın Habeşistan’ı işgaliyle artan yayılmacı tehdidine karşı doğu sınırlarını korumak üzere Türkiye, İran, Irak ve Afganistan arasında kurulmuştur.'
        ]
      }
    ]
  },
  {
    id: 'ww2',
    title: 'II. Dünya Savaşı (1939 - 1945)',
    subtitle: 'Bloklar, Mihver-Müttefik Çatışmaları ve Türkiye’nin Aktif Tarafsızlığı',
    details: [
      {
        sectionTitle: 'Savaşın Nedenleri ve Cepheleri',
        bulletPoints: [
          '**I. Dünya Savaşı sonrasında** imzalanan ağır ve yıkıcı antlaşmalar (en önemlisi Almanya ile yapılan <b><u>Versay Antlaşması</b></u>).',
          '**Almanya’nın** faşist lideri Hitler liderliğinde başlattığı <b><u>"Hayat Sahası" (Lebensraum)</b></u> yayılmacı dış politikası.',
          '**İtalya’nın** Mussolini önderliğinde Akdeniz’i <b><u>"Bizim Deniz" (Mare Nostrum)</b></u> ilan edip Habeşistan’a saldırması.',
          '**Japonya’nın** başlattığı <b><u>"Asya Asyalılarındır" / "Refah Ortaklığı"</b></u> doktriniyle Mançurya’ya saldırması.',
          '**Mihver Devletleri**: Almanya, İtalya, Japonya.',
          '**Müttefik Devletleri**: İngiltere, Fransa, SSCB, ABD.'
        ]
      },
      {
        sectionTitle: 'Türkiye’nin II. Dünya Savaşı Politika Panoraması',
        bulletPoints: [
          'Cumhurbaşkanı <b><u>İsmet İnönü</b></u> liderliğindeki Türkiye, savaş boyunca **Aktif Tarafsızlık (Denge Politikası)** gütmüştür.',
          'Hem Mihver hem de Müttefik baskılarına direnmiş, İngiltere/ABD ile <b><u>Adana</b></u> ve <b><u>Kahire Konferansları’nda</b></u> görüşmüştür.',
          'Türkiye, 1945 yılında kurulacak olan <b><u>Birleşmiş Milletler’e (BM) kurucu üye olarak katılabilmek amacıyla</b></u>, savaşın sonlarında (Şubat 1945) göstermelik olarak Almanya ve Japonya’ya savaş ilan etmiştir.',
          'Savaşın getirdiği ekonomik buhran sebebiyle ülkede olağanüstü vergiler olan <b><u>Varlık Vergisi</b></u> ile <b><u>Toprak Mahsulleri Vergisi</b></u> ihdas edilmiştir.',
          'Tarım üretiminin denetimi ve açlığı önlemek amacıyla <b><u>Milli Korunma Kanunu</b></u> çıkarılmış ve karne uygulaması başlatılmıştır.'
        ]
      }
    ]
  },
  {
    id: 'cold_war',
    title: 'Soğuk Savaş Dönemi (1947 - 1960’lar)',
    subtitle: 'Doğu ve Batı Blokları, İdeolojik Kamplaşmalar ve Türkiye’nin Transatlantik Tercihi',
    details: [
      {
        sectionTitle: 'Bloklaşmalar ve Önemli Kurumlar',
        bulletPoints: [
          '**Batı Bloku (ABD Liderliğinde)**:',
          '- <b><u>Truman Doktrini (1947)</b></u>: Komünist gerilla sızmalarına karşı Türkiye ve Yunanistan’a acil askeri/mali yardım yapılmasını öngörmüştür.',
          '- <b><u>Marshall Planı (1948)</b></u>: Savaşta harap olan Avrupa ekonomisini canlandırmak için yapılan ABD ekonomik kalkınma yardımıdır (Türkiye de yararlanmıştır).',
          '- <b><u>NATO (Kuzey Atlantik Antlaşması Örgütü - 1949)</b></u>: Batı’nın ortak savunma paktıdır.',
          '**Doğu Bloku (SSCB Liderliğinde)**:',
          '- <b><u>Cominform (1947)</b></u>: Komünist partilerin ideolojik eş güdüm ve iş birliği merkezidir.',
          '- <b><u>Comecon (1949)</b></u>: Doğu Avrupa sosyalist ülkelerinin ekonomik dayanışma teşkilatıdır.',
          '- <b><u>Varşova Paktı (1955)</b></u>: NATO’ya karşı kurulan askeri ittifaktır.'
        ]
      },
      {
        sectionTitle: 'Türkiye’nin NATO’ya Katılım Süreci',
        bulletPoints: [
          'Cumhurbaşkanı Celal Bayar ve Başbakan Adnan Menderes (Demokrat Parti) döneminde Türkiye, transatlantik entegrasyonu tamamlamıştır.',
          '1950’de patlak veren <b><u>Kore Savaşı’na</b></u>, Tuğgeneral <b><u>Tahsin Yazıcı</b></u> komutasındaki **Şimal Yıldızı Tugayı** gönderilmiştir. Tugayın Kunuri muharebelerindeki destansı yararlılığı, Türkiye’nin NATO’ya kabulünü hızlandırmıştır.',
          'Türkiye ve Yunanistan, **18 Şubat 1952’de NATO’ya resmen üye olmuştur**.',
          'Bölgesel iş birliğini güçlendirmek amacıyla Balkanlar’da <b><u>Balkan Paktı (1953)</b></u>, Orta Doğu’da ise <b><u>Bağdat Paktı (1955 - Sonradan CENTO)</b></u> kurulmuştur.'
        ]
      }
    ]
  },
  {
    id: 'detente',
    title: 'Yumuşama (Detente) Dönemi',
    subtitle: 'İki Blok Arasındaki Diyalog, Silahsızlanma Görüşmeleri ve Küba Füze Krizi',
    details: [
      {
        sectionTitle: 'Küresel Gelişmeler ve Nükleer Silahsızlanma',
        bulletPoints: [
          'Deşant, ABD Başkanı Kennedy ve SSCB lideri Hruşçov’un **Küba Füze Buhranı (1962)** sonrasında gerçekleştirdiği nükleer diyalogla canlanmıştır.',
          'Soğuk Savaş’ın en kritik eşiği olan Küba Krizi’nde, ABD’nin Türkiye’ye (<b><u>İzmir Çiğli Üssü’ne</b></u>) yerleştirdiği <b><u>Jüpiter Füzeleri</b></u> ile SSCB’nin Küba’ya yerleştirdiği füzeler karşılıklı pazarlık konusu yapılarak sökülmüştür.',
          'Stratejik silahsızlanmayı hedefleyen <b><u>SALT-I (1969)</b></u> ve <b><u>SALT-II (1979 - SSCB’nin Afganistan’ı işgaliyle yürürlüğe girmemiştir)</b></u> antlaşmaları imzalanmıştır.',
          'Avrupa’da güvenlik, iş birliği ve temel insan haklarını esas alan <b><u>Helsinki Nihai Senedi (1975)</b></u> kabul edilmiştir.',
          '**Bağlantısızlar Hareketi (Üçüncü Dünya / Banding Konferansı)**: Nehru (Hindistan), Tito (Yugoslavya) ve Nasır (Mısır) öncülüğünde iki blok dışında tarafsız kalmayı tercih eden ülkelerce kurulmuştur.'
        ]
      },
      {
        sectionTitle: 'Kıbrıs Barış Harekâtı ve Türkiye’ye Yansımaları',
        bulletPoints: [
          'Kıbrıs’ta Rum çetelerinin (EOKA) Türk halkına uyguladığı mezalime (en bilineni <b><u>Kumsal Katliamı - Kanlı Noel 1963</b></u>) karşı Türkiye müdahale hakkını kurcalamıştır.',
          'ABD Başkanı Lyndon Johnson, 1964 yılında meşhur <b><u>Johnson Mektubu</b></u> ile Türkiye’yi askeri müdahale yapmaması konusunda kaba bir dille uyarmıştır. Mektup, Türk dış politikasında çok yönlü diplomasi anlayışına geçişi hızlandırmıştır.',
          'Rum albay Nikos Sampson’un darbe ile Kıbrıs Cumhuriyeti’ni yıkarak Enosis’i ilan etmesi üzerine Türkiye, **20 Temmuz 1974’te Kıbrıs Barış Harekâtı’nı** başlatmıştır.',
          'Dönemin Cumhurbaşkanı Fahri Korutürk, Başbakanı <b><u>Bülent Ecevit</b></u> ve Başbakan Yardımcısı <b><u>Necmettin Erbakan</b></u> öncülüğünde ferman buyrulan harekâtın askeri parolası <b><u>"Ayşe Tatile Çıksın"</b></u> olmuştur.',
          'Harekâttan sonra ABD, Türkiye’ye karşı **3 yıllık ağır bir askeri ambargo** uygulamıştır. Türkiye, bu ambargoya kendi milli ordu sanayi adımlarını atarak (ASELSAN, TUSAŞ vb.) yanıt vermiştir.'
        ]
      }
    ]
  },
  {
    id: 'globalization',
    title: 'Küreselleşen Dünya ve Türk Cumhuriyetleri',
    subtitle: 'SSCB’nin Dağılması, Bağımsızlık Süreci ve KPSS Güncel Gelişmeler Bilgi Bankası',
    details: [
      {
        sectionTitle: 'SSCB’nin Dağılışı ve Türk Dünyası Teşkilatları',
        bulletPoints: [
          'Mihail Gorbaçov’un <b><u>Glasnost (Açıklık)</b></u> ve <b><u>Perestroyka (Yeniden Yapılanma)</b></u> reformları birliğin çözülmesini önleyememiş, 25 Aralık 1991’de SSCB resmen dağılmıştır.',
          'Dağılmayla birlikte **Azerbaycan, Kazakistan, Özbekistan, Türkmenistan ve Kırgızistan** bağımsızlıklarını kazanmıştır.',
          'Türkiye, bu bağımsız Türk cumhuriyetlerini **dünyada tanıyan ilk devlet** olmuştur.',
          'Türk kültürünü, eğitimini ve soydaş yardımlarını koordine etmek amacıyla <b><u>TİKA (1992 - Türk İşbirliği ve Koordinasyon Ajansı)</b></u> ve <b><u>YTB (Yurtdışı Türkler ve Akraba Topluluklar Başkanlığı)</b></u> kurulmuştur.',
          'Türk kültür bütünlüğünü korumak adına <b><u>TÜRKSOY (1993)</b></u> ve daha sonra askeri/siyasi bağlar için <b><u>Türk Devletleri Teşkilatı</b></u> (Nahçıvan Antlaşması ile) kurulmuştur.'
        ]
      },
      {
        sectionTitle: 'Balkanlar’daki Mezalim ve Karabağ Zaferi (KPSS Focus)',
        bulletPoints: [
          'Yugoslavya’nın dağılması sırasında Sırplar, Bosna’da tarihin en büyük katliamı olan <b><u>Srebrenitsa Katliamı’nı</b></u> gerçekleştirmiştir.',
          'Bosna hersek bağımsızlık mücadelesinin unutulmaz bilge önderi ve ilk cumhurbaşkanı <b><u>Aliya İzzetbegoviç ("Bilge Kral")</b></u> olmuştur. Savaş, 1995 <b><u>Dayton Antlaşması</b></u> ile sona ermiştir.',
          '**Dağlık Karabağ Sorunu**: Azerbaycan toprağı olan Karabağ’da 1992’de Ermenilerin yaptığı <b><u>Hocalı Katliamı</b></u> asla unutulmamıştır. Karabağ, 2020 yılındaki şanlı 44 günlük operasyonla Ermeni işgalinden tamamen kurtarılıp kurtarılmıştır.'
        ]
      }
    ]
  }
];
