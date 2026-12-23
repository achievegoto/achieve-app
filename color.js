/* achieve カラー調合
   薬剤の知識（印象・トーンダウン表・白髪率・お悩み対応・薬剤マスタ）は Firestore cl_kb/v1 { json } に置き、
   ログインしたスタッフだけが読み込む。このファイルには計算の仕組みだけを持つ。
   ① なりたい印象 → 明るさ×色味の候補 ② 今の髪 ③ 仕上がり ④ 要望・お悩み → 根元／中間／毛先のレシピと説明トーク */
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastT;
function toast(m) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2600); }

const HUES = ['ブラウン', 'ベージュ', 'グレー', 'シルバー', '青', '緑', '紫', 'ピンク', '赤', '橙', '黄'];
const HUE_C = { 'ブラウン': '#7a5236', 'ベージュ': '#c9a77f', 'グレー': '#8f8d8a', 'シルバー': '#c4c6cb', '青': '#4d6f96', '緑': '#6f7f52', '紫': '#7b5a8c', 'ピンク': '#c27a8e', '赤': '#a3343a', '橙': '#c9733a', '黄': '#c9a640', 'クリア': '#e9e6df', 'ダーク': '#2a2522' };
const COOL = ['青', '緑', '紫', 'グレー', 'シルバー'], WARM = ['ピンク', '赤', '橙', '黄'];
const BRAND_PREF = [['auto', 'おまかせ'], ['addicty', 'アディクシー'], ['ordeve', 'オルディーブ'], ['villa', 'ヴィラロドラ'], ['enog', 'ENOG']];
const init0 = () => ({ imp: [], skin: '', eye: '', root: 5, mid: 5, ends: 5, gray: 0, mel: '', elas: 'normal', dmg: false, heat: false, residue: false, oily: false, t: 0, hue: '', brand: 'auto', con: [], view: 'pick', impOpen: false });
const S = Object.assign({ user: undefined, kb: null, err: '', tab: 'r', dirty: false }, init0());

/* ---------- 印象 → 明るさ×色味の候補 ---------- */
function impWords() {
  const w = new Set(); S.kb.levels.forEach(l => [...l.imp, ...l.feel].forEach(x => w.add(x))); S.kb.hues.forEach(h => [...h.imp, ...h.feel].forEach(x => w.add(x)));
  return [...w];
}
function suggestions() {
  if (!S.imp.length) return [];
  const hit = (arr) => arr.filter(x => S.imp.includes(x));
  const out = [], anyH = S.kb.hues.some(h => hit([...h.imp, ...h.feel]).length), anyL = S.kb.levels.some(l => hit([...l.imp, ...l.feel]).length);
  for (const lv of S.kb.levels) for (const h of S.kb.hues) {
    const a = hit([...lv.imp, ...lv.feel]), b = hit([...h.imp, ...h.feel]); const sc = a.length * 1.1 + b.length; if (!sc) continue;
    if ((anyH && !b.length) || (anyL && !a.length)) continue;
    if (S.skin === 'yellow' && COOL.includes(h.h) && h.h !== 'グレー') continue;
    if (S.skin === 'blue' && ['黄', '橙'].includes(h.h)) continue;
    out.push({ lv, h, sc, words: [...new Set([...a, ...b])] });
  }
  out.sort((x, y) => y.sc - x.sc);
  const seen = new Set(), band = {}, res = [];
  for (const o of out) { const k = o.h.h, bk = o.lv.min; if (seen.has(k) || (band[bk] || 0) >= 2) continue; seen.add(k); band[bk] = (band[bk] || 0) + 1; res.push(o); if (res.length >= 4) break; }
  return res;
}
function bandTarget(lv) {
  // バンドの中から、今の明るさに近すぎず無理のない明度を選ぶ（瞳の明るさがあれば瞳+1〜2）
  let t = Math.round((lv.min + lv.max) / 2);
  if (S.eye) t = Math.min(lv.max, Math.max(lv.min, Number(S.eye) + 2));
  return t;
}

/* ---------- 薬剤選び ---------- */
const sh = () => S.kb.shades;
function pickShade(hue, lv, o = {}) {
  let c = sh().filter(s => s.h === hue && !s.basic && !s.creative && !s.light && (o.gray ? s.gray : !s.gray) && (o.low ? s.lowAlk : !s.lowAlk || o.allowLow) && s.lv > 0);
  if (o.brand) { const b = c.filter(s => s.b === o.brand); if (b.length) c = b; }
  if (o.max) { const m = c.filter(s => s.lv <= o.max); if (m.length) c = m; }
  if (o.warm !== undefined && hue === 'ブラウン') { const w = c.filter(s => o.warm ? s.warm : s.cool); if (w.length) c = w; }
  if (!c.length) return null;
  const pref = o.pref && o.pref !== 'auto' ? o.pref : '';
  c.sort((a, b) => (Math.abs(a.lv - lv) - Math.abs(b.lv - lv)) || ((b.ok ? 1 : 0) - (a.ok ? 1 : 0)) || ((pref && b.b === pref ? 1 : 0) - (pref && a.b === pref ? 1 : 0)) || (brandRank(a.b) - brandRank(b.b)));
  return c[0];
}
function brandRank(b) { const n = ['addicty', 'ordeve', 'villa', 'enog', 'crystal', 'villaGray'].indexOf(b); return n < 0 ? 9 : n; }
const B = k => S.kb.brands[k] || {};
/* トーンダウン：事前の明るさ − 染料の濃さ ＝ 仕上がり。ブランドの表から一番近い薬剤レベルを探す */
function downPick(hue, cur, t, pref, o = {}) {
  const want = Math.max(0, cur - t);
  const brands = (pref && pref !== 'auto' ? [pref] : []).concat(['addicty', 'ordeve', 'villa', 'enog']).filter((v, i, a) => a.indexOf(v) === i);
  let best = null;
  for (const b of brands) {
    if (best && pref && pref !== 'auto' && best.s.b === pref) break;
    const tbl = B(b).down; if (!tbl) continue;
    for (const [lvS, dn] of Object.entries(tbl)) {
      const lv = Number(lvS); const s = sh().find(x => x.b === b && x.h === hue && x.lv === lv && !x.gray && !x.basic && !x.lowAlk && (hue !== 'ブラウン' || o.warm === undefined || (o.warm ? x.warm : x.cool)));
      if (!s) continue;
      const err = Math.abs(dn - want) + (s.ok ? 0 : 0.6) + (b === pref ? -0.3 : brandRank(b) * 0.05);
      if (!best || err < best.err) best = { s, dn, err, fin: cur - dn };
    }
  }
  return best;
}

/* ---------- レシピ ---------- */
function oxyOf(s, mode) {
  const b = B(s.b); if (s.b === 'villa' || s.b === 'villaGray') return mode === 'up' ? b.up || 'オキシエマルジョン 5.5%' : (mode === 'vivid' ? 'AC エマルジョン 4.0' : 'オキシエマルジョン 2.5%');
  if (s.lowAlk) return 'ティアーズ デベロッパー 3%（アディクシーは4.5%も可）';
  return `ティアーズ デベロッパー ${mode === 'up' ? '6%' : '3%'}`;
}
function timeOf(lines) {
  const T = S.kb.time; const main = lines[0] && lines[0].s;
  if (!main) return T.brown;
  if (main.gray) return T.gray;
  if (main.fast) return T.fast;
  if (COOL.includes(main.h)) return T.cool; if (WARM.includes(main.h)) return T.warm; return T.brown;
}
const line = (s, part, note) => ({ s, part, note });
function zonePlan(zone, cur, t) {
  const R = S.kb.rules, P = { zone, cur, t, steps: [], tips: [] };
  const hue = S.hue || 'ブラウン', pref = S.brand;
  // ブラウンは、赤味を出したくない・赤系メラニンなら黄緑を含むCB系、それ以外は赤紫を含むNB系
  const warmB = !(S.con.includes('red_ng') || S.mel === 'red');
  const gray = zone === 'root' ? S.gray : (S.gray >= 30 && zone !== 'root' ? 10 : 0);
  let lines = [], mode = 'up';
  if (zone === 'root' && S.gray >= 10) {
    // 白髪：クリスタル（白髪率で仕上がりが明るくなる分を引いて選ぶ）
    const adj = (B('crystal').gray || {})[S.gray] ?? 0;
    const lv = Math.max(3, Math.min(9, Math.round(t - adj)));
    const g = pickShade('ブラウン', lv, { gray: true, warm: !COOL.includes(hue) && warmB }) || pickShade('ブラウン', lv, { gray: true });
    if (g) {
      if (hue === 'ブラウン') lines.push(line(g, 1));
      else {
        const f = pickShade(hue, Math.max(t, 7), { pref });
        if (f) { lines.push(line(f, S.gray >= 30 ? 1 : 3)); lines.push(line(g, 1, 'グレイカラー')); P.fixed = true; P.tips.push(S.gray >= 30 ? '白髪率30%以上：色味とグレイを1：1で、白髪をしっかり染める' : R.grayMix); }
        else lines.push(line(g, 1));
      }
      P.fin = g.lv + adj;
    }
    if (t >= 10) P.tips.push('10Lv以上で白髪を明るく染めたい：ライトナー（エノグ 14-ライトナー等）を塗って流さずに濃い薬剤を重ねる。保護ホイルで根元を約3mmあける');
    else if (t >= 8) P.tips.push('8Lv以上で白髪もしっかり：明るい薬剤に濃い茶（c5-NB）を混ぜる加減法か、同じ薬剤の2度塗り（15分放置→重ね塗り→10分）');
    P.tips.push(R.grayTips); mode = 'up';
  } else if (t > cur + 0.4) {
    mode = 'up';
    const needBleach = t >= 14 || (zone !== 'root' && S.residue);
    if (needBleach) {
      P.steps.push({ k: 'ブリーチ', txt: `${cur <= 13 ? 'ハイブリーチ' : 'ローブリーチ'}：第2剤6%＝1：3、約30分。${S.residue && zone !== 'root' ? '暗い残留色素を取る' : ''}` });
      P.tips.push(cur <= 13 ? R.bleachHigh : R.bleachLow);
      const ton = pickShade(hue, Math.min(9, Math.max(7, t - 7)), { low: true, allowLow: true }) || pickShade(hue, 8, { pref });
      if (ton) lines.push(line(ton, 3, 'オンカラー'));
      const comp = t >= 16 ? '紫' : '青';
      if (hue !== comp && !['青', '紫', 'シルバー'].includes(hue)) { const c = pickShade(comp, 9, { allowLow: true }); if (c) lines.push(line(c, 1, `補色（${t >= 16 ? '黄味' : 'オレンジ味'}を消す）`)); }
      P.tips.push(R.comp); P.tips.push(R.tonerPick); mode = 'toner';
      P.fin = t;
    } else {
      const s = pickShade(hue, t, { pref, warm: warmB });
      if (s) { lines.push(line(s, 1)); P.fin = Math.min(13, s.lv); }
      if (zone === 'root' && (S.mel === 'red' || S.elas === 'hard')) { const hi = pickShade(hue, t + 2, { pref }) || pickShade('ブラウン', t + 2); if (hi && s && hi.name !== s.name) { lines[0].part = 3; lines.push(line(hi, 1, '明るくなりにくい分')); } P.tips.push(S.mel === 'red' ? R.redMel : R.hard); }
      if (zone === 'root' && (S.mel === 'yellow' || S.elas === 'soft')) { P.tips.push(S.mel === 'yellow' ? R.yelMel : R.soft); }
    }
  } else if (cur >= 14 && cur - t <= 3) {
    // ブリーチ毛で明るさを保つ／少し落とす：低アルカリでトナー
    mode = 'toner';
    const ton = pickShade(hue, Math.min(9, Math.max(7, t - 7)), { low: true, allowLow: true }) || pickShade(hue, Math.max(7, t - 4), { pref });
    if (ton) lines.push(line(ton, 3, 'オンカラー'));
    const comp = cur >= 16 ? '紫' : '青';
    if (!['青', '紫', 'シルバー', 'ブラウン'].includes(hue) && hue !== comp) { const c = pickShade(comp, 9, { allowLow: true }); if (c) lines.push(line(c, 1, `補色（${cur >= 16 ? '黄味' : 'オレンジ味'}を消す）`)); }
    P.tips.push(R.tonerPick); P.fin = t;
  } else {
    mode = 'down';
    if (cur >= 16 && !COOL.includes(hue)) { P.tips.push(R.anderNat); }
    if (S.dmg && zone !== 'root' && cur - t <= 3) {
      const lo = pickShade(hue, 9, { low: true, allowLow: true });
      if (lo) { lines.push(line(lo, 1, '低アルカリ')); P.fin = Math.max(t, cur - 3); }
    }
    if (!lines.length) {
      const d = downPick(hue, cur, t, pref, { warm: hue === 'ブラウン' ? warmB : undefined }) || downPick(hue, cur, t, pref);
      if (d) { lines.push(line(d.s, 1)); P.fin = d.fin; }
      else { const s = pickShade(hue, t, { pref, warm: warmB }); if (s) { lines.push(line(s, 1)); P.fin = t; } }
    }
    if (cur >= 16 && !COOL.includes(hue)) { const br = pickShade('ブラウン', Math.max(5, t - 1), { warm: true }); if (br && lines[0] && br.name !== lines[0].s.name) { lines[0].part = 1; lines.push(line(br, cur >= 18 ? 3 : 1, '茶を補う（アンダー対策）')); P.fixed = true; } }
    if (cur - t < 0.5) P.tips.push('明るさは今のまま：色味だけ入れる。低アルカリ（ペールライン）や3%で');
  }
  // 要望・お悩みでミックスを足す
  const main = lines[0] && lines[0].s;
  if (main && !main.gray) {
    if (S.con.includes('red_ng') && !['青', '緑', 'シルバー', 'グレー', 'ブラウン'].includes(hue)) {
      const under = (P.fin ?? t) <= 10 ? '緑' : '青', c = pickShade(under, main.lv, { pref }) || pickShade('青', main.lv);
      if (c && c.name !== main.name) lines.push(line(c, 1, `補色（${under === '緑' ? '赤味' : 'オレンジ味'}をおさえる）`));
    }
    if (S.con.includes('fade') && hue !== 'ブラウン') {
      const br = pickShade('ブラウン', Math.max(3, main.lv - 1), { warm: !COOL.includes(hue), max: main.lv - 1 });
      if (br) { lines[0].part = Math.max(lines[0].part, 3); lines.push(line(br, 1, '-1Lvのブラウン（色持ち）')); }
    }
    if (S.con.includes('yellow') && zone !== 'root' && !['紫', 'ブラウン'].includes(hue)) {
      const v = pickShade('紫', main.lv, { allowLow: true }); if (v && v.name !== main.name) lines.push(line(v, 1, '黄味をおさえる'));
    }
    if ((S.dmg || S.heat) && zone !== 'root' && mode !== 'toner' && !main.lowAlk) {
      const cl = sh().find(s => s.b === (main.b === 'villa' ? 'villa' : 'ordeve') && s.h === 'クリア' && s.lv === 0);
      if (cl) { lines.push(line(cl, 1, '薄める（吸い込み対策）')); }
      P.tips.push(S.heat ? S.kb.rules.heat : S.kb.rules.dmgBig);
    }
  }
  if (S.oily && zone === 'root') P.tips.push(S.kb.rules.oily);
  // 比率をそろえる（メイン3：その他1 が基本）
  if (!P.fixed && lines.length > 1 && lines.every(l => l.part === 1)) lines[0].part = 3;
  P.lines = lines;
  P.oxy = main ? oxyOf(main, mode === 'down' ? 'down' : mode === 'toner' ? 'down' : 'up') : '';
  P.time = mode === 'toner' ? S.kb.time.toner + '（トナー）' : timeOf(lines);
  if (zone === 'root' && S.con.includes('scalp')) P.tips.push('セミゼロ塗布（頭皮から数ミリ外す）');
  P.guess = lines.some(l => !l.s.ok);
  return P;
}
function plans() {
  if (S.brand !== 'auto') return plans0();
  // おまかせ：一度作って、一番使われたブランドにそろえて作り直す
  const first = plans0(), cnt = {};
  first.forEach((z, i) => z.p.lines.forEach((l, j) => { if (!l.s.gray && l.s.h !== 'クリア' && j === 0) cnt[l.s.b] = (cnt[l.s.b] || 0) + (i === 0 ? 1.5 : 1); }));
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  if (!top) return first;
  S.brand = top[0]; try { return plans0(); } finally { S.brand = 'auto'; }
}
function plans0() {
  const t = Number(S.t); if (!t) return [];
  const sameBody = Math.abs(S.mid - S.ends) < 2;
  const virgin = S.mid === S.root && S.ends === S.root;
  const rootT = virgin ? t : t - 0.5;
  const out = [{ k: '根元（新生部）', p: zonePlan('root', Number(S.root), rootT) }];
  if (!virgin) {
    if (sameBody) out.push({ k: '中間〜毛先（既染部）', p: zonePlan('body', Math.max(S.mid, S.ends), t) });
    else { out.push({ k: '中間', p: zonePlan('body', Number(S.mid), t) }); out.push({ k: '毛先', p: zonePlan('ends', Number(S.ends), t) }); }
  } else out[0].k = '全体（根元〜毛先）';
  if (S.con.includes('pudding') && !virgin) out[0].p.tips.unshift('プリン対策：根元を地毛になじむ低めに。根元→毛先へ明るくなるグラデーションも可（例：根元5／中間9／毛先13Lv）');
  if (S.con.includes('clear') && t >= 9) out.forEach(z => z.p.steps.unshift({ k: '2プロセス', txt: '13Lvの同系色で明るい土台をつくり、流してから高彩度の薬剤を塗る' }));
  return out;
}
function talk(zs) {
  const t = Number(S.t), lv = S.kb.levels.find(l => t >= l.min && t <= l.max), hh = S.kb.hues.find(h => h.h === S.hue);
  const words = [...(lv ? lv.imp.slice(0, 2) : []), ...(hh ? hh.imp.slice(0, 2) : [])];
  const a = [`今日は${t}レベルの${S.hue || 'ブラウン'}系にしますね。${words.length ? words.join('・') + 'な印象になります。' : ''}`];
  if (lv) a.push(`${t}レベルくらいは「${lv.look}」明るさで、${lv.feel.slice(0, 2).join('・')}質感に見えます。`);
  S.con.forEach(id => { const c = S.kb.concerns.find(x => x.id === id); if (c) a.push(c.say + '。'); });
  if (!(Math.abs(S.mid - S.root) < 1 && Math.abs(S.ends - S.root) < 1)) a.push('根元と毛先で髪の状態が違うので、薬剤を塗り分けて全体をきれいにつなげますね。');
  if (S.gray >= 10) a.push('白髪の量は場所によって違うので、しっかり染まるように塗り分けていきます。');
  return a.join('\n');
}

/* ---------- 画面 ---------- */
const seg = (key, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" data-act="set" data-k="${key}" data-id="${v}" aria-pressed="${String(S[key]) === String(v)}">${l}</button>`).join('')}</div>`;
const lvOpts = (v, from = 3, to = 20) => Array.from({ length: to - from + 1 }, (_, i) => from + i).map(n => `<option value="${n}"${Number(v) === n ? ' selected' : ''}>${n} Lv</option>`).join('');
function render() {
  const m = $('main');
  if (S.user === undefined) { m.innerHTML = '<div class="empty">読み込んでいます</div>'; return; }
  if (!S.user) { $('nav').hidden = true; $('reset').hidden = true; m.innerHTML = loginView(); return; }
  if (S.err) { m.innerHTML = `<div class="empty">${esc(S.err)}</div>`; return; }
  if (!S.kb) { m.innerHTML = '<div class="empty">薬剤データを読み込んでいます</div>'; return; }
  $('nav').hidden = false; $('reset').hidden = S.tab !== 'r';
  $('tabs').innerHTML = [['r', 'レシピ'], ['m', '薬剤マスタ']].map(([k, l]) => `<button type="button" data-act="tab" data-id="${k}" aria-current="${S.tab === k ? 'page' : 'false'}">${l}</button>`).join('');
  m.innerHTML = S.tab === 'm' ? masterView() : (S.view === 'result' ? resultView() : pickView());
}
function loginView() {
  return `<form class="card login" id="login-form"><h3>ログイン</h3><div class="sub">在庫アプリと同じアカウントでログインします。</div>
    <label class="lbl">メールアドレス<input class="field" id="lg-email" type="email" autocomplete="username" required></label>
    <label class="lbl">パスワード<input class="field" id="lg-pass" type="password" autocomplete="current-password" required></label>
    <div class="err" id="lg-err"></div><button class="btn primary">ログイン</button></form>`;
}
function pickView() {
  const sug = suggestions();
  const wordsHtml = impWords().map(w => `<button type="button" class="chip" data-act="pick" data-k="imp" data-id="${esc(w)}" aria-pressed="${S.imp.includes(w)}">${esc(w)}</button>`).join('');
  const impBox = `<details class="impbox"${S.imp.length || S.impOpen ? ' open' : ''}><summary data-act="impOpen">なりたい印象から決める（任意）</summary><div class="impin"><div class="sub">お客さまの言葉に近いものを選ぶと、明るさと色味の候補が出ます。</div>
    <div class="chips">${wordsHtml}</div>
    <div class="row2"><label class="lbl">肌（ファンデーション）<select data-chg="skin"><option value="">わからない</option><option value="yellow"${S.skin === 'yellow' ? ' selected' : ''}>オークル系（イエローベース）</option><option value="blue"${S.skin === 'blue' ? ' selected' : ''}>ピンク系（ブルーベース）</option></select></label>
    <label class="lbl">瞳の明るさ<select data-chg="eye"><option value="">—</option>${lvOpts(S.eye, 3, 12)}</select></label></div>
    ${sug.length ? `<div class="sug">${sug.map(o => { const t = bandTarget(o.lv); const on = Number(S.t) === t && S.hue === o.h.h; return `<button type="button" data-act="sug" data-t="${t}" data-h="${esc(o.h.h)}" aria-pressed="${on}"><span class="sw" style="background:${HUE_C[o.h.h]}"></span><div><b>${t}Lv前後 ・ ${esc(o.h.h)}系</b><span>${esc(o.words.join('・'))} ／ ${esc(o.lv.look)}</span></div></button>`; }).join('')}</div>` : ''}
    ${S.skin ? `<div class="sub">${esc(S.kb.rules.skin)}</div>` : ''}${S.eye ? `<div class="sub">${esc(S.kb.rules.eye)}（瞳${S.eye}Lv → ${Number(S.eye) + 1}〜${Number(S.eye) + 2}Lvがおすすめ）</div>` : ''}
  </div></details>`;
  return `
  <section class="card"><div class="step-t"><i>1</i>今の髪</div>
    <div class="lvsel"><label>根元（新生部）<select data-chg="root">${lvOpts(S.root)}</select></label><label>中間<select data-chg="mid">${lvOpts(S.mid)}</select></label><label>毛先<select data-chg="ends">${lvOpts(S.ends)}</select></label></div>
    <div class="q"><span>白髪率（根元）</span>${seg('gray', [[0, 'なし'], [10, '10%'], [30, '30%'], [50, '50%'], [70, '70%〜']])}</div>
    <div class="q"><span>メラニン（新生部）</span>${seg('mel', [['', 'わからない'], ['red', '赤系（赤味が出やすい）'], ['yellow', '黄系（褪色が早い）']])}</div>
    <div class="q"><span>弾力</span>${seg('elas', [['hard', '硬い'], ['normal', '普通'], ['soft', 'やわらかい']])}</div>
    <div class="chips">${[['dmg', 'ダメージ大（根元と毛先の差3Lv以上）'], ['heat', '熱ダメージ（縮毛矯正・アイロン）'], ['residue', '毛先に暗い残留色素'], ['oily', '油分が多い']].map(([k, l]) => `<button type="button" class="chip" data-act="flag" data-k="${k}" aria-pressed="${!!S[k]}">${l}</button>`).join('')}</div>
  </section>
  <section class="card"><div class="step-t"><i>2</i>仕上がり</div>
    <div class="sub">明るさと色味を選ぶだけでレシピが出ます。迷ったら下の「なりたい印象から決める」を開いてください。</div>
    <div class="row2"><label class="lbl">明るさ<select data-chg="t"><option value="0">選ぶ</option>${lvOpts(S.t, 4, 19)}</select></label>
    <label class="lbl">ブランド<select data-chg="brand">${BRAND_PREF.map(([v, l]) => `<option value="${v}"${S.brand === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="chips">${HUES.map(h => `<button type="button" class="chip" data-act="set" data-k="hue" data-id="${esc(h)}" aria-pressed="${S.hue === h}" style="${S.hue === h ? '' : `border-left:6px solid ${HUE_C[h]}`}">${esc(h)}</button>`).join('')}</div>
      ${impBox}
  </section>
  <section class="card"><div class="step-t"><i>3</i>要望・お悩み（任意）</div>
    <div class="chips">${S.kb.concerns.map(c => `<button type="button" class="chip" data-act="pick" data-k="con" data-id="${c.id}" aria-pressed="${S.con.includes(c.id)}">${esc(c.label)}</button>`).join('')}</div>
  </section>
  <button type="button" class="btn primary" data-act="go" ${Number(S.t) && S.hue ? '' : 'disabled'} style="padding:14px;font-size:16px;border-radius:12px">${Number(S.t) && S.hue ? `${S.t}Lv・${esc(S.hue)}系のレシピを出す` : '明るさと色味を選んでください'}</button>`;
}
function zoneHtml(z) {
  const p = z.p, tot = p.lines.reduce((a, l) => a + l.part, 0);
  return `<div class="zone"><div class="zone-h"><b>${esc(z.k)}</b><span>今 ${p.cur}Lv → ${Number.isInteger(p.t) ? p.t : p.t.toFixed(1)}Lv${p.fin != null && Math.abs(p.fin - p.t) >= 1 ? `（目安 ${p.fin}Lv）` : ''}</span></div><div class="zone-b">
    ${p.steps.map(s => `<span class="step">${esc(s.k)}</span><div class="sub" style="color:var(--ink)">${esc(s.txt)}</div>`).join('')}
    ${p.lines.length ? `<div class="mix">${p.lines.map(l => `<div><i>${p.lines.length > 1 ? l.part : ''}</i><b>${esc(l.s.name)}${l.s.ok ? '' : '<span class="guess">色相は推定</span>'}</b><small>${esc(l.note || '')}</small></div>`).join('')}</div>` : '<div class="sub">合う薬剤が在庫にありません。薬剤マスタで色相を設定してください</div>'}
    <div class="kv">${p.oxy ? `<span><b>第2剤</b>${esc(p.oxy)}</span>` : ''}<span><b>放置</b>${esc(p.time)}</span>${p.lines.length > 1 ? `<span><b>比率</b>${p.lines.map(l => l.part).join('：')}</span>` : ''}</div>
    ${p.tips.length ? `<ul class="tips">${[...new Set(p.tips)].map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
  </div></div>`;
}
function resultView() {
  const zs = plans(), t = Number(S.t);
  const lv = S.kb.levels.find(l => t >= l.min && t <= l.max), hh = S.kb.hues.find(h => h.h === S.hue);
  return `<section class="plan"><div class="plan-h"><b>${t}Lv ・ ${esc(S.hue)}系</b><span>${esc(lv ? lv.look : '')}${hh ? ' ／ ' + esc(hh.imp.slice(0, 3).join('・')) : ''}</span></div>
    <div class="plan-b">${zs.map(zoneHtml).join('')}
      ${zs.some(z => z.p.guess) ? '<div class="sub">「色相は推定」の薬剤は、薬剤マスタで色相を確認すると正確になります。</div>' : ''}
      <div class="sub">放置時間：寒色は早く、暖色はゆるやかに発色。暖色で根元と毛先の差が出るときは中間毛先から先に塗る。</div>
    </div></section>
  <section class="card"><h3>お客さまへの説明</h3><div class="sub">結論 → 理由 の順で。専門用語は使わずに。</div>
    <textarea class="talk" id="talk">${esc(talk(zs))}</textarea><div><button type="button" class="btn small" data-act="copy">コピー</button></div></section>
  ${S.con.length ? `<section class="card"><h3>要望・お悩みへの対応</h3><ul class="tips">${S.con.map(id => S.kb.concerns.find(c => c.id === id)).filter(Boolean).map(c => `<li><b>${esc(c.label)}</b>：${esc(c.fix)}</li>`).join('')}</ul></section>` : ''}
  <div style="display:flex;gap:8px"><button type="button" class="btn" data-act="back">条件を変える</button></div>
  <div class="sub">あくまで目安です。素材診断と毛束チェックで最終判断してください。パッチテスト（48時間前）を忘れずに。</div>`;
}
function masterView() {
  const by = {}; sh().forEach((s, i) => (by[s.b] ||= []).push([s, i]));
  const opts = h => ['ブラウン', 'ベージュ', 'グレー', 'シルバー', '青', '緑', '紫', 'ピンク', '赤', '橙', '黄', 'クリア', 'ダーク'].map(x => `<option${x === h ? ' selected' : ''}>${x}</option>`).join('');
  return `<section class="card"><h3>薬剤マスタ</h3><div class="sub">在庫アプリにあるカラー剤と、その色相です。「確認済み」を外している色は推定なので、色見本と合わせて直してください。直したら下の保存を押します。</div>
    <div><button type="button" class="btn primary small" data-act="save" ${S.dirty ? '' : 'disabled'}>保存</button></div></section>
  ${Object.entries(by).map(([b, arr]) => `<section class="card"><h3>${esc(B(b).name || b)}</h3>${B(b).note ? `<div class="sub">${esc(B(b).note)}</div>` : ''}<div>${arr.map(([s, i]) => `<div class="mrow"><span>${esc(s.name.replace(/^(オルディーブ|アディクシー|エノグ|ヴィラロドラ|クリスタル) /, ''))}</span><select data-mh="${i}">${opts(s.h)}</select><label><input type="checkbox" data-mok="${i}"${s.ok ? ' checked' : ''}>確認済み</label></div>`).join('')}</div></section>`).join('')}`;
}

/* ---------- 操作 ---------- */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const { act, id, k } = el.dataset;
  if (act === 'impOpen') { S.impOpen = !el.closest('details').open; return; }
  if (act === 'tab') { S.tab = id; render(); window.scrollTo(0, 0); return; }
  if (act === 'set') { S[k] = /^\d+$/.test(id) && k !== 'hue' ? Number(id) : id; keep(); return; }
  if (act === 'flag') { S[k] = !S[k]; keep(); return; }
  if (act === 'pick') { const a = S[k], i = a.indexOf(id); i >= 0 ? a.splice(i, 1) : a.push(id); keep(); return; }
  if (act === 'sug') { S.t = Number(el.dataset.t); S.hue = el.dataset.h; keep(); return; }
  if (act === 'go') { S.view = 'result'; render(); window.scrollTo(0, 0); return; }
  if (act === 'back') { S.view = 'pick'; render(); window.scrollTo(0, 0); return; }
  if (act === 'reset') { Object.assign(S, init0()); render(); window.scrollTo(0, 0); return; }
  if (act === 'copy') { const t = $('talk'); try { await navigator.clipboard.writeText(t.value); toast('コピーしました'); } catch (e) { t.focus(); t.select(); toast('選択された文章をコピーしてください'); } return; }
  if (act === 'save') {
    try { await firebase.firestore().doc('cl_kb/v1').set({ json: JSON.stringify(S.kb), at: Date.now(), by: (S.user && S.user.email) || '' }, { merge: true }); S.dirty = false; toast('薬剤マスタを保存しました'); render(); }
    catch (e) { toast('保存できませんでした：' + e.message); }
  }
});
function keep() { const y = window.scrollY; render(); window.scrollTo(0, y); }
document.addEventListener('change', ev => {
  const el = ev.target;
  if (el.dataset.chg) { const k = el.dataset.chg; S[k] = ['skin', 'brand'].includes(k) ? el.value : Number(el.value) || (k === 'eye' ? '' : 0); if (['root'].includes(k) && S.mid === S.ends && S.mid < S.root) { /* 何もしない */ } keep(); return; }
  if (el.dataset.mh) { S.kb.shades[Number(el.dataset.mh)].h = el.value; S.dirty = true; keep(); return; }
  if (el.dataset.mok) { S.kb.shades[Number(el.dataset.mok)].ok = el.checked; S.dirty = true; keep(); return; }
});
document.addEventListener('submit', async ev => {
  if (ev.target.id !== 'login-form') return; ev.preventDefault();
  try { await firebase.auth().signInWithEmailAndPassword($('lg-email').value.trim(), $('lg-pass').value); } catch (e) { $('lg-err').textContent = 'メールアドレスかパスワードが違います'; }
});
(function init() {
  if (typeof firebaseConfig === 'undefined' || !window.firebase) { $('main').innerHTML = '<div class="empty">設定ファイル（config.js）が読み込めません。</div>'; return; }
  firebase.initializeApp(firebaseConfig);
  const db = firebase.firestore();
  firebase.auth().onAuthStateChanged(async u => {
    S.user = u || null; render();
    if (u && !S.kb) {
      try { const d = await db.doc('cl_kb/v1').get(); if (!d.exists) throw new Error('まだ登録されていません'); S.kb = JSON.parse(d.data().json); }
      catch (e) { S.err = '薬剤データを読み込めません：' + e.message; }
      render();
    }
  });
})();
window.__color = { S, plans, zonePlan, suggestions };
