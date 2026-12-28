/*
  Re-key the four privacy paragraphs that stopped matching the dictionaries.

  Each of these sentences was edited on the page — the vision note added to what the chat keeps, the
  SMS provider moved off "configured by Supabase" to the studio's own account, the star ratings added
  to what gets deleted, and the help-page feedback paragraph rewritten from "was that useful?" to the
  one-to-five stars the form actually asks. The English source string IS the dictionary key, so every
  edit silently orphaned its translation: the paragraph renders English in all twelve languages while
  the dictionary files stay valid, the same length, and green.

  Nothing here re-translates the parts a reader already trusted. Where a paragraph only grew, the
  reviewed value is kept and the new sentence is appended. Where one sentence changed its meaning,
  only that sentence is replaced, inside the existing value. The help-page paragraph is the one
  exception: it was rewritten whole, so it is written whole, and the retired key is removed with it.

    node tools/legalkeys694.mjs          # apply
    node tools/legalkeys694.mjs --check  # report only
*/
import { readFileSync, writeFileSync } from "node:fs";

const CHECK = process.argv.includes("--check");
const ALL = ["zh", "tw", "sw", "ru", "pt", "nl", "it", "hi", "fr", "es", "de", "ar"];
const KNOWN_UNSORTED = 6;
const src = (p) => readFileSync(p, "utf8");

/* Keys come out of the page that publishes them. A restated literal would let a drifted paragraph
   keep its old key and pass this file while rendering English. */
function para(file, opening) {
  const lines = src(file).split("\n").filter((l) => l.includes(opening));
  if (lines.length !== 1) throw new Error(`${file}: "${opening.slice(0, 40)}" matched ${lines.length} lines, want 1`);
  const m = lines[0].match(/<p>([\s\S]*)<\/p>/);
  if (!m) throw new Error(`${file}: not a single-line <p>`);
  if (/<[a-z]/i.test(m[1])) throw new Error(`${file}: holds inline markup, which splits the text node`);
  return m[1].replace(/&amp;/g, "&").replace(/&mdash;/g, "—").replace(/&ndash;/g, "–")
    .replace(/&times;/g, "×").replace(/&ldquo;/g, "“").replace(/&rdquo;/g, "”")
    .replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").trim();
}

const KEEP = para("privacy.html", "The contact form, the quote question in the corner");
const FEED = para("privacy.html", "The help page doubles as a feedback form");
const GOES = para("privacy.html", "Form submissions are relayed to our email by FormSubmit");
const DEL  = para("privacy.html", "Email us from the address on your account");

/* Opening 45 characters of the stale key each live paragraph is orphaned from. */
const STALE = {
  [KEEP]: "The contact form, the quote question in the corner of the page, the chat assist".slice(0, 45),
  [GOES]: "Form submissions are relayed to our email by Form".slice(0, 45),
  [DEL]: "Email us from the address on your account and we w".slice(0, 45),
  [FEED]: "The help page also takes feedback: one question, w".slice(0, 45),
};

/* Appended to the end of the existing value: what the chat now says about attachments. */
const KEEP_TAIL = {
  zh: "当您在聊天中附上图片或文档时，助手会分析它，以识别主题、风格和用途，并可能推荐目录中相符的作品，或给出价格估算——该文件由我们的人工智能服务商处理，并在回复生成后立即从其服务器上删除。",
  tw: "Sɛ wode mfonini anaa agyerɛwdeɛ bi ka chat no ho a, ɔboafo no hwɛ mu mu hu nea ɛfa ho, ne sɛn wɔayɛ no ne ne botaeɛ, na ɔbɛtumi akyerɛ nneɛma a ɛhyɛ ho wɔ catalog mu anaa ɔde bosea susudua aba — yɛn AI mmoafo na wɔhwɛ saa fael no so, na wɔyizi firii wɔn server so ara pɛ a wɔwiee akaekyerɛ no.",
  sw: "Ukipakia picha au nyaraka kwenye gumzo, msaidizi huichunguza ili kutambua mada, mtindo na lengo, na anaweza kupendekeza bidhaa zinazolingana katika katalogi au kutoa makadirio ya bei — faili husindikwa na mtoa huduma wetu wa AI kisha hufutwa kwenye seva zao mara tu jibu linapowazwa.",
  ru: "Если вы прикладываете к чату изображение или документ, ассистент разбирает его, чтобы определить тему, стиль и назначение, и может предложить подходящие работы из каталога или оценить стоимость — файл обрабатывается нашим поставщиком ИИ и удаляется с его серверов сразу после подготовки ответа.",
  pt: "Quando você anexa uma imagem ou um documento ao chat, o assistente o analisa para identificar o assunto, o estilo e o objetivo, e pode sugerir itens equivalentes do catálogo ou dar uma estimativa de preço — o arquivo é processado pelo nosso provedor de IA e depois excluído dos servidores deles assim que a resposta é gerada.",
  nl: "Als je een afbeelding of document bij de chat voegt, analyseert de assistent die om het onderwerp, de stijl en het doel te herkennen, en kan hij passende items uit de catalogus voorstellen of een prijsindicatie geven — het bestand wordt verwerkt door onze AI-provider en meteen na het genereren van het antwoord van hun servers verwijderd.",
  it: "Quando alleghi un'immagine o un documento alla chat, l'assistente lo analizza per identificare soggetto, stile e scopo, e può suggerire voci del catalogo corrispondenti o fornire una stima di prezzo — il file viene elaborato dal nostro fornitore di IA e poi cancellato dai loro server subito dopo che la risposta è stata generata.",
  hi: "जब आप चैट में कोई छवि या दस्तावेज़ जोड़ते हैं, तो सहायक उसे पढ़कर विषय, शैली और उद्देश्य पहचानता है, और शायद सुमेलित कैटलॉग रचनाएँ सुझाए या कीमत का अनुमान दे — फ़ाइल हमारे AI प्रदाता द्वारा संसाधित होती है और उत्तर बनने के तुरंत बाद उनकी सर्वर से हटा दी जाती है।",
  fr: "Lorsque vous joignez une image ou un document à la discussion, l'assistant l'analyse pour en identifier le sujet, le style et l'objectif, et peut proposer des réalisations correspondantes du catalogue ou estimer un tarif — le fichier est traité par notre fournisseur d'IA puis supprimé de ses serveurs dès que la réponse est générée.",
  es: "Cuando adjuntas una imagen o un documento al chat, el asistente lo analiza para identificar el tema, el estilo y el propósito, y puede sugerir trabajos del catálogo que encajen o darte un precio estimado — el archivo lo procesa nuestro proveedor de IA y lo elimina de sus servidores en cuanto se genera la respuesta.",
  de: "Wenn Sie dem Chat ein Bild oder Dokument beifügen, wertet der Assistent es aus, um Motiv, Stil und Zweck zu erkennen, und kann passende Arbeiten aus dem Katalog vorschlagen oder eine Preisschätzung abgeben — die Datei wird von unserem KI-Anbieter verarbeitet und unmittelbar nach der Antwort von dessen Servern gelöscht.",
  ar: "حين ترفق صورةً أو مستندًا بالمحادثة، يحلّلها المساعد لتحديد الموضوع والأسلوب والغرض، وقد يقترح أعمالًا مطابقة من الكتالوج أو يقدّر سعرًا — تُعالَج الملف لدى مزوّد الذكاء الاصطناعي الذي نستخدمه ثم يُحذف من خوادمه فور توليد الرد.",
};

/* The SMS clause, replaced in place. `from` is a fragment that only the old sentence contains, and
   the span runs from the start of that sentence to its terminator. */
const SMS = {
  zh: { hit: "短信通过", text: "短信由工作室自己账户下的独立短信服务商发送。" },
  tw: { hit: "SMS no fa mmoa", text: "SMS no fa mmoa a ɔwɔ nʼara account so a studio no ara na ɔdi so dwuma na ɛba." },
  sw: { hit: "Miujumbe ya SMS", text: "Ujumbe wa SMS hutumwa na mtoa huduma wa SMS aliye huru chini ya akaunti ya studio mwenyewe." },
  ru: { hit: "SMS доставляет", text: "SMS доставляет отдельный SMS-провайдер, подключённый на аккаунте самой студии." },
  pt: { hit: "As mensagens de texto são enviadas pelo fornecedor", text: "As mensagens de texto são enviadas por um fornecedor de SMS independente, na conta do próprio estúdio." },
  nl: { hit: "Tekstberichten gaan via", text: "Tekstberichten gaan via een losse sms-provider op de eigen account van de studio." },
  it: { hit: "Gli SMS partono con il fornitore", text: "Gli SMS partono con un fornitore di SMS indipendente, sull'account dello studio stesso." },
  hi: { hit: "SMS उन SMS प्रोवाइडर", text: "SMS एक अलग SMS प्रोवाइडर के ज़रिए जाते हैं, जिसका खाता स्टूडियो का अपना है।" },
  fr: { hit: "Les SMS passent par", text: "Les SMS passent par un fournisseur de SMS indépendant, sur le compte du studio lui-même." },
  es: { hit: "Los mensajes de texto se envían mediante", text: "Los mensajes de texto se envían mediante un proveedor de SMS independiente, con la cuenta del propio estudio." },
  de: { hit: "Textnachrichten liefert", text: "Textnachrichten liefert ein eigener SMS-Anbieter über das Konto des Studios." },
  ar: { hit: "تُسلَّم الرسائل النصية", text: "تُسلَّم الرسائل النصية عن طريق مزوّد رسائل نصية مستقل، على حساب الاستوديو نفسه." },
};

/* Appended to the deletion paragraph: what happens to a rating. */
const DEL_TAIL = {
  zh: "星级评价及其附言，连同一起填写的号码，也按同样的方式删除。",
  tw: "Mmarande a wobu ne asɛm a wokaa ka ho, ne nɔma a wotomaee ne wɔn nyinaa, wɔyizi saa kwan no ara so.",
  sw: "Ukadiriaji wa nyota na maelezo yake, pamoja na nambari uliyoandika nazo, hufutwa kwa njia ileile.",
  ru: "Звёздная оценка с комментарием и указанный вместе с ними номер удаляются так же.",
  pt: "A avaliação em estrelas e a respetiva nota, bem como o número digitado junto delas, são removidos da mesma forma.",
  nl: "Een sterrenbeoordeling met de notitie erbij en het nummer dat je daar typte worden op dezelfde manier verwijderd.",
  it: "La valutazione a stelle e la relativa nota, insieme al numero scritto con esse, vengono rimosse nello stesso modo.",
  hi: "स्टार रेटिंग और उसके साथ लिखा नोट, तथा उनके साथ टाइप किया नंबर — इन्हें भी इसी तरह हटा दिया जाता है।",
  fr: "Une note en étoiles et le commentaire qui l'accompagne, ainsi que le numéro saisi avec eux, sont supprimés de la même façon.",
  es: "Una valoración por estrellas y su nota, y el número escrito junto a ellas, se eliminan de la misma manera.",
  de: "Eine Sternenbewertung samt Notiz und die dazu eingegebene Nummer werden auf dieselbe Weise gelöscht.",
  ar: "وتُزال تقييمُ النجوم وملاحظته، والرقمُ المكتوب معه، بالأسلوب نفسه.",
};

/* The help-page paragraph was rewritten whole, so it is written whole. */
const FEED_VAL = {
  zh: "「帮助」页同时也是一份反馈表：它请您为每一条回答从一星到五星打个分，可以附一句说明；如果您希望收到回复，也可以留下 WhatsApp 号码。我们保留星级、您的说明、所评价的那条回答、当时的页面和您正在阅读的语言，您输入的号码（与可直接拨打的形式并列），还有一个词，用来记录关于这次评价的短信是否到达了工作室。那个短信本身只写明评分和回答——绝不含您说的内容，也绝不含您的号码。这一切都存放在工作室自己的数据库里，别处没有；我们读它，只是为了决定该重写哪些回答。",
  tw: "Mmoa page no yɛ feedback form nso: ɛsrɛ wo sɛ wobu akaekyerɛ biara mmarande nkyɛnkyɛn 1 kɔsi 5, na wotumi kaa ho asɛm, na sɛ wopɛ mmuae a, wotumi gyae wo WhatsApp nɔma. Yɛsie mmarande no, wo asɛm a wokaa, akaekyerɛ a wobu no, page no, kasa a na worekenkan no, ne nɔma a wotomaee ne nea wɔfa so bɔ no, na asɛm baako a ɛkyerɛ sɛ yɛn SMS no duuu studio nkyɛn anaa ɛnnkɔ wɔ saa bubea no ho. SMS a yɛto no no kyerɛ nkyɛnkyɛn ne akaekyerɛ no ara — ɛnkyerɛ wo nsɛm, ɛnkyerɛ wo nɔma. Sɛyɛ no nyinaa wɔ studio no ara wɔn database mu, ɛnkɔ baabiara, na yɛkenkan no na yehu akaekyerɛ a ɛsɛ sɛ yɛsan yɛ no foforɔ.",
  sw: "Ukurasa wa Msaada pia ni fomu ya maoni: hukupa nyota moja hadi tano kila jibu, ukiweza kuongeza maelezo na nambari ya WhatsApp kama ungependaka kujibiwa. huhifadhi nyota, maelezo yako, jibu ulilopima, ukurasa na lugha uliyokuwa ukisoma, nambari kama ulivyoandika pamoja na nambari ya kuipigia simu, na neno linalorekodi kama ujumbe wetu wa SMS ulifika studio kuhusu ukipimo huo. Ujumbe wenyewe hutaja alama na jibu tu — hauwezi maneno yako wala nambari yako. Yote yapo katika hifadhidata ya studio mwenyewe pekee, na husomwa ili kujua ni majibu yapo yanahitaji kuandikwa upya.",
  ru: "Страница «Справка» заодно служит формой обратной связи: она просит оценить каждый ответ от одной до пяти звёзд, можно добавить комментарий и номер WhatsApp, если вы ждёте ответа. Мы храним звёзды, ваш комментарий, оценённый ответ, страницу и язык, который вы читали, номер так, как вы его ввели, рядом с номером для набора, и одно слово о том, дошло ли наше сообщение до студии по поводу этой оценки. Само сообщение называет только оценку и ответ — ни ваших слов, ни вашего номера. Всё это лежит только в базе самой студии и больше нигде, и читается лишь затем, чтобы понять, какие ответы стоит переписать.",
  pt: "A página Ajuda também serve de formulário de feedback: pede que você avalie cada resposta de uma a cinco estrelas, com uma nota opcional e um número de WhatsApp se quiser receber resposta. Guardamos as estrelas, a sua nota, a resposta avaliada, a página e o idioma que você lia, o número como você o digitou ao lado da forma de marcá-lo, e uma palavra registrando se o nosso SMS chegou ao estúdio sobre aquela avaliação. A mensagem em si cita apenas a pontuação e a resposta — nunca as suas palavras e nunca seu número. Tudo fica no banco de dados do próprio estúdio e em mais lugar nenhum, e é lido para decidir quais respostas reescrever.",
  nl: "De Helppagina is ook een feedbackformulier: elke beoordeling vraag je van een tot vijf sterren, met een notitie die je mag toevoegen en een WhatsApp-nummer als je een antwoord wilt. We bewaren de sterren, je notitie, het beoordeelde antwoord, de pagina en de taal die je las, het nummer zoals jij het typte naast de vorm om het te kiezen, en één woord dat bij die beoordeling bijhoudt of onze sms de studio bereikte. Het bericht zelf noemt alleen het cijfer en het antwoord — nooit jouw woorden en nooit jouw nummer. Alles staat in de eigen database van de studio en nergens anders, en het wordt gelezen om te bepalen welke antwoorden herschreven moeten worden.",
  it: "La pagina Guida serve anche da modulo di feedback: ti chiede di valutare ogni risposta da una a cinque stelle, con una nota facoltativa e un numero WhatsApp se vuoi una risposta. Conserviamo le stelle, la tua nota, la risposta valutata, la pagina e la lingua che leggevi, il numero come l'hai scritto accanto alla forma componibile, e una parola che registra se il nostro SMS ha raggiunto lo studio per quella valutazione. Il messaggio in sé indica solo il punteggio e la risposta — mai le tue parole e mai il tuo numero. Tutto resta nel database dello studio e da nessun'altra parte, e si legge per decidere quali risposte riscrivere.",
  hi: "सहायता पन्ना एक फ़ीडबैक फ़ॉर्म भी है: यह हर उत्तर को एक से पाँच सितारों से आँकने को कहता है; आप चाहे तो टिप्पणी जोड़ सकते हैं और यदि जवाब चाहिए तो WhatsApp नंबर दे सकते हैं। हम सितारे, आपकी टिप्पणी, आँका गया उत्तर, वह पन्ना और जिस भाषा में आप पढ़ रहे थे, आपके टाइप किया नंबर (और उसकी डायल करने योग्य शक्ल), और एक शब्द यह दर्ज करने को कि उस आँकने पर हमारा संदेश स्टूडियो तक पहुँचा या नहीं — सब रखते हैं। संदेश खुद सिर्फ स्कोर और उत्तर का नाम लेता है — न आपका कहना, न आपका नंबर। यह सब स्टूडियो के अपने डेटाबेस में ही रहता है, कहीं और नहीं, और इसे पढ़ने का काम यही तय करना है कि कौन-से उत्तर दोबारा लिखने हैं।",
  fr: "La page Aide sert aussi de formulaire d'avis : elle vous invite à noter chaque réponse de une à cinq étoiles, avec une note facultative et un numéro WhatsApp si vous souhaitez une réponse. Nous conservons les étoiles, votre note, la réponse évaluée, la page et la langue que vous lisiez, le numéro tel que vous l'avez saisi à côté de sa forme à composer, et un mot indiquant si notre SMS est parvenu au studio pour cette évaluation. Le message, lui, ne cite que la note et la réponse — jamais vos mots, jamais votre numéro. Tout reste dans la base de données du studio, nulle part ailleurs, et cela se lit pour décider quelles réponses réécrire.",
  es: "La página Ayuda también es un formulario de comentarios: te pide valorar cada respuesta de una a cinco estrellas, con una nota opcional y un número de WhatsApp si quieres que te respondamos. Guardamos las estrellas, tu nota, la respuesta valorada, la página y el idioma que leías, el número tal como lo escribiste junto a su forma marcable, y una palabra que registra si nuestro mensaje llegó al estudio por esa valoración. El mensaje en sí solo menciona la puntuación y la respuesta — nunca tus palabras ni tu número. Todo vive en la base de datos del propio estudio y en ningún otro sitio, y se lee para decidir qué respuestas reescribir.",
  de: "Die Hilfeseite ist zugleich ein Feedback-Formular: Sie werden gebeten, jede Antwort mit ein bis fünf Sternen zu bewerten, optional mit Notiz und einer WhatsApp-Nummer, falls Sie eine Antwort wünschen. Wir speichern die Sterne, Ihre Notiz, die bewertete Antwort, die Seite und die Sprache, die Sie gelesen haben, die Nummer so, wie Sie sie neben der wählbaren Form eingegeben haben, und ein Wort dazu, ob unsere Nachricht zu dieser Bewertung das Studio erreicht hat. Die Nachricht selbst nennt nur Punktzahl und Antwort — nie Ihre Worte und nie Ihre Nummer. All das liegt allein in der Datenbank des Studios und wird gelesen, um zu entscheiden, welche Antworten neu geschrieben werden.",
  ar: "صفحة «مساعدة» هي أيضًا نموذج تقييم: تطلب منك تصنيف كل إجابة من نجمة إلى خمس، مع ملاحظة اختيارية ورقم واتساب إن أردت ردًّا. نحفظ النجومَ وملاحظتَك والإجابةَ التي صنّفتها والصفحةَ واللغةَ التي كنت تقرأها، والرقمَ كما كتبته إلى جوار صيغته القابلة للطلب، وكلمةً تسجّل هل بلغت رسالتُنا الاستوديو بشأن ذلك التصنيف. الرسالة نفسها لا تذكر إلا الدرجةَ والإجابةَ — لا كلماتك ولا رقمك. كله في قاعدة بيانات الاستوديو نفسه ولا مكان آخر، ويُقرأ ليُقرر أيّ الإجابات يُعاد كتابتها.",
};

/* Each rewritten feedback value has to keep naming the two facts the paragraph exists to state:
   how many stars the form offers and where a reply is asked for. Ten of the twelve write the number
   in words, so a digit test would fail a correct translation. */
const FEED_MUST = {
  zh: ["五星", "WhatsApp"], tw: ["5", "WhatsApp"], sw: ["tano", "WhatsApp"],
  ru: ["пяти", "WhatsApp"], pt: ["cinco", "WhatsApp"], nl: ["vijf", "WhatsApp"],
  it: ["cinque", "WhatsApp"], hi: ["पाँच", "WhatsApp"], fr: ["cinq", "WhatsApp"],
  es: ["cinco", "WhatsApp"], de: ["fünf", "WhatsApp"], ar: ["خمس", "واتساب"],
};

/* zh and ja-style scripts take no space between sentences. */
const NOSPACE = new Set(["zh"]);

function join(prev, next, code) {
  return NOSPACE.has(code) ? prev + next : prev.replace(/\s+$/, "") + " " + next;
}

/* Replace only the SMS sentence, keeping every other reviewed clause exactly as it stands. The span
   runs back to the space after the preceding terminator — not through it, which is what welded
   "Paystack." onto the next sentence on the first run — and forward to the terminator that follows
   the hit, leaving whatever spacing that language uses after it. */
function replaceSms(value, code) {
  const { hit, text } = SMS[code];
  const at = value.indexOf(hit);
  if (at < 0) throw new Error(`${code}: the SMS sentence is not in the stored value — ${value.slice(0, 80)}`);
  if (value.indexOf(hit, at + 1) !== -1) throw new Error(`${code}: the SMS fragment appears twice, refusing to guess`);
  const term = /[。।]/;
  const ends = (c) => term.test(c) || c === ".";
  let s = at;
  while (s > 0 && !term.test(value[s - 1]) && !ends(value[s - 1]) && value[s - 1] !== " ") s--;
  if (s === 0) throw new Error(`${code}: the SMS sentence is the whole value, so there is nothing to keep`);
  let e = at;
  while (e < value.length && !term.test(value[e]) && !ends(value[e])) e++;
  while (e < value.length && (term.test(value[e]) || value[e] === ".")) e++;
  if (e === value.length) throw new Error(`${code}: the SMS sentence runs to the end, so the next clause is missing`);
  const cut = value.slice(s, e);
  if (!cut.includes("Supabase") && code !== "tw") {
    throw new Error(`${code}: the sentence being replaced does not name Supabase: ${JSON.stringify(cut)}`);
  }
  return value.slice(0, s) + text + value.slice(e);
}

const errors = [];
const pending = {};
let refOrder = null;

for (const code of ALL) {
  const file = `i18n/${code}.json`;
  const dict = JSON.parse(src(file));
  const keys = Object.keys(dict);

  /* Each live paragraph is orphaned from exactly one stale key, found by the opening it shares with
     it. A second match means the head is not specific enough to rename by, so the run stops rather
     than deleting a translation that belongs to another paragraph. Only the exact old key is
     dropped, never every key sharing the head — otherwise a second run would move the paragraph it
     had already fixed to wherever the sort wants it. */
  const values = {};
  const drops = new Set();
  let done = 0;
  try {
    for (const [live, tail] of [[KEEP, KEEP_TAIL], [GOES, null], [DEL, DEL_TAIL], [FEED, null]]) {
      const hit = keys.filter((k) => k.slice(0, 45) === STALE[live]);
      if (hit.length === 1 && hit[0] === live) { values[live] = dict[live]; done++; continue; }
      if (hit.length === 0 && dict[live]) { values[live] = dict[live]; done++; continue; }
      if (hit.length !== 1) throw new Error(`"${live.slice(0, 44)}..." matched ${hit.length} keys in ${code}, want 1`);
      const prev = dict[hit[0]];
      drops.add(hit[0]);
      if (live === GOES) values[live] = replaceSms(prev, code);
      else if (live === FEED) values[live] = FEED_VAL[code];
      else values[live] = join(prev, tail[code], code);
      if (live !== FEED && values[live] === prev) throw new Error(`${live.slice(0, 30)}... value came back unchanged`);
      if (values[live] === live) throw new Error(`${code}: ${live.slice(0, 40)}... would render English`);
      /* A full stop with no space after it is how a splice welds two sentences into one. The first
         version of this driver did exactly that in ten languages and every other check stayed green. */
      // CJK takes no space between sentences, so a stop there proves nothing; in the rest of the
      // scripts it means the splice ate the space it should have left alone.
      const weld = NOSPACE.has(code) ? null : /[.।]\S/.exec(values[live]);
      if (weld) {
        const i = weld.index;
        throw new Error(`two sentences welded together: "${values[live].slice(Math.max(0, i - 16), i + 24)}"`);
      }
    }
  } catch (e) { errors.push(`${code}: ${e.message}`); continue; }

  /* The claims these paragraphs exist to make must survive the splice. */
  for (const [re, what] of [[/Supabase/, "Supabase"], [/Paystack/, "Paystack"], [/FormSubmit/, "FormSubmit"]]) {
    if (!re.test(values[GOES])) errors.push(`${code}: the provider paragraph lost ${what}`);
  }
  for (const w of FEED_MUST[code]) {
    if (!values[FEED].includes(w)) errors.push(`${code}: the feedback paragraph never says "${w}"`);
  }
  if (errors.length) continue;

  /* Survivors keep their existing relative order — that order is the shared one across the twelve.
     A re-keyed paragraph is a NEW string, so it goes before the first key it outranks; counting the
     keys below it instead walks past the six sanctioned descents and manufactures more. */
  const placed = keys.filter((k) => !drops.has(k));
  for (const k of Object.keys(values)) {
    // A paragraph already carrying its live key stays put; re-inserting it would duplicate the row.
    if (placed.includes(k)) continue;
    let at = placed.findIndex((x) => x > k);
    if (at === -1) at = placed.length;
    placed.splice(at, 0, k);
  }
  const rebuilt = {};
  for (const k of placed) rebuilt[k] = values[k] ?? dict[k];

  const descents = placed.filter((k, i) => i && placed[i - 1] > k).length;
  if (descents !== KNOWN_UNSORTED) errors.push(`${code}: ${descents} descents, expected ${KNOWN_UNSORTED}`);
  if (placed.length !== keys.length) errors.push(`${code}: ${placed.length} keys, expected ${keys.length}`);
  if (placed.some((k) => rebuilt[k] === undefined)) errors.push(`${code}: a key has no value`);
  const order = placed.join(" ");
  if (refOrder === null) refOrder = order; else if (order !== refOrder) errors.push(`${code}: key order no longer matches ${ALL[0]}`);
  if (errors.length) continue;

  // Nothing is written until every language has come out clean: half a set of repaired dictionaries
  // is the same defect this file exists to fix, only harder to see.
  pending[file] = JSON.stringify(rebuilt, null, 1) + "\n";
  console.log(`planned  ${file}  ${placed.length} keys  ${descents} descents  ${done}/4 already keyed`);
}

if (errors.length) {
  console.log("Refused to touch the dictionaries:");
  for (const e of [...new Set(errors)]) console.log("  " + e);
  process.exit(1);
}
if (!CHECK) for (const [file, text] of Object.entries(pending)) writeFileSync(file, text);
for (const file of Object.keys(pending)) console.log(`${CHECK ? "would write" : "wrote    "}  ${file}`);
if (CHECK) console.log("\nFour paragraphs re-keyed; retired feedback key removed; count unchanged.");
