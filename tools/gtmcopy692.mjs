/*
  Re-key the analytics disclosure now that Google Tag Manager can run.

  Three published sentences became false the moment a consent-gated Google script joined the
  Analytics category, and one became incomplete:

    js/cookies.js   the consent dialog said the count is "the studio's own script, not
                    another company's" and files "no cookie and no IP address".
    privacy.html    the Counting visits paragraph repeated it and closed with "not one record
                    is made — the counter does not run on a refusal".
    privacy.html    the Storage on your device list did not mention Google's cookie.
    security.html   "That is the whole list" is an absolute claim, and it is no longer the
                    whole list.

  The English source string IS the dictionary key, so every change moves the key and all
  twelve full dictionaries together. Nothing here re-translates a paragraph: the driver edits
  the sentence that changed inside each language's existing value and refuses if that sentence
  is not found exactly once. A silent miss would leave a fluent-looking translation that still
  promises the old policy, which is the worse failure.

  Key order is the shared one that tests/help-feedback.test.mjs pins (all twelve in one order,
  KNOWN_UNSORTED descents preserved), so a new key is inserted at the slot its code-unit order
  falls in rather than appended.

    node tools/gtmcopy692.mjs          # apply
    node tools/gtmcopy692.mjs --check  # report only
*/
import { readFileSync, writeFileSync } from "node:fs";

const CHECK = process.argv.includes("--check");
/* One dictionary can be repaired on its own: the driver keys on the OLD text being present, so
   once eleven are applied a plain re-run refuses on all of them and cannot reach the twelfth. */
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").split("=")[1] || "";
const FULL = ONLY ? ONLY.split(",") : ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];
for (const c of FULL) if (!["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"].includes(c)) {
  console.log(`unknown dictionary "${c}"`); process.exit(1);
}
const KNOWN_UNSORTED = 6;

/* Keys come out of the files they describe. If they were restated here and the page drifted,
   the dictionary would hold a string no element ever asks for, and the page would quietly
   render English while every test stayed green. */
const src = (p) => readFileSync(p, "utf8");

function jsDesc(file, id) {
  const s = src(file);
  const m = s.match(new RegExp('id: "' + id + '"[\\s\\S]{0,80}?desc: "((?:[^"\\\\]|\\\\.)*)"'));
  if (!m) throw new Error(`${file}: no desc for category "${id}"`);
  return m[1].replace(/\\'/g, "'").replace(/\\"/g, '"');
}

function htmlPara(file, needle) {
  const line = src(file).split("\n").find((l) => l.includes(needle));
  if (!line) throw new Error(`${file}: no line containing "${needle.slice(0, 40)}"`);
  const m = line.match(/<p>([\s\S]*?)<\/p>/);
  if (!m) throw new Error(`${file}: "${needle.slice(0, 40)}" is not inside a <p>`);
  if (/<[a-z]/i.test(m[1])) throw new Error(`${file}: paragraph holds markup — a link splits the text node and orphans the translation`);
  return m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"').trim();
}

const OLD_COOKIE = "Lets BrownHub count which pages get read. The count is the studio's own script, not another company's: one row per visit holding the page, your language, the rough size of your screen and the site you came from, filed with no name, no cookie and no IP address. Turn this off and nothing is recorded at all.";
const OLD_VISITS = "With your consent, the studio counts its own page reads: one record per visit holding the page, the language, the rough size of the screen and the website the visitor came from. The record carries no name, no cookie and no IP address, and it is written by our own script rather than a company's, so nothing follows a reader to another site. Reject the Analytics category and not one record is made — the counter does not run on a refusal.";
const OLD_STORE = "This site saves a few small things in your browser: the language you picked, the dark or light theme, your cookie choice, a sign-in session while you are logged in, the note that you have already answered our quote question, and a random code that keeps the chat assistant's answers to you in one thread. The chat you have with the assistant is kept on this device too, for about a week, so a refresh finds the conversation where you left it. None of those is an advertising cookie, and you can clear all of them in your browser at any time. That includes the switch that decides whether the assistant makes a sound when it has a question or an answer.";
const OLD_LIST = "Your chosen language, the dark or light theme, the state of your sign-in session, your cookie choice, and a random code that ties the chat assistant's answers to one conversation. That is the whole list, and you can inspect or clear it in your browser at any time.";

/*
  Each change is the sentence that moves, per language, as [find, replace]. The English pair is
  not needed — the live text is read from the file — but it is kept beside each entry so a
  reviewer can see what a language is being asked to say.
*/
const CHANGES = [
  {
    old: OLD_COOKIE,
    now: () => jsDesc("js/cookies.js", "analytics"),
    en: "The consent dialog's own sentence about Google.",
    tr: {
      zh: [["计数用的是工作室自己的脚本，而不是别家公司的：每次访问存一行，记录页面、您的语言、屏幕的大致尺寸以及您来自哪个站点，存放时不带姓名、不带 Cookie、不带 IP 地址。关掉此项，就什么都不记录。",
        "工作室自己的计数器每次访问存一行，记录页面、您的语言、屏幕的大致尺寸以及您来自哪个站点，存放时不带姓名、不带 Cookie、不带 IP 地址。同一项许可也会让 Google 标签管理器运行，那是 Google 自己的脚本：它会写入 Google 的 Cookie，Google 也会看到您的 IP 地址，并按 Google 而非我们的条款保存。关掉此项，两个计数器都不再记录任何内容。"]],
      tw: [["Studio no ara script na ɛyɛ nkenkan no, ɛnyɛ kumpanyin foforɔ deɛ: nsɛm baako wɔ ɔfae a obi ba saeki yi so biara, a mu wɔ page no, wo kasa, skirini kɛseɛ a ɛbɛyɛ, ne saeki a wobefii so baa ha; yɛsie no a ɛnni din, ɛnni kuki na ɛnni IP nɔma. Sɛ wodum yi a, wɔnsie biribiara.",
        "Studio no ara nkenkan na ɛsie nsɛm baako wɔ ɔfae a obi ba saeki yi so biara, a mu wɔ page no, wo kasa, skirini kɛseɛ a ɛbɛyɛ, ne saeki a wobefii so baa ha; ɛnni din, ɛnni kuki na ɛnni IP nɔma. Saa kwan yi so nso ma Google Tag Manager yɛ adwuma — Google ara script ni: ɛsie Google kuki, na Google hu wo IP nɔma, na ɛkɔ so fa Google mmara ase, ɛnyɛ yɛn deɛ. Sɛ wodum yi a, nkenkan biara nsie biribi."]],
      sw: [["Hesabu hufanywa na skripti ya studio mwenyewe, isiyo ya kampuni nyingine: safu moja kwa kila ziara inayoshikilia ukurasa, lugha yako, kadri la ukubwa wa skrini yako na tovuti uliyotoka, zikiandikwa bila jina, bila kidakuzi na bila anwani ya IP. Ukiizima hii hakuna kitu kinachorekodiwa.",
        "Kihesabu cha studio chenyewe hushikilia safu moja kwa kila ziara inayoshikilia ukurasa, lugha yako, kadri la ukubwa wa skrini yako na tovuti uliyotoka, zikiandikwa bila jina, bila kidakuzi na bila anwani ya IP. Chaguo hilo hilo huruhusu Google Tag Manager kufanya kazi, ambayo ni skripti ya Google mwenyewe: huweka kidakuzi cha Google na Google huona anwani yako ya IP, ikihifadhiwa kwa masharti ya Google si yetu. Ukiizima hii, hakuna kihesabu kinachorekodi kitu."]],
      ru: [["Счёт ведёт собственный скрипт студии, а не чужой компании: одна строка на визит со страницей, вашим языком, примерным размером экрана и сайтом, откуда вы пришли, — без имени, без cookie и без IP-адреса. Выключите это, и не запишется ничего.",
        "Счёт ведёт собственный скрипт студии: одна строка на визит со страницей, вашим языком, примерным размером экрана и сайтом, откуда вы пришли, — без имени, без cookie и без IP-адреса. Этот же выбор разрешает работать Google Tag Manager — это скрипт самой Google: он устанавливает cookie Google, и Google видит ваш IP-адрес, который хранится на условиях Google, а не наших. Выключите это, и ни один счётчик ничего не запишет."]],
      pt: [["A contagem é feita pelo script do próprio estúdio, não pelo de outra empresa: uma linha por visita com a página, o seu idioma, o tamanho aproximado da tela e o site de onde você veio, arquivada sem nome, sem cookie e sem endereço IP. Desative isso e nada é registrado.",
        "A contagem é feita pelo script do próprio estúdio: uma linha por visita com a página, o seu idioma, o tamanho aproximado da tela e o site de onde você veio, arquivada sem nome, sem cookie e sem endereço IP. A mesma escolha também deixa o Google Tag Manager funcionar, que é o script da própria Google: ele grava um cookie do Google e a Google vê o seu endereço IP, guardado sob as condições da Google e não as nossas. Desative isso e nenhum contador registra nada."]],
      nl: [["De telling doet de studio met een eigen script, niet dat van een ander bedrijf: één regel per bezoek met de pagina, uw taal, de geschatte schermgrootte en de site vanwaar u kwam, weggeschreven zonder naam, zonder cookie en zonder IP-adres. Zet dit uit en er wordt helemaal niets vastgelegd.",
        "De telling doet de studio met een eigen script: één regel per bezoek met de pagina, uw taal, de geschatte schermgrootte en de site vanwaar u kwam, weggeschreven zonder naam, zonder cookie en zonder IP-adres. Dezelfde keuze staat ook Google Tag Manager toe, het eigen script van Google: het zet een cookie van Google en Google ziet uw IP-adres, bewaard onder de voorwaarden van Google en niet die van ons. Zet dit uit en geen enkele teller legt iets vast."]],
      it: [["Il conto lo fa lo script dello studio stesso, non quello di un'altra azienda: una riga per visita con la pagina, la tua lingua, la dimensione approssimativa dello schermo e il sito da cui vieni, salvata senza nome, senza cookie e senza indirizzo IP. Se lo disattivi, non viene registrato nulla.",
        "Il conto lo fa lo script dello studio stesso: una riga per visita con la pagina, la tua lingua, la dimensione approssimativa dello schermo e il sito da cui vieni, salvata senza nome, senza cookie e senza indirizzo IP. La stessa scelta consente anche a Google Tag Manager di funzionare, che è lo script di Google stessa: imposta un cookie di Google e Google vede il tuo indirizzo IP, conservato secondo le condizioni di Google e non le nostre. Se lo disattivi, nessun contatore registra nulla."]],
      hi: [["गिनती स्टूडियो की अपनी स्क्रिप्ट से होती है, किसी और कंपनी की नहीं: हर विज़िट की एक लाइन जिसमें पेज, आपकी भाषा, स्क्रीन का मोटा-मोटा आकार और आप किस साइट से आए — बिना नाम, बिना कुकी, बिना IP पते। इसे बंद कर दीजिए तो कुछ भी रिकॉर्ड नहीं होगा।",
        "गिनती स्टूडियो की अपनी स्क्रिप्ट से होती है: हर विज़िट की एक लाइन जिसमें पेज, आपकी भाषा, स्क्रीन का मोटा-मोटा आकार और आप किस साइट से आए — बिना नाम, बिना कुकी, बिना IP पते। यही विकल्प Google Tag Manager को भी चलने देता है, जो Google की अपनी स्क्रिप्ट है: यह Google की कुकी रखता है और Google आपका IP पता देखता है, जिसे Google की शर्तों के तहत रखा जाता है, हमारी नहीं। इसे बंद कर दीजिए तो कोई भी गिनती कुछ रिकॉर्ड नहीं करती।"]],
      fr: [["Ce comptage est le script du studio lui-même, et non celui d’une autre entreprise : une ligne par visite indiquant la page, votre langue, la taille approximative de votre écran et le site d’où vous venez, enregistrée sans nom, sans cookie et sans adresse IP. Désactivez cette option et rien n’est enregistré.",
        "Ce comptage est le script du studio lui-même : une ligne par visite indiquant la page, votre langue, la taille approximative de votre écran et le site d’où vous venez, enregistrée sans nom, sans cookie et sans adresse IP. Le même choix autorise aussi Google Tag Manager à fonctionner, qui est le script de Google elle-même : il dépose un cookie Google et Google voit votre adresse IP, conservée selon les conditions de Google et non les nôtres. Désactivez cette option et aucun compteur n’enregistre quoi que ce soit."]],
      es: [["El conteo lo hace el script del propio estudio, no el de otra empresa: una fila por visita con la página, tu idioma, el tamaño aproximado de tu pantalla y el sitio del que vienes, guardada sin nombre, sin cookie y sin dirección IP. Apaga esto y no se registra nada.",
        "El conteo lo hace el script del propio estudio: una fila por visita con la página, tu idioma, el tamaño aproximado de tu pantalla y el sitio del que vienes, guardada sin nombre, sin cookie y sin dirección IP. La misma elección también permite que se ejecute Google Tag Manager, que es el script de la propia Google: establece una cookie de Google y Google ve tu dirección IP, guardada bajo las condiciones de Google y no las nuestras. Apaga esto y ningún contador registra nada."]],
      de: [["Gezählt wird mit dem eigenen Skript des Studios, nicht mit dem eines anderen Unternehmens: ein Eintrag pro Besuch mit der Seite, Ihrer Sprache, der groben Bildschirmgröße und der Website, von der Sie kommen — ohne Namen, ohne Cookie und ohne IP-Adresse. Schalten Sie das aus, wird überhaupt nichts aufgezeichnet.",
        "Gezählt wird mit dem eigenen Skript des Studios: ein Eintrag pro Besuch mit der Seite, Ihrer Sprache, der groben Bildschirmgröße und der Website, von der Sie kommen — ohne Namen, ohne Cookie und ohne IP-Adresse. Dieselbe Wahl lässt auch Google Tag Manager laufen, das eigene Skript von Google: Es setzt ein Google-Cookie, und Google sieht Ihre IP-Adresse, gespeichert nach den Bedingungen von Google und nicht unseren. Schalten Sie das aus, zeichnet kein Zähler etwas auf."]],
      ar: [["العدّ يتم بسكربت الاستوديو نفسه لا بسكربت شركة أخرى: سطر لكل زيارة يحمل الصفحة، ولغتك، والحجم التقريبي لشاشتك، والموقع الذي قدمت منه، ويُحفظ بلا اسم وبلا ملف تعريف ارتباط وبلا عنوان IP. إذا أوقفت هذا فلا يُسجَّل أي شيء إطلاقًا.",
        "العدّ يتم بسكربت الاستوديو نفسه: سطر لكل زيارة يحمل الصفحة، ولغتك، والحجم التقريبي لشاشتك، والموقع الذي قدمت منه، ويُحفظ بلا اسم وبلا ملف تعريف ارتباط وبلا عنوان IP. الاختيار نفسه يسمح أيضًا بتشغيل Google Tag Manager، وهو سكربت جوجل نفسه: يزرع ملف تعريف ارتباط لجوجل وترى جوجل عنوان IP الخاص بك، ويُحفظ وفق شروط جوجل لا شروطنا. إذا أوقفت هذا فلا يسجِّل أي عدّاد شيئًا."]],
    },
  },
  {
    old: OLD_VISITS,
    now: () => htmlPara("privacy.html", "the studio counts its own page reads"),
    en: "The last sentence promised one counter; there are now two, and Google's names itself.",
    tr: {
      zh: [["拒绝「网站分析」这一类，就不会生成任何记录——被拒绝时计数器不运行。",
        "同一项许可也会让这些页面运行 Google 标签管理器，而那是 Google 自己的脚本：它会在您的浏览器中写入 Cookie，好让 Google 分辨这一次访问与下一次，并接收您的 IP 地址、所浏览的页面以及您来自哪个网站；这些由 Google 按它自己的条款保存，而不是我们的条款。拒绝「网站分析」这一类，两个计数器都不运行——无论我们的还是 Google 的，都不会生成任何记录。"]],
      tw: [["Sɛ wantum nsɛm nhwehwɛmu kuo no mma ɛnkɔ so a, wɔnsie nsɛm baako — kɔ a ɛkenkan nnipa no nso nnninnwuma.",
        "Saa kwan yi so nso ma Google Tag Manager yɛ adwuma wɔ saeki yi so, na ɛno yɛ Google ara script: ɛsie kuki wɔ wo browser mu ma Google ntumi mfa ɔfae yi mmuo ɔfae a di hae no, na ɛfa wo IP nɔma, page a wokan no ne saeki a wofiri so baa ha; Google sie ye fa ne mmara ase, ɛnyɛ yɛn ase. Sɛ wantum nsɛm nhwehwɛmu kuo no mma ɛnkɔ so a, nkenkan biara nnye adwuma — nsɛm baako nsie, yɛn deɛ anaa Google deɛ."]],
      sw: [["Kataa kundi la Uchambuzi na hakuna hata rekodi moja itakayoundwa — kiyahesabu hakiendeki kwa kukataa.",
        "Chaguo hilo hilo huruhusu Google Tag Manager kufanya kazi kwenye kurasa hizi, nayo ni skripti ya Google mwenyewe: inaweka kidakuzi kivinjari chako ili Google itoe ziara hii kwa nyingine, na hupokea anwani yako ya IP pamoja na ukurasa na tovuti uliyotoka; Google huhifadhi hayo kwa masharti yake mwenyewe si yetu. Kataa kundi la Uchambuzi na kihesabu chote hakiendi — hakuna rekodi itakayoundwa, yetu wala ya Google."]],
      ru: [["Откажите категории «Аналитика», и не будет создано ни одной записи — счётчик при отказе не работает.",
        "Это же согласие разрешает на этих страницах работать Google Tag Manager — это скрипт самой Google: он устанавливает cookie в вашем браузере, чтобы Google отличала один визит от другого, и получает ваш IP-адрес вместе со страницей и сайтом, откуда вы пришли; Google хранит это на своих условиях, а не на наших. Откажите категории «Аналитика», и ни один счётчик не запустится — не будет создано ни одной записи, ни нашей, ни Google."]],
      pt: [["Rejeite a categoria Analíticos e nenhum registro é feito — a contagem não roda com uma recusa.",
        "A mesma escolha também deixa o Google Tag Manager funcionar nestas páginas, e esse é o script da própria Google: ele grava um cookie no seu navegador para que a Google distinga esta visita da próxima, e recebe o seu endereço IP junto com a página e o site de onde você veio; a Google guarda isso sob as condições dela, não as nossas. Rejeite a categoria Analíticos e nenhum dos contadores roda — nenhum registro é feito, nem o nosso nem o da Google."]],
      nl: [["Weiger je het onderdeel Analytica, dan wordt er geen enkel record gemaakt — de teller draait niet als je weigert.",
        "Dezelfde keuze staat ook Google Tag Manager toe op deze pagina's, en dat is het eigen script van Google: het zet een cookie in je browser zodat Google dit bezoek van het volgende kan onderscheiden, en het krijgt je IP-adres samen met de pagina en de site vanwaar je kwam; Google bewaart dat onder haar eigen voorwaarden, niet de onze. Weiger je het onderdeel Analytica, dan draait geen enkele teller — er wordt geen enkel record gemaakt, noch het onze noch dat van Google."]],
      it: [["Rifiuta la categoria Analitici e non viene creato nemmeno un record — il contatore non gira con un rifiuto.",
        "La stessa scelta consente anche a Google Tag Manager di funzionare su queste pagine, ed è lo script di Google stessa: imposta un cookie nel tuo browser così Google distingue questa visita dalla successiva, e riceve il tuo indirizzo IP insieme alla pagina e al sito da cui vieni; Google lo conserva secondo le proprie condizioni, non le nostre. Rifiuta la categoria Analitici e nessun contatore gira — non viene creato alcun record, né nostro né di Google."]],
      hi: [["एनालिटिक्स श्रेणी को मना कीजिए तो एक भी रिकॉर्ड नहीं बनेगा — इनकार पर काउंटर नहीं चलता।",
        "यही विकल्प इन पन्नों पर Google Tag Manager को भी चलने देता है, जो Google की अपनी स्क्रिप्ट है: यह आपके ब्राउज़र में एक कुकी रखता है ताकि Google इस विज़िट को अगली से पहचान सके, और यह पेज व आप किस साइट से आए इसके साथ आपका IP पता भी पाता है; Google इसे अपनी शर्तों के तहत रखती है, हमारी नहीं। एनालिटिक्स श्रेणी को मना कीजिए तो कोई भी काउंटर नहीं चलता — एक भी रिकॉर्ड नहीं बनेगा, न हमारा न गूगल का।"]],
      fr: [["Refusez la catégorie Analyse et pas un seul enregistrement n’est fait — le compteur ne tourne pas sur un refus.",
        "Le même choix autorise aussi Google Tag Manager à fonctionner sur ces pages, et c'est le script de Google elle-même : il dépose un cookie dans votre navigateur pour que Google distingue cette visite de la suivante, et il reçoit votre adresse IP avec la page et le site d'où vous venez ; Google les conserve selon ses propres conditions, et non les nôtres. Refusez la catégorie Analyse et aucun compteur ne tourne — pas un seul enregistrement n'est fait, ni le nôtre ni celui de Google."]],
      es: [["Rechaza la categoría Analítica y no se hace ni un registro: el contador no funciona con una negativa.",
        "La misma elección también permite que Google Tag Manager se ejecute en estas páginas, y ese es el script de la propia Google: establece una cookie en tu navegador para que Google distinga esta visita de la siguiente, y recibe tu dirección IP junto con la página y el sitio del que vienes; Google lo guarda bajo sus propias condiciones, no las nuestras. Rechaza la categoría Analítica y ningún contador funciona: no se hace ni un registro, ni el nuestro ni el de Google."]],
      de: [["Lehnen Sie die Kategorie Analyse ab, entsteht kein einziger Eintrag — der Zähler läuft bei einer Ablehnung nicht.",
        "Dieselbe Wahl lässt auf diesen Seiten auch Google Tag Manager laufen, und das ist das eigene Skript von Google: Es setzt ein Cookie in Ihrem Browser, damit Google diesen Besuch vom nächsten unterscheidet, und es erhält Ihre IP-Adresse zusammen mit der Seite und der Website, von der Sie kommen; Google speichert das nach seinen eigenen Bedingungen, nicht nach unseren. Lehnen Sie die Kategorie Analyse ab, läuft kein Zähler — es entsteht kein einziger Eintrag, weder unserer noch der von Google."]],
      ar: [["ارفض فئة «التحليلات» ولا يُنشأ أي سجل — العادّ لا يعمل عند الرفض.",
        "الاختيار نفسه يسمح أيضًا بتشغيل Google Tag Manager على هذه الصفحات، وهو سكربت جوجل نفسه: يزرع ملف تعريف ارتباط في متصفحك لتفرّق جوجل بين هذه الزيارة والتي تليها، ويصل إليه عنوان IP الخاص بك مع الصفحة والموقع الذي قدمت منه؛ وتحتفظ جوجل بذلك وفق شروطها هي لا شروطنا. ارفض فئة «التحليلات» فلا يعمل أي عدّاد — ولا يُنشأ أي سجل، لا سجلنا ولا سجل جوجل."]],
    },
  },
  {
    old: OLD_STORE,
    now: () => htmlPara("privacy.html", "This site saves a few small things"),
    en: "Google's cookie is stored on this device too, so the list has to say so.",
    tr: {
      zh: [["这些都不是广告 Cookie，", "若你允许网站分析，还会多出一个属于 Google 而非我们的 Cookie，用来让 Google 认出同一个浏览器。这些都不是广告 Cookie，"]],
      tw: [["Biribiara nni hɔ a ɛyɛ advertising cookie,", "Sɛ wobu Analytics mu a, kuki foforɔ bɛba ho a ɛyɛ Google deɛ, a ɛma Google hunu saa browser yi bio. Biribiara nni hɔ a ɛyɛ advertising cookie,"]],
      sw: [["Hakuna ya hayo ambayo ni kidakuzi cha matangazo,", "Ukiruhusu Uchambuzi, kidakuzi cha Google chenyewe huongezeka hapa ili kitoe kivinjari chako mara ijayo. Hakuna ya hayo ambayo ni kidakuzi cha matangazo,"]],
      ru: [["Ничто из этого не является рекламной cookie,", "Если вы разрешите «Аналитику», добавится cookie самой Google — чтобы узнавать тот же браузер при следующем визите. Ничто из этого не является рекламной cookie,"]],
      pt: [["Nenhuma delas é cookie publicitária,", "Se permitir Analíticos, junta-se um cookie da própria Google, para reconhecer o mesmo navegador numa visita futura. Nenhuma delas é cookie publicitária,"]],
      nl: [["Geen daarvan is een advertentiecookie,", "Als je Analytics toestaat komt er nog een cookie van Google zelf bij, om dezelfde browser bij een volgend bezoek te herkennen. Geen daarvan is een advertentiecookie,"]],
      it: [["Nessuno di questi è un cookie pubblicitario", "Se consenti Analitici se ne aggiunge uno di Google stessa, che serve a riconoscere lo stesso browser a una visita successiva. Nessuno di questi è un cookie pubblicitario"]],
      hi: [["इनमें से कोई भी विज्ञापन कुकी नहीं है,", "एनालिटिक्स की मंज़ूरी देने पर गूगल की अपनी एक कुकी भी जुड़ जाती है, ताकि वह अगले विज़िट में वही ब्राउज़र पहचान ले। इनमें से कोई भी विज्ञापन कुकी नहीं है,"]],
      fr: [["Aucun d'eux n'est un cookie publicitaire", "Si vous autorisez Analyse, un cookie de Google elle-même s'y ajoute, pour reconnaître le même navigateur lors d'une visite suivante. Aucun d'eux n'est un cookie publicitaire"]],
      es: [["Ninguna de ellas es una cookie publicitaria", "Si permites Analítica se añade una cookie de la propia Google, para reconocer el mismo navegador en una visita futura. Ninguna de ellas es una cookie publicitaria"]],
      de: [["Keines davon ist ein Werbe-Cookie,", "Wenn Sie Analyse erlauben, kommt ein Cookie von Google selbst hinzu, damit Google denselben Browser beim nächsten Besuch wiedererkennt. Keines davon ist ein Werbe-Cookie,"]],
      ar: [["لا شيء منها ملف تعريف ارتباط إعلاني", "إذا سمحت بالتحليلات أُضيف ملف تعريف ارتباط لجوجل نفسها، حتى يتعرّف على المتصفح نفسه في زيارة لاحقة. لا شيء منها ملف تعريف ارتباط إعلاني"]],
    },
  },
  {
    old: OLD_LIST,
    now: () => htmlPara("security.html", "adds Google's own measurement cookie"),
    en: "An absolute claim about a finite list.",
    tr: {
      zh: [["就是全部这些,您随时可以在浏览器里查看或清除。", "若您允许网站分析，Google 自己的测量 Cookie 也会加入其中，可在 Cookie 偏好窗口里拒绝它。您随时可以在浏览器里查看或清除所有这些。"]],
      tw: [["Neɛn nyinaa na ɛwɔ hɔ, na wobɛtumi ahwɛ anaa ayi mu afi wo browser mu berɛ biara.", "Sɛ wobu Analytics mu a, Google nkenkan kuki nso ba ho, na wobɛtumi atɛm no wɔ Cookie paadiboa no mu. Wobɛtumi ahwɛ anaa ayi mu nyinaa afi wo browser mu berɛ biara."]],
      sw: [["Hiyo ndio orodha yote, na unaweza kuiangalia au kuitaka kwenye kivinjari chako wakati wowote.", "Ukiruhusu Uchambuzi, kidakuzi cha kipimo cha Google huongezeka, na unaweza kulikataa katika dirisha la Mapendeleo ya Vidakuzi. Unaweza kuiangalia au kufuta yote kwenye kivinjari chako wakati wowote."]],
      ru: [["Это весь список, и вы можете в любой момент осмотреть его или очистить в браузере.", "Если вы разрешите «Аналитику», добавится измерительная cookie самой Google; запретить её можно в окне настроек cookie. Весь этот список вы можете в любой момент осмотреть или очистить в браузере."]],
      pt: [["Essa é toda a lista, e pode inspeccioná-la ou limpá-la no navegador a qualquer momento.", "Se permitir Analíticos, junta-se uma cookie de medição da própria Google, que pode recusar na janela Preferências de cookies. Pode inspecionar ou limpar tudo isso no navegador a qualquer momento."]],
      nl: [["Dat is de hele lijst, en je kunt hem op elk moment in je browser bekijken of wissen.", "Als je Analytics toestaat komt daar een meetcookie van Google zelf bij, die je kunt weigeren in het venster Cookie-voorkeuren. Je kunt al deze op elk moment in je browser bekijken of wissen."]],
      it: [["Questa è tutta la lista, e puoi ispezionarla o svuotarla nel browser in qualsiasi momento.", "Se consenti Analitici si aggiunge un cookie di misurazione di Google stessa, che puoi rifiutare nella finestra Preferenze cookie. Puoi ispezionare o cancellare ogni elemento nel browser in qualsiasi momento."]],
      hi: [["यही पूरी सूची है, और आप इसे किसी भी समय अपने ब्राउज़र में देख या मिटा सकते हैं।", "एनालिटिक्स की मंज़ूरी देने पर गूगल की अपनी मापन कुकी भी जुड़ जाती है, जिसे आप कुकी पसंद खिड़की से रोक सकते हैं। यह सब आप कभी भी अपने ब्राउज़र में देख या मिटा सकते हैं।"]],
      fr: [["C'est toute la liste, et vous pouvez l'inspecter ou l'effacer dans votre navigateur à tout moment.", "Si vous autorisez Analyse, un cookie de mesure de Google elle-même s'ajoute, que vous pouvez refuser dans la fenêtre Préférences cookies. Vous pouvez tout inspecter ou effacer dans votre navigateur à tout moment."]],
      es: [["Esa es toda la lista, y puedes revisarla o borrarla en tu navegador en cualquier momento.", "Si permites Analítica se añade una cookie de medición de la propia Google, que puedes rechazar en la ventana Preferencias de cookies. Puedes revisar o borrar todo ello en tu navegador en cualquier momento."]],
      de: [["Das ist die ganze Liste, und Sie können sie jederzeit im Browser ansehen oder löschen.", "Wenn Sie Analyse erlauben, kommt ein Mess-Cookie von Google selbst hinzu, das Sie im Fenster Cookie-Einstellungen ablehnen können. Sie können alle diese Einträge jederzeit im Browser ansehen oder löschen."]],
      ar: [["هذه القائمة كلها، ويمكنك فحصها أو مسحها في متصفحك في أي وقت.", "إذا سمحت بالتحليلات أُضيف ملف تعريف ارتباط للقياس من جوجل نفسها، ويمكنك رفضه في نافذة «تفضيلات ملفات تعريف الارتباط». يمكنك فحص كل ذلك أو مسحه في متصفحك في أي وقت."]],
    },
  },
];

/* Insert where code-unit order puts it, so the twelve stay one order and the six sanctioned
   descents (tests/help-feedback.test.mjs) are neither created nor removed. */
function resorted(keys, before, after) {
  const out = keys.filter((k) => k !== before);
  const i = out.findIndex((k) => k > after);
  out.splice(i < 0 ? out.length : i, 0, after);
  return out;
}

const errors = [];
const plans = [];

for (const ch of CHANGES) {
  let now;
  try { now = ch.now(); } catch (e) { errors.push(e.message); continue; }
  if (now === ch.old) { errors.push(`no change in the source for "${ch.old.slice(0, 46)}…"`); continue; }
  const values = {};
  for (const code of FULL) {
    const dict = JSON.parse(src(`i18n/${code}.json`));
    if (!(ch.old in dict)) { errors.push(`${code}: the old key is not in this dictionary`); continue; }
    if (ch.old !== ch.tr[code] && !ch.tr[code]) { errors.push(`${code}: no translation edit supplied`); continue; }
    let v = dict[ch.old];
    for (const [find, repl] of ch.tr[code]) {
      const at = v.indexOf(find);
      if (at < 0) { errors.push(`${code}: anchor not found — ${find.slice(0, 46)}…`); continue; }
      if (v.indexOf(find, at + 1) > -1) { errors.push(`${code}: anchor appears twice — ${find.slice(0, 46)}…`); continue; }
      v = v.slice(0, at) + repl + v.slice(at + find.length);
    }
    if (v === dict[ch.old]) { errors.push(`${code}: the edits changed nothing`); continue; }
    values[code] = v;
  }
  if (Object.keys(values).length !== FULL.length) continue;
  plans.push({ ...ch, now, values });
}

if (errors.length) {
  console.log("Refused to rewrite the dictionaries:");
  for (const e of errors) console.log("  " + e);
  process.exit(1);
}

for (const code of FULL) {
  const file = `i18n/${code}.json`;
  const dict = JSON.parse(src(file));
  const keys = Object.keys(dict);
  const base = keys.filter((k) => !plans.some((p) => p.old === k));
  let next = [...base];
  for (const p of plans) {
    next = resorted(next, p.old, p.now);
  }
  const out = {};
  const moved = new Map(plans.map((p) => [p.now, p.values[code]]));
  for (const k of next) out[k] = moved.has(k) ? moved.get(k) : dict[k];
  const orders = next.join(" ");
  if (!CHECK) writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
  console.log(`${CHECK ? "would write" : "wrote"}  ${file}  ${Object.keys(out).length} keys`);
  for (const p of plans) if (!out[p.now]) console.log(`  *** ${code}: new key holds no value`);
  const descents = [];
  for (let i = 1; i < next.length; i++) if (next[i - 1] >= next[i]) descents.push(next[i]);
  if (descents.length !== KNOWN_UNSORTED) console.log(`  *** ${code}: ${descents.length} descents, expected ${KNOWN_UNSORTED}`);
  if (code === FULL[0]) globalThis.__ref = orders; else if (orders !== globalThis.__ref) console.log(`  *** ${code}: key order no longer matches ${FULL[0]}`);
}

if (CHECK) console.log(`\n${plans.length} keys would move, ${plans.length * FULL.length} values rewritten across ${FULL.length} dictionaries.`);
