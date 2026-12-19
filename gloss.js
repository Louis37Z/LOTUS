// Match dictionary forms without changing the text or spacing shown to learners.
function glossKey(text) {
  return String(text ?? '').normalize('NFC').toLowerCase().trim()
    .replace(/[’‘ʼ]/gu,"'").replace(/[‐‑]/gu,'-').replace(/\s+/gu,' ')
    .replace(/^[«“"¿¡]+|[.!?,;:»”"。！？、]+$/gu,'').trim();
}

// Extra everyday forms that headword-only dictionaries often miss.
const spokenExpressions = {
  fr: {
    "au beurre":"黄油制的；配黄油的", "pain au chocolat":"巧克力酥卷", "café allongé":"加水稀释的浓缩咖啡",
    "à emporter":"外带；打包带走", "bien sûr":"当然", "bonne journée":"祝你今天愉快",
    "très bien":"很好", "je voudrais":"我想要（礼貌表达）", "par carte bancaire":"用银行卡付款",
    "s'il te plaît":"请（对熟人）", "s'il vous plaît":"请（礼貌用语）", "à tout à l'heure":"一会儿见",
    "comment ça va":"你好吗", "ça va":"还好；还好吗", "je vous en prie":"不客气；请",
    "il y a":"有；在……之前", "est-ce que":"用于引出一般疑问句", "qu'est-ce que":"什么（用于提问）",
    "j'ai besoin de":"我需要", "j'ai envie de":"我想要", "je m'appelle":"我叫", "pas de problème":"没问题"
  },
  de: {
    "wie geht es dir":"你好吗", "wie geht's":"最近怎么样", "es tut mir leid":"很抱歉",
    "vielen Dank":"非常感谢", "bis bald":"回头见", "auf Wiedersehen":"再见", "keine Ahnung":"不知道"
  },
  it: {
    "per favore":"请", "per piacere":"请", "come stai":"你好吗", "mi chiamo":"我叫",
    "mi dispiace":"对不起；我很遗憾", "ho bisogno di":"我需要", "non c'è di che":"不客气"
  },
  es: {
    "muchas gracias":"非常感谢", "de nada":"不客气", "qué tal":"怎么样；你好吗",
    "cómo estás":"你好吗", "me llamo":"我叫", "hasta luego":"回头见", "por supuesto":"当然"
  },
  ja: {
    "ありがとうございます":"谢谢您", "どうもありがとうございます":"非常感谢您",
    "おはようございます":"早上好", "よろしくお願いします":"请多关照", "どういたしまして":"不客气"
  }
};

// Latin words keep internal apostrophes and hyphens. Japanese dictionary entries
// can start anywhere in an unspaced sentence. Other punctuation ends a match.
function glossParts(text, lang) {
  // German coordinated compounds can leave a trailing hyphen (Hieb- und stichfest).
  const pattern = lang === 'ja'
    ? /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]|[\p{Script=Latin}\p{M}]+|\s+|./gu
    : /[\p{Script=Latin}\p{M}]+(?:['’‘ʼ‐‑-][\p{Script=Latin}\p{M}]+)*(?:[‐‑-](?=\s))?|\s+|./gu;
  return text.match(pattern) || [];
}

function addGlossPrefixes(prefixes, key, lang) {
  if (lang !== 'ja' && !key.includes(' ')) return;
  const parts = glossParts(key,lang);
  let prefix = '';
  for (let i=0; i<parts.length-1; i++) {
    prefix += parts[i];
    if (parts[i] !== ' ') prefixes.add(prefix);
  }
}

function segmentGloss(text, lang, dict, prefixes) {
  const parts = glossParts(text,lang);
  const result = [];
  for (let i=0; i<parts.length;) {
    const part = parts[i];
    if (!/\p{L}/u.test(part) || (lang !== 'ja' && !/\p{Script=Latin}/u.test(part))) {
      result.push({text:part});
      i++;
      continue;
    }
    let key = glossKey(part);
    let end = i+1;
    let cursor = end;
    while (prefixes.has(key) && cursor < parts.length) {
      const space = /^\s+$/u.test(parts[cursor]);
      if (space) cursor++;
      if (!parts[cursor] || !/\p{L}/u.test(parts[cursor])) break;
      key += (space ? ' ' : '') + glossKey(parts[cursor++]);
      if (Object.hasOwn(dict,key)) end = cursor;
    }
    const value = parts.slice(i,end).join('');
    result.push({text:value, clickable:lang !== 'ja' || Object.hasOwn(dict, glossKey(value))});
    i = end;
  }
  return result;
}
