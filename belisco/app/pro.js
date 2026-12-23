/* Belisco Pro: viagens e prestacao de contas.
   So e carregado quando a pessoa ativa o Belisco Pro (Configuracoes > Belisco Pro). O app base nao depende deste arquivo.
   Leitura dos comprovantes: OCR no proprio aparelho (Tesseract, baixado na primeira leitura) + janela de confirmacao.
   Dados da viagem ficam na propria nota (n.trip) e a tabela da nota e refeita a partir deles. */
(() => {
  'use strict';
  const CATS = ['Alimentação', 'Transporte', 'Hospedagem', 'Combustível', 'Estacionamento e pedágio', 'Outros'];
  const PAYS = ['Crédito', 'Débito', 'Dinheiro', 'Pix', 'Outro'];
  const CURS = ['BRL', 'USD', 'EUR', 'GBP', 'ARS', 'CLP', 'UYU', 'PYG', 'MXN', 'CAD', 'JPY', 'CHF'];
  const SYM = { BRL: 'R$', USD: 'US$', EUR: '€', GBP: '£', ARS: 'AR$', CLP: 'CLP$', UYU: 'UY$', PYG: '₲', MXN: 'MX$', CAD: 'CA$', JPY: '¥', CHF: 'CHF' };
  const FOLDER = 'Viagens';
  const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

  const money = (v, c) => (SYM[c] || c || '') + ' ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtD = iso => iso ? iso.split('-').reverse().join('/') : '';
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }; // data local (em UTC, depois das 21h virava amanha)
  const num = s => { s = String(s || '').trim().replace(/\s/g, '').replace(/[^\d.,-]/g, ''); if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); const v = parseFloat(s); return isFinite(v) ? Math.round(v * 100) / 100 : 0; };
  const opts = (list, sel) => list.map(x => `<option${x === sel ? ' selected' : ''}>${esc(x)}</option>`).join('');

  /* CNPJ: o OCR costuma trocar 0 por O, 1 por I/l, 5 por S, 8 por B e perder pontos e barras. Valida os digitos verificadores. */
  const cnpjOk = d => {
    if (!/^\d{14}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
    const dv = n => { let s = 0, w = n - 7; for (let i = 0; i < n; i++) { s += +d[i] * w--; if (w < 2) w = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === +d[12] && dv(13) === +d[13];
  };
  // OCR troca digitos parecidos (8/9/0/6/3/5/1/7): tenta trocar UM digito ate os verificadores baterem; so aceita se houver uma unica saida
  const LOOK = { 0: '869', 1: '74', 2: '7', 3: '885', 4: '1', 5: '63', 6: '508', 7: '12', 8: '0963', 9: '804' };
  function repair(d, ok) {
    if (ok(d)) return d; const sol = new Set();
    for (let i = 0; i < d.length; i++) for (const c of LOOK[d[i]] || '') { const x = d.slice(0, i) + c + d.slice(i + 1); if (ok(x)) sol.add(x); }
    return sol.size === 1 ? [...sol][0] : '';
  }
  const keyOk = k => { if (!/^\d{44}$/.test(k)) return false; let s = 0, w = 2; for (let i = 42; i >= 0; i--) { s += +k[i] * w; w = w === 9 ? 2 : w + 1; } const r = s % 11, dv = r < 2 ? 0 : 11 - r; return dv === +k[43]; };
  const fmtCnpj = d => `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  const fixDig = x => x.replace(/[OoQD]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss]/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
  function findCnpj(t, L) {
    const cands = [];
    L.forEach((l, i) => { if (/C\.?\s*N\.?\s*P\.?\s*J|CNP[JI1]|CPNJ|CMPJ/i.test(l)) { const after = l.replace(/^.*?(C\.?\s*N\.?\s*P\.?\s*J|CNP[JI1]|CPNJ|CMPJ)\.?\s*:?/i, ''); cands.push(after, after + ' ' + (L[i + 1] || '')); } });
    for (const m of t.matchAll(/[\dOoIlSB]{2}[.,\s]?[\dOoIlSB]{3}[.,\s]?[\dOoIlSB]{3}\s*[\/|1lI]?\s*[\dOoIlSB]{4}\s*[-–.]?\s*[\dOoIlSB]{2}/g)) cands.push(m[0]);
    let loose = '';
    for (const c of cands) {
      const d = fixDig(c).replace(/\D/g, '');
      for (let i = 0; i + 14 <= d.length; i++) { const x = d.slice(i, i + 14); if (cnpjOk(x)) return fmtCnpj(x); }
      if (!loose && d.length === 14) { const f = repair(d, cnpjOk); loose = fmtCnpj(f || d); }
    }
    return loose; // 14 digitos sem validar: melhor mostrar para a pessoa conferir do que deixar vazio
  }
  /* Nome: prefere a razao social (LTDA, ME, S/A...) ou a linha logo acima do CNPJ; ignora cabecalhos da nota e enderecos */
  const JUNK = /RECIBO|OBRIGADO POR|ESPERAMOS|COMPROVANTE|VIA DO|VIA CLIENTE|VIA ESTABELEC|CNPJ|CPF|\bIE\b|I\.E\.|INSCRI|DOCUMENTO|NFC|NF-?E|AUXILIAR|CUPOM|EXTRATO|DANFE|CONSUMIDOR|ELETR[OÔ]NICA|FISCAL|SAT\b|^RUA\b|^R\.|^AV\b|^AV\.|AVENIDA|ALAMEDA|RODOVIA|ROD\.|BAIRRO|\bCEP\b|\bTEL\b|FONE|TRAJETO|^\W*VALOR\b|VALIDADE|RESPONSABILIZ|MASTERCARD|\bVISA\b|MAESTRO|\bELO\b|\bVEND\b|A PAGAR|^\W*TOTAL\b|^\W*(D[ÉE]BITO|CR[ÉE]DITO|PIX|DINHEIRO)\W*$|WWW|HTTP|@|SEJA BEM|OBRIGAD|VOLTE SEMPRE|CONSULTE|EMISS/i;
  const letters = l => (l.match(/[A-Za-zÀ-ú]/g) || []).length;
  const clean = l => l.replace(/\bS\s*[\/.]?\s*[AÀÁ](?=[\s.]|$)/g, 'S A').replace(/[^\p{L}\p{N}&.,'\-\/ ]/gu, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 60);
  function findName(L) {
    const top = L.slice(0, 12), ok = l0 => { const l = l0.replace(/\bS\s*[\/.]?\s*[AÀÁ](?=[\s.]|$)/g, 'SA'); if (JUNK.test(l) || letters(l) < 4 || letters(l) / l.replace(/\s/g, '').length <= 0.6) return false; const w = l.split(/\s+/).filter(x => /\p{L}/u.test(x)), sh = w.filter(x => x.replace(/[^\p{L}]/gu, '').length <= 2).length; return w.some(x => x.replace(/[^\p{L}]/gu, '').length >= 4) && sh / w.length < 0.5; };
    const corp = top.find(l => ok(l) && /\bS\s*[\/.]?\s*[AÀÁ](?=[\s.]|$)/.test(l) || ok(l) && /\b(LTDA|EIRELI|S\.?\/?\s?A\.?|ME|EPP|MEI|COM[EÉ]RCIO|IND[UÚ]STRIA|RESTAURANTE|LANCHONETE|PADARIA|SUPERMERCADO|MERCADO|POSTO|HOTEL|POUSADA|FARM[AÁ]CIA|DROGARIA|AUTO ?POSTO)\b/i.test(l));
    const first = top.find(ok);
    if (corp) { const c = clean(corp), f = first && first !== corp && top.indexOf(first) < top.indexOf(corp) ? clean(first).replace(/^FILIAL\s+/i, '') : ''; return f ? `${f} (${c})`.slice(0, 70) : c; }
    const ci = top.findIndex(l => /CNPJ|CNP[JI1]/i.test(l));
    for (let i = ci - 1; i >= 0; i--) if (ok(top[i])) return clean(top[i]);
    return first ? clean(first) : '';
  }

  /* ---------- leitura do cupom (testavel: window.BeliscoPro.parse) ---------- */
  function parse(text) {
    const t = String(text || '').replace(/\r/g, '');
    const L = t.split('\n').map(x => x.trim()).filter(Boolean);
    const r = { est: '', cnpj: '', date: '', val: 0, pay: '', cat: 'Outros', key: '' };
    r.cnpj = findCnpj(t, L);
    // data: a primeira que pareca valida (dd/mm/aaaa ou dd/mm/aa)
    for (const m of t.matchAll(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})\b/g)) {
      let [, d, mo, y] = m; d = +d; mo = +mo; y = +y; if (y < 100) y += 2000;
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && y >= 2000 && y <= 2100) { r.date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; break; }
    }
    if (!r.date) { const MES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12, feb: 2, apr: 4, may: 5, aug: 8, sep: 9, oct: 10, dec: 12 };
      const m = t.match(/\b(\d{1,2})\s+(?:de\s+)?([a-zç]{3})[a-zç]*\.?\s+(?:de\s+)?(\d{4})\b/i); if (m && MES[m[2].toLowerCase()]) r.date = `${m[3]}-${String(MES[m[2].toLowerCase()]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`; }
    // chave de acesso da NFC-e/NF-e: 44 digitos (impressos em grupos de 4); tem digito verificador e contem o CNPJ do emitente
    const ks = fixDig(t.replace(/[^\dOoIl!|SB\n ]/g, ' ')).match(/(?:\d{4}\s*){10}\d{3,4}/);
    if (ks) {
      let k = ks[0].replace(/\D/g, '');
      if (k.length === 44) {
        const cd = r.cnpj.replace(/\D/g, '');
        if (!keyOk(k) && cnpjOk(cd)) { const k2 = k.slice(0, 6) + cd + k.slice(20); k = keyOk(k2) ? k2 : (repair(k2, keyOk) || k); }
        if (!keyOk(k)) k = repair(k, keyOk) || '';
        if (k) { r.key = k; const kc = k.slice(6, 20); if (!cnpjOk(r.cnpj.replace(/\D/g, '')) && cnpjOk(kc)) r.cnpj = fmtCnpj(kc); }
      }
    }
    // valor: linha de total; se nao achar, o maior valor do cupom
    const MV = /\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+[.,]\d{2}/g;
    const totRe = /(VALOR\s*(TOTAL|A\s*PAGAR|PAGO)|TOTAL\s*(A\s*PAGAR|GERAL|R\$)?|VL\.?\s*TOTAL)/i;
    for (let i = 0; i < L.length && !r.val; i++) {
      if (!totRe.test(L[i]) || /TRIBUT|IMPOSTO|ITENS|DESCONTO|ACR[EÉ]SCIMO|TROCO|QTD/i.test(L[i])) continue;
      const here = L[i].match(MV) || (L[i + 1] || '').match(MV); if (here) r.val = num(here[here.length - 1]);
    }
    if (!r.val) for (const l of L) { const m = l.match(/^\W*VALOR\s*:?\s*(R\$)?\s*(\d[\d.,]*[.,]\d{2})/i); if (m) { r.val = num(m[2]); break; } }
    if (!r.val) { const all = (t.match(MV) || []).map(num).filter(v => v > 0 && v < 100000); if (all.length) r.val = Math.max(...all); }
    const P = t.toUpperCase();
    if (/PIX/.test(P)) r.pay = 'Pix'; else if (/D[ÉE]BIT/.test(P)) r.pay = 'Débito'; else if (/CR[ÉE]DIT/.test(P)) r.pay = 'Crédito'; else if (/DINHEIRO|ESP[ÉE]CIE/.test(P)) r.pay = 'Dinheiro'; else if (/MASTERCARD|\bVISA\b|\bELO\b|AMEX|AMERICAN EXPRESS|HIPERCARD|DINERS/.test(P)) r.pay = 'Crédito';
    r.est = findName(L);
    const APP = [[/\bUBER\b|OBRIGADO POR VIAJAR/i, 'Uber'], [/\b99\s*(APP|TECNOLOGIA|POP|TAXI)|99APP/i, '99'], [/CABIFY/i, 'Cabify'], [/IFOOD/i, 'iFood'], [/AIRBNB/i, 'Airbnb'], [/TRAJETO|COOPERATIVA DE T[AÁ]XI|\bT[AÁ]XI\b/i, 'Táxi'], [/BOOKING\.COM/i, 'Booking.com']];
    for (const [re, nm] of APP) if (re.test(t)) { r.est = nm; break; }
    if (!r.est && /TRAJETO|T[AÁ]XI|MOTORISTA|COOPERATIVA/i.test(t)) r.est = 'Táxi';
    const W = (r.est + ' ' + P).toUpperCase();
    if (/HOTEL|POUSADA|HOSTEL|HOSPEDAGEM|AIRBNB/.test(W)) r.cat = 'Hospedagem';
    else if (/^99 |\bUBER\b|CABIFY|T[AÁ]XI|TRAJETO|MOTORISTA|OBRIGADO POR VIAJAR/.test(W)) r.cat = 'Transporte';
    else if (/\bAUTO ?POSTO\b|\bPOSTO\b|COMBUST[IÍ]VE|GASOLINA|ETANOL|DIESEL/.test(W)) r.cat = 'Combustível';
    else if (/ESTACIONAMENTO|PED[AÁ]GIO|PARKING/.test(W)) r.cat = 'Estacionamento e pedágio';
    else if (/PASSAGEM|RODOVI|A[EÉ]REO|LATAM|GOL\b|AZUL\b|METR[OÔ]|ONIBUS|ÔNIBUS/.test(W)) r.cat = 'Transporte';
    else if (/RESTAURANTE|LANCHONETE|PADARIA|BAR\b|CAF[EÉ]|PIZZ|CHURRASC|COFFEE|SBUX|STARBUCKS|LATTE|ALIMENTA|REFEI[CÇ]|SUPERMERC|MERCADO|FOOD|BURGER/.test(W)) r.cat = 'Alimentação';
    return r;
  }

  /* ---------- imagem: reduz para guardar e melhora contraste para o OCR ---------- */
  async function loadImg(file) { const u = URL.createObjectURL(file); try { return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Não consegui abrir a imagem.')); i.src = u; }); } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); } }
  async function toJpeg(img, max, q) {
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)); const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  }
  function forOcr(img) {
    const s = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight)); const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s); const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) { let g = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; g = Math.max(0, Math.min(255, (g - 128) * 1.6 + 140)); p[i] = p[i + 1] = p[i + 2] = g; }
    x.putImageData(d, 0, 0); return c;
  }
  let tessP = null;
  function tess() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return tessP || (tessP = new Promise((res, rej) => { const s = document.createElement('script'); s.integrity = 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F'; s.crossOrigin = 'anonymous'; s.src = TESS; s.onload = () => res(window.Tesseract); s.onerror = () => { tessP = null; rej(new Error('Sem internet para baixar o leitor de comprovantes (só na primeira vez).')); }; document.head.appendChild(s); }));
  }
  // Pecas internas do leitor (motor e dicionario): baixadas uma vez, conferidas por codigo de verificacao e guardadas no aparelho.
  const PARTS = {
    worker: ['https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js', 'sha384-zxn+VqofFzXpH99dUb3fa4ywoSBQJPy6/6oEaJHPlblZXr53a0g1Jl6720vgSzB7'],
    core: ['https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-simd-lstm.wasm.js', 'sha384-YM1G+zaWYy9VSRP2C101LCgzh7n3Hqb6OEm9qDoZYgCADsni3nnECskC3WialQB7'],
    por: ['https://cdn.jsdelivr.net/npm/@tesseract.js-data/por@1.0.0/4.0.0_best_int/por.traineddata.gz', 'sha384-fDtjXOEob1dnHcW3hSxsDN2+czn9VHAxEfcnrS40nbiC/TTRxQtjQaQWCD2Uq/oG'],
  };
  async function part(n) {
    const [url, sri] = PARTS[n], k = 'lib:' + n;
    const okh = async b => { const h = new Uint8Array(await crypto.subtle.digest('SHA-384', b)); return 'sha384-' + btoa(String.fromCharCode(...h)) === sri; };
    const have = await kvGet(k).catch(() => null); if (have && await okh(have)) return have;
    let b; try { b = await (await fetch(url)).arrayBuffer(); } catch (e) { throw new Error('Sem internet para baixar o leitor de comprovantes (só na primeira vez).'); }
    if (!await okh(b)) throw new Error('O leitor de comprovantes baixado não confere com o original. Por segurança, não foi usado.');
    await kvSet(k, b); return b;
  }
  let worker = null;
  async function ocr(canvas, onp) {
    const T = await tess();
    if (!worker) {
      const [w, c, por] = await Promise.all([part('worker'), part('core'), part('por')]);
      const js = b => URL.createObjectURL(new Blob([b], { type: 'text/javascript' }));
      // entrega o dicionario ja conferido pelo "cache" do proprio leitor (passar os dados direto falha nesta versao do Tesseract)
      await new Promise((res, rej) => { const o = indexedDB.open('keyval-store'); o.onupgradeneeded = () => o.result.createObjectStore('keyval'); o.onerror = () => rej(o.error);
        o.onsuccess = () => { const t = o.result.transaction('keyval', 'readwrite'); t.objectStore('keyval').put(new Uint8Array(por), './por.traineddata'); t.oncomplete = () => { o.result.close(); res(); }; t.onerror = () => rej(t.error); }; });
      worker = await T.createWorker('por', 1, { workerPath: js(w), workerBlobURL: false, corePath: js(c) + '#core.js', cacheMethod: 'readOnly', logger: m => { if (onp && m.status === 'recognizing text') onp(Math.round(m.progress * 100)); } });
    }
    const { data } = await worker.recognize(canvas); return data.text || '';
  }

  /* ---------- a viagem dentro da nota ---------- */
  const tripOf = n => n && n.trip;
  const totals = items => { const t = {}; for (const it of items) t[it.cur] = Math.round(((t[it.cur] || 0) + (+it.val || 0)) * 100) / 100; return t; };
  const r2 = v => Math.round(v * 100) / 100;
  // gasto por categoria, separado por moeda: [{ cur, tot, cats: [[categoria, valor]] }]
  function porCat(items) {
    const m = new Map(); for (const it of items) { const c = it.cur || 'BRL', k = it.cat || 'Outros'; if (!m.has(c)) m.set(c, new Map()); const x = m.get(c); x.set(k, r2((x.get(k) || 0) + (+it.val || 0))); }
    return [...m].map(([cur, x]) => ({ cur, tot: r2([...x.values()].reduce((a, b) => a + b, 0)), cats: [...x].sort((a, b) => b[1] - a[1]) }));
  }
  /* Limites: tr.lim = { cur, c: { categoria: { v, per } } }, per = 'dia', 'noite' (hospedagem) ou 'viagem'.
     So valem para gastos na moeda do limite: nada e convertido. Hospedagem por diaria compara com limite x numero de noites, porque um recibo costuma cobrir varias. */
  const noites = tr => { const d = tr.from && tr.to ? Math.round((Date.parse(tr.to) - Date.parse(tr.from)) / 864e5) : 0; return d > 0 ? d : 1; };
  const limDe = (tr, cat) => { const l = tr.lim && tr.lim.c && tr.lim.c[cat], v = l ? +l.v : 0; return v > 0 ? { v, per: ['dia', 'noite', 'viagem'].includes(l.per) ? l.per : 'dia', cur: tr.lim.cur || 'BRL' } : null; };
  const PER = { dia: 'por dia', noite: 'por diária', viagem: 'na viagem' };
  function excessos(tr, items = tr.items || []) {
    const out = [];
    for (const cat of CATS) {
      const l = limDe(tr, cat); if (!l) continue; const its = items.filter(i => (i.cat || 'Outros') === cat && (i.cur || 'BRL') === l.cur), g = new Map();
      for (const i of its) { const k = l.per === 'dia' ? i.date || '' : '*'; if (!g.has(k)) g.set(k, []); g.get(k).push(i); }
      const teto = l.per === 'noite' ? r2(l.v * noites(tr)) : l.v;
      for (const [k, a] of [...g].sort((x, y) => x[0].localeCompare(y[0]))) { const sum = r2(a.reduce((t, i) => t + (+i.val || 0), 0)); if (sum > teto) out.push({ cat, per: l.per, day: k === '*' ? '' : k, sum, teto, exc: r2(sum - teto), cur: l.cur, ids: a.map(i => i.id), just: [...new Set(a.map(i => i.just).filter(Boolean))].join(' / ') }); }
    }
    return out;
  }
  const exTxt = (x, tr, m = money) => `${x.cat}${x.per === 'dia' ? (x.day ? ' em ' + fmtD(x.day) : ' sem data') : x.per === 'noite' ? ` (${noites(tr)} ${noites(tr) === 1 ? 'diária' : 'diárias'})` : ''}: ${m(x.sum, x.cur)}, limite ${m(x.teto, x.cur)}, ${m(x.exc, x.cur)} acima`;
  function resumoHtml(tr, ex) {
    const its = tr.items || []; if (!its.length) return '';
    const blocos = porCat(its).map(b => `<table class="tripc"><thead><tr><th>Por categoria (${esc(b.cur)})</th><th class="num">Gasto</th><th class="num">%</th><th>Limite</th></tr></thead><tbody>` + b.cats.map(([c, v]) => {
      const l = limDe(tr, c), vale = l && l.cur === b.cur, passou = vale && ex.some(x => x.cat === c);
      return `<tr${passou ? ' class="over"' : ''}><td>${esc(c)}</td><td class="num">${money(v, b.cur)}</td><td class="num">${b.tot ? Math.round(v / b.tot * 100) : 0}%</td><td>${vale ? money(l.v, l.cur).replace(' ', '\u00a0') + ' ' + PER[l.per] + (passou ? ' ⚠' : ' ✓') : '—'}</td></tr>`; }).join('') + '</tbody></table>').join('');
    return blocos + (ex.length ? `<div class="trip-ex"><b>Acima do limite</b>${ex.map(x => `<div>⚠ ${esc(exTxt(x, tr))}${x.just ? `<br><small>Justificativa: ${esc(x.just)}</small>` : '<br><small>Sem justificativa. Toque na linha do gasto para escrever.</small>'}</div>`).join('')}</div>` : '');
  }
  function tripHtml(n) {
    const tr = n.trip, its = tr.items || [], ex = excessos(tr), fora = new Set(ex.flatMap(x => x.ids));
    const head = [tr.from || tr.to ? `${fmtD(tr.from)}${tr.to ? ' a ' + fmtD(tr.to) : ''}` : '', tr.proj ? 'Projeto: ' + esc(tr.proj) : '', tr.cc ? 'Centro de custo: ' + esc(tr.cc) : ''].filter(Boolean).join(' · ');
    const rows = its.map((it, i) => `<tr data-item="${it.id}"${fora.has(it.id) ? ' class="over"' : ''}><td>${i + 1}</td><td>${fmtD(it.date)}</td><td>${esc(it.est || '—')}<small class="mcat"><br>${esc(it.cat || 'Outros')}${it.pay ? ' · ' + esc(it.pay) : ''}</small>${(it.proj && it.proj !== tr.proj) || (it.cc && it.cc !== tr.cc) ? `<br><small>${esc([it.proj, it.cc].filter(Boolean).join(' · '))}</small>` : ''}</td><td>${esc(it.cat || 'Outros')}</td><td>${esc(it.pay || '')}</td><td class="num">${fora.has(it.id) ? '⚠ ' : ''}${money(it.val, it.cur)}</td></tr>`).join('');
    const tot = Object.entries(totals(its)).map(([c, v]) => `<div>Total ${esc(c)} <b>${money(v, c)}</b></div>`).join('');
    return `<div class="trip" contenteditable="false" data-trip="1"><div class="trip-h">${head || '&nbsp;'}</div>`
      + `<table class="tript"><thead><tr><th>Nº</th><th>Data</th><th>Estabelecimento</th><th>Categoria</th><th>Pagamento</th><th class="num">Valor</th></tr></thead><tbody>`
      + (rows || '<tr><td colspan="6" class="vazio">Nenhum comprovante ainda. Toque em “Adicionar comprovante”.</td></tr>') + '</tbody></table>' + (tot ? `<div class="trip-tot">${tot}</div>` : '') + resumoHtml(tr, ex)
      + '<div class="trip-dica">Toque numa linha para corrigir ou apagar.</div></div>';
  }
  // refaz a tabela na nota aberta (o resto da nota, que a pessoa escreve, fica como esta)
  function redraw(n) {
    const ed = $('#ed'); if (!ed || V.note !== n.id) return;
    let b = ed.querySelector('.trip'); const h = tripHtml(n);
    if (b) b.outerHTML = h; else ed.insertAdjacentHTML('afterbegin', h);
    if (!ed.querySelector('.trip-rec')) ed.insertAdjacentHTML('beforeend', '<h3>Comprovantes</h3><div class="trip-rec" contenteditable="false"></div><div><br></div>');
    touch();
  }

  function tripDlg(tr, title) {
    return new Promise(res => {
      let out = null;
      const d = askDlg(`<h3>${esc(title)}</h3><div class="pform">
        <label>Nome da viagem<input id="tn" value="${esc(tr.name || '')}" placeholder="ex.: São Paulo – reunião com cliente"></label>
        <div class="prow"><label>Ida<input id="tf" type="date" value="${esc(tr.from || '')}"></label><label>Volta<input id="tt" type="date" value="${esc(tr.to || '')}"></label></div>
        <div class="prow"><label>Projeto <small>(opcional)</small><input id="tp" value="${esc(tr.proj || '')}"></label><label>Centro de custo <small>(opcional)</small><input id="tc" value="${esc(tr.cc || '')}"></label></div>
        <label>Moeda principal<select id="tm">${opts(CURS, tr.cur || 'BRL')}</select></label></div>
        <button class="btnr" data-ok>Salvar</button> <button data-no>Cancelar</button>`, x => {
        out = { name: x.querySelector('#tn').value.trim() || 'Viagem', from: x.querySelector('#tf').value, to: x.querySelector('#tt').value,
          proj: x.querySelector('#tp').value.trim(), cc: x.querySelector('#tc').value.trim(), cur: x.querySelector('#tm').value };
      });
      d.addEventListener('close', () => res(out));
    });
  }
  async function newTrip() {
    const tr = await tripDlg({ from: today(), cur: 'BRL' }, 'Nova viagem'); if (!tr) return null;
    let fo = S.folders.find(f => f.name === FOLDER); if (!fo) { fo = { id: uid(), name: FOLDER, parent: null }; S.folders.push(fo); }
    const pad = await kvGet(LIMK).catch(() => null); if (pad && pad.c && pad.cur === tr.cur) tr.lim = JSON.parse(JSON.stringify(pad)); // limites da empresa valem para as proximas viagens
    const n = makeNote('', fo.id, { trip: { ...tr, items: [] } });
    n.html = `<h1>${esc(tr.name)}</h1>` + tripHtml(n) + '<h3>Comprovantes</h3><div class="trip-rec" contenteditable="false"></div><div><br></div>';
    persist(); openNote(n); return n;
  }
  async function editTrip(n) {
    const tr = await tripDlg(n.trip, 'Dados da viagem'); if (!tr) return;
    Object.assign(n.trip, tr); redraw(n);
  }

  const LIMK = 'pro-lim';
  function limDlg(n) {
    const tr = n.trip, L = tr.lim || { cur: tr.cur || 'BRL', c: {} };
    const d = askDlg(`<h3>Limites por categoria</h3><p class="pinfo">Deixe em branco o que não tem limite. Ao passar, o Belisco avisa e pede uma justificativa, mas não impede o lançamento.</p><div class="pform">
      <label>Moeda dos limites<select id="lcur">${opts(CURS, L.cur || tr.cur || 'BRL')}</select></label>
      ${CATS.map((c, i) => { const x = L.c && L.c[c] || {}, hosp = c === 'Hospedagem', per = x.per || (hosp ? 'noite' : 'dia'); return `<div class="prow"><label>${esc(c)}<input id="lv${i}" inputmode="decimal" placeholder="sem limite" value="${+x.v ? (+x.v).toFixed(2).replace('.', ',') : ''}"></label><label>&nbsp;<select id="lp${i}" aria-label="Período do limite de ${esc(c)}">${(hosp ? ['noite', 'viagem'] : ['dia', 'viagem']).map(p => `<option value="${p}"${p === per ? ' selected' : ''}>${PER[p]}</option>`).join('')}</select></label></div>`; }).join('')}
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="lpad" checked style="width:auto"> Usar também nas próximas viagens</label></div>
      <p class="pinfo">Gastos em outra moeda não entram na conta do limite.</p>
      <button class="btnr" data-ok>Salvar</button> <button data-no>Cancelar</button>`, x => {
      const c = {}; CATS.forEach((k, i) => { const v = num(x.querySelector('#lv' + i).value); if (v > 0) c[k] = { v, per: x.querySelector('#lp' + i).value }; });
      const lim = { cur: x.querySelector('#lcur').value, c }; if (Object.keys(c).length) tr.lim = lim; else delete tr.lim;
      if (x.querySelector('#lpad').checked) (tr.lim ? kvSet(LIMK, lim) : kvDel(LIMK)).catch(() => { }); redraw(n);
    });
    return d;
  }

  // janela de confirmacao de um comprovante
  function itemDlg(n, it, info) {
    return new Promise(res => {
      let out = null, del = false, qkey = it.key || ''; const tr = n.trip;
      const d = askDlg(`<h3>${it.id ? 'Corrigir comprovante' : 'Confira os dados do comprovante' + (it.cnt || '')}</h3>${info ? `<p class="pinfo">${info}</p>` : ''}<div class="pform">
        ${it.thumb ? `<img class="pthumb" src="${it.thumb}" alt="Comprovante">` : ''}
        <div class="prow"><label>Data<input id="id" type="date" value="${esc(it.date || '')}"></label><label>Valor<input id="iv" inputmode="decimal" value="${it.val ? String(it.val.toFixed(2)).replace('.', ',') : ''}" placeholder="0,00"></label><label>Moeda<select id="im">${opts(CURS, it.cur || tr.cur || 'BRL')}</select></label></div>
        <label>Estabelecimento<input id="ie" value="${esc(it.est || '')}"></label>
        <div class="prow"><label>Categoria<select id="ic">${opts(CATS, it.cat || 'Outros')}</select></label><label>Pagamento<select id="ip"><option></option>${opts(PAYS, it.pay || '')}</select></label></div>
        ${it.raw ? `<details class="praw"><summary>Ver o texto que o Belisco leu</summary><pre>${esc(it.raw)}</pre></details>` : ''}<div class="prow"><label>CNPJ<input id="ij" value="${esc(it.cnpj || '')}"></label>${it.key ? '' : '<button id="iqr" type="button" title="Aponte a câmera para o QR Code da nota" style="align-self:end;margin:6px 0">Ler QR Code</button>'}</div>
        <div class="prow"><label>Projeto<input id="ipj" value="${esc(it.proj ?? tr.proj ?? '')}"></label><label>Centro de custo<input id="icc" value="${esc(it.cc ?? tr.cc ?? '')}"></label></div>
        <div id="iex" class="trip-ex" role="status" hidden></div><label id="ijl" hidden>Justificativa<input id="ijt" maxlength="300" value="${esc(it.just || '')}" placeholder="ex.: jantar com o cliente"></label></div>
        <button class="btnr" data-ok>${it.id ? 'Salvar' : 'Lançar'}</button> <button data-no>Cancelar</button>${it.id ? ' <button id="idel" style="color:var(--err)">Apagar</button>' : ''}`, x => {
        const v = num(x.querySelector('#iv').value);
        out = { ...it, date: x.querySelector('#id').value, val: v, cur: x.querySelector('#im').value, est: x.querySelector('#ie').value.trim(), cat: x.querySelector('#ic').value,
          pay: x.querySelector('#ip').value, cnpj: x.querySelector('#ij').value.trim(), proj: x.querySelector('#ipj').value.trim(), cc: x.querySelector('#icc').value.trim(), key: qkey, just: x.querySelector('#ijt').value.trim() };
        if (!out.just) delete out.just; delete out.thumb; delete out.raw; delete out.qr; delete out.cnt;
      });
      const conf = () => { // avisa enquanto a pessoa confere, ja contando este gasto
        const eu = { id: it.id || '*novo', date: d.querySelector('#id').value, val: num(d.querySelector('#iv').value), cur: d.querySelector('#im').value, cat: d.querySelector('#ic').value };
        const x = excessos(tr, [...tr.items.filter(i => i.id !== it.id), eu]).find(e => e.ids.includes(eu.id)), box = d.querySelector('#iex');
        box.hidden = !x; box.textContent = x ? '⚠ ' + exTxt(x, tr) + '.' : ''; d.querySelector('#ijl').hidden = !x && !d.querySelector('#ijt').value;
      };
      ['#id', '#iv', '#im', '#ic'].forEach(q => { d.querySelector(q).addEventListener('input', conf); d.querySelector(q).addEventListener('change', conf); }); conf();
      const b = d.querySelector('#idel'); if (b) b.onclick = () => { del = true; d.close(); };
      const qb = d.querySelector('#iqr'); if (qb) qb.onclick = async () => {
        const q = parseQr(await scanQrLive()); if (!q) return;
        qkey = q.key; if (q.cnpj) d.querySelector('#ij').value = q.cnpj; if (q.date) d.querySelector('#id').value = q.date; if (q.val) d.querySelector('#iv').value = q.val.toFixed(2).replace('.', ',');
        qb.textContent = '✓ QR Code lido'; qb.disabled = true; conf();
      };
      d.addEventListener('close', () => res(del ? 'del' : out));
    });
  }

  /* QR Code da NFC-e / SAT: traz a chave de acesso exata (CNPJ, ano/mes, numero) e, na NFC-e em contingencia e no SAT, tambem o valor e a data */
  const JSQR = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
  let qrP = null;
  const jsqr = () => window.jsQR ? Promise.resolve(window.jsQR) : (qrP || (qrP = new Promise((res, rej) => { const s = document.createElement('script'); s.integrity = 'sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx'; s.crossOrigin = 'anonymous'; s.src = JSQR; s.onload = () => res(window.jsQR); s.onerror = () => { qrP = null; rej(new Error('sem leitor de QR')); }; document.head.appendChild(s); })));
  function canvasOf(img, max, crop) {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, [cx, cy, cw, ch] = crop || [0, 0, w, h];
    const s = Math.min(1, max / Math.max(cw, ch)), c = document.createElement('canvas'); c.width = Math.round(cw * s); c.height = Math.round(ch * s);
    c.getContext('2d').drawImage(img, cx, cy, cw, ch, 0, 0, c.width, c.height); return c;
  }
  async function readQr(img) {
    if ('BarcodeDetector' in window) { try { const d = new BarcodeDetector({ formats: ['qr_code'] }); const r = await d.detect(canvasOf(img, 2400)); const v = r.map(x => x.rawValue).find(x => /\d{44}/.test(x)); if (v) return v; } catch (e) { } }
    const Q = await jsqr(); const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    // inteiro e depois em pedacos (o QR do cupom e pequeno numa foto comprida)
    const tries = [[null, 1600], [null, 2400]];
    for (let k = 0; k < 3; k++) tries.push([[0, Math.round(h * k / 3.5), w, Math.round(h / 2.2)], 1400]);
    for (const [crop, max] of tries) {
      const c = canvasOf(img, max, crop), d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      const r = Q(d.data, c.width, c.height, { inversionAttempts: 'dontInvert' }); if (r && /\d{44}/.test(r.data)) return r.data;
    }
    return '';
  }
  function parseQr(q) {
    const m = String(q || '').match(/(?:[?&]p=)?(\d{44})((?:\|[^|&\s]*)*)/); if (!m || !keyOk(m[1])) return null;
    const key = m[1], parts = m[2].split('|').slice(1), o = { key, cnpj: cnpjOk(key.slice(6, 20)) ? fmtCnpj(key.slice(6, 20)) : '' };
    const yy = 2000 + +key.slice(2, 4), mm = key.slice(4, 6);
    if (/^\d{14}$/.test(parts[0] || '')) { // SAT: chave|AAAAMMDDhhmmss|valor|...
      o.date = `${parts[0].slice(0, 4)}-${parts[0].slice(4, 6)}-${parts[0].slice(6, 8)}`; if (/^\d+(\.\d+)?$/.test(parts[1] || '')) o.val = Math.round(+parts[1] * 100) / 100;
    } else if (/^\d{1,2}$/.test(parts[2] || '') && /^\d+\.\d{2}$/.test(parts[3] || '')) { // NFC-e em contingencia: chave|versao|amb|dia|valor|...
      o.date = `${yy}-${mm}-${String(+parts[2]).padStart(2, '0')}`; o.val = +parts[3];
    }
    return o;
  }

  // leitura do QR Code pela camera, ao vivo (mais confiavel que achar o QR numa foto do cupom inteiro)
  function scanQrLive() {
    return new Promise(async res => {
      let stream = null, done = false, timer = 0, found = '';
      const d = askDlg(`<h3>Aponte para o QR Code</h3><video id="qv" playsinline muted style="width:100%;max-height:60vh;background:#000;border-radius:8px"></video><p class="pinfo" id="qs">Abrindo a câmera…</p><button data-no>Cancelar</button>`, () => { });
      const stop = () => { done = true; clearTimeout(timer); if (stream) stream.getTracks().forEach(t => t.stop()); };
      d.addEventListener('close', () => { stop(); res(found); });
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
        const v = d.querySelector('#qv'); v.srcObject = stream; await v.play(); d.querySelector('#qs').textContent = 'Procurando o QR Code…';
        const det = 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null, Q = det ? null : await jsqr();
        const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
        const tick = async () => {
          if (done) return;
          try {
            if (v.videoWidth) {
              let val = '';
              if (det) { const r = await det.detect(v); val = (r.find(z => /\d{44}/.test(z.rawValue)) || {}).rawValue || ''; }
              else { const s = Math.min(1, 1280 / v.videoWidth); c.width = v.videoWidth * s; c.height = v.videoHeight * s; x.drawImage(v, 0, 0, c.width, c.height); const r = Q(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' }); val = r && /\d{44}/.test(r.data) ? r.data : ''; }
              if (val && parseQr(val)) { found = val; d.close(); return; }
            }
          } catch (e) { }
          timer = setTimeout(tick, 200);
        };
        tick();
      } catch (e) { d.querySelector('#qs').textContent = 'Não consegui abrir a câmera. Confira a permissão de câmera do navegador.'; }
    });
  }

  /* PDF (recibos do Uber, 99, hoteis, companhias aereas): le o texto direto do arquivo, sem OCR; se for PDF escaneado, faz OCR da 1a pagina */
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js', PDFW = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  let pdfP = null;
  function pdfjs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return pdfP || (pdfP = new Promise((res, rej) => { const s = document.createElement('script'); s.integrity = 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e'; s.crossOrigin = 'anonymous'; s.src = PDFJS; s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFW; res(window.pdfjsLib); }; s.onerror = () => { pdfP = null; rej(new Error('Sem internet para baixar o leitor de PDF (só na primeira vez).')); }; document.head.appendChild(s); }));
  }
  async function readPdf(file, onp) {
    const L = await pdfjs(); const doc = await L.getDocument({ isEvalSupported: false, data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      for (const it of c.items) { text += it.str; text += it.hasEOL ? '\n' : (it.str && !/\s$/.test(it.str) ? ' ' : ''); }
      text += '\n';
    }
    const pg = await doc.getPage(1), vp = pg.getViewport({ scale: 1 }), sc = Math.min(3, 1600 / Math.max(vp.width, vp.height));
    const cv = document.createElement('canvas'), v2 = pg.getViewport({ scale: sc }); cv.width = Math.round(v2.width); cv.height = Math.round(v2.height);
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); await pg.render({ canvasContext: x, viewport: v2 }).promise;
    if (text.replace(/\s/g, '').length < 30) text = await ocr(cv, onp);
    return { img: cv, text: text.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ') };
  }
  const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
  // devolve a imagem (para miniatura/foto) e o texto lido do comprovante
  async function readReceipt(file, onp) {
    if (isPdf(file)) return readPdf(file, onp);
    const img = await loadImg(file); const [text, q] = await Promise.all([ocr(forOcr(img), onp), readQr(img).catch(() => '')]); return { img, text, qr: q };
  }
  /* ---------- Conectar IA (opcional): a IA le a foto ou o PDF do comprovante. Sem IA, vale a leitura no aparelho. ---------- */
  const AIK = 'pro-ai';
  const aiCfg = async () => { try { const c = await kvGet(AIK); return c && c.key && c.consent && c.consent.prov === c.prov && c.consent.v === TERMO_V ? c : null; } catch (e) { return null; } };
  const PROMPT = `Você lê comprovantes de despesa (cupom fiscal, NFC-e, SAT, recibo de táxi, recibo de app de transporte, nota de hotel, fatura) para uma prestação de contas.
Responda SÓ com um objeto JSON, sem texto em volta, com estes campos:
{"est": nome do estabelecimento (nome fantasia; se houver razão social diferente, "Fantasia (Razão Social)"); para apps use o nome do app (Uber, 99...),
 "cnpj": CNPJ do emitente no formato 00.000.000/0000-00 ou "",
 "date": data da compra no formato AAAA-MM-DD ou "",
 "val": valor total pago, número com ponto decimal (ex.: 66.6),
 "cur": moeda em código ISO (BRL, USD, EUR...),
 "pay": um de "Crédito","Débito","Dinheiro","Pix","Outro" ou "",
 "cat": um de ${JSON.stringify(CATS)},
 "key": chave de acesso de 44 dígitos (só números) ou ""}
Use o valor TOTAL efetivamente pago (não subtotal, não tributos). Se um campo não aparecer, deixe "" (ou 0 no valor). Não invente.`;
  const b64of = async blob => { const u = await blobUrl(blob); return u.slice(u.indexOf(',') + 1); };
  async function aiGemini(c, mime, data) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': c.key },
      body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: mime, data } }, { text: PROMPT }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }) });
    if (!r.ok) throw new Error(aiErr(r.status));
    const j = await r.json(); return ((((j.candidates || [])[0] || {}).content || {}).parts || []).map(x => x.text || '').join('');
  }
  async function aiClaude(c, mime, data) {
    const src = { type: 'base64', media_type: mime, data }, block = mime === 'application/pdf' ? { type: 'document', source: src } : { type: 'image', source: src };
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': c.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: c.model, max_tokens: 600, temperature: 0, messages: [{ role: 'user', content: [block, { type: 'text', text: PROMPT }] }] }) });
    if (!r.ok) throw new Error(aiErr(r.status));
    const j = await r.json(); return (j.content || []).map(x => x.text || '').join('');
  }
  const aiErr = st => st === 400 ? 'A IA recusou o pedido (chave ou arquivo inválido).' : st === 401 || st === 403 ? 'Chave da IA inválida ou sem permissão.' : st === 404 ? 'Modelo da IA não encontrado: toque em Testar de novo.' : st === 429 ? 'Limite de uso da IA atingido. Tente mais tarde.' : 'A IA respondeu com erro ' + st + '.';
  function aiJson(t) {
    const m = String(t || '').match(/\{[\s\S]*\}/); if (!m) throw new Error('A IA não devolveu os dados.');
    const o = JSON.parse(m[0]), r = { est: String(o.est || '').slice(0, 70), cnpj: '', date: '', val: num(String(o.val ?? '').replace('.', ',')) || 0, cur: '', pay: '', cat: 'Outros', key: '' };
    const cd = String(o.cnpj || '').replace(/\D/g, ''); if (cd.length === 14) r.cnpj = fmtCnpj(cd);
    if (/^\d{4}-\d{2}-\d{2}$/.test(o.date || '')) r.date = o.date;
    if (typeof o.val === 'number') r.val = Math.round(o.val * 100) / 100;
    if (CURS.includes(String(o.cur || '').toUpperCase())) r.cur = String(o.cur).toUpperCase();
    if (PAYS.includes(o.pay)) r.pay = o.pay; if (CATS.includes(o.cat)) r.cat = o.cat;
    const k = String(o.key || '').replace(/\D/g, ''); if (keyOk(k)) r.key = k;
    return r;
  }
  async function aiRead(c, file, img) {
    let mime, data;
    if (isPdf(file)) { mime = 'application/pdf'; data = await b64of(file); }
    else { mime = 'image/jpeg'; data = await b64of(await toJpeg(img, 1800, 0.85)); }
    const t = await (c.prov === 'claude' ? aiClaude(c, mime, data) : aiGemini(c, mime, data));
    return aiJson(t);
  }
  // escolhe o melhor modelo "Flash" gratuito disponivel na conta (os nomes mudam com o tempo)
  async function geminiPick(key, menos) { // menos = modelo que falhou
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
    if (!r.ok) throw new Error(aiErr(r.status));
    const ms = ((await r.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''))
      .filter(n => /^gemini-[\d.]+-flash/.test(n) && !/tts|live|image|audio|exp|preview|thinking|embed/.test(n) && n !== menos);
    const ver = n => parseFloat((n.match(/gemini-([\d.]+)/) || [])[1] || 0);
    ms.sort((a, b) => (/lite/.test(a) - /lite/.test(b)) || ver(b) - ver(a));
    if (!ms.length) throw new Error('Nenhum modelo Gemini Flash disponível nesta chave.');
    return ms[0];
  }
  // termo de ciencia: a pessoa precisa aceitar antes de conectar (registra data, versao do texto e provedor)
  const TERMO_V = 1;
  function aiConsent(prov) {
    return new Promise(res => {
      let ok = false; const g = prov !== 'claude', nome = g ? 'Google (Gemini)' : 'Anthropic (Claude)', ao = g ? 'ao' : 'à', pelo = g ? 'pelo' : 'pela';
      const d = askDlg(`<h3>Antes de conectar a IA</h3><div class="pinfo" style="font-size:14px;color:var(--tx)">
        <p>Ao conectar, <b>a foto ou o PDF de cada comprovante que você adicionar será enviado ${ao} ${nome}</b> para que a IA leia os dados. O envio sai do seu aparelho direto para essa empresa, usando a sua chave e a sua conta nela.</p>
        <ul style="padding-left:18px;margin:8px 0">
          <li>Comprovantes podem conter dados pessoais ou sigilosos: nome, CPF, final do cartão, endereço, itens comprados.</li>
          ${g ? '<li><b>No plano grátis do Gemini, o Google informa que pode usar o conteúdo enviado para melhorar os produtos dele e que pessoas podem revisá-lo.</b> Não envie comprovantes que você ou a sua empresa não queiram compartilhar.</li>' : '<li>O uso é cobrado na sua conta da Anthropic e segue os termos dessa conta.</li>'}
          <li>O tratamento desses dados ${pelo} ${nome} segue os termos e a política de privacidade da empresa, não os do Belisco. O Belisco não recebe nem guarda cópia do que é enviado.</li>
          <li>A IA pode errar: confira os dados de cada comprovante antes de lançar. A responsabilidade pela prestação de contas é sua.</li>
          <li>Você pode desconectar a qualquer momento em "Conectar IA" › Desconectar.</li></ul>
        <label style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="cok" style="margin-top:3px"> <span>Li e entendi que os comprovantes serão enviados ${ao} ${nome}.</span></label></div>
        <button class="btnr" data-ok id="cgo" disabled>Entendi e quero prosseguir</button> <button data-no>Cancelar</button>`, () => { ok = true; });
      d.querySelector('#cok').onchange = e => { d.querySelector('#cgo').disabled = !e.target.checked; };
      d.addEventListener('close', () => res(ok ? { at: new Date().toISOString(), v: TERMO_V, prov } : null));
    });
  }

  async function aiDlg() {
    const c = (await kvGet(AIK).catch(() => null)) || {}, old = await kvGet('ai').catch(() => null);
    const d = askDlg(`<h3>Conectar IA</h3><p class="pinfo">Opcional. Com uma IA conectada, a foto ou o PDF do comprovante é enviado à empresa da IA, que lê os dados com mais precisão (recibo amassado, borrado, impresso na vertical). Você sempre confere antes de lançar. Sem IA, a leitura é feita só no aparelho.</p>
      <div class="cards"><button class="card ${c.prov !== 'claude' ? 'act' : ''}" data-p="gemini"><b>Google Gemini (grátis)</b><small>Entre em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> com sua conta Google e toque em “Criar chave de API”. Sem cartão.</small></button>
      <button class="card ${c.prov === 'claude' ? 'act' : ''}" data-p="claude"><b>Claude, da Anthropic (pago, centavos por recibo)</b><small>Chave em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>. ${old && old.key ? 'Você já tem uma chave configurada no resumo de reuniões: ela é usada se deixar o campo vazio.' : ''}</small></button></div>
      <label class="pform"><span>Chave de API</span><input id="xk" type="password" autocomplete="off" value="${esc(c.key || '')}" placeholder="cole a chave aqui"></label>
      <p id="xst" class="pinfo">${c.key && !c.consent ? 'Aceite o aviso de privacidade tocando em “Testar e salvar”.' : c.key ? 'Conectada' + (c.model ? ' (' + esc(c.model) + ')' : '') + '.' : 'Não conectada.'}</p>
      <button class="btnr" id="xt">Testar e salvar</button> ${c.key ? '<button id="xoff" style="color:var(--err)">Desconectar</button> ' : ''}<button data-no>Fechar</button>`, () => { });
    d.querySelectorAll('a[target=_blank]').forEach(a => a.onclick = e => { const T = window.__TAURI__ && window.__TAURI__.core; if (T) { e.preventDefault(); T.invoke('open_url', { url: a.href }).catch(() => { }); } });
    let prov = c.prov === 'claude' ? 'claude' : 'gemini';
    d.querySelectorAll('[data-p]').forEach(b => b.onclick = e => { if (e.target.closest('a')) return; prov = b.dataset.p; d.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('act', x === b)); });
    const st = d.querySelector('#xst');
    d.querySelector('#xt').onclick = async () => {
      let key = d.querySelector('#xk').value.trim(); if (!key && prov === 'claude' && old && old.key) key = old.key;
      if (!key) { st.textContent = 'Cole a chave primeiro.'; return; }
      let consent = c.consent && c.consent.prov === prov && c.consent.v === TERMO_V ? c.consent : null;
      if (!consent) { consent = await aiConsent(prov); if (!consent) { st.textContent = 'Conexão cancelada: é preciso aceitar o aviso para usar a IA.'; return; } }
      st.textContent = 'Testando…';
      try {
        let model;
        if (prov === 'gemini') { model = await geminiPick(key); const t = await aiGemini({ key, model }, 'text/plain', btoa('ok')).catch(e => { throw e; }); if (t == null) throw new Error('sem resposta'); }
        else { model = 'claude-haiku-5-5'; const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: 'user', content: 'ok' }] }) }); if (!r.ok) throw new Error(aiErr(r.status)); }
        await kvSet(AIK, { prov, key, model, consent }); st.textContent = '✓ Funcionou. IA conectada (' + model + '). Os próximos comprovantes serão lidos por ela.'; refreshBar();
      } catch (e) { st.textContent = '✗ ' + (e.message || 'Não funcionou.'); }
    };
    const off = d.querySelector('#xoff'); if (off) off.onclick = async () => { await kvSet(AIK, null); d.close(); refreshBar(); say('IA desconectada. A leitura volta a ser feita só no aparelho.'); };
  }
  async function refreshBar() { const b = $('#pia'); if (b) { const c = await aiCfg(); b.textContent = c ? '✦ IA ligada' : 'Conectar IA'; b.classList.toggle('iaon', !!c); } }

  const W_ = el => el.naturalWidth ? el : Object.assign(el, { naturalWidth: el.width, naturalHeight: el.height });
  async function addReceipt(n, file, cnt = '') {
    const tr = n.trip; let info = '', img = null, r = {};
    const wait = askDlg(`<h3>Lendo o comprovante${cnt}…</h3><p id="pst">Preparando</p><p class="pinfo">Na primeira vez o leitor é baixado (alguns MB). Depois funciona sem internet.</p>`, () => { });
    const st = wait.querySelector('#pst');
    const ac = await aiCfg();
    if (ac) {
      try {
        st.textContent = 'Lendo com a IA…';
        if (!isPdf(file)) img = await loadImg(file); else { try { const o = await readPdf(file); img = W_(o.img); } catch (e) { } }
        const [rr, q] = await Promise.all([aiRead(ac, file, img), img && !isPdf(file) ? readQr(img).catch(() => '') : '']);
        r = rr; const qq = parseQr(q); if (qq) { r.key = qq.key; if (qq.cnpj) r.cnpj = qq.cnpj; if (qq.val) r.val = qq.val; if (qq.date) r.date = qq.date; }
        info = '✦ Lido pela IA. ' + (r.val ? '' : 'Não achei o valor: confira. ');
      } catch (e) { info = 'A IA não conseguiu ler (' + (e.message || 'erro') + '). Usei a leitura do aparelho. '; r = {}; }
    }
    if (!ac || !r.val && !r.est) try { const o = await readReceipt(file, p => { st.textContent = 'Lendo… ' + p + '%'; }); img = W_(o.img); r = parse(o.text); r.raw = o.text; const q = parseQr(o.qr); if (q) { r.key = q.key; if (q.cnpj) r.cnpj = q.cnpj; if (q.val) r.val = q.val; if (q.date) r.date = q.date; r.qr = 1; } window.BeliscoPro.lastText = o.text; if (!r.val) info += 'Não consegui ler o valor: confira e preencha.'; else if (r.qr) info += '✓ Chave de acesso e CNPJ lidos pelo QR Code. '; }
    catch (e) { info += (e && e.message || 'Não consegui ler o comprovante.') + ' Preencha os dados.'; if (!isPdf(file)) { try { img = await loadImg(file); } catch (e2) { } } }
    wait.close();
    if (r.date && tr.from) { const dd = (a, b) => (Date.parse(a) - Date.parse(b)) / 864e5; if (dd(r.date, tr.from) < -7 || dd(r.date, tr.to || tr.from) > 7) info = `A data lida (${fmtD(r.date)}) está fora do período da viagem: confira. ` + info; }
    const dup = tr.items.find(x => (r.key && x.key === r.key) || (r.val && x.val === r.val && x.date === r.date && ((r.cnpj && x.cnpj === r.cnpj) || (!r.cnpj && r.est && x.est === r.est))));
    if (dup) info = '⚠ Parece que este comprovante já foi lançado nesta viagem (mesma data, valor e estabelecimento). ' + info;
    const thumb = img ? URL.createObjectURL(await toJpeg(img, 360, 0.7)) : '';
    const it = await itemDlg(n, { ...r, cnt, cur: r.cur || tr.cur || 'BRL', date: r.date || today(), thumb }, info); if (thumb) URL.revokeObjectURL(thumb);
    if (!it || it === 'del') return;
    it.id = uid();
    const aid = uid(); let kind = 'photo', ext = '.jpg';
    if (isPdf(file)) { await putAtt(aid, file, n.id); kind = 'file'; ext = '.pdf'; }
    else if (img) await putAtt(aid, await toJpeg(img, 1600, 0.72), n.id);
    else await putAtt(aid, file, n.id);
    it.att = aid;
    tr.items.push(it); tr.items.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    redraw(n);
    const rec = $('#ed .trip-rec');
    if (rec) { const nm = `Comprovante ${fmtD(it.date)} ${it.est || ''}`.trim().replace(/[\/\\:*?"<>|]/g, '-') + ext; rec.insertAdjacentHTML('beforeend', `<div class="att" contenteditable="false" data-att="${aid}" data-kind="${kind}" data-name="${esc(nm)}" data-item="${it.id}"></div>`); await hydrate(); touch(); }
  }
  async function editItem(n, id) {
    const tr = n.trip, it = tr.items.find(x => x.id === id); if (!it) return;
    const r = await itemDlg(n, it, ''); if (!r) return;
    if (r === 'del') {
      if (!await yes('Apagar este comprovante da viagem?')) return;
      tr.items = tr.items.filter(x => x.id !== id); const a = $(`#ed .trip-rec .att[data-item="${id}"]`); if (a) a.remove();
    } else { Object.assign(it, r); tr.items.sort((a, b) => (a.date || '').localeCompare(b.date || '')); }
    redraw(n);
  }

  /* ---------- planilha: Excel (.xlsx) de verdade, abre no Excel, Google Planilhas, Numbers e LibreOffice ---------- */
  const HEAD = ['Viagem', 'Ida', 'Volta', 'Projeto', 'Centro de custo', 'Data', 'Estabelecimento', 'CNPJ', 'Categoria', 'Pagamento', 'Moeda', 'Valor', 'Chave NFC-e', 'Justificativa'];
  const rowsOf = n => { const tr = n.trip; return tr.items.map(it => [tr.name, tr.from, tr.to, it.proj ?? tr.proj, it.cc ?? tr.cc, it.date, it.est, it.cnpj, it.cat, it.pay, it.cur, +it.val || 0, it.key || '', it.just || '']); };
  function csv(n) {
    const q = v => { v = String(v ?? ''); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const rows = [HEAD, ...rowsOf(n).map(r => r.map((v, i) => [1, 2, 5].includes(i) ? fmtD(v) : i === 11 ? v.toFixed(2).replace('.', ',') : v))];
    return '\ufeff' + rows.map(r => r.map(q).join(';')).join('\r\n') + '\r\n';
  }
  const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) { // sem compressao (store): simples e aceito por todos os leitores
    const te = new TextEncoder(), parts = [], cen = []; let off = 0;
    for (const [name, text] of files) {
      const nb = te.encode(name), db = typeof text === 'string' ? te.encode(text) : text, c = crc32(db);
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, c, true); h.setUint32(18, db.length, true); h.setUint32(22, db.length, true); h.setUint16(26, nb.length, true);
      const z = new DataView(new ArrayBuffer(46)); z.setUint32(0, 0x02014b50, true); z.setUint16(4, 20, true); z.setUint16(6, 20, true); z.setUint16(8, 0x0800, true); z.setUint32(16, c, true); z.setUint32(20, db.length, true); z.setUint32(24, db.length, true); z.setUint16(28, nb.length, true); z.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), nb, db); cen.push(new Uint8Array(z.buffer), nb); off += 30 + nb.length + db.length;
    }
    const cl = cen.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cl, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const xe = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const col = i => String.fromCharCode(65 + i);
  const serial = iso => { if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null; const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000); };
  function xlsx(n) {
    const rows = rowsOf(n), tr = n.trip; let x = '';
    const cell = (r, i, v, st) => {
      const ref = col(i) + r;
      if (typeof v === 'number') return `<c r="${ref}" s="${st || 2}"><v>${v}</v></c>`;
      if (v && typeof v === 'object' && v.f) return `<c r="${ref}" s="${st || 4}"><f>${xe(v.f)}</f><v>${v.v}</v></c>`;
      if (v === '' || v == null) return '';
      return `<c r="${ref}" t="inlineStr"${st ? ` s="${st}"` : ''}><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
    };
    x += '<row r="1">' + HEAD.map((h, i) => cell(1, i, h, 1)).join('') + '</row>';
    rows.forEach((r, k) => {
      const R = k + 2;
      x += `<row r="${R}">` + r.map((v, i) => { if ([1, 2, 5].includes(i)) { const s = serial(v); return s == null ? cell(R, i, v) : cell(R, i, s, 3); } return cell(R, i, v); }).join('') + '</row>';
    });
    let R = rows.length + 3; const last = rows.length + 1;
    for (const [c, v] of Object.entries(totals(tr.items))) {
      x += `<row r="${R}">` + cell(R, 10, 'Total ' + c, 1) + cell(R, 11, { f: `SUMIF(K2:K${last},"${c}",L2:L${last})`, v }) + '</row>'; R++;
    }
    const W = [22, 11, 11, 16, 16, 11, 34, 20, 16, 12, 8, 13, 48, 40];
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${W.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${x}</sheetData><autoFilter ref="A1:N${last}"/></worksheet>`;
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="4" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="4" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>';
    const sname = xe((tr.name || 'Viagem').replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31));
    // 2a aba: gasto por categoria (com formulas) e o que passou do limite
    const q1 = `'${(tr.name || 'Viagem').replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31).replace(/'/g, "''")}'!`, ex = excessos(tr); let y = '<row r="1">' + ['Categoria', 'Moeda', 'Gasto', 'Limite', 'Período do limite', 'Acima do limite'].map((h, i) => cell(1, i, h, 1)).join('') + '</row>', Y = 2;
    for (const b of porCat(tr.items)) for (const [c, v] of b.cats) { const l = limDe(tr, c), vale = l && l.cur === b.cur; y += `<row r="${Y}">` + cell(Y, 0, c) + cell(Y, 1, b.cur) + cell(Y, 2, { f: `SUMIFS(${q1}L2:L${last},${q1}I2:I${last},A${Y},${q1}K2:K${last},B${Y})`, v }, 2) + (vale ? cell(Y, 3, l.v) + cell(Y, 4, PER[l.per]) + cell(Y, 5, r2(ex.filter(x => x.cat === c).reduce((t, x) => t + x.exc, 0))) : '') + '</row>'; Y++; }
    if (ex.length) { Y++; y += `<row r="${Y}">` + ['Acima do limite', 'Moeda', 'Gasto', 'Limite', 'Data', 'Acima', 'Justificativa'].map((h, i) => cell(Y, i, h, 1)).join('') + '</row>'; Y++;
      for (const x of ex) { const sd = serial(x.day); y += `<row r="${Y}">` + cell(Y, 0, x.cat) + cell(Y, 1, x.cur) + cell(Y, 2, x.sum) + cell(Y, 3, x.teto) + (sd == null ? cell(Y, 4, x.per === 'dia' ? 'sem data' : 'viagem toda') : cell(Y, 4, sd, 3)) + cell(Y, 5, x.exc) + cell(Y, 6, x.just) + '</row>'; Y++; } }
    const sheet2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${[26, 8, 13, 13, 18, 16, 44].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${y}</sheetData></worksheet>`;
    const s2name = sname === 'Resumo' ? 'Resumo por categoria' : 'Resumo';
    return zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sname}" sheetId="1" r:id="rId1"/><sheet name="${s2name}" sheetId="2" r:id="rId3"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sname.replace(/'/g, "''")}'!$A$1:$N$${last}</definedName></definedNames></workbook>`],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>'],
      ['xl/worksheets/sheet1.xml', sheet], ['xl/worksheets/sheet2.xml', sheet2], ['xl/styles.xml', styles]]);
  }
  // salva o arquivo: no app de computador pelo dialogo "Salvar como"; no navegador, download (ou compartilhar, no celular)
  async function saveBlob(name, blob) {
    const T = window.__TAURI__ && window.__TAURI__.core;
    if (T) {
      try { const p = await T.invoke('save_file', { name, data: Array.from(new Uint8Array(await blob.arrayBuffer())) }); if (p) say('Arquivo salvo em ' + p); }
      catch (e) { say(typeof e === 'string' ? e : 'Não consegui salvar o arquivo.'); }
      return;
    }
    const file = new File([blob], name, { type: blob.type });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  /* ---------- PDF da prestacao de contas: resumo + um comprovante por pagina ---------- */
  const JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js';
  let jpP = null;
  const jspdf = () => window.jspdf ? Promise.resolve(window.jspdf) : (jpP || (jpP = new Promise((res, rej) => { const s = document.createElement('script'); s.integrity = 'sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3'; s.crossOrigin = 'anonymous'; s.src = JSPDF; s.onload = () => res(window.jspdf); s.onerror = () => { jpP = null; rej(new Error('Sem internet para baixar o gerador de PDF (só na primeira vez).')); }; document.head.appendChild(s); })));
  const PSYM = { BRL: 'R$', USD: 'US$', EUR: '€', GBP: '£' };
  const pmoney = (v, c) => (PSYM[c] || c) + ' ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const blobUrl = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
  async function pagesOfAtt(n, it) { // imagens (data URL JPEG + tamanho) de um comprovante
    if (!it.att) return [];
    const b = await getAtt(it.att, n.id); if (!b || isEncAtt(b)) return [];
    if (b.type === 'application/pdf') {
      const L = await pdfjs(), doc = await L.getDocument({ isEvalSupported: false, data: new Uint8Array(await b.arrayBuffer()) }).promise, out = [];
      for (let i = 1; i <= Math.min(doc.numPages, 4); i++) {
        const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 1 }), v2 = pg.getViewport({ scale: Math.min(2.5, 1500 / Math.max(vp.width, vp.height)) });
        const c = document.createElement('canvas'); c.width = Math.round(v2.width); c.height = Math.round(v2.height); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        await pg.render({ canvasContext: x, viewport: v2 }).promise; out.push({ url: c.toDataURL('image/jpeg', 0.8), w: c.width, h: c.height });
      }
      return out;
    }
    if (!/^image\//.test(b.type || 'image/')) return [];
    const img = await loadImg(b), j = await toJpeg(img, 1800, 0.8), im2 = await loadImg(j);
    return [{ url: await blobUrl(j), w: im2.naturalWidth, h: im2.naturalHeight }];
  }
  async function pdfReport(n, onp) {
    const { jsPDF } = await jspdf(), tr = n.trip, its = tr.items;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' }), W = 210, H = 297, M = 15;
    const txt = (t, x, y, o = {}) => doc.text(String(t ?? ''), x, y, o);
    const proj = it => [it.proj ?? tr.proj, it.cc ?? tr.cc].filter(Boolean).join(' / ');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); txt('Prestação de contas', M, 20);
    doc.setFontSize(12); txt(tr.name || 'Viagem', M, 28);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(90);
    const sub = [tr.from ? 'Período: ' + fmtD(tr.from) + (tr.to ? ' a ' + fmtD(tr.to) : '') : '', tr.proj ? 'Projeto: ' + tr.proj : '', tr.cc ? 'Centro de custo: ' + tr.cc : ''].filter(Boolean).join('    ');
    txt(sub, M, 34); txt('Gerado pelo Belisco em ' + new Date().toLocaleDateString('pt-BR'), M, 39); doc.setTextColor(0);
    // tabela
    const C = [{ h: 'Nº', w: 9 }, { h: 'Data', w: 19 }, { h: 'Estabelecimento', w: 62 }, { h: 'Categoria', w: 30 }, { h: 'Pagamento', w: 21 }, { h: 'Valor', w: 39, r: 1 }];
    let y = 48;
    const head = () => { doc.setFillColor(240, 236, 232); doc.rect(M, y - 4.5, W - 2 * M, 7, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); let x = M + 1.5; for (const c of C) { txt(c.h, c.r ? x + c.w - 3 : x, y, c.r ? { align: 'right' } : {}); x += c.w; } doc.setFont('helvetica', 'normal'); y += 6; };
    head();
    its.forEach((it, i) => {
      doc.setFontSize(8.5);
      const est = doc.splitTextToSize(it.est || '-', C[2].w - 3), extra = [it.cnpj ? 'CNPJ ' + it.cnpj : '', proj(it) !== [tr.proj, tr.cc].filter(Boolean).join(' / ') ? proj(it) : ''].filter(Boolean);
      const h = Math.max(1, est.length) * 3.8 + extra.length * 3.4 + 2.5;
      if (y + h > H - 20) { doc.addPage(); y = 20; head(); }
      let x = M + 1.5; const cells = [String(i + 1), fmtD(it.date), null, it.cat || '', it.pay || '', pmoney(it.val, it.cur)];
      C.forEach((c, k) => { if (k === 2) { txt(est, x, y); if (extra.length) { doc.setFontSize(7); doc.setTextColor(110); txt(extra, x, y + est.length * 3.8); doc.setTextColor(0); doc.setFontSize(8.5); } } else txt(doc.splitTextToSize(cells[k], c.w - 2)[0] || '', c.r ? x + c.w - 3 : x, y, c.r ? { align: 'right' } : {}); x += c.w; });
      y += h; doc.setDrawColor(225); doc.line(M, y - 3.2, W - M, y - 3.2);
    });
    // totais por moeda
    y += 3; if (y > H - 40) { doc.addPage(); y = 25; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
    for (const [c, v] of Object.entries(totals(its))) { txt('Total ' + c, W - M - 45, y, { align: 'right' }); txt(pmoney(v, c), W - M - 1.5, y, { align: 'right' }); y += 6; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(90); txt(`${its.length} comprovante(s). Cada moeda é somada separadamente, sem conversão.`, M, y + 2); doc.setTextColor(0);
    // resumo por categoria e limites
    y += 10; const cabe = h => { if (y + h > H - 20) { doc.addPage(); y = 22; } }, ex = excessos(tr);
    for (const b of porCat(its)) {
      cabe(14); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); txt('Gasto por categoria (' + b.cur + ')', M, y); txt('Limite', M + 118, y); y += 5.5; doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
      for (const [c, v] of b.cats) { cabe(6); const l = limDe(tr, c); txt(c, M, y); txt(pmoney(v, b.cur), M + 88, y, { align: 'right' }); txt((b.tot ? Math.round(v / b.tot * 100) : 0) + '%', M + 104, y, { align: 'right' }); txt(l && l.cur === b.cur ? pmoney(l.v, l.cur) + ' ' + PER[l.per] + (ex.some(x => x.cat === c) ? ' (ultrapassado)' : '') : '-', M + 118, y); y += 4.8; } y += 3;
    }
    if (ex.length) {
      cabe(14); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); txt('Acima do limite', M, y); y += 5.5; doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
      for (const x of ex) { const a = doc.splitTextToSize(exTxt(x, tr, pmoney), W - 2 * M), j = doc.splitTextToSize('Justificativa: ' + (x.just || 'não informada'), W - 2 * M - 4); cabe((a.length + j.length) * 4.2 + 2); txt(a, M, y); y += a.length * 4.2; doc.setTextColor(90); txt(j, M + 4, y); doc.setTextColor(0); y += j.length * 4.2 + 2; }
    }
    // assinaturas
    y = Math.max(y + 22, H - 40); if (y > H - 20) { doc.addPage(); y = 60; }
    doc.setDrawColor(120); doc.line(M, y, M + 75, y); doc.line(W - M - 75, y, W - M, y); doc.setFontSize(8.5); txt('Responsável pela despesa', M, y + 4.5); txt('Aprovação', W - M - 75, y + 4.5);
    // comprovantes
    for (let i = 0; i < its.length; i++) {
      const it = its[i]; if (onp) onp(i + 1, its.length);
      let pages = []; try { pages = await pagesOfAtt(n, it); } catch (e) { }
      const cap = `Comprovante ${i + 1} de ${its.length}  -  ${fmtD(it.date)}  -  ${it.est || ''}  -  ${pmoney(it.val, it.cur)}`;
      if (!pages.length) { doc.addPage(); doc.setFontSize(9.5); txt(doc.splitTextToSize(cap, W - 2 * M), M, 15); doc.setTextColor(120); txt('Imagem do comprovante não disponível neste aparelho.', M, 30); doc.setTextColor(0); continue; }
      pages.forEach((p, k) => {
        doc.addPage(); doc.setFontSize(9.5); doc.setFont('helvetica', 'bold'); txt(doc.splitTextToSize(cap + (pages.length > 1 ? `  (página ${k + 1})` : ''), W - 2 * M), M, 13); doc.setFont('helvetica', 'normal');
        const bw = W - 2 * M, bh = H - 22 - M, s = Math.min(bw / p.w, bh / p.h), w = p.w * s, hh = p.h * s;
        doc.addImage(p.url, 'JPEG', M + (bw - w) / 2, 20, w, hh, undefined, 'FAST');
      });
    }
    const np = doc.getNumberOfPages(); for (let i = 1; i <= np; i++) { doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(140); txt(`${tr.name || 'Viagem'}  -  página ${i} de ${np}`, W / 2, H - 7, { align: 'center' }); }
    return doc.output('blob');
  }
  function exportSheet(n) {
    if (!n.trip.items.length) { say('A viagem ainda não tem comprovantes.'); return; }
    const base = (n.trip.name || 'viagem').replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-');
    const d = askDlg(`<h3>Exportar</h3><p class="pinfo">${n.trip.items.length} comprovante(s).</p><div class="cards">
      <button class="card" id="ppdf"><b>PDF da prestação de contas</b><small>Resumo, totais por moeda, assinaturas e um comprovante por página</small></button>
      <button class="card" id="pxl"><b>Planilha Excel (.xlsx)</b><small>Para Excel, Google Planilhas, Numbers ou o sistema da empresa</small></button>
      <button class="card" id="pcv"><b>CSV</b><small>Texto simples separado por ponto e vírgula</small></button></div><button data-no>Cancelar</button>`, () => { });
    d.querySelector('#ppdf').onclick = async () => {
      d.close(); const w = askDlg('<h3>Gerando o PDF…</h3><p id="pst" class="pinfo">Preparando</p>', () => { }); const st = w.querySelector('#pst');
      try { const b = await pdfReport(n, (i, t) => { st.textContent = `Comprovante ${i} de ${t}`; }); w.close(); await saveBlob(base + '-prestacao-de-contas.pdf', b); }
      catch (e) { w.close(); say((e && e.message) || 'Não consegui gerar o PDF.'); }
    };
    d.querySelector('#pxl').onclick = () => { d.close(); saveBlob(base + '-despesas.xlsx', xlsx(n)); };
    d.querySelector('#pcv').onclick = () => { d.close(); saveBlob(base + '-despesas.csv', new Blob([csv(n)], { type: 'text/csv;charset=utf-8' })); };
  }

  /* ---------- ligacao com o app ---------- */
  function onRender(n) {
    if (!tripOf(n) || !$('#ed')) return;
    const tb = $('#tb'); if (!tb || $('#tripbar')) return;
    tb.insertAdjacentHTML('afterend', `<div id="tripbar"><button id="pcam" class="btnr">📷 Adicionar comprovante</button>
      <button id="pgal" title="Escolher foto já tirada ou recibo em PDF (Uber, 99, hotel…)">Foto ou PDF</button>
      <span class="grow"></span><button id="pia" title="Ler os comprovantes com IA (opcional)">Conectar IA</button><button id="ptrip">Dados da viagem</button><button id="plim">Limites</button><button id="pcsv">Exportar</button></div>`);
    refreshBar();
    // viagem feita numa versao antiga: mostra o resumo ja, sem marcar a nota como alterada
    const b = $('#ed .trip'); if (b && (n.trip.items || []).length && (b.dataset.refazer || !b.querySelector('.tripc'))) b.outerHTML = tripHtml(n);
  }
  document.addEventListener('click', e => {
    const n = getNote(V.note);
    if (e.target.closest('#pnew')) { newTrip(); return; }
    if (!tripOf(n)) return;
    const b = e.target.closest('#tripbar button');
    if (b) {
      if (b.id === 'pcam') escolheArquivo('pfile'); else if (b.id === 'pgal') escolheArquivo('pfile2');
      else if (b.id === 'ptrip') editTrip(n); else if (b.id === 'plim') limDlg(n); else if (b.id === 'pia') aiDlg(); else if (b.id === 'pcsv') exportSheet(n);
      return;
    }
    const row = e.target.closest('#ed .trip tr[data-item]'); if (row) { editItem(n, row.dataset.item); return; }
  });
  // arrastar fotos/PDFs para dentro da nota da viagem lanca cada um como comprovante
  document.addEventListener('drop', e => {
    const n = getNote(V.note); if (!tripOf(n) || !e.target.closest || !e.target.closest('#ed, #tripbar, #main')) return;
    const files = [...(e.dataTransfer && e.dataTransfer.files || [])].filter(f => /^image\//.test(f.type) || isPdf(f)); if (!files.length) return;
    e.preventDefault(); e.stopPropagation(); addMany(n, files);
  }, true);
  document.addEventListener('dragover', e => { if (tripOf(getNote(V.note)) && e.target.closest && e.target.closest('#ed, #tripbar, #main') && [...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); }, true);
  campoArquivo('pfile', matchMedia('(pointer:coarse)').matches ? { accept: 'image/*', capture: 'environment' } : { accept: 'image/*,application/pdf,.pdf', multiple: '' }); campoArquivo('pfile2', { accept: 'image/*,application/pdf,.pdf', multiple: '' });
  let queue = Promise.resolve();
  function addMany(n, files) { // um de cada vez, na ordem, mesmo se a pessoa escolher varios ou arrastar de novo
    files.forEach((f, i) => { queue = queue.then(() => addReceipt(n, f, files.length > 1 ? ` (${i + 1} de ${files.length})` : '')).catch(() => { }); });
  }
  document.addEventListener('change', async e => {
    if (e.target.id !== 'pfile' && e.target.id !== 'pfile2') return;
    const n = voltaParaNota(); if (!tripOf(n)) return;
    const files = [...e.target.files]; e.target.value = '';
    addMany(n, files);
  });
  // botao "Nova viagem" na barra da lista
  function addNewButton() { const sb = $('#sb'); if (sb && !$('#pnew')) $('#new').insertAdjacentHTML('beforebegin', '<button id="pnew" title="Nova viagem (Belisco Pro)">✈</button>'); }
  if (proOn()) addNewButton(); // o resumo com IA tambem carrega este arquivo, com o Pro desligado
  const st = document.createElement('style');
  st.textContent = `.pform [hidden]{display:none!important}.tripc{width:100%;border-collapse:collapse;font-size:13px;margin-top:14px}.tripc th,.tripc td{border-bottom:1px solid var(--bd);padding:5px 6px;text-align:left}.tripc th{font-size:11px;color:var(--tx2);font-weight:600}.tripc .num,.tripc th.num{text-align:right;white-space:nowrap}.trip tr.over td{background:color-mix(in srgb,var(--err) 9%,transparent)}.trip-ex{margin-top:10px;padding:8px 10px;border:1px solid var(--err);border-radius:8px;font-size:13px}.trip-ex div{margin-top:6px}.trip-ex small{color:var(--tx2)}
  #tripbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--bd)}#tripbar button{padding:6px 10px;border-radius:8px}#cgo:disabled{opacity:.4;cursor:not-allowed}#tripbar #pia.iaon{color:var(--ac,#D7263D);font-weight:600}
  .trip{margin:6px 0 14px;user-select:none;overflow-x:auto}@media(max-width:600px){.tript th:nth-child(4),.tript td:nth-child(4),.tript th:nth-child(5),.tript td:nth-child(5),.tript th:first-child,.tript td:first-child{display:none}.tript{font-size:12px}#tripbar button{padding:5px 8px}}.trip-h{font-size:12px;color:var(--tx2);margin-bottom:6px}.tript{width:100%;border-collapse:collapse;font-size:13px}
  .tript th,.tript td{border-bottom:1px solid var(--bd);padding:6px 6px;text-align:left;vertical-align:top}.tript th{font-size:11px;color:var(--tx2);font-weight:600}
  .tript .num{text-align:right;white-space:nowrap}.tript tr[data-item]{cursor:pointer}.tript tr[data-item]:hover td{background:var(--bg2)}.trip-tot{text-align:right;margin-top:6px;font-size:14px}.trip-tot b{margin-left:8px}
  .tript small{color:var(--tx2)}.tript .mcat{display:none}@media(max-width:600px){.tript .mcat{display:inline}}.tript .vazio{color:var(--tx2);text-align:center;padding:14px}.trip-dica{font-size:11px;color:var(--tx2);margin-top:4px}
  .trip-rec{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px}.trip-rec .att{margin:0}.att .pimg{width:100%;border-radius:6px;display:block}
  .pform label{display:block;font-size:12px;color:var(--tx2);margin:6px 0}.pform input,.pform select{display:block;width:100%;box-sizing:border-box;padding:7px;margin-top:3px;font-size:15px}
  .prow{display:flex;gap:8px}.prow label{flex:1;min-width:0}.pinfo{font-size:13px;color:var(--tx2)}.praw{font-size:12px;margin:6px 0}.praw pre{white-space:pre-wrap;max-height:180px;overflow:auto;background:var(--bg2);padding:6px;border-radius:6px;font-size:11px;user-select:text}.pthumb{max-height:160px;max-width:100%;border-radius:6px;display:block;margin:4px auto}`;
  document.head.appendChild(st);

  window.BeliscoPro = { geminiPick, pdfjs, excessos, porCat, limDlg, newTrip, addMany, part, aiJson, aiDlg, pdfReport, scanQrLive, readQr, parseQr, readReceipt, onRender, addNewButton, parse, csv, xlsx, tripHtml, totals, num };
  if (V.note) refresh();
})();
