#!/usr/bin/env python3
"""Move the three "rewritten into forty languages" strings onto thirty-nine.

The site prints two different counts and both are true: the picker offers forty
rows (thirty-nine translations plus the English the page already is), while the
translation work itself is thirty-nine dictionaries. Only the sentences that
claim the *work* are wrong at forty, so only those move here.

Keys are renamed in place so every dictionary keeps the one shared key order,
and each value gets that language's own word for thirty-nine rather than an
English number pasted into it.
"""
import glob
import json
import os
import re
import sys

# English key -> (new key, [(forty form in this locale, its thirty-nine form)])
MAP = {
    "af": [("veertig", "nege-en-dertig")],
    "ar": [("أربعون", "تسعة وثلاثون"), ("بأربعين", "بتسعة وثلاثين")],
    "bg": [("четиридесет", "тридесет и девет")],
    "bn": [("চল্লিশ", "উনচল্লিশ")],
    "cs": [("čtyřiceti", "třiceti devíti"), ("Čtyřicet", "Třicet devět")],
    "da": [("fyrre", "niogtredive")],
    "de": [("vierzig", "neununddreißig")],
    "el": [("σαράντα", "τριάντα εννέα")],
    "es": [("cuarenta", "treinta y nueve")],
    "fa": [("چهل", "سی و نه")],
    "fi": [("neljällekymmenelle", "kolmekymmentäyhdeksälle"),
           ("Neljäkymmentä", "Kolmekymmentäyhdeksän")],
    "fr": [("quarante", "trente-neuf")],
    "he": [("ארבעים", "שלושים ותשע")],
    "hi": [("चालीस", "उनतीस")],
    "hr": [("četrdeset", "trideset i devet")],
    "hu": [("negyven", "harminckilenc")],
    "id": [("empat puluh", "tiga puluh sembilan")],
    "it": [("quaranta", "trentanove")],
    "ja": [("40の", "39の"), ("40言語", "39言語")],
    "ko": [("마흔", "서른아홉")],
    "ms": [("empat puluh", "tiga puluh sembilan")],
    "nl": [("veertig", "negenendertig")],
    "pl": [("czterdzieści", "trzydzieści dziewięć")],
    "pt": [("quarenta", "trinta e nove")],
    "ro": [("patruzeci", "treizeci și nouă")],
    "ru": [("сорок", "тридцать девять")],
    "sk": [("štyridsiatich", "tridsaťdeviatich"), ("Štyridsať", "Tridsaťdeväť")],
    "sr": [("četrdeset", "trideset i devet")],
    "sv": [("fyrtio", "trettionio")],
    "sw": [("arobaini", "thelathini na tisa")],
    "ta": [("நாற்பது", "முப்பத்தொன்பது")],
    "th": [("สี่สิบ", "สามสิบเก้า")],
    "tl": [("apatnapung", "tatlongpu't siyam na")],
    "tr": [("kırk", "otuz dokuz")],
    "tw": [("aduanan", "aduasa ne akron")],
    "uk": [("сорока мовами", "тридцятьма дев'ятьма мовами"),
           ("Сорок", "Тридцять дев'ять")],
    "ur": [("چالیس", "انتالیس")],
    "vi": [("bốn mươi", "ba mươi chín")],
    "zh": [("四十", "三十九")],
}

TARGETS = [
    "Forty languages",
    "Every page rewritten into forty languages.",
    "Every page rewritten by hand into forty languages, right-to-left included",
]


def rename(key):
    return re.sub(r"\bForty\b", "Thirty-nine",
                  re.sub(r"\bforty\b", "thirty-nine", key))


LINE = re.compile(r'^(\s*)("(?:[^"\\]|\\.)*")(\s*:\s*)("(?:[^"\\]|\\.)*")(,?)\s*$')


def sweep(path, code, report):
    raw = open(path, encoding="utf8").read()
    lines = raw.split("\n")
    before = json.loads(raw)
    hits, touched = 0, {}
    for n, line in enumerate(lines):
        m = LINE.match(line)
        if not m:
            continue
        key = json.loads(m.group(2))
        if key not in TARGETS:
            continue
        val = json.loads(m.group(4))
        new = val
        for old, repl in MAP[code]:
            new = re.sub(re.escape(old),
                         lambda mm: repl[:1].upper() + repl[1:]
                         if mm.group(0)[:1].isupper() else repl,
                         new, flags=re.IGNORECASE)
        if new == val:
            sys.exit("%s: no forty-form found in %r -> %r" % (code, key, val))
        probe = new
        for _, repl in MAP[code]:
            probe = re.sub(re.escape(repl), "", probe, flags=re.IGNORECASE)
        left = [old for old, _ in MAP[code]
                if re.search(re.escape(old), probe, re.IGNORECASE)]
        if left:
            sys.exit("%s: forty-form still present %r in %r" % (code, left, new))
        moved = rename(key)
        lines[n] = "%s%s%s%s%s" % (m.group(1), json.dumps(moved, ensure_ascii=False),
                                   m.group(3), json.dumps(new, ensure_ascii=False),
                                   m.group(5))
        touched[key] = moved
        hits += 1
    doc = "\n".join(lines)

    after = json.loads(doc)
    want = [k for k in TARGETS if k in before]
    if sorted(touched) != sorted(want):
        sys.exit("%s: keys moved do not match %r" % (code, want))
    expect = [touched[k] if k in touched else k for k in before]
    if list(after) != expect:
        sys.exit("%s: key set or order differs\n  got  %r\n  want %r"
                 % (code, list(after)[:8], expect[:8]))
    for k in before:
        if k in touched:
            continue
        if before[k] != after[k]:
            sys.exit("%s: untouched key changed value: %r" % (code, k))
    for k in want:
        if re.search(r"(?i)forty", after[touched[k]]):
            sys.exit("%s: english forty leaked into a value: %r" % (code, after[touched[k]]))
    open(path, "w", encoding="utf8").write(doc)
    return hits


full_dict_codes = set()
for f in glob.glob("i18n/*.json"):
    code = os.path.basename(f)[:-5]
    if os.path.basename(f)[:-5] and "Every page rewritten by hand into forty languages, right-to-left included" in json.load(open(f, encoding="utf8")):
        full_dict_codes.add(code)

report, total = [], 0
for f in sorted(glob.glob("i18n/*.json")):
    code = os.path.basename(f)[:-5]
    if code not in MAP:
        sys.exit("no thirty-nine form for: " + code)
    n = sweep(f, code, report)
    total += n
    print("%-4s %d keys moved" % (code, n))
print("\n%d edits across %d dictionaries" % (total, len(glob.glob("i18n/*.json"))))
for line in report:
    print(line)
