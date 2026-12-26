/* Local classifier. Each label is represented by the bigrams in its examples. */
(() => {
  const examples = {
    office:["早上通勤上班","去公司工作","在辦公室見同事","跟客戶開會","公司開個會","今天要簡報","上班見客戶","午休跟同事吃飯"],
    casual:["週末出門逛街","去咖啡廳坐坐","跟朋友吃飯","出去走走放鬆","買菜跑腿","放假在家","日常輕鬆出門"],
    date:["晚上和伴侶約會","跟另一半吃飯","第一次約會","兩人晚餐","去見喜歡的人","跟女友看電影","跟男友約會","想要有點浪漫"],
    formal:["出席正式晚宴","參加婚禮","穿西裝的正式場合","去參加頒獎典禮","出席商務酒會","吃喜酒穿禮服","婚宴和典禮"],
    sport:["上健身房運動","去健身房流汗","戶外慢跑","去爬山健行","等一下要重訓","去打球流汗","騎車和戶外活動"],
    night:["今晚去酒吧","晚上和朋友喝酒","夜晚聚會要去派對","續攤去夜店","想去喝一杯","跟朋友去跨年派對"],
    low:["希望低調一點","香味輕一點","想要淡淡的","怕打擾別人","靠近才聞得到","想噴貼膚一點","味道柔和一些","希望擴散弱一點","香味不想太強烈"],
    high:["想有存在感","想要明顯一點","擴散強一點","香味要濃一點","希望比較有氣勢","想讓別人聞得到","想要令人印象深刻"]
  };
  const normalize = text => String(text).normalize("NFKC").toLowerCase();
  function bigrams(text) {
    const pairs = new Set();
    for (const word of normalize(text).replace(/一點|一些|一點點/gu," ").split(/[^\p{L}\p{N}]+/u)) {
      for (let i = 1; i < word.length; i++) pairs.add(word.slice(i-1,i+1));
    }
    return pairs;
  }
  const training = Object.entries(examples).map(([label,values]) => [label,values.map(bigrams)]);
  function classify(input, labels) {
    const query = bigrams(input);
    const ranked = training.filter(([label]) => labels.includes(label)).map(([label,vectors]) => {
      const score = Math.max(...vectors.map(vector => {
        const overlap = [...vector].filter(term => query.has(term)).length;
        return overlap < 2 ? 0 : overlap / Math.sqrt(vector.size * Math.min(15,query.size));
      }));
      return {label,score};
    }).sort((a,b) => b.score-a.score);
    return ranked[0].score >= .24 && ranked[0].score - ranked[1].score >= .045 ? ranked[0].label : undefined;
  }

  const scentTerms = {
    woody:"木質|木頭|木香", citrus:"柑橘|佛手柑|葡萄柚|檸檬", fresh:"清爽|清新|乾淨", aquatic:"水生|水感|海洋|海風",
    sweet:"甜|美食調|焦糖", amber:"琥珀", musky:"麝香", floral:"花香|花味|花調", powdery:"粉感|粉味", green:"綠意|綠葉|青草",
    smoky:"煙燻|煙味|菸草", oud:"沉香|烏木", leather:"皮革", rose:"玫瑰", vanilla:"香草|香莢蘭", fruity:"果香|水果|果味",
    herbal:"草本", vetiver:"岩蘭草", tea:"茶香|茶味|綠茶|紅茶|烏龍茶|白茶", spicy:"辛香|辛辣", balsamic:"焚香|乳香|香脂",
    mint:"薄荷|綠薄荷|胡椒薄荷|mint", whitefloral:"白花|茉莉|橙花|晚香玉", lavender:"薰衣草"
  };
  // 只掃描香調文字，避免品名和心得被當成香材。相同香材在不同層次只計一次。
  const noteAliases = {
    mint:/薄荷|\b(?:mint|peppermint|spearmint)\b/i, rose:/玫瑰(?!木|氧化物)|薔薇|\broses?\b/i,
    citrus:/香檸檬|苦橙(?!葉|花)|香櫞|柳橙|橘子|萊姆|柚子|\b(?:lemon|bergamot|grapefruit)\b/i,
    woody:/雪松|檀香|愈創木|樺木|紫檀|柏木|杉木|玫瑰木|\b(?:cedar(?:wood)?|sandalwood)\b/i,
    vanilla:/香草|香莢蘭|\bvanilla\b/i, musky:/麝香|\bmusk\b/i, amber:/琥珀|\bamber\b/i,
    floral:/鳶尾|天竺葵|紫羅蘭(?!葉)|牡丹|桂花/, whitefloral:/茉莉|橙花|晚香玉|\b(?:jasmine|neroli)\b/i,
    spicy:/肉桂|胡椒(?!薄荷)|小豆蔻|生薑|肉豆蔻|八角/, fruity:/鳳梨|梨子|蘋果|黑醋栗(?!芽|葉)|荔枝|蜜桃/,
    herbal:/鼠尾草|迷迭香|紫蘇|艾蒿/, sweet:/甜香|糖漿|蜂蜜|焦糖|美食調/,
    tea:/茶葉|\btea\b/i, vetiver:/香根草|\bvetiver\b/i, oud:/\boud\b/i, leather:/\bleather\b/i
  };
  const notePatterns = Object.entries(scentTerms).map(([family,words]) => {
    const extra = noteAliases[family];
    return [family,["rose","mint","sweet"].includes(family) ? extra :
      new RegExp(extra ? words+"|"+extra.source : words,"iu")];
  });
  function noteFamilies(notes){
    const text = normalize(notes || "").replace(/(?:無(?!花果)|不含|沒有)(?:任何)?[^、，。｜|,]*/gu,"");
    if (!text) return [];
    return notePatterns.filter(([,pattern]) => pattern.test(text)).map(([key]) => key);
  }
  const matchMood = /(不要|不想要?|不喜歡|不愛|不偏好|避免|排除|別|拒絕|少一點|怕|無)(?:有|太|過於|很|那種|偏|一點|很重的)*/u;
  const neutral = /^(?:都可以|不限|無所謂|皆可|也行|沒差)/u;
  function parseIntent(text) {
    const input = normalize(text).slice(0,180).replace(/特別/gu,"特意");
    const clauses = input.split(/[，。！？,.!?；;]|不過|但是|(?=但)|(?:還|又|也)(?=想要?|希望|要|喜歡)/u).filter(Boolean);
    const positive = clauses.map(clause => clause.split(/不是|並非|不要|不想|不喜歡|別|避免|排除/u)[0]).join(" ");
    const found = {};
    const day = /白天|早上|上午|中午|下午|今早/u.test(positive);
    const night = /今天晚上|今晚|傍晚|晚上|夜晚|夜間|半夜/u.test(positive);
    if (day !== night) found.period = day ? "day" : "night";
    const explicitOcc = Object.entries({
      office:/上班|通勤|辦公/u, casual:/休閒/u, date:/約會/u, formal:/正式|晚宴|婚禮/u,
      sport:/運動|健身/u, night:/夜晚聚會|夜店/u
    }).filter(([,pattern]) => pattern.test(positive));
    const occ = explicitOcc.length === 1 ? explicitOcc[0][0] :
      classify(positive,["office","casual","date","formal","sport","night"]);
    if (occ) found.occ = occ;
    const diffusion = /(?:不要|不想要?|別|避免|怕)(?:擴散度?)?(?:太|過於|那麼)?(?:濃|重|強|高|明顯|刺鼻|有存在感)|(?:不要|別)太香|不想讓.{0,12}聞到/u.test(input) ? "low" :
      /(?:不要|不想要?|別)(?:擴散度?)?(?:太|過於)?(?:淡|弱|低|貼膚)/u.test(input) ? "high" :
        /低調|貼膚|淡淡|輕一點|[低弱]擴散|擴散度?(?:偏|較|要)?[低弱小]/u.test(positive) ? "low" :
          /有存在感|[高強]擴散|擴散度?(?:偏|較|要)?[強高大]/u.test(positive) ? "high" : classify(positive,["low","high"]);
    if (diffusion) found.diffusion = diffusion;
    const preferences = new Map();
    const terms = new RegExp(Object.values(scentTerms).join("|"),"gu");
    for (const clause of clauses) {
      let cursor = 0, priorNegative = false;
      for (const match of clause.matchAll(terms)) {
        const term = match[0], family = Object.keys(scentTerms).find(key => scentTerms[key].split("|").includes(term));
        const lead = clause.slice(cursor,match.index).replace(/(?:不想要?|不要|別|避免|怕)(?:太|過於)?(?:濃|重|強|淡|明顯|刺鼻|高調|低調)/gu,"");
        const tail = clause.slice(match.index+term.length);
        cursor = match.index+term.length;
        if (neutral.test(tail) || /(?:不是|並非)$/u.test(lead)) continue;
        const negative = matchMood.test(lead) || /不(?:太|那麼|過於)?$/u.test(lead) ||
          /^(?:不要(?:了|的)?$|太重就不要|少一點)/u.test(tail) ||
          (priorNegative && /^(?:[、\s]|或是?|以及|跟|和|及)*$/u.test(lead));
        preferences.set(family,!negative);
        priorNegative = negative;
      }
    }
    const prefer = [...preferences].filter(([,value]) => value).map(([family]) => family);
    const avoid = [...preferences].filter(([,value]) => !value).map(([family]) => family);
    if (prefer.length) found.prefer = prefer;
    if (avoid.length) found.avoid = avoid;
    return found;
  }

  function exactChoice(candidates, exact) {
    return candidates.length === 1 && exact.length === 1 ? exact[0] : null;
  }

  // Find the light neutral region connected to the outer edge. Interior labels and highlights are left intact.
  function removeBottleBackground(data,width,height) {
    const size = width*height, queue = new Uint32Array(size), seen = new Uint8Array(size);
    let read = 0, end = 0;
    function add(index) {
      if (seen[index]) return;
      seen[index] = 1;
      const i = index*4, min = Math.min(data[i],data[i+1],data[i+2]), max = Math.max(data[i],data[i+1],data[i+2]);
      if (data[i+3] !== 255 || min < 237 || max-min > 15) return;
      queue[end++] = index;
    }
    for (const i of [0,width-1,size-width,size-1]) add(i);
    if (end < 3) return false;
    for (let x = 0; x < width; x++) { add(x); add(size-width+x); }
    for (let y = 1; y < height-1; y++) { add(y*width); add((y+1)*width-1); }
    while (read < end) {
      const i = queue[read++], x = i%width;
      if (x > 0) add(i-1);
      if (x < width-1) add(i+1);
      if (i >= width) add(i-width);
      if (i < size-width) add(i+width);
    }
    if (end < size*.07 || end > size*.94) return false;
    for (let i = 0; i < end; i++) data[queue[i]*4+3] = 0;
    return true;
  }

  const features = {parseIntent,noteFamilies,exactChoice,removeBottleBackground};
  if (typeof module !== "undefined" && module.exports) module.exports = features;
  else globalThis.PerfumeEnrichment = features;
})();
