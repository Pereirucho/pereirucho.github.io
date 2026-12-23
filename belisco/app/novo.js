/* Aviso de versao nova.
   Computador: uma vez por dia le um arquivo publico no site do Belisco (nada das notas e enviado) e avisa. Nunca baixa nem instala sozinho.
   Na Framboesa OS olha o repositorio do sistema, porque la quem atualiza e o "Atualizacoes".
   Web: ja abre sempre na ultima versao; aqui so mostra o que mudou. Mudou a versao? Acrescente em NOVIDADES (o build-site.js gera o versao.json daqui). */
const NOVIDADES = {
  '0.8.4': ['Cópias "(conflito)" criadas por um computador com versão antiga voltam sozinhas para a nota original.'],
  '0.8.3': ['Anexar arquivo ou foto no celular não falha mais ao voltar do seletor.', 'Gravação de áudio com tempo, volume e aviso quando não há som. Trocar de nota não perde mais a gravação.', 'Quando a IA falha, o Belisco tenta de novo e explica o motivo.'],
  '0.8.2': ['Resumo com IA de PDF, Word e gravações de áudio, com transcrição guardada na nota.', 'O resumo aceita a chave do Google Gemini.', 'Arquivos anexados entram no lugar do cursor, sempre depois do título.'],
  '0.8.1': ['Fim das notas "(conflito)" ao lançar recibos em sequência ou usar dois aparelhos: o Belisco junta as mudanças na mesma nota.', 'As cópias "(conflito)" que não têm nada a mais que a original vão sozinhas para a lixeira.', 'O app instalado e o navegador do mesmo celular não atrapalham mais um ao outro.'],
  '0.8.0': ['Belisco Pro: gasto por categoria em cada viagem.', 'Belisco Pro: limites por categoria (por dia, por diária ou na viagem), com aviso e justificativa.', 'O PDF e a planilha trazem o resumo, o que passou do limite e as justificativas.'],
  '0.7.1': ['Aviso quando sai uma versão nova, com o que mudou.', 'Número da versão visível em "Sincronização e dados".'],
  '0.7.0': ['Cópias de segurança automáticas, com restauração.', 'Compartilhar direto de outros apps (Android).', 'Abre sem internet já depois da primeira visita.'],
};
const Novo = (() => {
  const VER = Object.keys(NOVIDADES)[0], CFG = 'nv-cfg', DIA = 864e5;
  const SITE = 'https://pereirucho.github.io/belisco/', APT = 'https://pereirucho.github.io/framboesa-os-apt/dists/estavel/main/binary-amd64/Packages';
  const MAC = typeof navigator !== 'undefined' && /Macintosh/.test(navigator.userAgent || ''), T = () => window.__TAURI__ && window.__TAURI__.core, ok = v => /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v);
  const maior = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
  const cfg = async () => (await kvGet(CFG)) || {};
  let info = null; const quem = async () => info || (info = T() ? await T().invoke('app_info').catch(() => ({ version: VER, fos: false })) : { version: VER, fos: false });
  async function buscar(url) { const c = new AbortController(), t = setTimeout(() => c.abort(), 15000); try { const r = await fetch(url, { cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer', signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return (await r.text()).slice(0, 2e6); } finally { clearTimeout(t); } }
  function doApt(txt) { // maior versao do pacote do Belisco no repositorio
    let m = null; for (const b of txt.split(/\n\s*\n/)) { if (!/^Package: notas-fos$|^Package: belisco$/m.test(b)) continue; const v = ((b.match(/^Version: (\S+)$/m) || [])[1] || '').replace(/-.*$/, ''); if (ok(v) && (!m || maior(v, m))) m = v; } return m;
  }
  // null = esta na ultima; senao { v, lista }
  async function procurar() {
    const i = await quem(); let v = null, lista = [];
    if (i.fos) v = doApt(await buscar(APT));
    else { const o = JSON.parse(await buscar(SITE + 'versao.json')); if (o && ok(o.versao)) { v = MAC && ok(o.mac) ? o.mac : o.versao; // o instalador do Mac nem sempre sai junto
      if (Array.isArray(o.novidades)) lista = o.novidades.filter(x => typeof x === 'string').slice(0, 8).map(x => x.slice(0, 200)); } }
    if (!v) throw new Error('resposta inesperada'); return maior(v, i.version) ? { v, lista } : null;
  }
  const ul = l => l.length ? `<ul style="padding-left:18px;margin:8px 0">${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  function cartao(txt, bot, f, dispensa) {
    document.querySelectorAll('.novo:not(.gravando)').forEach(x => x.remove()); const d = document.createElement('div'); d.className = 'novo'; d.setAttribute('role', 'status');
    d.innerHTML = `<span>${esc(txt)}</span><button class="btnr">${esc(bot)}</button><button aria-label="Fechar aviso">Agora não</button>`; const [a, b] = d.querySelectorAll('button');
    a.onclick = () => { d.remove(); f(); }; b.onclick = () => { d.remove(); if (dispensa) dispensa(); }; document.body.appendChild(d);
  }
  async function detalhe(n) {
    const i = await quem();
    const d = askDlg(`<h3>Belisco ${esc(n.v)}</h3><p>Você está usando a versão ${esc(i.version)}.</p>${ul(n.lista)}<p style="color:var(--tx2);font-size:13px">${i.fos ? 'A atualização é feita pelo app Atualizações da Framboesa OS.' : 'O site abre no navegador. Baixe o instalador do seu sistema, feche o Belisco e instale por cima.'} Suas notas continuam no lugar.</p><button class="btnr" id="nvb">${i.fos ? 'Abrir Atualizações' : 'Abrir página de download'}</button> <button data-no>Agora não</button>`, () => { });
    d.querySelector('#nvb').onclick = () => { d.close(); if (i.fos) T().invoke('open_updater').catch(e => say(String(e))); else openExt(SITE + '#baixar'); };
  }
  async function rotina() {
    try {
      const c = await cfg(), a = Date.now(); if (c.off || (c.ult && a - c.ult < DIA && a >= c.ult)) return;
      const n = await procurar(); c.ult = a; await kvSet(CFG, c); if (!n || (c.adiada === n.v && a < c.ate)) return;
      cartao('Saiu o Belisco ' + n.v + '.', 'Ver', () => detalhe(n), async () => { const k = await cfg(); k.adiada = n.v; k.ate = Date.now() + 7 * DIA; await kvSet(CFG, k); });
    } catch (e) { console.info('aviso de versao: ', e && e.message || e); } // sem internet: tenta de novo na proxima hora, em silencio
  }
  async function iniciar() {
    const c = await cfg(), i = await quem(), usava = S.notes.some(n => !n.seed || n.updated !== n.created);
    if (c.vista !== i.version) { c.vista = i.version; await kvSet(CFG, c); if (usava && NOVIDADES[i.version]) cartao('Belisco atualizado para ' + i.version + '.', 'O que mudou', () => say2(i.version)); }
    if (T()) { setTimeout(rotina, 20000); setInterval(rotina, 36e5); }
  }
  const say2 = v => askDlg(`<h3>Novidades do Belisco ${esc(v)}</h3>${ul(NOVIDADES[v] || [])}<button class="btnr" data-no>Fechar</button>`, () => { });
  // rodape de "Sincronizacao e dados"
  async function rodape(el) {
    const i = await quem(), c = await cfg();
    el.innerHTML = `<hr><p style="color:var(--tx2);font-size:13px">Belisco ${esc(i.version)} <button id="nvq">O que mudou</button>${T() ? ' <button id="nvp">Procurar versão nova</button>' : ''}</p>${T() ? `<label style="font-size:13px"><input type="checkbox" id="nva" ${c.off ? '' : 'checked'}> Avisar quando sair uma versão nova</label>` : ''}`;
    el.querySelector('#nvq').onclick = () => say2(i.version); if (!T()) return;
    el.querySelector('#nva').onchange = async e => { const k = await cfg(); if (e.target.checked) delete k.off; else k.off = 1; await kvSet(CFG, k); };
    el.querySelector('#nvp').onclick = async e => { const b = e.target; b.disabled = true; try { const n = await procurar(); if (n) detalhe(n); else say('Você já está na última versão.'); } catch (x) { say('Não consegui verificar agora. Confira a internet e tente de novo.'); } b.disabled = false; };
  }
  return { cartao, VER, iniciar, rotina, procurar, rodape, maior, doApt };
})();
if (typeof module !== 'undefined') module.exports = { NOVIDADES }; // usado pelo build-site.js
