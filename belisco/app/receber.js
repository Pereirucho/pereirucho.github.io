/* "Compartilhar" de outro app para o Belisco (Android, com o Belisco instalado pela tela inicial).
   O sistema entrega ao sw.js, que guarda em 'share:*' e abre o app; aqui a pessoa escolhe o destino. Nada entra sem ela confirmar. */
const Receber = (() => {
  let aberto = false;
  const recibo = f => /^image\//.test(f.type) || f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
  const viagens = () => { const h = new Date(), k = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`, em = n => n.trip.from && n.trip.from <= k && k <= (n.trip.to || n.trip.from) ? 1 : 0;
    return S.notes.filter(n => n.trip && !n.deleted && !n.locked).sort((a, b) => em(b) - em(a) || b.updated - a.updated).slice(0, 4); };
  const link = t => esc(t).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}">${u}</a>`);
  async function nota(x, alvo) { // vira nota nova, ou entra no fim da nota "alvo"
    const corpo = []; const tit = (x.title || '').trim() || (x.files[0] && x.files[0].name.replace(/\.\w+$/, '')) || (x.text || '').trim().split('\n')[0].slice(0, 80) || 'Recebido';
    const txt = [x.text, x.url && !(x.text || '').includes(x.url) ? x.url : ''].filter(Boolean).join('\n'); if (txt) corpo.push(...txt.split(/\r?\n/).map(l => `<div>${link(l) || '<br>'}</div>`));
    for (const f of x.files) {
      if (/^image\//.test(f.type)) { try { corpo.push(`<div><img src="${await shrink(f)}"></div>`); continue; } catch (e) { } }
      const id = uid(); await putAtt(id, f, null); corpo.push(`<div class="att" contenteditable="false" data-att="${id}" data-kind="${Resumo.tipo(f, '', f.name) === 'audio' ? 'audio' : 'file'}" data-name="${esc(f.name || 'arquivo')}"></div>`);
    }
    const html = clean(corpo.join('') + '<div><br></div>');
    if (alvo) { alvo.html = (alvo.html || '') + html; alvo.updated = Date.now(); openNote(alvo); return alvo; }
    const n = makeNote(`<h1>${esc(tit)}</h1>` + html, (S.folders[0] || {}).id || null); openNote(n); return n;
  }
  async function lancar(n, files) { openNote(n); BeliscoPro.addMany(n, files); }
  const esperaPro = async () => { loadPro(); for (let i = 0; i < 100 && !window.BeliscoPro; i++) await new Promise(r => setTimeout(r, 100)); return !!window.BeliscoPro; };
  function perguntar(x) {
    return new Promise(fim => {
      const rs = x.files.filter(recibo), soRec = rs.length && rs.length === x.files.length, vs = soRec && proOn() ? viagens() : [];
      const oq = x.files.length ? (x.files.length === 1 ? esc(x.files[0].name || '1 arquivo') : x.files.length + ' arquivos') : esc((x.text || x.url || x.title || '').slice(0, 160));
      const rec = S.notes.filter(n => !n.deleted && !n.locked && !n.trip).sort((a, b) => b.updated - a.updated).slice(0, 3);
      const d = askDlg(`<h3>Guardar no Belisco</h3><p style="word-break:break-word">${oq}</p>
        ${soRec && proOn() ? `<b>Lançar como comprovante</b><div class="bkl">${vs.map(n => `<button class="card" data-v="${esc(n.id)}"><b>✈ ${esc(n.trip.name || title(n))}</b><small>${esc([n.trip.from, n.trip.to].filter(Boolean).map(s => s.split('-').reverse().join('/')).join(' a '))}</small></button>`).join('')}<button class="card" id="rnv"><b>+ Nova viagem</b></button></div>` : ''}
        <b>Guardar em nota</b><div class="bkl"><button class="card" id="rnn"><b>+ Nota nova</b></button>${rec.map(n => `<button class="card" data-n="${esc(n.id)}"><b>${esc(title(n))}</b><small>acrescentar no fim</small></button>`).join('')}</div>
        ${soRec && !proOn() ? '<p style="font-size:13px;color:var(--tx2)">É um recibo de viagem? Ative o Belisco Pro no menu para lançar direto na prestação de contas.</p>' : ''}<button data-no>Descartar</button>`, () => { });
      let feito = false; const vai = f => async () => { feito = true; d.close(); try { await f(); } catch (e) { say('Não consegui guardar: ' + (e && e.message || e)); fim(false); return; } fim(true); };
      d.querySelectorAll('[data-v]').forEach(b => b.onclick = vai(async () => { if (!await esperaPro()) throw new Error('o Belisco Pro não carregou. Confira a internet.'); await lancar(getNote(b.dataset.v), x.files); }));
      d.querySelectorAll('[data-n]').forEach(b => b.onclick = vai(() => nota(x, getNote(b.dataset.n))));
      d.querySelector('#rnn').onclick = vai(() => nota(x));
      const nv = d.querySelector('#rnv'); if (nv) nv.onclick = vai(async () => { if (!await esperaPro()) throw new Error('o Belisco Pro não carregou. Confira a internet.'); const n = await BeliscoPro.newTrip(); if (!n) throw new Error('a viagem não foi criada. Compartilhe o recibo de novo'); BeliscoPro.addMany(n, x.files); });
      d.addEventListener('close', () => { if (!feito) fim(true); });
    });
  }
  async function ver() {
    if (aberto) return; aberto = true;
    try {
      if (/[?&]recebido=/.test(location.search)) { const e = /recebido=erro/.test(location.search); history.replaceState(null, '', location.pathname); if (e) say('Não consegui receber o arquivo. Ele pode ser grande demais (limite de 25 MB).'); }
      for (const k of (await kvList('share:')).sort()) {
        const x = await kvGet(k); if (!x) continue; x.files = (x.files || []).map(f => new File([f.blob], f.name || 'arquivo', { type: f.type || f.blob.type }));
        if (await perguntar(x)) await kvDel(k); // se deu erro, fica guardado e pergunta de novo na proxima abertura
        else break;
      }
    } finally { aberto = false; }
  }
  return { ver };
})();
