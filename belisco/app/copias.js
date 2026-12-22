/* Copias de seguranca do Belisco.
   1) Uma por dia, dentro do aparelho (so o texto das notas; os anexos nunca sao apagados do banco, entao continuam valendo).
      Ficam as 7 ultimas, mais uma por semana das 4 semanas anteriores, e as 3 ultimas feitas antes de restaurar.
   2) Arquivo completo (.zip com notas e anexos): no computador e gravado sozinho uma vez por semana; no navegador a pessoa baixa.
   Chaves de IA, login e configuracao de sincronizacao NUNCA entram na copia. Notas bloqueadas continuam criptografadas. */
const Copias = (() => {
  const IDX = 'bk-idx', CFG = 'bk-cfg', DISK_DAYS = 7;
  const p2 = x => String(x).padStart(2, '0');
  const dia = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const hora = t => { const d = new Date(t); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  const quando = t => { const h = dia(t), s = h === dia() ? 'Hoje' : h === dia(Date.now() - 864e5) ? 'Ontem' : h.split('-').reverse().join('/'); return s + ', ' + hora(t); };
  const tam = b => b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  const T = () => window.__TAURI__ && window.__TAURI__.core;
  const idx = async () => (await kvGet(IDX)) || [];
  const cfg = async () => (await kvGet(CFG)) || {};
  const estado = () => JSON.stringify({ ...S, sync: undefined });
  const zipar = async txt => { if (!window.CompressionStream) return { gz: 0, data: new TextEncoder().encode(txt).buffer }; return { gz: 1, data: await new Response(new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer() }; };
  const abrir = async o => o.gz ? new Response(new Blob([o.data]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(o.data);

  // quais copias ficam (funcao pura, testada)
  function manter(lista) {
    const by = [...lista].sort((a, b) => b.at - a.at), fica = new Set(by.filter(x => x.antes).slice(0, 3).map(x => x.k)), d = by.filter(x => !x.antes);
    d.slice(0, 7).forEach(x => fica.add(x.k)); const sem = new Set(), lim = d[6] ? d[6].at : 0;
    for (const x of d.slice(7)) { const s = Math.floor((lim - x.at) / (7 * 864e5)); if (s < 4 && !sem.has(s)) { sem.add(s); fica.add(x.k); } }
    return fica;
  }
  let fila = Promise.resolve(); const vez = f => (fila = fila.then(f, f)); // uma operacao de cada vez
  async function guardar(antes) {
    const txt = estado(), crc = crc32(new TextEncoder().encode(txt)), l = await idx();
    if (!antes) {
      if (!S.notes.length || S.notes.every(n => n.seed && n.updated === n.created)) return null; // aparelho novo: nada a proteger
      const ult = l.filter(x => !x.antes).sort((a, b) => b.at - a.at)[0]; if (ult && ult.crc === crc) return ult;
    }
    const at = Date.now(), k = 'bk:' + (antes ? 'antes-' + at : dia(at)), z = await zipar(txt);
    await kvSet(k, z); const e = { k, at, n: S.notes.filter(n => !n.deleted).length, size: z.data.byteLength, crc, ...(antes ? { antes: 1 } : {}) };
    const nl = [...l.filter(x => x.k !== k), e], fica = manter(nl);
    for (const x of nl) if (!fica.has(x.k)) await kvDel(x.k);
    await kvSet(IDX, nl.filter(x => fica.has(x.k))); return e;
  }

  /* ---- arquivo completo ---- */
  const attsDe = n => n.locked ? (n.atts || []) : attIds(n.html);
  async function completo() {
    const files = [], anexos = {}, st = JSON.parse(estado());
    for (const id of new Set(st.notes.flatMap(attsDe))) { const b = await kvGet('att:' + id); if (!b) continue; anexos[id] = b.type || ''; files.push({ path: 'anexos/' + id, data: new Uint8Array(await b.arrayBuffer()) }); }
    files.unshift({ path: 'belisco.json', data: new TextEncoder().encode(JSON.stringify({ belisco: 1, criado: new Date().toISOString(), anexos, estado: st })) });
    return makeZip(files);
  }
  async function lerArquivo(buf) { // .zip completo ou o .json antigo
    const u = new Uint8Array(buf); let o;
    if (u[0] === 0x50 && u[1] === 0x4b) {
      const en = readZip(buf), m = en.find(e => e.path === 'belisco.json'); if (!m) throw new Error('Este .zip não é uma cópia do Belisco.');
      o = JSON.parse(new TextDecoder().decode(await m.bytes())); const by = new Map(en.map(e => [e.path, e])); const st = o.estado;
      if (!st || !Array.isArray(st.notes)) throw new Error('A cópia está incompleta.');
      return { at: Date.parse(o.criado) || 0, estado: st, anexo: async id => { const e = by.get('anexos/' + id); return e ? new Blob([await e.bytes()], { type: (o.anexos || {})[id] || '' }) : null; } };
    }
    try { o = JSON.parse(new TextDecoder().decode(u)); } catch (e) { throw new Error('Arquivo inválido.'); }
    if (!o || !Array.isArray(o.notes)) throw new Error('Este arquivo não é uma cópia do Belisco.');
    return { at: 0, estado: o, anexo: async () => null };
  }
  const bytes = r => r instanceof ArrayBuffer ? r : new Uint8Array(r).buffer;
  async function disco(agora) { // computador: arquivo semanal em disco
    const t = T(); if (!t) return null; const c = await cfg();
    if (!agora && c.disk && Date.now() - c.disk < DISK_DAYS * 864e5) return null;
    if (S.notes.every(n => n.seed && n.updated === n.created)) return null;
    const data = new Uint8Array(await (await completo()).arrayBuffer()), name = 'belisco-copia-' + dia() + '.zip';
    const path = await t.invoke('backup_put', data, { headers: { 'x-name': name, 'x-dir': '' } }); c.disk = Date.now(); delete c.erro;
    if (c.dir) { try { await t.invoke('backup_put', data, { headers: { 'x-name': name, 'x-dir': encodeURIComponent(c.dir) } }); } catch (e) { c.erro = 'Não consegui gravar em ' + c.dir + '. Confira se a pasta ou o pendrive está disponível.'; } }
    await kvSet(CFG, c); return path;
  }

  /* ---- nota que acabou de ser bloqueada: as copias antigas nao podem guardar o texto aberto ---- */
  function protegida(n) {
    kvDel('sb:' + n.id); // a versao de comparacao da sincronizacao tambem guarda o texto aberto
    const nova = JSON.parse(JSON.stringify(n)); ['sv', 'su', 'sh', 'ph'].forEach(k => delete nova[k]);
    return vez(async () => {
      const troca = st => { const i = st.notes.findIndex(x => x.id === n.id); if (i < 0 || st.notes[i].locked) return false; st.notes[i] = nova; return true; };
      const l = await idx();
      for (const e of l) { const o = await kvGet(e.k); if (!o) continue; const st = JSON.parse(await abrir(o)); if (troca(st)) { const z = await zipar(JSON.stringify(st)); await kvSet(e.k, z); e.size = z.data.byteLength; e.crc = 0; } }
      await kvSet(IDX, l);
      const t = T(); if (!t) return; const c = await cfg();
      for (const dir of ['', ...(c.dir ? [c.dir] : [])]) { let fs; try { fs = await t.invoke('backup_list', { dir }); } catch (e) { say('Uma pasta de cópias não está disponível (' + dir + '). Os arquivos que já estão nela podem ter o texto aberto desta nota.'); continue; }
        for (const f of fs) { try {
          const en = readZip(bytes(await t.invoke('backup_get', { dir, name: f.name }))), o = JSON.parse(new TextDecoder().decode(await en.find(e => e.path === 'belisco.json').bytes())); if (!troca(o.estado)) continue;
          const seus = new Set(attsDe(nova)), out = [];
          for (const e of en) { if (e.path === 'belisco.json') continue; const id = e.path.slice(7); if (seus.has(id)) { const b = await kvGet('att:' + id); if (!b) continue; o.anexos[id] = b.type; out.push({ path: e.path, data: new Uint8Array(await b.arrayBuffer()) }); } else out.push({ path: e.path, data: await e.bytes() }); }
          out.unshift({ path: 'belisco.json', data: new TextEncoder().encode(JSON.stringify(o)) });
          await t.invoke('backup_put', new Uint8Array(await makeZip(out).arrayBuffer()), { headers: { 'x-name': f.name, 'x-dir': encodeURIComponent(dir) } });
        } catch (e) { say('Não consegui proteger a cópia ' + f.name + '. Ela pode ter o texto aberto desta nota.'); } } }
    });
  }

  /* ---- comparar e restaurar ---- */
  const chave = n => JSON.stringify([n.html, !!n.locked, n.lock || null, n.folder || null, !!n.deleted, !!n.pinned, n.trip || null]);
  function comparar(st) {
    const f = [], m = []; for (const b of st.notes) { const c = getNote(b.id); if (!c) f.push(b); else if (chave(c) !== chave(b)) m.push(b); }
    return { faltam: f, mudaram: m };
  }
  // Devolve as notas escolhidas. Nunca apaga: notas criadas depois da copia ficam como estao, e o estado de agora e guardado antes.
  function restaurar(st, ids, anexo) {
    return vez(async () => {
      await guardar(true);
      const set = new Set(ids), une = (a, b) => [...a, ...(b || []).filter(x => !a.some(y => y.id === x.id))];
      S.folders = une(S.folders, st.folders); S.smart = une(S.smart || [], st.smart); let q = 0; const c = Sync.cfg();
      for (const b of st.notes) {
        if (!set.has(b.id)) continue; const o = JSON.parse(JSON.stringify(b)), i = S.notes.findIndex(x => x.id === b.id), cur = S.notes[i];
        ['sv', 'su', 'sh', 'ph', 'share', 'conflict'].forEach(k => { delete o[k]; if (cur && cur[k] !== undefined) o[k] = cur[k]; });
        o.updated = Math.max(Date.now(), (cur && cur.updated || 0) + 1); // vira a versao mais nova: a sincronizacao envia, sem conflito
        for (const a of attsDe(o)) { const tem = await kvGet('att:' + a); if (tem && isEncAtt(tem) === !!o.locked) continue; const nb = await anexo(a); if (nb) { await kvSet('att:' + a, nb); if (c.atts) delete c.atts[a]; } }
        delete keys[o.id]; delete plain[o.id]; if (i >= 0) S.notes[i] = o; else S.notes.push(o); q++;
      }
      S.purged = (S.purged || []).filter(x => !set.has(x)); await Adapters.local.save(S); persist(); refresh(); return q;
    });
  }

  /* ---- telas ---- */
  async function salvarArquivo(blob, name) {
    const file = new File([blob], name, { type: 'application/zip' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e && e.name === 'AbortError') return false; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
  }
  function ver(o, at) {
    const { faltam, mudaram } = comparar(o.estado), quem = at ? 'Cópia de ' + quando(at) : 'Cópia do arquivo';
    if (!faltam.length && !mudaram.length) { say(quem + ': nada a restaurar. Todas as notas dela já estão aqui, iguais.'); return; }
    const li = (n, t) => `<label class="bkn"><input type="checkbox" checked data-id="${esc(String(n.id))}"><span>${esc(title(n))}</span><small>${t}</small></label>`;
    const d = askDlg(`<h3>${esc(quem)}</h3><p>${[faltam.length ? `<b>${faltam.length}</b> nota(s) que não existem mais aqui` : '', mudaram.length ? `<b>${mudaram.length}</b> nota(s) diferentes da versão de agora` : ''].filter(Boolean).join(' e ')}.</p>
      <div class="bkl">${faltam.map(n => li(n, 'volta')).join('')}${mudaram.map(n => li(n, 'volta à versão da cópia')).join('')}</div>
      <p style="color:var(--tx2);font-size:13px">Nenhuma nota é apagada. Antes de restaurar, o Belisco guarda uma cópia de como está agora, e você pode voltar.</p>
      <button class="btnr" id="bkr">Restaurar as marcadas</button> <button data-no>Cancelar</button>`, () => { });
    d.querySelector('#bkr').onclick = async () => { const ids = [...d.querySelectorAll('[data-id]:checked')].map(x => x.dataset.id); if (!ids.length) return; d.querySelector('#bkr').disabled = true;
      try { const q = await restaurar(o.estado, ids, o.anexo); d.close(); say(q === 1 ? '1 nota restaurada.' : q + ' notas restauradas.'); } catch (e) { d.close(); say('Não consegui restaurar: ' + (e && e.message || e)); } };
  }
  async function tela() {
    const l = (await idx()).sort((a, b) => b.at - a.at), c = await cfg(), t = T(); let fs = [], pasta = '';
    if (t) { try { fs = await t.invoke('backup_list', { dir: '' }); pasta = await t.invoke('backup_dir'); } catch (e) { } }
    const row = (k, a, b) => `<div class="bkn"><span>${a}</span><small>${b}</small><button data-k="${esc(k)}">Restaurar…</button></div>`;
    const d = askDlg(`<h3>Cópias de segurança</h3><p>O Belisco guarda sozinho uma cópia das notas por dia neste aparelho${t ? ', e um arquivo completo por semana, com fotos e anexos' : ''}.</p>
      <div class="bkl">${l.map(e => row(e.k, esc(quando(e.at)) + (e.antes ? ' (antes de restaurar)' : ''), `${e.n} notas`)).join('') || '<p class="empty">A primeira cópia é feita depois que você cria uma nota.</p>'}${fs.map(f => row('f:' + f.name, 'Arquivo de ' + esc(f.name.slice(14, 24).split('-').reverse().join('/')), tam(f.size))).join('')}</div>
      ${t ? `<p style="font-size:13px;color:var(--tx2)">Os arquivos ficam em <span style="word-break:break-all">${esc(pasta)}</span>${c.dir ? ' e em <span style="word-break:break-all">' + esc(c.dir) + '</span>' : ''}. Para se proteger se o computador quebrar, escolha também um pendrive ou uma pasta na nuvem.${c.erro ? '<br><b style="color:var(--err)">' + esc(c.erro) + '</b>' : ''}</p>
        <button class="btnr" id="bkg">Fazer cópia agora</button> <button id="bkd">${c.dir ? 'Trocar a segunda pasta…' : 'Guardar também em…'}</button> ${c.dir ? '<button id="bkx">Parar de usar a segunda pasta</button>' : ''} <button id="bko">Abrir pasta</button>`
      : `<p style="font-size:13px;color:var(--tx2)">Se você perder o aparelho ou limpar os dados do navegador, essas cópias somem junto. Baixe o arquivo completo, com fotos e anexos, de tempos em tempos. ${c.baixado ? 'Último: ' + esc(quando(c.baixado)) + '.' : 'Você ainda não baixou nenhum.'}</p>
        <button class="btnr" id="bkb">Baixar cópia completa</button>`}
      <button id="bkf">Restaurar de um arquivo…</button><input id="bki" type="file" accept=".zip,.json,application/zip,application/json" hidden> <button data-no>Fechar</button>`, () => { });
    const q = s => d.querySelector(s), on = (s, f) => { const b = q(s); if (b) b.onclick = async () => { b.disabled = true; try { await f(b); } catch (e) { say(typeof e === 'string' ? e : (e && e.message) || 'Não funcionou.'); } b.disabled = false; }; };
    d.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => { try { const k = b.dataset.k; let o, at;
      if (k.startsWith('f:')) { o = await lerArquivo(bytes(await t.invoke('backup_get', { dir: '', name: k.slice(2) }))); at = o.at; }
      else { const e = l.find(x => x.k === k), z = await kvGet(k); if (!z) throw new Error('Esta cópia não está mais disponível.'); o = { estado: JSON.parse(await abrir(z)), anexo: async () => null }; at = e.at; }
      d.close(); ver(o, at); } catch (e) { say('Não consegui abrir a cópia: ' + (e && e.message || e)); } });
    on('#bkb', async () => { if (await salvarArquivo(await completo(), 'belisco-copia-' + dia() + '.zip')) { c.baixado = Date.now(); await kvSet(CFG, c); } });
    on('#bkg', async () => { await vez(() => guardar()); await disco(true); d.close(); tela(); });
    on('#bkd', async () => { const p = await t.invoke('folder_pick'); if (!p) return; c.dir = p; await kvSet(CFG, c); await disco(true); d.close(); tela(); });
    on('#bkx', async () => { delete c.dir; delete c.erro; await kvSet(CFG, c); d.close(); tela(); });
    on('#bko', () => t.invoke('backup_open'));
    on('#bkf', () => q('#bki').click());
    q('#bki').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const o = await lerArquivo(await f.arrayBuffer()); d.close(); ver(o, o.at); } catch (x) { say(x.message); } };
  }
  function iniciar() {
    const roda = () => vez(async () => { try { const l = await idx(); if (!l.some(e => !e.antes && dia(e.at) === dia())) await guardar(); await disco(false); } catch (e) { console.warn('copia de seguranca:', e); } });
    roda(); setInterval(roda, 36e5);
    if (!T() && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { }); // pede ao navegador para nao limpar as notas
  }
  return { iniciar, tela, guardar: () => vez(() => guardar()), protegida, manter, comparar, restaurar, completo, lerArquivo, disco, _abrir: async k => JSON.parse(await abrir(await kvGet(k))), idx };
})();
