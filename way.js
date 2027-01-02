/* achieve WAY — Notion から引っ越した社内マニュアル
   中身はすべて Firestore（ログイン必須）。GitHub には本文を置かない（外部流出厳禁）。
   way_pages        : ページ { cat, sec, title, icon, body(markdown), order, pubAt, at, by, byName, deleted }
   way_reads/{人}   : 既読 { r: { pageId|m_mtgId: 時刻 } }
   way_lists/main   : チェック項目 { open:[{id,t}], close:[], clean:[] }
   way_check/{店}_{日付} : チェック記録 { d: { 'open_ID': {by, n, at} } }
   way_mtg          : 議事録 { kind(all/hair/liss/till), date, title, body, pubAt, at, by, byName, deleted }
   way_conf/bw      : beauty week の採点項目 { areas:[{a, items:[]}] }
   way_bw/{店}_{YYYY-MM} : 採点 { s: { '場所／項目': 1-5 }, note: { 場所: 文 }, at, by, byName }
   way_files        : 画像・PDF { name, type, size, n } ＋ parts/{i} { d: base64 } に分けて保存 */
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CATS = [
  ['about', '🏢', '私たちについて', 'Mission・Vision・Value・組織図'],
  ['rules', '📘', 'ルール・社内規定', '勤怠・身だしなみ・有給・福利厚生'],
  ['ops', '🛠️', '業務マニュアル', '開店〜退勤・準備物・予約・緊急時'],
  ['manner', '🤝', '接遇・マナー', 'お出迎え・電話・LINE・動画'],
  ['edu', '🎓', 'カリキュラム・ソムリエ', '技術規定・ソムリエ・個人レッスン'],
  ['career', '🌱', 'キャリアパス', 'スタッフキャリア・技術者キャリア'],
  ['kpi', '📊', '数字・実績', 'KGI・KPI・前年対比'],
];
const CAT = Object.fromEntries(CATS.map(c => [c[0], c]));
const STORES = [['hair', 'achieve'], ['liss', 'Liss'], ['till', 'till']];
const SN = Object.fromEntries(STORES);
const MTGK = [['all', '全体'], ['hair', 'achieve'], ['liss', 'Liss'], ['till', 'till']];
const MK = Object.fromEntries(MTGK);
const CHK = [['open', '開店準備'], ['close', '退勤'], ['clean', '掃除']];
const LV = [
  [5, 'プロ基準・感動レベル', '汚れゼロ＋細部まで整っている。鏡・床・設備すべて“光っている状態”。お客様が「綺麗」と感じ見本となるレベル。', '“また来たい”を空間で作れている'],
  [4, '合格・高水準', '目立つ汚れなし。基本項目すべてクリア、基本項目以外も清潔。安心して過ごせる。', '“不快ゼロ”の状態'],
  [3, '最低ライン', '大きな汚れはないが細部が甘い。見えにくい部分に髪・ホコリあり。', '“気づけるかどうかの差が出るゾーン”'],
  [2, '改善必要', '複数箇所に汚れ・乱れあり。一目で「掃除甘い」と分かる。', '“お金を頂く空間としてNG”'],
  [1, '大幅な改善が必要', '明らかな汚れ・放置状態。髪の毛が溜まっている。トイレ・シャンプーなど不衛生。', '“クレームレベル”'],
];
const SC = { 5: '#1f6b4a', 4: '#3f7fb5', 3: '#b88a1e', 2: '#c2611f', 1: '#b3261e' };
const MTG_TPL = '## 連絡事項\n- \n\n## 数字\n- \n\n## 成功体験\n- \n\n## MORE（もっとこうしたら）\n- \n\n## 次回までに\n- \n';

let db;
const S = {
  user: undefined, err: '', pages: [], pagesReady: false, reads: {}, lists: null, check: null, checkKey: '',
  mtg: [], mtgReady: false, bwConf: null, bw: {}, tab: 'home', view: null, q: '', store: '', date: '', month: '', mk: '',
  bwStore: '', sort: false, listEdit: '', draft: null, busy: false,
};
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const ymNow = () => today().slice(0, 7);
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const DW = '日月火水木金土';
const mdw = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}（${DW[d.getDay()]}）`; };
const ymL = s => { const [y, m] = s.split('-'); return `${y}年${+m}月`; };
const dateL = s => s.length > 7 ? `${ymL(s.slice(0, 7))}${+s.slice(8)}日` : ymL(s);
const ago = t => { if (!t) return ''; const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const isAdmin = () => WHO.isAdmin();
const meId = () => WHO.me && WHO.me.id;
const myReads = () => (S.reads[meId()] || {});
const unreadP = p => p.pubAt && p.pubAt > (myReads()[p.id] || 0) && p.by !== meId();
const unreadM = m => m.pubAt && m.pubAt > (myReads()['m_' + m.id] || 0) && m.by !== meId();
const livePages = () => S.pages.filter(p => !p.deleted);
const liveMtg = () => S.mtg.filter(m => !m.deleted);
const myStore = () => (WHO.me && SN[WHO.me.store]) ? WHO.me.store : 'hair';
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 2200); }

/* ---------- 本文（かんたんなマークダウン） ---------- */
function inl(s) {
  let o = esc(s);
  o = o.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, a, src) => img(a, src));
  o = o.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => link(t, u));
  o = o.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  return o;
}
function img(alt, src) {
  if (src.startsWith('file:')) return `<img data-file="${src.slice(5)}" alt="${alt}">`;
  if (/^https?:/.test(src)) return `<img src="${src}" alt="${alt}" loading="lazy">`;
  return `<span class="ph">画像（Notionから移行待ち）</span>`;
}
function link(t, u) {
  if (u.startsWith('file:')) return `<button type="button" class="att" data-act="file" data-id="${u.slice(5)}">${t}</button>`;
  if (u.startsWith('notion-file-block:')) return `<span class="att pend">${t}<small>（移行待ち）</small></span>`;
  if (u.startsWith('page:')) return `<a href="#" data-act="open" data-id="${u.slice(5)}">${t}</a>`;
  if (/^https?:/.test(u)) return `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
  if (/^[\w-]+\.html/.test(u)) return `<a href="${u}">${t}</a>`;
  return t;
}
function md(src) {
  const L = String(src || '').replace(/\r/g, '').split('\n');
  const out = []; let para = [], hn = 0;
  const flush = () => { if (para.length) { out.push(`<p>${para.map(inl).join('<br>')}</p>`); para = []; } };
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (!l.trim()) { flush(); continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { flush(); const n = m[1].length + 1; out.push(n <= 3 ? `<h${n} id="h${++hn}">${inl(m[2])}</h${n}>` : `<h${n}>${inl(m[2])}</h${n}>`); continue; }
    if (/^\s*(---+|⸻)\s*$/.test(l)) { flush(); out.push('<hr>'); continue; }
    if (/^>/.test(l)) { flush(); const q = []; while (i < L.length && /^>/.test(L[i])) { q.push(L[i].replace(/^>\s?/, '')); i++; } i--; out.push(`<blockquote>${q.map(inl).join('<br>')}</blockquote>`); continue; }
    if (/^\s*\|/.test(l)) {
      flush(); const rows = []; while (i < L.length && /^\s*\|/.test(L[i])) { rows.push(L[i]); i++; } i--;
      const cells = r => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const body = rows.filter(r => r.replace(/[|:\-\s]/g, '') !== '');
      const [h, ...rest] = body;
      out.push(`<div class="tbl"><table><thead><tr>${cells(h).map(c => `<th>${inl(c)}</th>`).join('')}</tr></thead><tbody>${rest.map(r => `<tr>${cells(r).map(c => `<td>${inl(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      flush(); const items = [];
      while (i < L.length && (/^\s*([-*]|\d+\.)\s+/.test(L[i]) || (/^\s{2,}\S/.test(L[i]) && items.length))) {
        const mm = L[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
        if (mm) items.push({ d: Math.floor(mm[1].replace(/\t/g, '  ').length / 2), o: /\d/.test(mm[2]), t: mm[3] });
        else items[items.length - 1].t += '\n' + L[i].trim();
        i++;
      }
      i--;
      let h = '', stack = [];
      for (const it of items) {
        while (stack.length > it.d + 1) { h += `</li></${stack.pop()}>`; }
        if (stack.length === it.d + 1) h += '</li>';
        while (stack.length < it.d + 1) { const tg = it.o ? 'ol' : 'ul'; h += `<${tg}>`; stack.push(tg); }
        const t = it.t.replace(/^\[( |x)\]\s*/, (m, x) => x === 'x' ? '☑ ' : '☐ ');
        h += `<li>${t.split('\n').map(inl).join('<br>')}`;
      }
      while (stack.length) h += `</li></${stack.pop()}>`;
      out.push(h); continue;
    }
    para.push(l);
  }
  flush();
  return out.join('');
}
const plain = s => String(s || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[#>*|`-]/g, ' ').replace(/\s+/g, ' ').trim();
const isBlank = p => !plain(p.body);

/* ---------- 画像・ファイル ---------- */
const FC = {};
async function fileURL(id) {
  if (FC[id]) return FC[id];
  FC[id] = (async () => {
    const ref = db.collection('way_files').doc(id), m = await ref.get();
    if (!m.exists) throw new Error('ファイルが見つかりません');
    const meta = m.data(), parts = await ref.collection('parts').get();
    const b64 = parts.docs.sort((a, b) => +a.id - +b.id).map(d => d.data().d).join('');
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return { url: URL.createObjectURL(new Blob([u8], { type: meta.type || 'application/octet-stream' })), name: meta.name, type: meta.type };
  })();
  try { return await FC[id]; } catch (e) { delete FC[id]; throw e; }
}
function hydrate() {
  document.querySelectorAll('img[data-file]').forEach(async el => {
    try { const f = await fileURL(el.dataset.file); el.src = f.url; } catch (e) { el.alt = '画像を読み込めませんでした'; }
  });
}
const b64of = blob => new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = ng; r.readAsDataURL(blob); });
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif)/.test(file.type)) return file;
  const bmp = await createImageBitmap(file).catch(() => null); if (!bmp) return file;
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(ok => c.toBlob(b => ok(b || file), 'image/jpeg', 0.82));
}
async function saveFile(file) {
  const blob = file.type.startsWith('image/') ? await shrink(file) : file;
  if (blob.size > 25 * 1024 * 1024) throw new Error('25MBより大きいファイルは入れられません');
  const b64 = await b64of(blob), CH = 900000, n = Math.ceil(b64.length / CH) || 1;
  const ref = db.collection('way_files').doc();
  for (let i = 0; i < n; i++) await ref.collection('parts').doc(String(i)).set({ d: b64.slice(i * CH, (i + 1) * CH) });
  await ref.set({ name: file.name, type: blob.type || file.type, size: blob.size, n, at: Date.now(), by: meId() || '' });
  return ref.id;
}

/* ---------- 画面の移動 ---------- */
function go(view, tab) {
  history.pushState({ tab: tab || S.tab, view }, '');
  S.view = view; if (tab) S.tab = tab; S.sort = false; render(); window.scrollTo(0, 0);
}
window.addEventListener('popstate', ev => {
  if (S.view && S.view.t === 'edit' && S.draft && S.draft.dirty && !confirm('編集中の内容を捨てて戻りますか？')) { history.pushState({ tab: S.tab, view: S.view }, ''); return; }
  const st = ev.state || {}; S.view = st.view || null; S.tab = st.tab || 'home'; S.draft = null; render();
});
function back() { history.back(); }

/* ---------- アイコン・色 ---------- */
const IC = {
  about: '<path d="M12 3l8 3.5v5.2c0 4.6-3.3 8.1-8 9.3-4.7-1.2-8-4.7-8-9.3V6.5z"/><path d="M8.5 12l2.4 2.4 4.6-4.8"/>',
  rules: '<path d="M5 4.5A1.5 1.5 0 016.5 3H19v15H6.5A1.5 1.5 0 005 19.5z"/><path d="M5 19.5A1.5 1.5 0 006.5 21H19v-3"/><path d="M9 7h6M9 10.5h4"/>',
  ops: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 3h6v3H9zM8.5 11h7M8.5 15h4.5"/>',
  manner: '<path d="M4 6.5A2.5 2.5 0 016.5 4h11A2.5 2.5 0 0120 6.5v7a2.5 2.5 0 01-2.5 2.5H10l-4.5 4v-4h-1A.5.5 0 014 15.5z"/><path d="M8.5 10h.01M12 10h.01M15.5 10h.01"/>',
  edu: '<path d="M2.5 9.5L12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5V16c3 2.2 8 2.2 11 0v-4.5M21.5 9.5V14"/>',
  career: '<path d="M4 20h4.5v-4.5H13V11h4.5V6.5H20"/><path d="M16 4h4v4"/>',
  kpi: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6" rx="1"/><rect x="10.5" y="6" width="3" height="11" rx="1"/><rect x="15.5" y="13" width="3" height="4" rx="1"/>',
  mtg: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3M8 17h6"/>',
  bw: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z"/><path d="M18.5 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  home: '<path d="M4 10.5L12 4l8 6.5V19a1.5 1.5 0 01-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 014 19z"/>',
  check: '<rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M8.5 12.2l2.5 2.5 4.6-5"/>',
  chev: '<path d="M9.5 6l6 6-6 6"/>',
  back: '<path d="M14.5 6l-6 6 6 6"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M19.5 14.5A8 8 0 019.5 4.5a8 8 0 1010 10z"/>',
  broom: '<path d="M14 3l-4 9M7 12h8l2 9H5z"/><path d="M9 16v5M13 16v5"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
const svg = (n, c) => `<svg class="i ${c || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || ''}</svg>`;
const CC = { about: '#24345a', rules: '#2c6a68', ops: '#38598f', manner: '#9a4a5a', edu: '#8b6a35', career: '#4d7849', kpi: '#5b4a80', mtg: '#24345a', bw: '#a0803f' };
const CHI = { open: 'sun', close: 'moon', clean: 'broom' };
const canSee = p => !isBlank(p) || isAdmin();
const catPages = cat => livePages().filter(p => p.cat === cat && canSee(p)).sort((a, b) => (a.order || 0) - (b.order || 0));
const greet = () => { const h = new Date().getHours(); return h < 11 ? 'おはようございます' : h < 18 ? 'こんにちは' : 'おつかれさまです'; };
const ring = (n, t, sz = 46) => { const r = (sz - 6) / 2, c = 2 * Math.PI * r, f = t ? n / t : 0;
  return `<svg class="ring" width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}" aria-hidden="true"><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" class="rb"/><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" class="rf" stroke-dasharray="${c * f} ${c}" transform="rotate(-90 ${sz / 2} ${sz / 2})"/></svg>`; };

/* ---------- 表示 ---------- */
function render() {
  const m = $('main');
  $('who').hidden = !S.user || !WHO.me;
  if (S.user === undefined) { m.innerHTML = '<div class="empty">読み込んでいます</div>'; return; }
  if (!S.user) { $('nav').hidden = true; m.innerHTML = loginView(); return; }
  if (S.err) { m.innerHTML = `<div class="card"><div class="err">${esc(S.err)}</div></div>`; return; }
  const g = WHO.gate();
  if (g) { $('nav').hidden = true; m.innerHTML = g; return; }
  $('who').innerHTML = WHO.bar() + ' <span class="sw">切替</span>';
  if (!S.pagesReady || !S.mtgReady) { m.innerHTML = '<div class="empty">読み込んでいます</div>'; return; }
  if (!S.store) S.store = myStore();
  if (!S.bwStore) S.bwStore = myStore();
  if (!S.date) S.date = today();
  if (!S.month) S.month = ymNow();
  watchCheck();
  const v = S.view;
  document.body.dataset.v = v ? v.t : S.tab;
  $('hl').innerHTML = v ? `<button type="button" class="back" data-act="back">${svg('back')}<b>${esc(backLabel())}</b></button>` : '<div class="brand"><span>achieve</span> WAY</div>';
  const nU = livePages().filter(unreadP).length, nM = liveMtg().filter(unreadM).length;
  const tabs = [['home', 'home', 'ホーム', nU], ['check', 'check', 'チェック', 0], ['mtg', 'mtg', '議事録', nM], ['bw', 'bw', 'beauty week', 0]];
  $('nav').hidden = false;
  $('tabs').innerHTML = tabs.map(([id, ic, l, n]) => `<button type="button" data-act="tab" data-id="${id}" ${S.tab === id && !(v && v.t === 'edit') ? 'aria-current="page"' : ''}>${svg(ic)}<span>${l}</span>${n ? `<i class="dot">${n}</i>` : ''}</button>`).join('');
  m.innerHTML = v ? (v.t === 'cat' ? catView(v.id) : v.t === 'page' ? pageView(v.id) : v.t === 'edit' ? editView() : v.t === 'mtg' ? mtgView(v.id) : v.t === 'lists' ? listsView() : v.t === 'reads' ? readsView(v.id) : '')
    : S.tab === 'check' ? checkView() : S.tab === 'mtg' ? mtgList() : S.tab === 'bw' ? bwView() : homeView();
  hydrate();
}
function backLabel() {
  const v = S.view;
  if (v.t === 'page') { const p = S.pages.find(x => x.id === v.id); return p ? (CAT[p.cat] || [])[2] || '戻る' : '戻る'; }
  if (v.t === 'mtg') return '議事録';
  if (v.t === 'cat' || v.t === 'lists') return S.tab === 'check' ? 'チェック' : 'ホーム';
  return '戻る';
}
function loginView() {
  return `<form class="card login" id="login-form"><h3>ログイン</h3><div class="sub">在庫アプリと同じアカウントでログインします。</div>
    <label class="lbl">メールアドレス<input class="field" id="lg-email" type="email" autocomplete="username" required></label>
    <label class="lbl">パスワード<input class="field" id="lg-pass" type="password" autocomplete="current-password" required></label>
    <div class="err" id="lg-err"></div><button class="btn primary">ログイン</button></form>`;
}
function pageRow(p, sort, n) {
  const c = CC[p.cat] || 'var(--accent)';
  return `<button type="button" class="row" data-act="open" data-id="${p.id}" style="--c:${c}">
    <span class="no">${n != null ? pad(n) : svg(p.cat)}</span>
    <span class="rt"><b>${esc(p.title)}</b>${S.q ? `<small>${esc(snip(p.body, S.q))}</small>` : n == null ? `<small>${esc((CAT[p.cat] || [])[2] || '')}</small>` : ''}</span>
    <span class="re">${unreadP(p) ? '<span class="new">NEW</span>' : isBlank(p) ? '<span class="blank">準備中</span>' : ''}${sort ? `<span class="sortb"><button type="button" data-act="mv" data-id="${p.id}" data-d="-1" aria-label="上へ">↑</button><button type="button" data-act="mv" data-id="${p.id}" data-d="1" aria-label="下へ">↓</button></span>` : svg('chev', 'cv')}</span></button>`;
}
function snip(body, q) {
  const t = plain(body), i = t.toLowerCase().indexOf(q.toLowerCase());
  return i < 0 ? t.slice(0, 40) : (i > 14 ? '…' : '') + t.slice(Math.max(0, i - 14), i + 40);
}
function searchBox(cls) { return `<label class="search ${cls || ''}">${'<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>'}<input id="q" type="search" placeholder="マニュアルを検索　例：有給・クレーム・爪" value="${esc(S.q)}" aria-label="マニュアルを検索" autocomplete="off"></label>`; }
function homeView() {
  const P = livePages().filter(canSee);
  if (S.q.trim()) {
    const q = S.q.trim().toLowerCase();
    const hit = P.filter(p => (p.title + ' ' + plain(p.body)).toLowerCase().includes(q));
    const mh = liveMtg().filter(m => (m.title + ' ' + plain(m.body)).toLowerCase().includes(q));
    return `<section class="hero slim">${searchBox('in')}</section>
      <div class="h2"><span>検索結果</span><small>${hit.length + mh.length}件</small></div>
      ${hit.length || mh.length ? `${hit.length ? `<div class="list">${hit.map(p => pageRow(p)).join('')}</div>` : ''}
      ${mh.length ? `<div class="list">${mh.map(mtgRow).join('')}</div>` : ''}` : '<div class="empty">見つかりませんでした</div>'}`;
  }
  const un = P.filter(unreadP), um = liveMtg().filter(unreadM);
  const lists = S.lists || {}, ck = (S.check && S.check.d) || {};
  const quick = CHK.map(([k, l]) => { const it = lists[k] || [], n = it.filter(x => ck[k + '_' + x.id]).length, ok = it.length && n === it.length;
    return `<button type="button" class="qk ${ok ? 'done' : ''}" data-act="tab" data-id="check"><span class="rw">${ring(n, it.length)}${svg(ok ? 'check' : CHI[k])}</span><b>${l}</b><small>${it.length ? `${n}/${it.length}` : '未設定'}</small></button>`; }).join('');
  const lastM = liveMtg().sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.at - a.at)[0];
  const rec = S.bw[S.bwStore + '_' + ymNow()] || {}, areas = (S.bwConf && S.bwConf.areas) || [];
  STORES.forEach(([k]) => watchBw(k + '_' + ymNow()));
  const avg = allAvg(rec, areas);
  return `<section class="hero">
      <div class="hk">${mdw(today())}</div>
      <div class="hg">${greet()}、<b>${esc(WHO.me.name)}</b>さん</div>
      ${searchBox('in')}
      <div class="mv"><div><span>MISSION</span>achieve Groupを通じて関わる全ての人を幸せに</div><div><span>VISION</span>心、動かし人生に彩りを</div></div>
    </section>
    ${un.length || um.length ? `<section class="notice"><div class="h2">${svg('bell')}<span>新しいお知らせ</span><small>${un.length + um.length}件</small></div><div class="list">${un.map(p => pageRow(p)).join('')}${um.map(mtgRow).join('')}</div></section>` : ''}
    <div class="h2"><span>今日のチェック</span><small>${esc(SN[S.store])}・${mdw(S.date)}</small></div>
    <div class="quick">${quick}</div>
    <div class="h2"><span>マニュアル</span><small>${P.length}ページ</small></div>
    <div class="tiles">${CATS.map(([id, , l, d]) => { const ps = catPages(id), n = ps.filter(unreadP).length;
      return `<button type="button" class="tile" data-act="cat" data-id="${id}" style="--c:${CC[id]}"><span class="ti">${svg(id)}</span><b>${l}</b><small>${d}</small><span class="tc">${ps.length}ページ</span>${n ? `<i class="dot">${n}</i>` : ''}</button>`; }).join('')}</div>
    <div class="h2"><span>記録</span></div>
    <div class="wide">
      <button type="button" class="wtile" data-act="tab" data-id="mtg" style="--c:${CC.mtg}"><span class="ti">${svg('mtg')}</span><span class="wt"><b>MTG議事録</b><small>${lastM ? '最新 ' + esc(MK[lastM.kind] + '・' + dateL(lastM.date)) : 'まだありません'}</small></span>${svg('chev', 'cv')}</button>
      <button type="button" class="wtile" data-act="tab" data-id="bw" style="--c:${CC.bw}"><span class="ti">${svg('bw')}</span><span class="wt"><b>beauty week</b><small>${ymL(ymNow())}・${esc(SN[S.bwStore])} ${avg ? '平均 ' + f1(avg) : '未採点'}</small></span>${svg('chev', 'cv')}</button>
    </div>
    <div class="h2"><span>アプリ</span></div>
    <div class="apps">${APPS.map(([u, e, l, c, x]) => `<a class="app" href="${u}"${x ? ' target="_blank" rel="noopener"' : ''} style="--c:${c}"><span class="ai">${e}</span><b>${l}</b></a>`).join('')}</div>`;
}
const APPS = [
  ['report.html', '📈', '月報', '#38598f'],
  ['index.html', '📦', '在庫', '#2c6a68'],
  ['curriculum.html', '✂️', '技術', '#8b6a35'],
  ['attendance.html', '🕘', '勤怠', '#4d7849'],
  ['lesson.html', '📝', 'レッスン', '#9a4a5a'],
  ['https://achieve-style-posting.web.app', '📸', 'スタイル・ブログ投稿', '#5b4a80', 1],
];
function secsOf(cat) {
  const out = []; for (const p of catPages(cat)) { let g = out.find(x => x[0] === (p.sec || '')); if (!g) out.push(g = [p.sec || '', []]); g[1].push(p); }
  return out;
}
function catView(cat) {
  const c = CAT[cat]; if (!c) return '<div class="empty">見つかりません</div>';
  const secs = secsOf(cat); let n = 0;
  return `<section class="band" style="--c:${CC[cat]}"><span class="ti">${svg(cat)}</span><div><h1>${c[2]}</h1><p>${c[3]}・${catPages(cat).length}ページ</p></div></section>
    ${secs.map(([s, ps]) => `<section class="grp">${s ? `<div class="gt" style="--c:${CC[cat]}">${esc(s)}</div>` : ''}<div class="list">${ps.map(p => pageRow(p, S.sort, ++n)).join('')}</div></section>`).join('') || '<div class="empty">まだページがありません</div>'}
    ${isAdmin() ? `<div class="btns"><button type="button" class="btn primary" data-act="newPage" data-id="${cat}">${svg('plus')}ページを追加</button><button type="button" class="btn" data-act="sort">${S.sort ? '並べ替えを終わる' : '並べ替え'}</button></div>` : ''}`;
}
function readTargets() { return WHO.active().filter(p => p.role !== 'owner'); }
function pageView(id) {
  const p = S.pages.find(x => x.id === id);
  if (!p || p.deleted) return '<div class="empty">このページは見つかりません</div>';
  markRead(p.id);
  const notRead = p.pubAt ? readTargets().filter(s => s.id !== p.by && !((S.reads[s.id] || {})[p.id] >= p.pubAt)) : [];
  const c = CC[p.cat] || 'var(--accent)', body = isBlank(p) ? '' : md(p.body);
  let heads = [...body.matchAll(/<h2 id="(h\d+)">(.*?)<\/h2>/g)];
  if (heads.length < 3) heads = [...body.matchAll(/<h3 id="(h\d+)">(.*?)<\/h3>/g)];
  const ps = catPages(p.cat), i = ps.findIndex(x => x.id === p.id), prev = ps[i - 1], next = ps[i + 1];
  const mig = !p.by && p.byName === 'Notionから移行';
  return `<article class="art" style="--c:${c}">
    <header class="ah"><a href="#" class="chip2" data-act="cat" data-id="${p.cat}">${svg(p.cat)}${esc((CAT[p.cat] || [])[2] || '')}${p.sec ? '<em>／</em>' + esc(p.sec) : ''}</a>
      <h1>${esc(p.title)}</h1>${p.at && !mig ? `<div class="meta">更新 ${ago(p.at)}${p.byName ? '・' + esc(p.byName) : ''}</div>` : ''}</header>
    ${heads.length >= 3 ? `<nav class="toc" aria-label="目次">${heads.map(h => `<a href="#${h[1]}" data-act="toc" data-id="${h[1]}">${h[2].replace(/<[^>]+>/g, '')}</a>`).join('')}</nav>` : ''}
    <div class="doc">${body || `<p class="sub">まだ内容がありません。${isAdmin() ? '下の「編集」から書けます。' : ''}</p>`}</div>
  </article>
  ${prev || next ? `<nav class="pn">${prev ? `<button type="button" data-act="open" data-id="${prev.id}"><small>前へ</small><b>${esc(prev.title)}</b></button>` : '<span></span>'}${next ? `<button type="button" class="nx" data-act="open" data-id="${next.id}"><small>次へ</small><b>${esc(next.title)}</b></button>` : '<span></span>'}</nav>` : ''}
  ${isAdmin() ? `<div class="btns"><button type="button" class="btn primary" data-act="edit" data-id="${p.id}">${svg('pen')}編集</button>${p.pubAt ? `<button type="button" class="btn" data-act="reads" data-id="${p.id}">既読 ${readTargets().length - notRead.length} / ${readTargets().length}</button>` : ''}</div>` : ''}`;
}
function readsView(id) {
  const p = S.pages.find(x => x.id === id) || S.mtg.find(x => 'm_' + x.id === id);
  if (!p) return '<div class="empty">見つかりません</div>';
  const key = id, pub = p.pubAt || 0;
  const T = readTargets(), yes = T.filter(s => (S.reads[s.id] || {})[key] >= pub), no = T.filter(s => !((S.reads[s.id] || {})[key] >= pub));
  return `<section class="card"><h3>${esc(p.title)} の既読</h3><div class="sub">お知らせ：${ago(pub)}</div>
    <div class="group"><h2>まだ読んでいない（${no.length}人）</h2><div class="chips">${no.map(s => `<span class="chip">${esc(s.name)}</span>`).join('') || '<span class="sub">全員読みました</span>'}</div></div>
    <div class="group"><h2>読んだ（${yes.length}人）</h2><div class="chips">${yes.map(s => `<span class="chip" aria-pressed="true">${esc(s.name)}</span>`).join('')}</div></div></section>`;
}
let readQ = {};
function markRead(key) {
  const me = meId(); if (!me) return;
  const cur = myReads()[key] || 0, it = key.startsWith('m_') ? S.mtg.find(m => 'm_' + m.id === key) : S.pages.find(p => p.id === key);
  if (!it || !it.pubAt || cur >= it.pubAt || readQ[key]) return;
  readQ[key] = 1;
  db.collection('way_reads').doc(me).set({ r: { [key]: Date.now() } }, { merge: true }).finally(() => { delete readQ[key]; });
}

/* ---------- 編集 ---------- */
function editView() {
  const d = S.draft; if (!d) return '<div class="empty">編集するページがありません</div>';
  const isM = d.kind === 'mtg';
  const secs = isM ? [] : [...new Set(livePages().filter(p => p.cat === d.cat).map(p => p.sec).filter(Boolean))];
  return `<section class="card">
    <h3>${d.id ? '編集' : isM ? '議事録を書く' : 'ページを追加'}</h3>
    ${isM ? `<div class="row2"><label class="lbl">対象<select class="field" data-f="mk">${MTGK.map(([k, l]) => `<option value="${k}" ${d.mk === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="lbl">日付<input class="field" type="date" data-f="date" value="${esc(d.date.length === 7 ? d.date + '-01' : d.date)}"></label></div>`
      : `<div class="row2"><label class="lbl">アイコン<input class="field" data-f="icon" value="${esc(d.icon)}" maxlength="4"></label>
      <label class="lbl">場所<select class="field" data-f="cat">${CATS.map(([k, , l]) => `<option value="${k}" ${d.cat === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <label class="lbl">見出しグループ<input class="field" data-f="sec" value="${esc(d.sec)}" list="secs" placeholder="例：働き方"><datalist id="secs">${secs.map(s => `<option value="${esc(s)}">`).join('')}</datalist></label>`}
    <label class="lbl">タイトル<input class="field" data-f="title" value="${esc(d.title)}"></label>
    <div class="seg" role="group"><button type="button" data-act="mode" data-id="w" aria-pressed="${!d.pv}">書く</button><button type="button" data-act="mode" data-id="p" aria-pressed="${!!d.pv}">見た目を確認</button></div>
    ${d.pv ? `<div class="doc">${md(d.body) || '<p class="sub">まだ何も書いていません</p>'}</div>` : `
    <div class="tools">
      <button type="button" data-act="ins" data-id="h">見出し</button><button type="button" data-act="ins" data-id="b">太字</button>
      <button type="button" data-act="ins" data-id="ul">・箇条書き</button><button type="button" data-act="ins" data-id="ol">1. 番号</button>
      <button type="button" data-act="ins" data-id="ck">☐ チェック</button><button type="button" data-act="ins" data-id="q">囲み</button>
      <button type="button" data-act="ins" data-id="tb">表</button><button type="button" data-act="ins" data-id="hr">区切り線</button>
      <button type="button" data-act="ins" data-id="a">リンク</button><button type="button" data-act="pick" data-id="img">📷 写真</button><button type="button" data-act="pick" data-id="file">📎 PDFなど</button>
    </div>
    <textarea class="field" id="body" data-f="body" spellcheck="false">${esc(d.body)}</textarea>
    <details class="more"><summary>書き方のヒント</summary><div class="sub">「## 」で見出し、「- 」で箇条書き、「**ことば**」で太字、「&gt; 」で囲み。上のボタンを押すと入ります。</div></details>`}
    <label class="chk"><input type="checkbox" data-f="notify" ${d.notify ? 'checked' : ''}> みんなに「NEW」で知らせる（読むまで未読になります）</label>
    <div class="err" id="ed-err"></div>
    <div class="btns"><button type="button" class="btn primary" data-act="save" ${S.busy ? 'disabled' : ''}>${S.busy ? '保存中…' : '保存する'}</button>
      <button type="button" class="btn" data-act="back">やめる</button>
      ${d.id ? `<button type="button" class="btn danger" data-act="del" style="margin-left:auto">削除</button>` : ''}</div>
  </section>`;
}
function openEdit(p) {
  S.draft = { kind: 'page', id: p ? p.id : '', cat: p ? p.cat : (S.view && S.view.id) || 'ops', sec: p ? p.sec || '' : '', title: p ? p.title : '', icon: p ? p.icon || '📄' : '📄', body: p ? p.body || '' : '', notify: !p, pv: false, dirty: false };
  go({ t: 'edit' });
}
function openMtgEdit(m) {
  S.draft = { kind: 'mtg', id: m ? m.id : '', mk: m ? m.kind : (S.mk || 'all'), date: m ? m.date : today(), title: m ? m.title : '', body: m ? m.body || '' : MTG_TPL, notify: !m, pv: false, dirty: false };
  go({ t: 'edit' }, 'mtg');
}
const INS = {
  h: ['\n## ', ''], b: ['**', '**'], ul: ['\n- ', ''], ol: ['\n1. ', ''], ck: ['\n- [ ] ', ''], q: ['\n> ', ''], hr: ['\n\n---\n\n', ''],
  tb: ['\n| 項目 | 内容 |\n|---|---|\n| ', ' |  |\n'], a: ['[', '](https://)'],
};
function insert(pre, post, text) {
  const t = $('body'); if (!t) return;
  const a = t.selectionStart, b = t.selectionEnd, sel = text != null ? text : t.value.slice(a, b);
  t.value = t.value.slice(0, a) + pre + sel + post + t.value.slice(b);
  t.focus(); const c = a + pre.length + sel.length; t.setSelectionRange(c, c);
  S.draft.body = t.value; S.draft.dirty = true;
}
async function savePage() {
  const d = S.draft; if (!d || S.busy) return;
  if (!d.title.trim()) { $('ed-err').textContent = 'タイトルを入れてください'; return; }
  S.busy = true; render();
  const now = Date.now(), who = { at: now, by: meId(), byName: WHO.me.name };
  try {
    if (d.kind === 'mtg') {
      const data = Object.assign({ kind: d.mk, date: d.date, title: d.title.trim(), body: d.body }, who, d.notify ? { pubAt: now } : {});
      if (d.id) await db.collection('way_mtg').doc(d.id).update(data); else { data.pubAt = d.notify ? now : 0; data.deleted = false; await db.collection('way_mtg').add(data); }
    } else {
      const data = Object.assign({ cat: d.cat, sec: d.sec.trim(), title: d.title.trim(), icon: d.icon.trim() || '📄', body: d.body }, who, d.notify ? { pubAt: now } : {});
      if (d.id) { const old = S.pages.find(p => p.id === d.id); if (old && old.cat !== d.cat) data.order = nextOrder(d.cat); await db.collection('way_pages').doc(d.id).update(data); }
      else { data.order = nextOrder(d.cat); data.pubAt = d.notify ? now : 0; data.deleted = false; await db.collection('way_pages').add(data); }
    }
    S.busy = false; S.draft.dirty = false; toast('保存しました'); back();
  } catch (e) { S.busy = false; render(); $('ed-err').textContent = '保存できませんでした：' + e.message; }
}
const nextOrder = cat => Math.max(0, ...livePages().filter(p => p.cat === cat).map(p => p.order || 0)) + 1;
function confirmBox(msg, yes, fn) {
  const el = $('modal'); el.className = 'modal'; el.hidden = false;
  el.innerHTML = `<div class="card"><div>${esc(msg)}</div><div class="btns"><button type="button" class="btn ${/削除/.test(yes) ? 'danger' : 'primary'}" data-act="mYes">${esc(yes)}</button><button type="button" class="btn" data-act="mNo">やめる</button></div></div>`;
  confirmBox.fn = fn;
}

/* ---------- チェック ---------- */
let chkUnsub = null;
function watchCheck() {
  const key = S.store + '_' + S.date; if (S.checkKey === key) return;
  S.checkKey = key; S.check = null; chkUnsub && chkUnsub();
  chkUnsub = db.collection('way_check').doc(key).onSnapshot(s => { S.check = s.exists ? s.data() : { d: {} }; soft(); }, () => { S.check = { d: {} }; soft(); });
}
function checkView() {
  const lists = S.lists || {}, ck = (S.check && S.check.d) || {}, isToday = S.date === today();
  const all = CHK.reduce((a, [k]) => a + (lists[k] || []).length, 0), done = CHK.reduce((a, [k]) => a + (lists[k] || []).filter(x => ck[k + '_' + x.id]).length, 0);
  return `<section class="band" style="--c:${CC.career}"><span class="ti">${svg('check')}</span><div><h1>今日のチェック</h1><p>${esc(SN[S.store])}・${mdw(S.date)}${isToday ? '' : '（過去の記録）'}</p></div><span class="bn">${done}<small>/${all}</small></span></section>
    <div class="seg" role="group" aria-label="店舗">${STORES.map(([k, l]) => `<button type="button" data-act="store" data-id="${k}" aria-pressed="${S.store === k}">${l}</button>`).join('')}</div>
    <div class="daynav"><button type="button" class="nb" data-act="day" data-d="-1" aria-label="前の日">${svg('back')}</button><div><b>${mdw(S.date)}</b>${isToday ? '<small>今日</small>' : `<button type="button" class="lk" data-act="today">今日へ戻る</button>`}</div>
      <button type="button" class="nb" data-act="day" data-d="1" aria-label="次の日" ${isToday ? 'disabled' : ''}>${svg('chev')}</button></div>
    ${CHK.map(([k, l]) => { const it = lists[k] || [], n = it.filter(x => ck[k + '_' + x.id]).length;
      return `<section class="ckc ${it.length && n === it.length ? 'ok' : ''}"><div class="ckh"><span class="rw">${ring(n, it.length, 40)}${svg(CHI[k])}</span><div><b>${l}</b><small>${it.length ? `${n} / ${it.length} 完了` : '項目なし'}</small></div></div>
      ${it.length ? `<div class="cks">${it.map(x => { const v = ck[k + '_' + x.id];
        return `<button type="button" class="ck ${v ? 'on' : ''}" data-act="tick" data-k="${k}" data-id="${x.id}" ${isToday || isAdmin() ? '' : 'disabled'}><span class="box">${v ? svg('check') : ''}</span><span class="ct"><b>${esc(x.t)}</b>${v ? `<small>${esc(v.n)}・${ago(v.at).split(' ')[1]}</small>` : ''}</span></button>`; }).join('')}</div>`
      : `<div class="sub" style="padding:0 16px 16px">${isAdmin() ? '下の「チェック項目を編集」から追加できます。' : 'まだ項目がありません。'}</div>`}</section>`; }).join('')}
    ${isAdmin() ? `<button type="button" class="btn" data-act="lists">${svg('pen')}チェック項目を編集</button>` : ''}`;
}
async function tick(k, id) {
  const key = k + '_' + id, ck = (S.check && S.check.d) || {}, cur = ck[key];
  if (cur && cur.by !== meId() && !isAdmin()) { toast(`${cur.n}さんがチェックしました`); return; }
  const v = cur ? firebase.firestore.FieldValue.delete() : { by: meId(), n: WHO.me.name, at: Date.now() };
  await db.collection('way_check').doc(S.store + '_' + S.date).set({ d: { [key]: v }, store: S.store, date: S.date }, { merge: true });
}
function listsView() {
  const L = S.listEdit || (S.listEdit = JSON.parse(JSON.stringify(S.lists || {})));
  return `<section class="card"><h3>チェック項目を編集</h3><div class="sub">3店舗共通の項目です。順番は ↑↓ で入れ替えます。</div></section>
    ${CHK.map(([k, l]) => `<section class="card"><h3>${l}</h3>
      ${(L[k] || []).map((x, i) => `<div class="edrow"><input class="field" data-li="${k}" data-i="${i}" value="${esc(x.t)}"><span class="sortb"><button type="button" data-act="lmv" data-k="${k}" data-i="${i}" data-d="-1" aria-label="上へ">↑</button><button type="button" data-act="lmv" data-k="${k}" data-i="${i}" data-d="1" aria-label="下へ">↓</button><button type="button" data-act="ldel" data-k="${k}" data-i="${i}" aria-label="消す">✕</button></span></div>`).join('')}
      <button type="button" class="btn small" data-act="ladd" data-k="${k}">＋ 項目を追加</button></section>`).join('')}
    <div class="btns"><button type="button" class="btn primary" data-act="lsave">保存する</button><button type="button" class="btn" data-act="back">やめる</button></div>`;
}

/* ---------- MTG議事録 ---------- */
function mtgRow(m) {
  const d = m.date || '', mo = d ? +d.slice(5, 7) : '', dy = d.length > 7 ? +d.slice(8) : '';
  return `<button type="button" class="row mt" data-act="mopen" data-id="${m.id}"><span class="cal k-${m.kind}"><small>${esc(MK[m.kind] || '')}</small><b>${mo}<i>月</i></b>${dy ? `<small>${dy}日</small>` : ''}</span>
    <span class="rt"><b>${esc(m.title || dateL(d))}</b><small>${esc(snip(m.body, '') || '内容なし')}</small></span><span class="re">${unreadM(m) ? '<span class="new">NEW</span>' : ''}${svg('chev', 'cv')}</span></button>`;
}
function mtgList() {
  const ms = liveMtg().filter(m => !S.mk || m.kind === S.mk).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.at - a.at);
  const yrs = [...new Set(ms.map(m => (m.date || '').slice(0, 4)))];
  return `<section class="band" style="--c:${CC.mtg}"><span class="ti">${svg('mtg')}</span><div><h1>MTG議事録</h1><p>全体・achieve・Liss・till</p></div></section>
    <div class="seg" role="group" aria-label="対象">${[['', 'すべて'], ...MTGK].map(([k, l]) => `<button type="button" data-act="mk" data-id="${k}" aria-pressed="${S.mk === k}">${l}</button>`).join('')}</div>
    ${isAdmin() ? `<button type="button" class="btn primary" data-act="newMtg">${svg('plus')}議事録を書く</button>` : ''}
    ${ms.length ? yrs.map(y => `<section class="grp"><div class="gt" style="--c:${CC.mtg}">${y}年</div><div class="list">${ms.filter(m => (m.date || '').startsWith(y)).map(mtgRow).join('')}</div></section>`).join('') : '<div class="empty">まだ議事録がありません</div>'}`;
}
function mtgView(id) {
  const m = S.mtg.find(x => x.id === id); if (!m || m.deleted) return '<div class="empty">見つかりません</div>';
  markRead('m_' + m.id);
  const mig = !m.by && m.byName === 'Notionから移行';
  return `<article class="art" style="--c:${CC.mtg}"><header class="ah"><span class="chip2">${svg('mtg')}MTG議事録<em>／</em>${esc(MK[m.kind] || '')}</span><h1>${esc(m.title || dateL(m.date))}</h1><div class="meta">${esc(dateL(m.date))}${m.byName && !mig ? '・' + esc(m.byName) : ''}</div></header>
    <div class="doc">${isBlank(m) ? '<p class="sub">内容はまだありません。</p>' : md(m.body)}</div></article>
    ${isAdmin() ? `<div class="btns"><button type="button" class="btn primary" data-act="medit" data-id="${m.id}">${svg('pen')}編集</button>${m.pubAt ? `<button type="button" class="btn" data-act="reads" data-id="m_${m.id}">既読を見る</button>` : ''}</div>` : ''}`;
}

/* ---------- beauty week ---------- */
let bwUnsub = {};
function watchBw(key) {
  if (bwUnsub[key]) return; bwUnsub[key] = db.collection('way_bw').doc(key).onSnapshot(s => { S.bw[key] = s.exists ? s.data() : {}; soft(); }, () => { S.bw[key] = {}; soft(); });
}
const areaAvg = (rec, a) => { const v = a.items.map(t => (rec.s || {})[a.a + '／' + t]).filter(Boolean); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0; };
const allAvg = (rec, areas) => { const v = areas.flatMap(a => a.items.map(t => (rec.s || {})[a.a + '／' + t])).filter(Boolean); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0; };
const f1 = n => n ? n.toFixed(1) : '—';
function bwView() {
  const areas = (S.bwConf && S.bwConf.areas) || [];
  STORES.forEach(([k]) => watchBw(k + '_' + S.month));
  const cmp = S.bwStore === 'cmp', key = S.bwStore + '_' + S.month, rec = S.bw[key] || {};
  const tot = cmp ? 0 : allAvg(rec, areas);
  const head = `<section class="band" style="--c:${CC.bw}"><span class="ti">${svg('bw')}</span><div><h1>beauty week</h1><p>店舗空間の5段階チェック</p></div>${cmp ? '' : `<span class="bn">${f1(tot)}<small>/5</small></span>`}</section>
    <div class="daynav"><button type="button" class="nb" data-act="mon" data-d="-1" aria-label="前の月">${svg('back')}</button><div><b>${ymL(S.month)}</b></div><button type="button" class="nb" data-act="mon" data-d="1" aria-label="次の月">${svg('chev')}</button></div>
    <div class="seg" role="group" aria-label="店舗">${STORES.concat([['cmp', '3店くらべる']]).map(([k, l]) => `<button type="button" data-act="bws" data-id="${k}" aria-pressed="${S.bwStore === k}">${l}</button>`).join('')}</div>`;
  const legend = `<details class="more card"><summary>5段階の基準</summary><div class="lv">${LV.map(([n, t, d, k]) => `<div><span class="pt" style="--sc:${SC[n]}">${n}</span><span><b>${t}</b><br><span class="sub">${d}</span><br><span style="font-size:12px">👉 ${k}</span></span></div>`).join('')}</div></details>`;
  if (!areas.length) return head + '<div class="empty">採点項目がまだありません</div>';
  const bar = v => `<span class="sbar"><i style="width:${v / 5 * 100}%;background:${v ? SC[Math.round(v)] : 'transparent'}"></i></span>`;
  if (cmp) {
    const R = STORES.map(([k]) => S.bw[k + '_' + S.month] || {});
    return head + `<section class="card"><h3>${ymL(S.month)} の平均点</h3><div class="cmp">${areas.map(a => `<div class="cr"><b>${esc(a.a)}</b>${R.map((r, i) => { const v = areaAvg(r, a); return `<span class="cs"><small>${STORES[i][1]}</small>${bar(v)}<em>${f1(v)}</em></span>`; }).join('')}</div>`).join('')}
      <div class="cr tot"><b>全体</b>${R.map((r, i) => { const v = allAvg(r, areas); return `<span class="cs"><small>${STORES[i][1]}</small>${bar(v)}<em>${f1(v)}</em></span>`; }).join('')}</div></div></section>` + legend;
  }
  const can = isAdmin();
  return head + `${rec.at ? `<div class="sub" style="text-align:center">最終更新 ${ago(rec.at)}${rec.byName && rec.by ? '・' + esc(rec.byName) : ''}</div>` : `<div class="sub" style="text-align:center">${can ? '点数を押して採点します' : 'まだ採点されていません'}</div>`}
    ${areas.map(a => { const av = areaAvg(rec, a); return `<section class="card area"><div class="card-head"><h3>${esc(a.a)}</h3><span class="aav">${bar(av)}<b>${f1(av)}</b></span></div>
      ${a.items.map(t => { const k = a.a + '／' + t, v = (rec.s || {})[k];
        return `<div class="score"><span>${esc(t)}</span>${can ? `<span class="pts">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-act="bwset" data-k="${esc(k)}" data-n="${n}" aria-pressed="${v === n}" style="--sc:${SC[n]}">${n}</button>`).join('')}</span>` : `<span class="pt" style="--sc:${v ? SC[v] : 'var(--line)'}">${v || '—'}</span>`}</div>`; }).join('')}
      ${can ? `<textarea class="field note" data-bwnote="${esc(a.a)}" placeholder="気づいたこと（任意）">${esc((rec.note || {})[a.a] || '')}</textarea>` : (rec.note || {})[a.a] ? `<div class="sub">💬 ${esc(rec.note[a.a])}</div>` : ''}
    </section>`; }).join('')}` + legend;
}
async function bwSet(k, n) {
  const key = S.bwStore + '_' + S.month, rec = S.bw[key] || {}, cur = (rec.s || {})[k];
  await db.collection('way_bw').doc(key).set({ s: { [k]: cur === n ? firebase.firestore.FieldValue.delete() : n }, store: S.bwStore, month: S.month, at: Date.now(), by: meId(), byName: WHO.me.name }, { merge: true });
}

/* ---------- 操作 ---------- */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, id = el.dataset.id;
  if (a === 'open' || a === 'mopen' || a === 'cat') ev.preventDefault();
  if (await WHO.handle(a, el)) return;
  if (a === 'whoSwitch') { WHO.handle('whoOut', el); return; }
  if (a === 'back') { back(); return; }
  if (a === 'toc') { ev.preventDefault(); const t = document.getElementById(id); t && t.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (a === 'tab') { if (S.view) { S.view = null; history.replaceState({ tab: id, view: null }, ''); } S.tab = id; S.q = ''; render(); window.scrollTo(0, 0); return; }
  if (a === 'cat') { go({ t: 'cat', id }); return; }
  if (a === 'open') { go({ t: 'page', id }); return; }
  if (a === 'mopen') { go({ t: 'mtg', id }, 'mtg'); return; }
  if (a === 'reads') { go({ t: 'reads', id }); return; }
  if (a === 'edit') { openEdit(S.pages.find(p => p.id === id)); return; }
  if (a === 'newPage') { openEdit(null); return; }
  if (a === 'newMtg') { openMtgEdit(null); return; }
  if (a === 'medit') { openMtgEdit(S.mtg.find(m => m.id === id)); return; }
  if (a === 'sort') { S.sort = !S.sort; render(); return; }
  if (a === 'mv') {
    ev.stopPropagation();
    const p = S.pages.find(x => x.id === id), ps = livePages().filter(x => x.cat === p.cat && (x.sec || '') === (p.sec || '')).sort((x, y) => (x.order || 0) - (y.order || 0));
    const i = ps.indexOf(p), j = i + +el.dataset.d; if (j < 0 || j >= ps.length) return;
    const o1 = p.order || 0, o2 = ps[j].order || 0, b = db.batch();
    b.update(db.collection('way_pages').doc(p.id), { order: o2 === o1 ? o2 + +el.dataset.d * 0.5 : o2 });
    b.update(db.collection('way_pages').doc(ps[j].id), { order: o1 });
    await b.commit(); return;
  }
  if (a === 'mode') { S.draft.pv = id === 'p'; render(); return; }
  if (a === 'ins') { const [pre, post] = INS[id]; insert(pre, post); return; }
  if (a === 'pick') { $(id === 'img' ? 'fimg' : 'ffile').click(); return; }
  if (a === 'save') { await savePage(); return; }
  if (a === 'del') {
    const d = S.draft, col = d.kind === 'mtg' ? 'way_mtg' : 'way_pages';
    confirmBox(`「${d.title || 'このページ'}」を削除します。`, '削除する', async () => { await db.collection(col).doc(d.id).update({ deleted: true, at: Date.now(), by: meId(), byName: WHO.me.name }); S.draft = null; toast('削除しました'); history.go(-2); });
    return;
  }
  if (a === 'mYes') { $('modal').hidden = true; confirmBox.fn && confirmBox.fn(); return; }
  if (a === 'mNo') { $('modal').hidden = true; return; }
  if (a === 'file') {
    el.disabled = true; const t = el.innerHTML; el.innerHTML = '開いています…';
    try { const f = await fileURL(id); const w = window.open(f.url, '_blank'); if (!w) { const x = document.createElement('a'); x.href = f.url; x.download = f.name; x.click(); } }
    catch (e) { toast('開けませんでした'); }
    el.disabled = false; el.innerHTML = t; return;
  }
  /* チェック */
  if (a === 'store') { S.store = id; render(); return; }
  if (a === 'day') { const d = parse(S.date); d.setDate(d.getDate() + +el.dataset.d); S.date = iso(d) > today() ? today() : iso(d); render(); return; }
  if (a === 'today') { S.date = today(); render(); return; }
  if (a === 'tick') { try { await tick(el.dataset.k, id); } catch (e) { toast('保存できませんでした'); } return; }
  if (a === 'lists') { S.listEdit = null; go({ t: 'lists' }); return; }
  if (a === 'ladd') { readLists(); (S.listEdit[el.dataset.k] ||= []).push({ id: Math.random().toString(36).slice(2, 8), t: '' }); render(); const ins = document.querySelectorAll(`[data-li="${el.dataset.k}"]`); ins.length && ins[ins.length - 1].focus(); return; }
  if (a === 'ldel') { readLists(); S.listEdit[el.dataset.k].splice(+el.dataset.i, 1); render(); return; }
  if (a === 'lmv') { readLists(); const L = S.listEdit[el.dataset.k], i = +el.dataset.i, j = i + +el.dataset.d; if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; render(); return; }
  if (a === 'lsave') {
    readLists(); const L = {}; CHK.forEach(([k]) => { L[k] = (S.listEdit[k] || []).filter(x => x.t.trim()).map(x => ({ id: x.id, t: x.t.trim() })); });
    await db.collection('way_lists').doc('main').set(Object.assign(L, { at: Date.now(), by: meId() })); S.listEdit = null; toast('保存しました'); back(); return;
  }
  /* MTG */
  if (a === 'mk') { S.mk = id || ''; render(); return; }
  /* beauty week */
  if (a === 'mon') { const d = parse(S.month + '-01'); d.setMonth(d.getMonth() + +el.dataset.d); S.month = iso(d).slice(0, 7); render(); return; }
  if (a === 'bws') { S.bwStore = id; render(); return; }
  if (a === 'bwset') { try { await bwSet(el.dataset.k, +el.dataset.n); } catch (e) { toast('保存できませんでした'); } return; }
});
function readLists() { document.querySelectorAll('[data-li]').forEach(i => { const x = S.listEdit[i.dataset.li][+i.dataset.i]; if (x) x.t = i.value; }); }
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'q') { S.q = t.value; const pos = t.selectionStart; render(); const q = $('q'); q.focus(); q.setSelectionRange(pos, pos); return; }
  if (t.dataset.f && S.draft) { const f = t.dataset.f; S.draft[f] = t.type === 'checkbox' ? t.checked : t.value; S.draft.dirty = true; if (f === 'cat') render(); }
});
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.dataset.f === 'notify' && S.draft) { S.draft.notify = t.checked; return; }
  if (t.dataset.f === 'mk' && S.draft) { S.draft.mk = t.value; return; }
  if (t.dataset.bwnote != null) {
    const key = S.bwStore + '_' + S.month;
    await db.collection('way_bw').doc(key).set({ note: { [t.dataset.bwnote]: t.value.trim() }, store: S.bwStore, month: S.month, at: Date.now(), by: meId(), byName: WHO.me.name }, { merge: true });
    toast('保存しました'); return;
  }
  if (t.id === 'fimg' || t.id === 'ffile') {
    const f = t.files && t.files[0]; t.value = ''; if (!f || !S.draft) return;
    const body = $('body'); const pos = body ? body.selectionStart : (S.draft.body || '').length;
    toast('アップロード中…');
    try {
      const fid = await saveFile(f), nm = f.name.replace(/[\[\]()]/g, '');
      const ins = t.id === 'fimg' ? `\n![${nm}](file:${fid})\n` : `\n[📎 ${nm}](file:${fid})\n`;
      S.draft.body = S.draft.body.slice(0, pos) + ins + S.draft.body.slice(pos); S.draft.dirty = true; render(); toast('入れました');
    } catch (e) { toast(e.message || 'アップロードできませんでした'); }
  }
});
document.addEventListener('focusin', ev => { if (ev.target.matches('input.field,textarea')) document.body.classList.add('typing'); });
document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!a || !a.matches('input.field,textarea')) document.body.classList.remove('typing'); }, 50));
document.addEventListener('submit', async ev => {
  if (ev.target.id !== 'login-form') return; ev.preventDefault();
  try { await firebase.auth().signInWithEmailAndPassword($('lg-email').value.trim(), $('lg-pass').value); } catch (e) { $('lg-err').textContent = 'メールアドレスかパスワードが違います'; }
});
window.addEventListener('beforeunload', ev => { if (S.draft && S.draft.dirty) { ev.preventDefault(); ev.returnValue = ''; } });

/* ---------- 接続 ---------- */
const typing = () => { const a = document.activeElement; return a && a.matches('input,textarea,select'); };
function soft() { if (!typing()) render(); }
let started = false;
function listen() {
  const fail = e => { S.err = '読み込めませんでした：' + e.message; render(); };
  WHO.init(db, soft);
  db.collection('way_pages').onSnapshot(s => { S.pages = s.docs.map(d => Object.assign({ id: d.id }, d.data())); S.pagesReady = true; soft(); }, fail);
  db.collection('way_mtg').onSnapshot(s => { S.mtg = s.docs.map(d => Object.assign({ id: d.id }, d.data())); S.mtgReady = true; soft(); }, fail);
  db.collection('way_reads').onSnapshot(s => { S.reads = Object.fromEntries(s.docs.map(d => [d.id, d.data().r || {}])); soft(); }, () => {});
  db.collection('way_lists').doc('main').onSnapshot(s => { S.lists = s.exists ? s.data() : {}; soft(); }, () => {});
  db.collection('way_conf').doc('bw').onSnapshot(s => { S.bwConf = s.exists ? s.data() : null; soft(); }, () => {});
}
(function init() {
  if (typeof firebaseConfig === 'undefined' || !window.firebase) { $('main').innerHTML = '<div class="empty">設定ファイル（config.js）が読み込めません。</div>'; return; }
  firebase.initializeApp(firebaseConfig);
  db = firebase.firestore();
  history.replaceState({ tab: 'home', view: null }, '');
  firebase.auth().onAuthStateChanged(u => { S.user = u || null; if (u && !started) { started = true; listen(); } render(); });
})();
