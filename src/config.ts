/**
 * Site settings, in one place: the brand shown to users, the public URL, the list of tools and the donation link.
 * Everything user-facing reads from here (pages, manifest, titles), so a rename touches only this file.
 */
import app from "../app.config.json";

/** True only in the Android build (`vite build --mode app`); the web build drops the app-only code. */
declare const __APP__: boolean;
export const IS_APP: boolean = typeof __APP__ !== "undefined" && __APP__;

/** Android app settings (name, ids, ads, subscription) live in app.config.json, shared with Gradle. */
export const APP = app;

/** The site lives under a path of mindgearsoftware.com; vite.config.ts uses the same path as `base`. */
export const BASE_PATH = "/unlocked/";

export const SITE = {
  name: IS_APP ? app.name : "MindGear Unlocked",
  url: "https://www.mindgearsoftware.com/unlocked",
  home: "https://www.mindgearsoftware.com/",
  homeName: "MindGear Software",
};

/**
 * The languages of the hub, each a page of its own: English at the site root, the others in a folder named after
 * the language (/unlocked/bg/). The build writes one HTML file per language; the PDF editor has English and Romanian.
 */
export const HUB_LANGS = [
  { id: "en", label: "EN", name: "English", path: "" },
  { id: "ro", label: "RO", name: "Română", path: "ro/" },
  { id: "bg", label: "BG", name: "Български", path: "bg/" },
  { id: "cs", label: "CS", name: "Čeština", path: "cs/" },
  { id: "sk", label: "SK", name: "Slovenčina", path: "sk/" },
  { id: "pl", label: "PL", name: "Polski", path: "pl/" },
  { id: "hu", label: "HU", name: "Magyar", path: "hu/" },
  { id: "hr", label: "HR", name: "Hrvatski", path: "hr/" },
  { id: "sl", label: "SL", name: "Slovenščina", path: "sl/" },
  { id: "sr", label: "SR", name: "Српски", path: "sr/" },
  { id: "uk", label: "UK", name: "Українська", path: "uk/" },
] as const;
export type HubLang = (typeof HUB_LANGS)[number]["id"];
type Text = Record<HubLang, string>;

/** The tagline is part of the brand, so its translations live here rather than in the dictionaries. */
export const TAGLINE: Text = {
  en: "A catalogue of useful apparatus, free to use",
  ro: "Un catalog de aparate utile, de folosit gratuit",
  bg: "Каталог на полезни апарати, свободни за ползване",
  cs: "Katalog užitečných přístrojů k volnému užití",
  sk: "Katalóg užitočných prístrojov na voľné použitie",
  pl: "Katalog przydatnych aparatów do darmowego użytku",
  hu: "Hasznos készülékek katalógusa, ingyenes használatra",
  hr: "Katalog korisnih naprava, besplatnih za uporabu",
  sl: "Katalog uporabnih naprav, brezplačnih za uporabo",
  sr: "Каталог корисних направа, бесплатних за употребу",
  uk: "Каталог корисних апаратів, безкоштовних у користуванні",
};

/** Donation link (Liberapay). Empty = the Support buttons are hidden in production. */
export const DONATE_URL = "https://liberapay.com/MindGear/donate";


export const QUOTE = {
  text: "I had enough of people monetizing the very basic tools of life.",
  author: "Cosmin C.",
  role: "founder MindGear",
};

/**
 * The gallery on the hub. A new tool = one entry here (path relative to the site, texts in every hub language) plus
 * its page in vite.config.ts.
 */
export const TOOLS: { path: string; name: Text; desc: Text; tags: Text[]; features: Text[]; cta: Text }[] = [
  {
    path: "pdf/",
    name: { en: "PDF Unlocked", ro: "PDF Unlocked", bg: "PDF Unlocked", cs: "PDF Unlocked", sk: "PDF Unlocked", pl: "PDF Unlocked", hu: "PDF Unlocked", hr: "PDF Unlocked", sl: "PDF Unlocked", sr: "PDF Unlocked", uk: "PDF Unlocked" },
    desc: {
      en: "Edit text and images, redact sensitive information, sign documents and rearrange pages. Your files stay on your device.",
      ro: "Editezi text și imagini, ascunzi definitiv informațiile sensibile, semnezi documente și reorganizezi paginile. Fișierele rămân pe dispozitivul tău.",
      bg: "Редактирай текст и изображения, заличавай чувствителна информация, подписвай документи и пренареждай страници. Файловете ти остават на твоето устройство.",
      cs: "Upravuj text a obrázky, trvale odstraňuj citlivé údaje, podepisuj dokumenty a přeskupuj stránky. Soubory zůstávají v tvém zařízení.",
      sk: "Upravuj text a obrázky, natrvalo odstraňuj citlivé údaje, podpisuj dokumenty a preusporiadaj strany. Súbory zostávajú v tvojom zariadení.",
      pl: "Edytuj tekst i obrazy, trwale usuwaj poufne dane, podpisuj dokumenty i zmieniaj kolejność stron. Pliki zostają na twoim urządzeniu.",
      hu: "Szerkessz szöveget és képeket, takard ki végleg az érzékeny adatokat, írd alá a dokumentumokat és rendezd át az oldalakat. A fájljaid a saját eszközödön maradnak.",
      hr: "Uređuj tekst i slike, trajno uklanjaj osjetljive podatke, potpisuj dokumente i preslaguj stranice. Datoteke ostaju na tvom uređaju.",
      sl: "Urejaj besedilo in slike, trajno odstranjuj občutljive podatke, podpisuj dokumente in preurejaj strani. Datoteke ostanejo na tvoji napravi.",
      sr: "Мењај текст и слике, трајно уклањај осетљиве податке, потписуј документе и преуређуј странице. Фајлови остају на твом уређају.",
      uk: "Редагуй текст і зображення, остаточно приховуй чутливі дані, підписуй документи й упорядковуй сторінки. Файли залишаються на твоєму пристрої.",
    },
    tags: [
      { en: "Free", ro: "Gratuit", bg: "Безплатно", cs: "Zdarma", sk: "Zadarmo", pl: "Za darmo", hu: "Ingyenes", hr: "Besplatno", sl: "Brezplačno", sr: "Бесплатно", uk: "Безкоштовно" },
      { en: "Works offline", ro: "Merge și offline", bg: "Работи и офлайн", cs: "Funguje i offline", sk: "Funguje aj offline", pl: "Działa offline", hu: "Offline is működik", hr: "Radi i offline", sl: "Deluje tudi brez povezave", sr: "Ради и офлајн", uk: "Працює офлайн" },
    ],
    features: [
      { en: "Edit text and images", ro: "Editare de text și imagini", bg: "Редактиране на текст и изображения", cs: "Úprava textu a obrázků", sk: "Úprava textu a obrázkov", pl: "Edycja tekstu i obrazów", hu: "Szöveg és képek szerkesztése", hr: "Uređivanje teksta i slika", sl: "Urejanje besedila in slik", sr: "Измена текста и слика", uk: "Редагування тексту й зображень" },
      { en: "Permanent redaction", ro: "Anonimizare definitivă", bg: "Окончателно заличаване", cs: "Trvalé začernění", sk: "Trvalé začiernenie", pl: "Trwała anonimizacja", hu: "Végleges kitakarás", hr: "Trajno zacrnjivanje", sl: "Trajno prekrivanje", sr: "Трајно зацрњивање", uk: "Остаточне приховування" },
      { en: "Notes and annotations", ro: "Note și adnotări", bg: "Бележки и коментари", cs: "Poznámky a komentáře", sk: "Poznámky a komentáre", pl: "Notatki i adnotacje", hu: "Jegyzetek és megjegyzések", hr: "Bilješke i komentari", sl: "Opombe in zaznamki", sr: "Белешке и коментари", uk: "Нотатки й коментарі" },
      { en: "Rotate, reorder, extract and delete pages", ro: "Rotirea, mutarea, extragerea și ștergerea paginilor", bg: "Завъртане, пренареждане, извличане и изтриване на страници", cs: "Otáčení, přesouvání, vyjímání a mazání stránek", sk: "Otáčanie, presúvanie, vyberanie a mazanie strán", pl: "Obracanie, przestawianie, wyodrębnianie i usuwanie stron", hu: "Oldalak forgatása, átrendezése, kivonása és törlése", hr: "Okretanje, premještanje, izdvajanje i brisanje stranica", sl: "Sukanje, premikanje, izvlečenje in brisanje strani", sr: "Ротирање, премештање, издвајање и брисање страница", uk: "Поворот, перестановка, видобування й видалення сторінок" },
      { en: "Merge several PDFs", ro: "Unirea mai multor PDF-uri", bg: "Обединяване на няколко PDF файла", cs: "Spojení více PDF", sk: "Spojenie viacerých PDF", pl: "Łączenie kilku plików PDF", hu: "Több PDF egyesítése", hr: "Spajanje više PDF-ova", sl: "Združevanje več PDF-jev", sr: "Спајање више PDF фајлова", uk: "Об’єднання кількох PDF" },
      { en: "Page numbers", ro: "Numerotarea paginilor", bg: "Номериране на страници", cs: "Číslování stránek", sk: "Číslovanie strán", pl: "Numeracja stron", hu: "Oldalszámozás", hr: "Numeriranje stranica", sl: "Številčenje strani", sr: "Нумерисање страница", uk: "Нумерація сторінок" },
      { en: "PDFs from images", ro: "PDF din imagini", bg: "PDF от изображения", cs: "PDF z obrázků", sk: "PDF z obrázkov", pl: "PDF ze zdjęć", hu: "PDF képekből", hr: "PDF od slika", sl: "PDF iz slik", sr: "PDF од слика", uk: "PDF із зображень" },
      { en: "Signing with a digital certificate (.p12 or .pfx)", ro: "Semnătură cu certificat digital (.p12 sau .pfx)", bg: "Подпис с цифров сертификат (.p12 или .pfx)", cs: "Podpis digitálním certifikátem (.p12 nebo .pfx)", sk: "Podpis digitálnym certifikátom (.p12 alebo .pfx)", pl: "Podpis certyfikatem cyfrowym (.p12 lub .pfx)", hu: "Aláírás digitális tanúsítvánnyal (.p12 vagy .pfx)", hr: "Potpis digitalnim certifikatom (.p12 ili .pfx)", sl: "Podpis z digitalnim potrdilom (.p12 ali .pfx)", sr: "Потпис дигиталним сертификатом (.p12 или .pfx)", uk: "Підпис цифровим сертифікатом (.p12 або .pfx)" },
      { en: "Install it and use it offline", ro: "Se instalează și merge offline", bg: "Инсталира се и работи офлайн", cs: "Dá se nainstalovat a funguje offline", sk: "Dá sa nainštalovať a funguje offline", pl: "Można go zainstalować i używać offline", hu: "Telepíthető, és offline is működik", hr: "Može se instalirati i radi offline", sl: "Namestiš ga in deluje brez povezave", sr: "Може да се инсталира и ради офлајн", uk: "Можна встановити й користуватися офлайн" },
    ],
    cta: { en: "Open PDF editor", ro: "Deschide editorul PDF", bg: "Отвори PDF редактора", cs: "Otevřít PDF editor", sk: "Otvoriť PDF editor", pl: "Otwórz edytor PDF", hu: "PDF-szerkesztő megnyitása", hr: "Otvori PDF uređivač", sl: "Odpri urejevalnik PDF", sr: "Отвори PDF уређивач", uk: "Відкрити PDF-редактор" },
  },
];
