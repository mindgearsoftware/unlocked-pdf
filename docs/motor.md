# Motorul PDF

Motorul (`src/engine/`) rulează într-un Web Worker (`src/worker.ts`). Interfața îl folosește prin `src/pdf.ts`.
Înainte se baza pe MuPDF (AGPL). Acum folosește PDF.js și pdf-lib, plus cod propriu. Fiecare funcție de mai jos
se comportă la fel ca înainte, iar diferențele sunt notate la „Limite”.

## Cine face ce

| Parte | Bibliotecă / fișier |
|---|---|
| Citire, decriptare (RC4, AES-128/256), scriere | pdf-lib + `crypt.ts`, `cos.ts` |
| Desenul paginilor (miniaturi, pagină, zoom) | PDF.js (`pdfjs.ts`), cu fonturile desenate ca trasee, fără FontFace în worker |
| Rândurile de text, imaginile și desenele de sub mouse | `lexer.ts` + `interp.ts` + `scan.ts` (fonturi: `fonts.ts`) |
| Redactarea reală | `redact.ts` (plus `images.ts` pentru pixeli) |
| Editarea în fontul original | `fontedit.ts` + `sfnt.ts` (fontul pentru browser), `engine.ts` (`origText`) |
| Textul adăugat, desene, imagini, tabele, numerotare | `content.ts` (operatori), Noto Sans prin pdf-lib + @pdf-lib/fontkit |
| Formulare | API-ul de formulare din pdf-lib |
| Semnătura PAdES (.p12/.pfx) | `sign.ts` (node-forge, varianta BSD) |
| Istoricul (Anulează / Refă) | `worker.ts`: câte o versiune a documentului salvată la fiecare pas |

## Funcțiile, una câte una

- **Deschidere**: verifică antetul `%PDF`, decriptează cu parola goală sau dă `error.password`, citește paginile
  (MediaBox ∩ CropBox, Rotate moștenit).
- **Desen** (`render`): PDF.js la scara cerută, cu lățimea `ceil(w·scale)`, ca la MuPDF. Pagina se desenează pe fond alb.
- **Componente la hover** (`components`): rândurile de text cu font, mărime, culoare și linia de bază, apoi imaginile
  și desenele. Se trece și prin formularele XObject. Fundalurile cât toată pagina se sar.
- **Radieră și „elimină element”** (`erase`, `eraseComponent`): redactare reală, descrisă mai jos. Radiera ia ce
  atinge zona, „elimină element” ia doar ce e acoperit complet. Marginea folosită: text {x 0,2, y −min(1, h·0,15)},
  restul 0,6.
- **Pagini**: rotește, șterge (nu și ultima pagină: `error.lastPage`), mută, pagină albă, unește alt PDF (`merge`),
  extrage pagini într-un PDF nou (`extract`, `error.noPages`), imagini PNG/JPEG în PDF (`fromImages`: cel mult A4,
  niciodată mărite, cu orientarea EXIF aplicată). „Împarte” e făcut tot din `extract`.
- **Scrierea obiectelor în pagină** (`bake`): text cu Noto Sans (ș, ț corecte), desen liber, marker, linii, săgeți,
  dreptunghiuri și elipse, acoperire albă, imagini, semnătura desenată, tabele cu clipping pe celulă, numerotarea
  paginilor. Notele devin adnotări Text cu aspect propriu. Totul se scrie în spațiul paginii, deci merge și pe pagini rotite.
- **Căutare** (`search`): pe rândurile din scanner, fără diferență între litere mari și mici, cu ş/ţ (sedilă) tratate
  ca ș/ț. Întoarce o casetă pentru fiecare apariție.
- **Formulare** (`fields`, `setField`): text, checkbox, radio, listă, dropdown, semnătură. Câmpurile read-only dau
  `error.field`. Valoarea e desenată cu Noto, ca diacriticele să iasă corect.
- **Semnătură cu certificat**: `sign.ts` primește fișierul exportat și adaugă semnătura (CMS detașat, SHA-256, ByteRange).
- **Istoric**: la fiecare pas se salvează o versiune a documentului. Anulează și Refă redeschid versiunea respectivă.

## Redactarea reală (`redact.ts`)

Fluxul de conținut al paginii e citit operator cu operator. Starea grafică e urmărită complet: CTM, font, mărime,
Tc, Tw, Tz, TL, Ts, Tm/Tlm. Apoi conținutul e rescris:

- **Text** (Tj, TJ, ', "): fiecare glifă are o casetă, cu 10% tăiat pe orizontală, și un patrulater dacă textul e
  rotit. Glifele atinse de zonă se scot. În locul lor se pune un ajustaj TJ egal cu lățimea lor, așa că restul
  rândului rămâne exact pe loc. Merge pentru fonturi simple, Type3 și Type0/CID (Identity-H/V, CMap încorporat,
  ToUnicode). ' și " devin T* (cu Tw și Tc) urmat de TJ. Textul de înlocuire (ActualText/Alt din marked content)
  se scoate dacă ceva din el a fost redactat.
- **Imagini**: o imagine acoperită complet dispare. Una acoperită parțial e decodată (Flate cu predictori PNG/TIFF,
  DCT, LZW, RunLength, ASCIIHex/85, toate spațiile de culoare uzuale) și scrisă din nou cu pixelii din zonă albi
  (sau negri, în modul cu casetă neagră). Masca SMask e tratată la fel. Imaginile inline sunt tratate la fel.
- **Desene**: traseele atinse sau acoperite (după mod) se scot. Un traseu de clipping devine `n`, ca să nu se
  schimbe ce decupează.
- **Formulare XObject**: se rescriu recursiv, până la 12 niveluri. Forma modificată primește un obiect nou, pagina
  nu mai trimite la cel vechi, iar cel vechi dispare din fișier la salvare.
- **Adnotări**: cele din zonă se scot, cu tot cu linkuri, popup-uri și câmpurile de formular care țin de ele.
- **Salvarea**: fișierul se scrie complet, fără update incremental. Obiectele la care nu mai trimite nimic se șterg
  înainte de salvare, deci imaginile și fonturile vechi nu rămân nicăieri în fișier.

Testele (`redact.test.ts`) verifică fiecare caz pe PDF-uri create în test: text simplu, font CID, TJ cu kerning,
text rotit la 90° și 30°, imagine întreagă, imagine parțială PNG și JPEG, text într-un formular XObject, adnotări și
linkuri, un document real de 3 pagini cu diacritice. Pentru fiecare se caută textul redactat în ce extrage PDF.js
și în toți octeții fișierului, cu fluxurile decomprimate și șirurile hex decodate. Se verifică și că textul vecin a
rămas exact pe loc. Un test separat compară desenul din editor cu cel al PDF-ului exportat: 0 pixeli diferiți, și
nicio schimbare în afara zonei.

## Editarea în fontul original

La dublu clic pe un rând, motorul trimite interfeței cheia fontului (obiectul PDF), mărimea, culoarea, linia de
bază, Tc, Tw și Tz.

- **În editor**: programul fontului încorporat (FontFile2 TrueType sau FontFile3 CFF/OpenType) e refăcut într-un
  font OpenType valid. Are cmap Unicode → glifă construit din encoding, ToUnicode și numele glifelor, lățimile din
  PDF (hmtx) și ascent/descent egale cu ale casetei de text, ca linia de bază să cadă la fel. Fontul e încărcat ca
  FontFace cu grosimea și înclinarea lui, așa că browserul nu mai îngroașă sau înclină artificial.
- **La export**: fiecare literă care există în font se scrie cu **același obiect de font**, deci același BaseFont,
  același program, aceleași lățimi și aceeași mărime în Tf. Tc, Tw și Tz se scriu la începutul textului.
- **Litere care lipsesc din subset** (de obicei ș, ț, î după un subset fără ele): doar ele se iau din fontul
  Liberation cel mai apropiat. Sans, serif sau mono, plus bold și italic, se deduc din flags, din numele fontului și
  din FontWeight. Liberation are aceleași lățimi ca Arial, Times și Courier. Restul rândului rămâne în fontul original.
- **Fonturi standard neîncorporate** (Helvetica, Times, Courier etc.): în editor se folosește Liberation (aceleași
  lățimi). La export, literele pe care encoding-ul fontului nu le are, dar metricile standard da (ș, ț), trec printr-un
  font frate cu același BaseFont, Differences proprii, lățimi standard și ToUnicode.
- Fontul implicit (Noto) nu se folosește niciodată când există fontul original. Excepții: un rând înclinat sau
  vertical, și butonul B (bold) apăsat pe un rând editat, care mută textul pe fontul nostru, cu bold.

Testele (`fontedit.test.ts`) acoperă TrueType simplu încorporat, TrueType ca font CID (subset), CFF încorporat și
Helvetica, respectiv Times, neîncorporate. Pentru fiecare: aceleași cuvinte rescrise dau rândul identic la 3× (cel
mult 1% din pixelii cu cerneală diferă), iar un cuvânt schimbat, cu ț, ș, î, păstrează BaseFont-ul și mărimea.
Fixture-ul CFF e făcut din Liberation Sans cu `scripts/make-cff-fixture.py`.

În Chrome, `e2e/fontedit.mjs` deschide un PDF cu Liberation Serif Bold Italic încorporat. Caseta de editare
primește fontul din fișier (FontFace), mărimea exactă, bold, italic și culoarea rândului. Aceleași cuvinte rescrise
ies pe același loc: centrul cernelii se mută cu 0,21 px, întinderea e aceeași la 1 px, iar cerneala e cu 4% mai
multă. Diferența vine din netezirea marginilor: browserul desenează textul cu hinting, PDF.js desenează glifele ca
trasee. Exportul folosește tot obiectul de font original.

## Editor față de PDF-ul exportat, în browser

`e2e/compare.mjs` compară captura paginii din editor cu PDF-ul descărcat, desenat de PDF.js la aceeași scară (125%),
după testul `e2e/run.mjs`, cu text adăugat, desen, radieră, element eliminat și rând editat. Din 7756 de pixeli cu
cerneală, 328 (4,2%) diferă cu peste 64 de niveluri. Toți sunt pe marginile literelor și ale liniei desenate. Pe
fiecare bandă de 50 px, centrul cernelii diferă cu cel mult 0,33 px pe verticală și cu 0,6 px pe orizontală. Excepția
e banda cu linia lungă, unde diferența de 3 px vine din greutatea textului față de linie, nu dintr-o mutare. Cauza e aceeași:
textul și desenele din editor sunt SVG desenat de browser, iar în fișier sunt desenate de PDF.js.

## Biblioteci și licențe (verificate în package.json-ul fiecăreia)

| Pachet | Versiune | Licență | Rol |
|---|---|---|---|
| pdfjs-dist | 6.5.438 | Apache-2.0 | desen, text |
| pdf-lib | 1.17.1 | MIT | citire, scriere, formulare |
| @pdf-lib/fontkit | 1.1.1 | MIT | fonturi încorporate (subset) |
| @pdf-lib/standard-fonts | 1.0.0 | MIT | metricile celor 14 fonturi standard |
| @pdf-lib/upng | 1.0.1 | MIT | PNG |
| pako | 1.0.11 | MIT AND Zlib | Flate |
| tslib | 1.14.1 / 2.8.1 | 0BSD | ajutor TypeScript (din pdf-lib) |
| node-forge | 1.4.0 | BSD-3-Clause (din „BSD-3-Clause OR GPL-2.0”) | semnătura |
| jpeg-js | 0.4.4 | BSD-3-Clause | doar în teste (JPEG de probă) |
| @napi-rs/canvas | 1.2.1 | MIT | doar în Node (teste), pentru desenul PDF.js |

Fișierele de date PDF.js copiate în `dist/pdfjs/`:
- CMap-uri Adobe (BSD-3-Clause);
- fonturile Foxit (BSD, de la PDFium);
- decodoarele JBIG2 (PDFium, BSD-3) și OpenJPEG (BSD-2), cu împachetarea Mozilla (Apache-2.0 / BSD);
- qcms (MIT).

Copia de Liberation Sans din PDF.js (GPL-2.0 cu excepții) și QuickJS nu se copiază. În locul lor e Liberation 2.1.5
(OFL 1.1) din `public/fonts/liberation/`. Lista completă, cu textele licențelor, e în `THIRD_PARTY_LICENSES.md`.

## Limite cunoscute

- Fonturile Type1 încorporate ca PFB (FontFile) nu pot fi încărcate în browser. În caseta de editare se vede
  Liberation, dar la export rândul se scrie tot cu fontul original.
- CMap-urile predefinite non-Identity (de exemplu UniGB-UCS2-H) sunt tratate ca coduri pe 2 octeți egale cu CID-ul.
  Pentru redactare contează doar lățimile, care vin din W. Textul din hover poate ieși greșit la astfel de fonturi rare.
- O imagine parțial acoperită care nu poate fi decodată (JPX, JBIG2, CCITT sau un filtru necunoscut) e scoasă cu totul,
  nu doar în zonă. Asta e varianta sigură.
- Fișierul exportat nu mai e criptat, chiar dacă originalul era deschis cu parola goală. La fel făcea și MuPDF la
  salvarea fără criptare.
- Textul alternativ din arborele de structură (StructTreeRoot /Alt) nu e curățat. Marked content-ul din flux e curățat.
- La un rând rotit, căutarea întoarce caseta dreaptă care cuprinde cuvântul găsit. Redactarea pe această casetă se
  verifică totuși pe patrulaterul fiecărei glife.
- Radiera nu lasă casetă neagră, la fel ca înainte. Motorul o poate lăsa (`black`), dar interfața nu o cere.
