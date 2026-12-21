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

  /* ---------- leitura do cupom (testavel: window.BeliscoPro.parse) ---------- */
  function parse(text) {
    const t = String(text || '').replace(/\r/g, '');
    const L = t.split('\n').map(x => x.trim()).filter(Boolean);
    const r = { est: '', cnpj: '', date: '', val: 0, pay: '', cat: 'Outros', key: '' };
    const cn = t.match(/\b\d{2}[.,]?\d{3}[.,]?\d{3}\s*\/\s*\d{4}\s*-\s*\d{2}\b/);
    if (cn) { const d = cn[0].replace(/\D/g, ''); if (d.length === 14) r.cnpj = `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`; }
    // data: a primeira que pareca valida (dd/mm/aaaa ou dd/mm/aa)
    for (const m of t.matchAll(/\b(\d{2})[\/.-](\d{2})[\/.-](\d{4}|\d{2})\b/g)) {
      let [, d, mo, y] = m; d = +d; mo = +mo; y = +y; if (y < 100) y += 2000;
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && y >= 2000 && y <= 2100) { r.date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; break; }
    }
    // chave de acesso da NFC-e/NF-e: 44 digitos (impressos em grupos de 4)
    const ks = t.replace(/[^\d\n ]/g, ' ').match(/(?:\d{4}\s*){11}/);
    if (ks) { const k = ks[0].replace(/\D/g, ''); if (k.length === 44) r.key = k; }
    // valor: linha de total; se nao achar, o maior valor do cupom
    const MV = /\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+[.,]\d{2}/g;
    const totRe = /(VALOR\s*(TOTAL|A\s*PAGAR|PAGO)|TOTAL\s*(A\s*PAGAR|GERAL|R\$)?|VL\.?\s*TOTAL)/i;
    for (let i = 0; i < L.length && !r.val; i++) {
      if (!totRe.test(L[i]) || /TRIBUT|IMPOSTO|ITENS|DESCONTO|ACR[EÉ]SCIMO|TROCO|QTD/i.test(L[i])) continue;
      const here = L[i].match(MV) || (L[i + 1] || '').match(MV); if (here) r.val = num(here[here.length - 1]);
    }
    if (!r.val) { const all = (t.match(MV) || []).map(num).filter(v => v > 0 && v < 100000); if (all.length) r.val = Math.max(...all); }
    const P = t.toUpperCase();
    if (/PIX/.test(P)) r.pay = 'Pix'; else if (/CR[ÉE]DITO/.test(P)) r.pay = 'Crédito'; else if (/D[ÉE]BITO/.test(P)) r.pay = 'Débito'; else if (/DINHEIRO/.test(P)) r.pay = 'Dinheiro';
    // estabelecimento: primeira linha com texto de verdade
    for (const l of L.slice(0, 8)) {
      if (/CNPJ|CPF|DOCUMENTO|NFC|NF-?E|AUXILIAR|CUPOM|EXTRATO|DANFE|^\W*$|^\d/i.test(l)) continue;
      if ((l.match(/[A-Za-zÀ-ú]/g) || []).length >= 3) { r.est = l.replace(/\s{2,}/g, ' ').slice(0, 60); break; }
    }
    const W = (r.est + ' ' + P).toUpperCase();
    if (/HOTEL|POUSADA|HOSTEL|HOSPEDAGEM|AIRBNB/.test(W)) r.cat = 'Hospedagem';
    else if (/POSTO|COMBUST|GASOLINA|ETANOL|DIESEL/.test(W)) r.cat = 'Combustível';
    else if (/ESTACIONAMENTO|PED[AÁ]GIO|PARKING/.test(W)) r.cat = 'Estacionamento e pedágio';
    else if (/UBER|TAXI|TÁXI|\b99\b|PASSAGEM|RODOVI|A[EÉ]REO|LATAM|GOL\b|AZUL\b|METR[OÔ]|ONIBUS|ÔNIBUS/.test(W)) r.cat = 'Transporte';
    else if (/RESTAURANTE|LANCHONETE|PADARIA|BAR\b|CAF[EÉ]|PIZZ|CHURRASC|COFFEE|ALIMENTA|REFEI[CÇ]|SUPERMERC|MERCADO|FOOD|BURGER/.test(W)) r.cat = 'Alimentação';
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
        <div class="prow"><label>CNPJ<input id="ij" value="${esc(it.cnpj || '')}"></label></div>
        <div class="prow"><label>Projeto<input id="ipj" value="${esc(it.proj ?? tr.proj ?? '')}"></label><label>Centro de custo<input id="icc" value="${esc(it.cc ?? tr.cc ?? '')}"></label></div></div>
        <button class="btnr" data-ok>${it.id ? 'Salvar' : 'Lançar'}</button> <button data-no>Cancelar</button>${it.id ? ' <button id="idel" style="color:var(--err)">Apagar</button>' : ''}`, x => {
        const v = num(x.querySelector('#iv').value);
        out = { ...it, date: x.querySelector('#id').value, val: v, cur: x.querySelector('#im').value, est: x.querySelector('#ie').value.trim(), cat: x.querySelector('#ic').value,
          pay: x.querySelector('#ip').value, cnpj: x.querySelector('#ij').value.trim(), proj: x.querySelector('#ipj').value.trim(), cc: x.querySelector('#icc').value.trim() };
        delete out.thumb;
      });
      const b = d.querySelector('#idel'); if (b) b.onclick = () => { del = true; d.close(); };
      d.addEventListener('close', () => res(del ? 'del' : out));
    });
  }

  async function addReceipt(n, file) {
    const tr = n.trip; let info = '', img;
    try { img = await loadImg(file); } catch (e) { say(e.message); return; }
    const wait = askDlg(`<h3>Lendo o comprovante…</h3><p id="pst">Preparando a imagem</p><p class="pinfo">Na primeira vez o leitor é baixado (alguns MB). Depois funciona sem internet.</p>`, () => { });
    const st = wait.querySelector('#pst'); let r = {};
    try { const txt = await ocr(forOcr(img), p => { st.textContent = 'Lendo… ' + p + '%'; }); r = parse(txt); window.BeliscoPro.lastText = txt; if (!r.val) info = 'Não consegui ler o valor: confira e preencha.'; }
    catch (e) { info = (e && e.message || 'Não consegui ler o comprovante.') + ' Preencha os dados.'; }
    wait.close();
    const dup = tr.items.find(x => (r.key && x.key === r.key) || (r.val && x.val === r.val && x.date === r.date && ((r.cnpj && x.cnpj === r.cnpj) || (!r.cnpj && r.est && x.est === r.est))));
    if (dup) info = '⚠ Parece que este comprovante já foi lançado nesta viagem (mesma data, valor e estabelecimento). ' + info;
    const thumbBlob = await toJpeg(img, 360, 0.7), thumb = URL.createObjectURL(thumbBlob);
    const it = await itemDlg(n, { ...r, cur: tr.cur || 'BRL', date: r.date || today(), thumb }, info); URL.revokeObjectURL(thumb);
    if (!it || it === 'del') return;
    it.id = uid();
    const photo = await toJpeg(img, 1600, 0.72); const aid = uid(); await putAtt(aid, photo, n.id); it.att = aid;
    tr.items.push(it); tr.items.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    redraw(n);
    const rec = $('#ed .trip-rec');
    if (rec) { const nm = `Comprovante ${fmtD(it.date)} ${it.est || ''}`.trim() + '.jpg'; rec.insertAdjacentHTML('beforeend', `<div class="att" contenteditable="false" data-att="${aid}" data-kind="photo" data-name="${esc(nm)}" data-item="${it.id}"></div>`); await hydrate(); touch(); }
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

  /* ---------- planilha (CSV para Excel, Google Planilhas, LibreOffice) ---------- */
  function csv(n) {
    const tr = n.trip, q = v => { v = String(v ?? ''); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const rows = [['Viagem', 'Ida', 'Volta', 'Projeto', 'Centro de custo', 'Data', 'Estabelecimento', 'CNPJ', 'Categoria', 'Pagamento', 'Moeda', 'Valor', 'Chave NFC-e']];
    for (const it of tr.items) rows.push([tr.name, fmtD(tr.from), fmtD(tr.to), it.proj ?? tr.proj, it.cc ?? tr.cc, fmtD(it.date), it.est, it.cnpj, it.cat, it.pay, it.cur, (+it.val || 0).toFixed(2).replace('.', ','), it.key ? "'" + it.key : '']);
    rows.push([]);
    for (const [c, v] of Object.entries(totals(tr.items))) rows.push(['Total ' + c, '', '', '', '', '', '', '', '', '', c, v.toFixed(2).replace('.', ',')]);
    return '\ufeff' + rows.map(r => r.map(q).join(';')).join('\r\n') + '\r\n';
  }
  function exportCsv(n) {
    const name = (n.trip.name || 'viagem').replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') + '-despesas.csv';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv(n)], { type: 'text/csv;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  /* ---------- ligacao com o app ---------- */
  function onRender(n) {
    if (!tripOf(n) || !$('#ed')) return;
    const tb = $('#tb'); if (!tb || $('#tripbar')) return;
    tb.insertAdjacentHTML('afterend', `<div id="tripbar"><button id="pcam" class="btnr">📷 Adicionar comprovante</button><input id="pfile" type="file" accept="image/*" capture="environment" hidden>
      <button id="pgal" title="Escolher foto já tirada">Da galeria</button><input id="pfile2" type="file" accept="image/*" multiple hidden>
      <span class="grow"></span><button id="ptrip">Dados da viagem</button><button id="pcsv">Planilha</button></div>`);
  }
  document.addEventListener('click', e => {
    const n = getNote(V.note);
    if (e.target.closest('#pnew')) { newTrip(); return; }
    if (!tripOf(n)) return;
    const b = e.target.closest('#tripbar button');
    if (b) {
      if (b.id === 'pcam') $('#pfile').click(); else if (b.id === 'pgal') $('#pfile2').click();
      else if (b.id === 'ptrip') editTrip(n); else if (b.id === 'pcsv') exportCsv(n);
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
  .prow{display:flex;gap:8px}.prow label{flex:1;min-width:0}.pinfo{font-size:13px;color:var(--tx2)}.pthumb{max-height:160px;max-width:100%;border-radius:6px;display:block;margin:4px auto}`;
  document.head.appendChild(st);

  window.BeliscoPro = { onRender, addNewButton, parse, csv, tripHtml, totals, num };
  if (V.note) refresh();
})();
