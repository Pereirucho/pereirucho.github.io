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
  const LANG = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/por@1.0.0/4.0.0_best_int';

  const money = (v, c) => (SYM[c] || c || '') + ' ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtD = iso => iso ? iso.split('-').reverse().join('/') : '';
  const today = () => new Date().toISOString().slice(0, 10);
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
    return tessP || (tessP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = TESS; s.onload = () => res(window.Tesseract); s.onerror = () => { tessP = null; rej(new Error('Sem internet para baixar o leitor de comprovantes (só na primeira vez).')); }; document.head.appendChild(s); }));
  }
  let worker = null;
  async function ocr(canvas, onp) {
    const T = await tess();
    if (!worker) worker = await T.createWorker('por', 1, { langPath: LANG, logger: m => { if (onp && m.status === 'recognizing text') onp(Math.round(m.progress * 100)); } });
    const { data } = await worker.recognize(canvas); return data.text || '';
  }

  /* ---------- a viagem dentro da nota ---------- */
  const tripOf = n => n && n.trip;
  const totals = items => { const t = {}; for (const it of items) t[it.cur] = Math.round(((t[it.cur] || 0) + (+it.val || 0)) * 100) / 100; return t; };
  function tripHtml(n) {
    const tr = n.trip, its = tr.items || [];
    const head = [tr.from || tr.to ? `${fmtD(tr.from)}${tr.to ? ' a ' + fmtD(tr.to) : ''}` : '', tr.proj ? 'Projeto: ' + esc(tr.proj) : '', tr.cc ? 'Centro de custo: ' + esc(tr.cc) : ''].filter(Boolean).join(' · ');
    const rows = its.map((it, i) => `<tr data-item="${it.id}"><td>${i + 1}</td><td>${fmtD(it.date)}</td><td>${esc(it.est || '—')}<small class="mcat"><br>${esc(it.cat)}${it.pay ? ' · ' + esc(it.pay) : ''}</small>${(it.proj && it.proj !== tr.proj) || (it.cc && it.cc !== tr.cc) ? `<br><small>${esc([it.proj, it.cc].filter(Boolean).join(' · '))}</small>` : ''}</td><td>${esc(it.cat)}</td><td>${esc(it.pay || '')}</td><td class="num">${money(it.val, it.cur)}</td></tr>`).join('');
    const tot = Object.entries(totals(its)).map(([c, v]) => `<div>Total ${esc(c)} <b>${money(v, c)}</b></div>`).join('');
    return `<div class="trip" contenteditable="false" data-trip="1"><div class="trip-h">${head || '&nbsp;'}</div>`
      + `<table class="tript"><thead><tr><th>Nº</th><th>Data</th><th>Estabelecimento</th><th>Categoria</th><th>Pagamento</th><th class="num">Valor</th></tr></thead><tbody>`
      + (rows || '<tr><td colspan="6" class="vazio">Nenhum comprovante ainda. Toque em “Adicionar comprovante”.</td></tr>') + '</tbody></table>' + (tot ? `<div class="trip-tot">${tot}</div>` : '')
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
    const tr = await tripDlg({ from: today(), cur: 'BRL' }, 'Nova viagem'); if (!tr) return;
    let fo = S.folders.find(f => f.name === FOLDER); if (!fo) { fo = { id: uid(), name: FOLDER, parent: null }; S.folders.push(fo); }
    const n = makeNote('', fo.id, { trip: { ...tr, items: [] } });
    n.html = `<h1>${esc(tr.name)}</h1>` + tripHtml(n) + '<h3>Comprovantes</h3><div class="trip-rec" contenteditable="false"></div><div><br></div>';
    persist(); openNote(n);
  }
  async function editTrip(n) {
    const tr = await tripDlg(n.trip, 'Dados da viagem'); if (!tr) return;
    Object.assign(n.trip, tr); redraw(n);
  }

  // janela de confirmacao de um comprovante
  function itemDlg(n, it, info) {
    return new Promise(res => {
      let out = null, del = false; const tr = n.trip;
      const d = askDlg(`<h3>${it.id ? 'Corrigir comprovante' : 'Confira os dados do comprovante'}</h3>${info ? `<p class="pinfo">${info}</p>` : ''}<div class="pform">
        ${it.thumb ? `<img class="pthumb" src="${it.thumb}" alt="Comprovante">` : ''}
        <div class="prow"><label>Data<input id="id" type="date" value="${esc(it.date || '')}"></label><label>Valor<input id="iv" inputmode="decimal" value="${it.val ? String(it.val.toFixed(2)).replace('.', ',') : ''}" placeholder="0,00"></label><label>Moeda<select id="im">${opts(CURS, it.cur || tr.cur || 'BRL')}</select></label></div>
        <label>Estabelecimento<input id="ie" value="${esc(it.est || '')}"></label>
        <div class="prow"><label>Categoria<select id="ic">${opts(CATS, it.cat || 'Outros')}</select></label><label>Pagamento<select id="ip"><option></option>${opts(PAYS, it.pay || '')}</select></label></div>
        ${it.raw ? `<details class="praw"><summary>Ver o texto que o Belisco leu</summary><pre>${esc(it.raw)}</pre></details>` : ''}<div class="prow"><label>CNPJ<input id="ij" value="${esc(it.cnpj || '')}"></label></div>
        <div class="prow"><label>Projeto<input id="ipj" value="${esc(it.proj ?? tr.proj ?? '')}"></label><label>Centro de custo<input id="icc" value="${esc(it.cc ?? tr.cc ?? '')}"></label></div></div>
        <button class="btnr" data-ok>${it.id ? 'Salvar' : 'Lançar'}</button> <button data-no>Cancelar</button>${it.id ? ' <button id="idel" style="color:var(--err)">Apagar</button>' : ''}`, x => {
        const v = num(x.querySelector('#iv').value);
        out = { ...it, date: x.querySelector('#id').value, val: v, cur: x.querySelector('#im').value, est: x.querySelector('#ie').value.trim(), cat: x.querySelector('#ic').value,
          pay: x.querySelector('#ip').value, cnpj: x.querySelector('#ij').value.trim(), proj: x.querySelector('#ipj').value.trim(), cc: x.querySelector('#icc').value.trim() };
        delete out.thumb; delete out.raw;
      });
      const b = d.querySelector('#idel'); if (b) b.onclick = () => { del = true; d.close(); };
      d.addEventListener('close', () => res(del ? 'del' : out));
    });
  }

  /* PDF (recibos do Uber, 99, hoteis, companhias aereas): le o texto direto do arquivo, sem OCR; se for PDF escaneado, faz OCR da 1a pagina */
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js', PDFW = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  let pdfP = null;
  function pdfjs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return pdfP || (pdfP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = PDFJS; s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFW; res(window.pdfjsLib); }; s.onerror = () => { pdfP = null; rej(new Error('Sem internet para baixar o leitor de PDF (só na primeira vez).')); }; document.head.appendChild(s); }));
  }
  async function readPdf(file, onp) {
    const L = await pdfjs(); const doc = await L.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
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
    const img = await loadImg(file); return { img, text: await ocr(forOcr(img), onp) };
  }
  const W_ = el => el.naturalWidth ? el : Object.assign(el, { naturalWidth: el.width, naturalHeight: el.height });
  async function addReceipt(n, file) {
    const tr = n.trip; let info = '', img = null, r = {};
    const wait = askDlg(`<h3>Lendo o comprovante…</h3><p id="pst">Preparando</p><p class="pinfo">Na primeira vez o leitor é baixado (alguns MB). Depois funciona sem internet.</p>`, () => { });
    const st = wait.querySelector('#pst');
    try { const o = await readReceipt(file, p => { st.textContent = 'Lendo… ' + p + '%'; }); img = W_(o.img); r = parse(o.text); r.raw = o.text; window.BeliscoPro.lastText = o.text; if (!r.val) info = 'Não consegui ler o valor: confira e preencha.'; }
    catch (e) { info = (e && e.message || 'Não consegui ler o comprovante.') + ' Preencha os dados.'; if (!isPdf(file)) { try { img = await loadImg(file); } catch (e2) { } } }
    wait.close();
    if (r.date && tr.from) { const dd = (a, b) => (Date.parse(a) - Date.parse(b)) / 864e5; if (dd(r.date, tr.from) < -7 || dd(r.date, tr.to || tr.from) > 7) info = `A data lida (${fmtD(r.date)}) está fora do período da viagem: confira. ` + info; }
    const dup = tr.items.find(x => (r.key && x.key === r.key) || (r.val && x.val === r.val && x.date === r.date && ((r.cnpj && x.cnpj === r.cnpj) || (!r.cnpj && r.est && x.est === r.est))));
    if (dup) info = '⚠ Parece que este comprovante já foi lançado nesta viagem (mesma data, valor e estabelecimento). ' + info;
    const thumb = img ? URL.createObjectURL(await toJpeg(img, 360, 0.7)) : '';
    const it = await itemDlg(n, { ...r, cur: tr.cur || 'BRL', date: r.date || today(), thumb }, info); if (thumb) URL.revokeObjectURL(thumb);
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
  const HEAD = ['Viagem', 'Ida', 'Volta', 'Projeto', 'Centro de custo', 'Data', 'Estabelecimento', 'CNPJ', 'Categoria', 'Pagamento', 'Moeda', 'Valor', 'Chave NFC-e'];
  const rowsOf = n => { const tr = n.trip; return tr.items.map(it => [tr.name, tr.from, tr.to, it.proj ?? tr.proj, it.cc ?? tr.cc, it.date, it.est, it.cnpj, it.cat, it.pay, it.cur, +it.val || 0, it.key || '']); };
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
    const W = [22, 11, 11, 16, 16, 11, 34, 20, 16, 12, 8, 13, 48];
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${W.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${x}</sheetData><autoFilter ref="A1:M${last}"/></worksheet>`;
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="4" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="4" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>';
    const sname = xe((tr.name || 'Viagem').replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31));
    return zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sname}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sname.replace(/'/g, "''")}'!$A$1:$M$${last}</definedName></definedNames></workbook>`],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/worksheets/sheet1.xml', sheet], ['xl/styles.xml', styles]]);
  }
  // salva o arquivo: no app de computador pelo dialogo "Salvar como"; no navegador, download (ou compartilhar, no celular)
  async function saveBlob(name, blob) {
    const T = window.__TAURI__ && window.__TAURI__.core;
    if (T) {
      try { const p = await T.invoke('save_file', { name, data: Array.from(new Uint8Array(await blob.arrayBuffer())) }); if (p) say('Planilha salva em ' + p); }
      catch (e) { say(typeof e === 'string' ? e : 'Não consegui salvar a planilha.'); }
      return;
    }
    const file = new File([blob], name, { type: blob.type });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function exportSheet(n) {
    if (!n.trip.items.length) { say('A viagem ainda não tem comprovantes.'); return; }
    const base = (n.trip.name || 'viagem').replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') + '-despesas';
    const d = askDlg(`<h3>Exportar planilha</h3><p class="pinfo">${n.trip.items.length} comprovante(s).</p><button class="btnr" id="pxl">Excel (.xlsx)</button> <button id="pcv">CSV</button> <button data-no>Cancelar</button>`, () => { });
    d.querySelector('#pxl').onclick = () => { d.close(); saveBlob(base + '.xlsx', xlsx(n)); };
    d.querySelector('#pcv').onclick = () => { d.close(); saveBlob(base + '.csv', new Blob([csv(n)], { type: 'text/csv;charset=utf-8' })); };
  }

  /* ---------- ligacao com o app ---------- */
  function onRender(n) {
    if (!tripOf(n) || !$('#ed')) return;
    const tb = $('#tb'); if (!tb || $('#tripbar')) return;
    tb.insertAdjacentHTML('afterend', `<div id="tripbar"><button id="pcam" class="btnr">📷 Adicionar comprovante</button><input id="pfile" type="file" accept="image/*" capture="environment" hidden>
      <button id="pgal" title="Escolher foto já tirada ou recibo em PDF (Uber, 99, hotel…)">Foto ou PDF</button><input id="pfile2" type="file" accept="image/*,application/pdf,.pdf" multiple hidden>
      <span class="grow"></span><button id="ptrip">Dados da viagem</button><button id="pcsv">Planilha</button></div>`);
  }
  document.addEventListener('click', e => {
    const n = getNote(V.note);
    if (e.target.closest('#pnew')) { newTrip(); return; }
    if (!tripOf(n)) return;
    const b = e.target.closest('#tripbar button');
    if (b) {
      if (b.id === 'pcam') $('#pfile').click(); else if (b.id === 'pgal') $('#pfile2').click();
      else if (b.id === 'ptrip') editTrip(n); else if (b.id === 'pcsv') exportSheet(n);
      return;
    }
    const row = e.target.closest('#ed .trip tr[data-item]'); if (row) { editItem(n, row.dataset.item); return; }
  });
  document.addEventListener('change', async e => {
    if (e.target.id !== 'pfile' && e.target.id !== 'pfile2') return;
    const n = getNote(V.note); if (!tripOf(n)) return;
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) await addReceipt(n, f);
  });
  // botao "Nova viagem" na barra da lista
  function addNewButton() { const sb = $('#sb'); if (sb && !$('#pnew')) $('#new').insertAdjacentHTML('beforebegin', '<button id="pnew" title="Nova viagem (Belisco Pro)">✈</button>'); }
  addNewButton();
  const st = document.createElement('style');
  st.textContent = `#tripbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--bd)}#tripbar button{padding:6px 10px;border-radius:8px}
  .trip{margin:6px 0 14px;user-select:none;overflow-x:auto}@media(max-width:600px){.tript th:nth-child(4),.tript td:nth-child(4),.tript th:nth-child(5),.tript td:nth-child(5),.tript th:first-child,.tript td:first-child{display:none}.tript{font-size:12px}#tripbar button{padding:5px 8px}}.trip-h{font-size:12px;color:var(--tx2);margin-bottom:6px}.tript{width:100%;border-collapse:collapse;font-size:13px}
  .tript th,.tript td{border-bottom:1px solid var(--bd);padding:6px 6px;text-align:left;vertical-align:top}.tript th{font-size:11px;color:var(--tx2);font-weight:600}
  .tript .num{text-align:right;white-space:nowrap}.tript tr[data-item]{cursor:pointer}.tript tr[data-item]:hover td{background:var(--bg2)}.trip-tot{text-align:right;margin-top:6px;font-size:14px}.trip-tot b{margin-left:8px}
  .tript small{color:var(--tx2)}.tript .mcat{display:none}@media(max-width:600px){.tript .mcat{display:inline}}.tript .vazio{color:var(--tx2);text-align:center;padding:14px}.trip-dica{font-size:11px;color:var(--tx2);margin-top:4px}
  .trip-rec{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px}.trip-rec .att{margin:0}.att .pimg{width:100%;border-radius:6px;display:block}
  .pform label{display:block;font-size:12px;color:var(--tx2);margin:6px 0}.pform input,.pform select{display:block;width:100%;box-sizing:border-box;padding:7px;margin-top:3px;font-size:15px}
  .prow{display:flex;gap:8px}.prow label{flex:1;min-width:0}.pinfo{font-size:13px;color:var(--tx2)}.praw{font-size:12px;margin:6px 0}.praw pre{white-space:pre-wrap;max-height:180px;overflow:auto;background:var(--bg2);padding:6px;border-radius:6px;font-size:11px;user-select:text}.pthumb{max-height:160px;max-width:100%;border-radius:6px;display:block;margin:4px auto}`;
  document.head.appendChild(st);

  window.BeliscoPro = { readReceipt, onRender, addNewButton, parse, csv, xlsx, tripHtml, totals, num };
  if (V.note) refresh();
})();
