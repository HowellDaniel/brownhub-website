/*
  Add the Google Maps disclosure to the twelve full dictionaries.

  Two pages now carry a sentence the site never said before: the map on contact.html and
  help.html is a Google frame, so the visitor's browser deals with Google directly — IP address
  and page included — and the consent centre does not gate it. The English source string IS the
  dictionary key, so both paragraphs arrive as two new keys in each of the twelve.

  Nothing here re-translates an existing value. The keys are brand new, so the old ones stay
  untouched and a reader who already trusted a reviewed paragraph keeps the reviewed paragraph.

  Key order is the shared one tests/help-feedback.test.mjs pins — all twelve in one order with
  KNOWN_UNSORTED descents preserved — so a new key is inserted at the slot its code-unit order
  falls in rather than appended.

    node tools/mapdisclose693.mjs          # apply
    node tools/mapdisclose693.mjs --check  # report only
*/
import { readFileSync, writeFileSync } from "node:fs";

const CHECK = process.argv.includes("--check");
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").split("=")[1] || "";
const ALL = ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];
const FULL = ONLY ? ONLY.split(",") : ALL;
for (const c of FULL) if (!ALL.includes(c)) { console.log(`unknown dictionary "${c}"`); process.exit(1); }
const KNOWN_UNSORTED = 6;

const src = (p) => readFileSync(p, "utf8");

/* The key comes out of the page it is published in. Restated here, a drifted paragraph would
   leave the dictionary holding a string no element asks about — English on the page, green
   tests, and the disclosure unread in every language but one. */
function htmlPara(file, needle) {
  const lines = src(file).split("\n").filter((l) => l.includes(needle));
  if (lines.length !== 1) throw new Error(`${file}: "${needle.slice(0, 40)}" matched ${lines.length} lines, want 1`);
  const m = lines[0].match(/<p>([\s\S]*?)<\/p>/);
  if (!m) throw new Error(`${file}: the paragraph is not a single <p> on one line`);
  if (/<[a-z]/i.test(m[1])) throw new Error(`${file}: paragraph holds markup — a link splits the text node`);
  return m[1].replace(/&amp;/g, "&").replace(/&ldquo;/g, "“").replace(/&rdquo;/g, "”").replace(/&quot;/g, '"').trim();
}

const PRIVACY = htmlPara("privacy.html", "The map on the contact page and the help page comes from Google Maps");
const SECURITY = htmlPara("security.html", "Google Maps draws the location on the contact page and the help page");

const VALUES = {
  [PRIVACY]: {
    zh: "「联系我们」页和「帮助」页上的地图来自 Google 地图，那是 Google 自己的页面嵌在我们的页面之中。您的浏览器会直接向 Google 索取，因此 Google 会看到您的 IP 地址和您当时正在阅读的页面；这一段一靠近屏幕，请求就会发出——无论您是否允许网站分析，因为地图并不属于那个选择。",
    tw: "Mmap a ɛwɔ Nkɔmmɔ page no ne Mmoa page no so no fii Google Maps, na ɛyɛ Google page no ara a ɛwɔ yɛn page no mu. Wo browser no ara srɛ Google, enti Google hu wo IP nɔma ne page a na worekenkan no; ɛsrɛ saa bere a saa ɔfa no bɛn asiane — wobu Analytics mu anaane w'antie, ɛfiri sɛ mmap no nka saa nhyehyɛe no ho.",
    sw: "Ramani iliyo kwenye ukurasa wa Mawasiliano na ukurasa wa Msaada hutoka Google Maps, na ni ukurasa wa Google wenyewe unaonyeshwa ndani ya wetu. Kivinjari chako huuliza Google moja kwa moja, hivyo Google huona anwani yako ya IP na ukurasa uliokuwa unasoma; huuliza mara tu sehemu hiyo inapokaribia skrini — iwe umeruhusu Uchambuzi au la, kwa maana ramani si sehemu ya chaguo hilo.",
    ru: "Карта на странице «Контакты» и на странице «Справка» берётся из Google Maps, и это собственная страница Google внутри нашей. Ваш браузер обращается к Google напрямую, поэтому Google видит ваш IP-адрес и страницу, которую вы читали; запрос уходит, стоит этой части страницы приблизиться к экрану, — разрешили вы «Аналитику» или нет, потому что карта не входит в этот выбор.",
    pt: "O mapa da página Contato e da página Ajuda vem do Google Maps, e é a própria página do Google mostrada dentro da nossa. O seu navegador pede o mapa direto ao Google, então o Google vê o seu endereço IP e a página que você estava lendo. O pedido sai assim que essa parte se aproxima da tela — tenha você permitido Analíticos ou não, porque o mapa não faz parte dessa escolha.",
    nl: "De kaart op de Contactpagina en de Helppagina komt van Google Maps, en het is de eigen pagina van Google binnen de onze. Uw browser vraagt die kaart rechtstreeks aan Google, dus Google ziet uw IP-adres en de pagina die u las. Dat gebeurt zodra dat deel van het scherm nadert — of u Analytica nu toestaat of niet, want de kaart hoort niet bij die keuze.",
    it: "La mappa nella pagina Contatti e nella pagina Guida viene da Google Maps, ed è la pagina di Google stessa mostrata dentro la nostra. Il tuo browser la chiede direttamente a Google, quindi Google vede il tuo indirizzo IP e la pagina che stavi leggendo. La chiede non appena quella sezione si avvicina allo schermo — che tu abbia consentito Analitici o no, perché la mappa non fa parte di quella scelta.",
    hi: "संपर्क पन्ने और सहायता पन्ने पर दिख रहा नक्शा Google Maps से आता है, और वह हमारे पन्ने के अंदर Google का अपना पन्ना है। आपका ब्राउज़र उसे सीधे Google से माँगता है, इसलिए Google को आपका IP पता और वह पन्ना दिखता है जिसे आप पढ़ रहे थे; माँग तभी निकलती है जब वह हिस्सा स्क्रीन के पास आता है — आपने एनालिटिक्स की अनुमति दी हो या न दी, क्योंकि नक्शा उस चुनाव का हिस्सा नहीं है।",
    fr: "La carte de la page Contact et de la page Aide vient de Google Maps, et c’est la page de Google elle-même affichée dans la nôtre. Votre navigateur la demande directement à Google, donc Google voit votre adresse IP et la page que vous étiez en train de lire. La demande part dès que cette section approche de l’écran — que vous ayez autorisé Analyse d’audience ou non, car la carte ne fait pas partie de ce choix.",
    es: "El mapa de la página Contacto y de la página Ayuda viene de Google Maps, y es la propia página de Google mostrada dentro de la nuestra. Tu navegador se lo pide directamente a Google, así que Google ve tu dirección IP y la página que estabas leyendo. Se lo pide en cuanto esa parte se acerca a la pantalla — permitas Analítica o no, porque el mapa no forma parte de esa elección.",
    de: "Die Karte auf der Kontaktseite und der Hilfeseite kommt von Google Maps, und sie ist Googles eigene Seite innerhalb unserer. Ihr Browser fragt direkt bei Google nach, daher sieht Google Ihre IP-Adresse und die Seite, die Sie gerade gelesen haben. Die Anfrage geht raus, sobald sich dieser Abschnitt dem Bildschirm nähert — egal ob Sie Analyse erlaubt haben oder nicht, denn die Karte gehört nicht zu dieser Wahl.",
    ar: "الخريطة في صفحتَي «اتصل بنا» و«مساعدة» تأتي من خرائط Google، وهي صفحة Google نفسها تُعرض داخل صفحتنا. متصفحك يطلبها من Google مباشرة، فترى Google عنوان IP الخاص بك والصفحة التي كنت تقرأها، ويخرج الطلب ما إن تقترب تلك القائمة من الشاشة — سمحت بالتحليلات أم لا، لأن الخريطة ليست جزءًا من هذا الاختيار.",
  },
  [SECURITY]: {
    zh: "Google 地图负责绘制「联系我们」页和「帮助」页上的位置图，而您的浏览器会直接向 Google 索取这张图：Google 因此收到您的 IP 地址和地图所在的页面。地图并不属于您的 Cookie 选择范围，所以无论您允许还是拒绝，它都会加载。",
    tw: "Google Maps na ɛkyerɛ yɛn beaeɛ wɔ Nkɔmmɔ page ne Mmoa page so, na wo browser no ara srɛ Google: Google nya wo IP nɔma ne page a mmap no wɔ so. Mmap no nka wo kuki nhyehyɛe ho, enti ɛba so kwan korɔ no ara mu, wopenee anaa wobu.",
    sw: "Google Maps ndiyo huonyesha eneo kwenye ukurasa wa Mawasiliano na ukurasa wa Msaada, na kivinjari chako kiuliza Google wenyewe: Google hupokea anwani yako ya IP na ukurasa ambapo ramani inaonekana. Ramani si sehemu ya chaguo lako la vidakuzi, kwa hivyo hufunguka kwa kukataa kama vile hufunguka kwa kukubali.",
    ru: "Расположение студии рисует Google Maps на страницах «Контакты» и «Справка», и ваш браузер запрашивает его у Google напрямую: Google получает ваш IP-адрес и страницу, на которой карта показана. Карта не входит в ваш выбор по cookie, поэтому одинаково загружается и при отказе, и при согласии.",
    pt: "O Google Maps desenha a localização nas páginas Contato e Ajuda, e o seu navegador pede o mapa direto ao Google: o Google recebe o seu endereço IP e a página em que o mapa aparece. O mapa não faz parte das suas escolhas de cookie, por isso carrega numa recusa exatamente como carrega numa permissão.",
    nl: "Google Maps tekent de locatie op de Contact- en de Helppagina, en uw browser vraagt die kaart zelf aan Google: Google krijgt uw IP-adres en de pagina waarop de kaart staat. De kaart hoort niet bij uw cookiekeuzes, dus hij laadt bij een weigering net zo goed als bij een toestemming.",
    it: "Google Maps disegna la posizione nelle pagine Contatti e Guida, e il tuo browser la chiede direttamente a Google: Google riceve il tuo indirizzo IP e la pagina in cui compare. La mappa non fa parte delle tue scelte sui cookie, quindi si carica con un rifiuto esattamente come con un consenso.",
    hi: "संपर्क पन्ने और सहायता पन्ने पर स्थान Google Maps ही बनाता है, और वह माँग आपका ब्राउज़र सीधे Google से करता है: Google तक आपका IP पता और वह पन्ना पहुँचता है जिस पर नक्शा दिखता है। नक्शा आपकी कुकी पसंद का हिस्सा नहीं है, इसलिए इनकार पर भी उतनी ही आसानी से चलता है जितना अनुमति पर।",
    fr: "Google Maps dessine la localisation sur les pages Contact et Aide, et c’est votre navigateur qui la demande directement à Google : Google reçoit votre adresse IP et la page où la carte s’affiche. La carte ne fait pas partie de vos choix de cookies, elle se charge donc sur un refus exactement comme sur un consentement.",
    es: "Google Maps dibuja la ubicación en las páginas Contacto y Ayuda, y tu navegador se la pide directamente a Google: Google recibe tu dirección IP y la página en la que aparece. El mapa no forma parte de tus decisiones sobre cookies, así que carga con una negativa igual que con un permiso.",
    de: "Google Maps zeichnet den Standort auf der Kontaktseite und der Hilfeseite, und Ihr Browser fragt ihn direkt bei Google ab: Google erhält Ihre IP-Adresse und die Seite, auf der die Karte erscheint. Die Karte gehört nicht zu Ihren Cookie-Einstellungen, sie lädt also bei einer Ablehnung genauso wie bei einer Zustimmung.",
    ar: "خرائط Google هي التي ترسم موقع الاستوديو في صفحتَي «اتصل بنا» و«مساعدة»، ومتصفحك هو الذي يطلبها من Google مباشرة: يصل إلى Google عنوان IP الخاص بك والصفحة التي تظهر عليها الخريطة. الخريطة ليست جزءًا من اختيارك لملفات تعريف الارتباط، لذا تُحمَّل عند الرفض تمامًا كما تُحمَّل عند السماح.",
  },
};

const errors = [];
for (const key of [PRIVACY, SECURITY]) {
  if (!VALUES[key]) errors.push(`no value table for: ${key.slice(0, 60)}…`);
  else for (const c of FULL) if (!VALUES[key][c]) errors.push(`no ${c} value for: ${key.slice(0, 60)}…`);
}
if (errors.length) {
  console.log("Refused to touch the dictionaries:");
  for (const e of errors) console.log("  " + e);
  process.exit(1);
}

let refOrder = null;
for (const code of FULL) {
  const file = `i18n/${code}.json`;
  const dict = JSON.parse(src(file));
  const keys = Object.keys(dict);
  const out = {};
  for (const key of [PRIVACY, SECURITY]) {
    if (dict[key]) { console.log(`  *** ${code}: the map key is already there; nothing left to add`); continue; }
    /* The shared order is code-unit order with a handful of sanctioned descents, so a new key
       goes before the first key it outranks. Counting the keys that sort below it instead reads
       past those descent groups and writes a seventh and eighth descent into the ledger. */
    let at = keys.findIndex((k) => k > key);
    if (at === -1) at = keys.length;
    keys.splice(at, 0, key);
  }
  for (const k of keys) out[k] = dict[k] ?? (VALUES[k] ? VALUES[k][code] : undefined);
  const missing = Object.keys(out).filter((k) => out[k] === undefined);
  if (missing.length) { console.log(`  *** ${code}: ${missing.length} keys with no value`); continue; }
  const descents = keys.filter((k, i) => i && keys[i - 1] > k).length;
  if (descents !== KNOWN_UNSORTED) console.log(`  *** ${code}: ${descents} descents, expected ${KNOWN_UNSORTED}`);
  const order = keys.join(" ");
  if (refOrder === null) refOrder = order; else if (order !== refOrder) console.log(`  *** ${code}: key order no longer matches ${FULL[0]}`);
  if (!CHECK) writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
  console.log(`${CHECK ? "would write" : "wrote"}  ${file}  ${keys.length} keys`);
}

if (CHECK) console.log(`\n2 keys would be added to each of ${FULL.length} dictionaries.`);
