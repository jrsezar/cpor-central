
const DATA = window.CPOR_DATA;
const MAT = Object.fromEntries(DATA.materias.map((m) => [m.id, m]));
/* Curso termina em 15/12/2026: intervalos curtos e que encolhem perto do fim */
const INTERVALS = [0, 1, 2, 4, 7];
const COURSE_END = Date.UTC(2026, 11, 15) / 86400000;
const daysLeft = () => COURSE_END - today();
const gap = (b) => Math.max(1, Math.min(INTERVALS[b], Math.floor(daysLeft() / 2)));
const NEW_PER_SESSION = 20;

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const norm = (w) => w.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
const initials = (line) => line.replace(/[\p{L}\p{N}]+/gu, (m) => m[0]);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const today = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); };
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
};

/* ================= Progresso ================= */
let PROG = {};
try { PROG = JSON.parse(ls.get("cpor-prog") || "{}") || {}; } catch (e) { PROG = {}; }
const P = (mid) => {
  if (!PROG[mid]) PROG[mid] = {};
  const p = PROG[mid];
  p.cards = p.cards || {}; p.quiz = p.quiz || {}; p.prova = p.prova || {};
  return p;
};
const Store = { mode: "loading", db: null, uid: null, writing: {}, again: {} };

function setSync(mode) {
  Store.mode = mode;
  const el = $("#sync");
  el.className = "sync " + mode;
  el.textContent = mode === "db" ? "Progresso salvo na sua conta (celular e computador)" : (mode === "loading" ? "Carregando seu progresso…" : "Progresso salvo só neste aparelho (sem conexão com o servidor)");
}
function save(mid) {
  ls.set("cpor-prog", JSON.stringify(PROG));
  if (Store.mode !== "db") return;
  clearTimeout(Store.writing[mid]);
  Store.writing[mid] = setTimeout(() => {
    window.CPOR_AUTH.api("progresso_salvar", { materia: mid, dados: JSON.parse(JSON.stringify(P(mid))) }).catch(() => {});
  }, 2500);
}
async function connect() {
  try {
    const r = await window.CPOR_AUTH.api("progresso_ler", {});
    if (!r || !r.ok) return setSync("local");
    const remote = r.progresso || {};
    if (r.reset && ls.get("cpor-reset") !== r.reset) {
      Object.keys(PROG).forEach((k) => delete PROG[k]);
      Object.assign(PROG, remote);
      ls.set("cpor-reset", r.reset);
      ls.set("cpor-prog", JSON.stringify(PROG));
      setSync("db");
      route();
      return;
    }
    const localOnly = Object.keys(PROG).filter((k) => !remote[k]);
    Object.assign(PROG, remote);
    setSync("db");
    localOnly.forEach(save);
    ls.set("cpor-prog", JSON.stringify(PROG));
    route();
  } catch (e) { setSync("local"); }
}

/* ================= Repetição espaçada ================= */
function cardState(mid, cid) {
  const s = P(mid).cards[cid];
  if (s && s.b > INTERVALS.length - 1) s.b = INTERVALS.length - 1;
  if (s && s.d > today() + gap(s.b)) s.d = today() + gap(s.b);
  return s;
}
function isDue(mid, cid) { const s = cardState(mid, cid); return s && s.d <= today(); }
function stats(m) {
  const cards = m.cards || [];
  let due = 0, fresh = 0, mastered = 0;
  cards.forEach((c) => {
    const s = cardState(m.id, c.id);
    if (!s) fresh++; else { if (s.d <= today()) due++; if (s.b >= 3) mastered++; }
  });
  return { total: cards.length, due, fresh, mastered };
}
function grade(mid, cid, g) {
  const p = P(mid);
  const s = p.cards[cid] || { b: 0, d: today(), n: 0 };
  if (g === 0) s.b = 0;
  else if (g === 2) s.b = Math.min(s.b + 1, INTERVALS.length - 1);
  s.d = today() + (g === 0 ? 0 : gap(s.b));
  s.n = (s.n || 0) + 1;
  p.cards[cid] = s;
  save(mid);
}

/* ================= Roteamento ================= */
let VIEW = { tab: null };
let CUR = location.hash.slice(1);
function go(hash) {
  if (EM_PROVA && !confirm("Sair agora? A prova em andamento será perdida.")) return;
  EM_PROVA = false;
  CUR = hash;
  try { if (location.hash.slice(1) !== hash) location.hash = hash; } catch (e) {}
  route();
}
window.addEventListener("hashchange", () => { const h = location.hash.slice(1); if (h !== CUR) { CUR = h; route(); } });
let CAPA_VISTA = false;
try { CAPA_VISTA = sessionStorage.getItem("cpor-capa") === "1"; } catch (e) {}
function route() {
  const h = CUR;
  window.scrollTo(0, 0);
  document.body.classList.toggle("na-capa", h === "capa" || (h === "" && !CAPA_VISTA));
  if (h === "capa" || (h === "" && !CAPA_VISTA)) return renderCapa();
  if (h === "revisao") return renderSession(null);
  if (h.startsWith("m-") && MAT[h.slice(2)]) return renderSubject(MAT[h.slice(2)]);
  renderHome();
}


/* ================= Capa de entrada ================= */
function renderCapa() {
  const app = $("#app");
  const nq = new Set(DATA.materias.flatMap((m) => (m.questoes || []).map((q) => q.p.replace(/^ESTILO PROVA · /, "")))).size;
  const nm = DATA.materias.filter((m) => grupoDe(m) === "materia").length;
  app.innerHTML = `
    <section class="capa" aria-label="Capa da Central de Estudos">
      <svg class="capa-road" viewBox="0 0 640 630" aria-hidden="true" preserveAspectRatio="xMaxYMax slice">
        <defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2f35" stop-opacity="0"/><stop offset=".35" stop-color="#2b2f35"/><stop offset="1" stop-color="#23262b"/></linearGradient></defs>
        <polygon points="300,90 340,90 640,630 0,630" fill="url(#cg)"/>
        <line x1="306" y1="100" x2="60" y2="630" stroke="#f2b705" stroke-width="5" opacity=".85"/>
        <line x1="334" y1="100" x2="600" y2="630" stroke="#eceef0" stroke-width="5" opacity=".7"/>
        <g fill="#f2b705"><polygon points="318,130 322,130 323,150 317,150"/><polygon points="316,190 324,190 326,225 314,225"/><polygon points="313,280 327,280 330,335 310,335"/><polygon points="308,415 332,415 337,500 303,500"/><polygon points="301,590 339,590 343,630 297,630"/></g>
        <circle cx="320" cy="88" r="70" fill="#f2b705" opacity=".08"/>
      </svg>
      <div class="capa-txt">
        <div class="capa-eb">Curso de Policiamento Ostensivo Rodoviário - CPOR</div>
        <div class="capa-h">Central de<br><span>Estudos CPOR</span></div>
        <div class="capa-dash" aria-hidden="true"></div>
        <p class="capa-sub">Legislação e engenharia de tráfego do zero à prova: aulas curtas, casos práticos e simulados.</p>
        <div class="capa-chips"><span><b>${nq}</b> questões comentadas</span><span><b>${nm}</b> matérias</span><span>Simulados</span><span>Flashcards</span><span>Caderno de erros</span></div>
        <div class="row"><button class="btn primary capa-btn" id="capa-entrar">Entrar na Central →</button></div>
        <div class="capa-foot">Material de estudo da turma</div>
      </div>
    </section>
    <section class="card">
      <span class="tag">Como usar, em 4 passos</span>
      <ol class="passos">
        <li><b>Revisão de hoje.</b> Na tela inicial, faça os flashcards do dia (poucos minutos). Eles voltam em intervalos cada vez maiores até o fim do curso.</li>
        <li><b>Escolha a matéria.</b> Comece pelas <b>Aulas</b> (quando houver) ou pelo <b>Resumo</b>. Em cada aula, pense na situação antes de ler e faça as atividades.</li>
        <li><b>Treine as questões.</b> Em <b>Questões → Treinar</b>, cada resposta mostra o porquê da certa e de cada errada. Errou? O caderno de erros traz a questão de volta em 1, 7 e 30 dias.</li>
        <li><b>Teste como na prova.</b> Use as <b>Provas Previstas</b> (10 questões, uma por tema) e os <b>Simulados</b>: sem resposta durante a prova, correção comentada no fim. Meta: nota 10 três vezes seguidas.</li>
      </ol>
      <p class="intro">No link público, o progresso fica salvo neste aparelho. Esta capa aparece ao abrir; depois, use o botão "Capa e guia" na tela inicial.</p>
      <div class="row"><button class="btn" id="capa-entrar2">Entrar na Central</button></div>
    </section>`;
  const entra = () => { CAPA_VISTA = true; try { sessionStorage.setItem("cpor-capa", "1"); } catch (e) {} go(""); };
  $("#capa-entrar").addEventListener("click", entra);
  $("#capa-entrar2").addEventListener("click", entra);
}
/* ================= Início ================= */
function renderHome() {
  const app = $("#app");
  let due = 0, fresh = 0;
  DATA.materias.forEach((m) => { const s = stats(m); due += s.due; fresh += s.fresh; });
  const todo = due + Math.min(fresh, NEW_PER_SESSION);
  app.innerHTML = painelMissao() + `
    <section class="card hero-review">
      <span class="tag">Revisão de hoje</span>
      <div class="big">${todo}<small>${todo === 1 ? "cartão" : "cartões"}</small></div>
      <p class="intro">${due} para revisar e ${Math.min(fresh, NEW_PER_SESSION)} novos, de todas as matérias. Faça isso todo dia: são poucos minutos e é o que fixa a matéria de vez.${daysLeft() > 0 ? ` Faltam <b>${daysLeft()} dias</b> para o fim do curso (15/12).` : ""}</p>
      <div class="row"><button class="btn primary" id="start-review" ${todo ? "" : "disabled"}>${todo ? "Começar revisão" : "Tudo revisado hoje"}</button></div>
    </section>
    <div class="row" style="justify-content:flex-end"><button class="btn small" id="ver-capa">Capa e guia</button></div>
    <div id="secoes"></div>
    <p class="intro">Novas matérias aparecem aqui quando você mandar o material para o Claude: apostila, PDF, foto do quadro ou anotação.</p>`;
  $("#start-review").addEventListener("click", () => go("revisao"));
  $("#ver-capa").addEventListener("click", () => go("capa"));
  ligaPainel();
  const G = grupos();
  const host = $("#secoes");
  const secao = (titulo, sub, lista, tipo) => {
    if (!lista.length) return null;
    const box = document.createElement("section"); box.className = "secao";
    box.innerHTML = `<div class="spread secao-h"><h2>${titulo}</h2><span class="muted">${sub}</span></div><div class="subjects"></div>`;
    lista.forEach((m) => box.querySelector(".subjects").appendChild(cardMateria(m, tipo)));
    host.appendChild(box); return box;
  };
  G.premonicao.forEach((m) => {
    const box = document.createElement("section"); box.className = "secao";
    const links = (m.resumo || []).flatMap((s) => s.links || []).filter((l) => /^https:\/\//.test(l.url));
    const p = P(m.id), fm = (p.forms || {}), nq = (m.formularios && m.formularios[0] ? m.formularios[0].ids.length : 10);
    box.innerHTML = `<div class="spread secao-h"><h2>Premonição</h2><span class="muted">provável prova</span></div>
      <div class="card premo"><span class="tag">${esc(m.nome)}</span><h3>A provável prova, com correção comentada</h3>
      <p class="intro">${nq} questões na ordem e com as letras da folha. Na correção aparece o slide do instrutor com a regra. Depois, faça o Treino focado com as questões parecidas.</p>
      <div class="row"><button class="btn primary" id="premo-aqui-${esc(m.id)}">Fazer a prova aqui</button>${links.map((l) => `<a class="btn primary" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">Fazer no Google Forms ↗</a>`).join("")}</div>
      <div class="row"><button class="btn small" id="premo-ver-${esc(m.id)}">Treino focado, simulados e resumo</button></div></div>`;
    host.appendChild(box);
    box.querySelector("#premo-aqui-" + m.id).addEventListener("click", () => { VIEW = { mid: m.id, tab: "prova", form: 0 }; go("m-" + m.id); });
    box.querySelector("#premo-ver-" + m.id).addEventListener("click", () => go("m-" + m.id));
  });
  secao("Início do curso", "oração e aula inaugural", G.inicio, "inicio");
  secao("Matérias", `${G.materia.length} ${G.materia.length === 1 ? "disciplina" : "disciplinas"}`, G.materia, "materia");
  secao("Provas previstas", "1 prova por disciplina", G.prevista, "prevista");
  const fin = secao("Prova final", "treino da prova de cada disciplina", G.final, "final");
  const forms = G.final.map((m) => ({ m, links: (m.resumo || []).flatMap((s) => s.links || []).filter((l) => /^https:\/\//.test(l.url)) })).filter((x) => x.links.length);
  if (fin && forms.length) {
    const f = document.createElement("div"); f.className = "card forms-box";
    f.innerHTML = `<span class="tag">Prova no Google Forms</span><h3>Faça a prova como na prova real</h3><p class="intro">A prova real costuma ser aplicada no Google Forms. Escolha a disciplina: o formulário abre em outra aba, pede a sua identificação e mostra a nota e a correção ao enviar.</p>
      ${forms.map((x) => `<div class="forms-disc"><b>${esc(discNome(x.m))}</b><div class="row">${x.links.map((l) => `<a class="btn primary" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.t)} ↗</a>`).join("")}</div>${(x.m.formularios || []).length ? `<div class="row">${x.m.formularios.map((fm, i) => `<button class="btn" data-fmhome="${esc(x.m.id)}" data-fmi="${i}">Fazer aqui: ${esc(fm.nome)}</button>`).join("")}</div>` : ""}</div>`).join("")}
      <p class="muted small" style="margin:0">↗ abre o Google Forms. "Fazer aqui" abre a mesma prova dentro da Central, com figuras e correção na hora.</p>`;
    f.querySelectorAll("[data-fmhome]").forEach((b) => b.addEventListener("click", () => { VIEW = { mid: b.dataset.fmhome, tab: "prova", form: +b.dataset.fmi }; go("m-" + b.dataset.fmhome); }));
    fin.appendChild(f);
  }
}

/* Seções da tela inicial: início (oração e aula inaugural), matérias, provas previstas e provas finais. */
const DISC = { lt1: "legislacao-transito-1", lt2: "legislacao-transito-2", lt3: "legislacao-transito-3", lt4: "legislacao-transito-4", lt5: "legislacao-transito-5", et: "engenharia-trafego", pp: "produtos-perigosos", sin: "sinistro-de-transito" };
const ORDEM_INICIO = ["oracao", "aula-inaugural"];
function grupoDe(m) {
  if (m.id.startsWith("premonicao-")) return "premonicao";
  if (ORDEM_INICIO.includes(m.id)) return "inicio";
  if (m.id.startsWith("prova-prevista-")) return "prevista";
  if (m.id.startsWith("prova-final-")) return "final";
  return "materia";
}
function discDe(m) { const k = m.id.replace(/^prova-(prevista|final)-|^premonicao-/, ""); return DISC[k] || m.id; }
function discNome(m) { const d = DATA.materias.find((x) => x.id === discDe(m)); return d ? d.nome : m.nome; }
function grupos() {
  const G = { premonicao: [], inicio: [], materia: [], prevista: [], final: [] };
  DATA.materias.forEach((m) => G[grupoDe(m)].push(m));
  G.inicio.sort((a, b) => ORDEM_INICIO.indexOf(a.id) - ORDEM_INICIO.indexOf(b.id));
  const ordem = G.materia.map((m) => m.id);
  const pos = (m) => { const i = ordem.indexOf(discDe(m)); return i < 0 ? 99 : i; };
  G.prevista.sort((a, b) => pos(a) - pos(b)); G.final.sort((a, b) => pos(a) - pos(b));
  return G;
}
function cardMateria(m, tipo) {
  const s = stats(m), p = P(m.id);
  const pct = s.total ? Math.round((s.mastered / s.total) * 100) : 0;
  const chips = [];
  if (s.total) chips.push(`<span class="chip ${s.due ? "due" : ""}">${s.due} para revisar</span>`, `<span class="chip">${s.mastered}/${s.total} dominados</span>`);
  if (m.questoes && m.questoes.length) { chips.push(`<span class="chip">${m.questoes.length} questões</span>`); const ss = simsDe(m).map((x) => simStat(p, x)).filter((x) => x.last != null); const best = ss.length ? Math.max(...ss.map((x) => x.best)) : null; chips.push(`<span class="chip ${best === 10 ? "good" : ""}">Simulados: ${best != null ? "melhor nota " + best.toFixed(1).replace(".", ",") : "não feito"}</span>`); const ne = errDue(m).length; if (ne) chips.push(`<span class="chip due">${ne} ${ne === 1 ? "erro" : "erros"} para revisar</span>`); }
  if (m.aulas) { const fa = m.aulas.filter((a) => (p.aulas || {})[a.id]).length; chips.push(`<span class="chip ${fa === m.aulas.length ? "good" : ""}">Aulas: ${fa}/${m.aulas.length}</span>`); }
  if (m.prova) chips.push(`<span class="chip ${p.pv && p.pv.last === 10 ? "good" : ""}">Prova de ${m.prova.temas.length} questões: ${p.pv && p.pv.last != null ? "nota " + p.pv.last.toFixed(1).replace(".", ",") : "não feita"}</span>`);
  if (m.texto) chips.push(`<span class="chip ${p.prova.best === 100 ? "good" : ""}">Prova do texto: ${p.prova.best != null ? p.prova.best + "%" : "não feita"}</span>`);
  const tag = tipo === "prevista" ? "Prova prevista" : tipo === "final" ? "Prova final" : (m.area || "Matéria");
  const nome = tipo === "prevista" || tipo === "final" ? discNome(m) : m.nome;
  const b = document.createElement("button");
  b.className = "card subject";
  b.innerHTML = `<div class="spread subj-top"><span class="tag">${esc(tag)}</span><span class="muted subj-pct">${pct}% dominado</span></div>
    <div class="name">${esc(nome)}</div>
    <div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
    <div class="chips">${chips.join("")}</div>`;
  b.addEventListener("click", () => go("m-" + m.id));
  return b;
}



/* ================= Modo formulário (como no Google Forms) ================= */
function formsDe(m) {
  if (m.formularios) return m.formularios.map((f) => ({ ...f, qs: f.ids.map((id) => m.questoes.find((q) => q.id === id)).filter(Boolean) }));
  if (!m.prova) return [];
  const qs = m.prova.temas.map((t) => shuffle(m.questoes.filter((q) => q.tema === t.n))[0]).filter(Boolean);
  return [{ id: "fprev", nome: `Prova no formato do Forms (${qs.length} questões)`, qs, sorteio: true }];
}
function fmOpcoes(q, fixo) {
  if (q.tipo === "vf") return { op: ["Certo", "Errado"], r: q.r ? 0 : 1, ord: [0, 1] };
  let ord = q.op.map((_, j) => j);
  if (!fixo) { let s = 0; for (const c of q.id) s = (s * 31 + c.charCodeAt(0)) >>> 0; const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; for (let i = ord.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ord[i], ord[j]] = [ord[j], ord[i]]; } }
  return { op: ord.map((j) => q.op[j]), r: ord.indexOf(q.r), ord };
}
function renderFormulario(m, body, f) {
  const pf = PERFIL(), p = P(m.id);
  const L = "ABCDE";
  EM_PROVA = true;
  body.innerHTML = `
    <div class="card fm-head"><span class="tag">Formulário · ${esc(discNome(m))}</span><h3>${esc(f.nome)}</h3>
      <p class="intro" style="margin:0">Como na prova no Google Forms: questões numeradas, em ordem fixa, 1 ponto cada. A nota e a correção comentada aparecem ao enviar.</p>
      <span class="muted small"><span style="color:var(--bad)">*</span> Indica uma pergunta obrigatória</span></div>
    <div class="card fm-q" id="fm-ident"><div class="fm-n">Identificação <span class="ob">*</span></div>
      <div class="fm-id"><select id="fm-gh" aria-label="Grau hierárquico"><option value="">GH</option>${GH_LISTA.map((x) => `<option${x === pf.gh ? " selected" : ""}>${x}</option>`).join("")}</select><input id="fm-nome" placeholder="Nome de guerra" maxlength="30" value="${esc(pf.nome || "")}"></div>
      <span class="fm-erro">Informe o GH e o nome de guerra.</span></div>
    ${f.qs.map((q, i) => { const o = fmOpcoes(q, f.id === "f10" || !!f.fixo); return `<div class="card fm-q" data-i="${i}">
      <div class="fm-n"><span class="fm-pts">1 ponto</span>${i + 1}. ${hl(q.p.replace(/^(PROVA FINAL|PROVA|ESTILO PROVA) · /, ""))} <span class="ob">*</span></div>
      ${qimg(q)}
      ${o.op.map((x, j) => `<label class="fm-op"><input type="radio" name="fm${i}" value="${j}"><span><b>${L[j]})</b> ${esc(x)}</span></label>`).join("")}
      <span class="fm-erro">Esta pergunta é obrigatória.</span></div>`; }).join("")}
    <div class="row"><button class="btn primary" id="fm-enviar">Enviar</button><button class="btn" id="fm-limpar">Limpar formulário</button></div>`;
  $("#fm-limpar").addEventListener("click", () => { if (confirm("Limpar todas as respostas?")) body.querySelectorAll("input[type=radio]").forEach((r) => (r.checked = false)); });
  $("#fm-enviar").addEventListener("click", () => {
    let primeiro = null;
    const gh = $("#fm-gh").value, nome = $("#fm-nome").value.trim();
    $("#fm-ident").classList.toggle("falta", !gh || !nome); if (!gh || !nome) primeiro = $("#fm-ident");
    const resp = f.qs.map((q, i) => { const r = body.querySelector(`input[name=fm${i}]:checked`); const card = body.querySelector(`.fm-q[data-i="${i}"]`); card.classList.toggle("falta", !r); if (!r && !primeiro) primeiro = card; return r ? +r.value : null; });
    if (primeiro) return primeiro.scrollIntoView({ behavior: "smooth", block: "center" });
    EM_PROVA = false;
    if (!pf.nome || pf.nome !== nome || pf.gh !== gh) { pf.nome = nome; pf.gh = gh; save("_perfil"); }
    let ac = 0;
    f.qs.forEach((q, i) => { const o = fmOpcoes(q, f.id === "f10" || !!f.fixo); const certa = resp[i] === o.r; if (certa) ac++; registra(m, q, resp[i], o.r, false); });
    const nota = Math.round((ac / f.qs.length) * 100) / 10;
    p.forms = p.forms || {}; const s = p.forms[f.id] || {}; s.last = nota; s.best = Math.max(nota, s.best || 0); s.n = (s.n || 0) + 1; s.date = today(); p.forms[f.id] = s;
    save(m.id);
    const frase = nota === 10 ? "Gabaritou! Repita em outro dia para fixar de vez." : nota >= 7 ? "Boa! Revise as que errou e tente o 10." : "Ainda não. Leia a correção de cada questão e refaça: o caderno de erros vai trazer as erradas de volta.";
    body.innerHTML = `<div class="card fm-head"><span class="tag">${esc(f.nome)} · ${esc(discNome(m))}</span>
      <p style="margin:0">${esc(gh)} ${esc(nome)}, sua pontuação:</p>
      <div class="fm-nota">${ac}/${f.qs.length}</div>
      <p class="intro" style="margin:0">Nota ${nota1(nota)}. ${frase}${s.best > nota ? ` Sua melhor nota aqui é ${nota1(s.best)}.` : ""}</p>
      <div class="row"><button class="btn primary" id="fm-again">${f.sorteio ? "Nova prova (outras questões)" : "Refazer"}</button><button class="btn" id="fm-menu">Voltar</button>${botaoMissao()}</div></div>
      ${f.qs.map((q, i) => { const o = fmOpcoes(q, f.id === "f10" || !!f.fixo), k = resp[i], ok = k === o.r; return `<div class="card fm-q"><div class="fm-n"><span class="fm-pts">${ok ? 1 : 0}/1</span>${i + 1}. ${hl(q.p.replace(/^(PROVA FINAL|PROVA|ESTILO PROVA) · /, ""))}</div>${qimg(q)}
        ${o.op.map((x, j) => `<div class="fm-op ${j === o.r ? "c" : j === k ? "w" : ""}"><span><b>${L[j]})</b> ${esc(x)}${j === o.r ? " ✓" : j === k ? " ✗" : ""}</span></div>`).join("")}
        <div class="fm-fb"><b>${ok ? "Certo!" : "Resposta correta: " + L[o.r] + ")"}</b> ${esc(q.exp || "")}${q.oc && q.tipo !== "vf" && !ok && k != null && q.oc[o.ord[k]] ? `<br><b>Sobre a sua (${L[k]}):</b> ${esc(q.oc[o.ord[k]])}` : ""}${q.fix && q.tipo === "vf" && !q.r ? `<br><b>Correção:</b> ${esc(q.fix)}` : ""}${q.ref ? `<br><span class="muted">Fonte: ${esc(q.ref)}</span>` : ""}${qslides(q)}</div></div>`; }).join("")}`;
    window.scrollTo(0, 0);
    $("#fm-again").addEventListener("click", () => renderFormulario(m, body, f.sorteio ? formsDe(m)[0] : f));
    $("#fm-menu").addEventListener("click", () => renderProvaIntro(m, body));
    checaConquistas();
  });
}
/* ================= Figuras nas questões ================= */
function qslides(q) {
  const ls = ((q && q.slides) || []).filter((x) => x && /^img\/[\w.-]+$/.test(x.src));
  if (!ls.length) return "";
  return `<div class="qslides"><span class="tag">Slide do instrutor com a regra</span>${ls.map((x) => `<figure class="qfig"><img src="${esc(x.src)}" alt="${esc(x.leg || "Slide")}" loading="lazy" data-zoom="1"><figcaption>${esc(x.leg || "")} · toque para ampliar</figcaption></figure>`).join("")}</div>`;
}
function qimg(q) {
  if (!q || !q.img || !/^img\/[\w.-]+$/.test(q.img.src)) return "";
  return `<figure class="qfig"><img src="${esc(q.img.src)}" alt="${esc(q.img.leg || "Figura da questão")}" loading="lazy" data-zoom="1"><figcaption>${esc(q.img.leg || "")} · toque para ampliar</figcaption></figure>`;
}
document.addEventListener("click", (e) => {
  const im = e.target.closest && e.target.closest("img[data-zoom]");
  if (!im) return;
  e.preventDefault(); e.stopPropagation();
  const ov = document.createElement("div"); ov.className = "zoom-ov"; ov.setAttribute("role", "dialog");
  ov.innerHTML = `<img src="${esc(im.getAttribute("src"))}" alt="${esc(im.alt)}">`;
  ov.addEventListener("click", () => ov.remove()); document.body.appendChild(ov);
}, true);

/* ================= Perfil, sequência de dias, missão e conquistas ================= */
const META_DIA = 20;
const PERFIL = () => { const p = P("_perfil"); p.dias = p.dias || {}; p.conq = p.conq || {}; return p; };
const GH_LISTA = ["Sd", "Cb", "3º Sgt", "2º Sgt", "1º Sgt", "ST", "Al Of", "Asp Of", "2º Ten", "1º Ten", "Cap", "Maj", "TC", "Cel", "Outro"];
let EM_PROVA = false;
window.addEventListener("beforeunload", (e) => { if (EM_PROVA) { e.preventDefault(); e.returnValue = ""; } });
function marcaResposta(m, q, certa) {
  const p = P(m.id); p.ok = p.ok || {};
  if (certa) p.ok[q.id] = 1;
  const pf = PERFIL(); pf.dias[today()] = (pf.dias[today()] || 0) + 1;
  save("_perfil");
}
function resolvidas(m) { const ok = P(m.id).ok || {}; return (m.questoes || []).filter((q) => ok[q.id]).length; }
function sequencia() {
  const d = PERFIL().dias; let n = 0, t = today();
  if (!d[t]) t--;
  while (d[t]) { n++; t--; }
  return n;
}
function discs() {
  const G = grupos();
  return G.materia.map((m) => ({ m, pv: G.prevista.find((x) => discDe(x) === m.id), pf: G.final.find((x) => discDe(x) === m.id) }));
}
function progressoGeral() {
  let tot = 0, res = 0;
  DATA.materias.forEach((m) => { tot += (m.questoes || []).length; res += resolvidas(m); });
  return { tot, res, pct: tot ? Math.round((res / tot) * 100) : 0 };
}
function proximaAcao() {
  const D = discs();
  for (const d of D) {
    const p = P(d.m.id), feitas = p.aulas || {};
    const a = (d.m.aulas || []).find((x) => !feitas[x.id]);
    if (a) return { txt: `${d.m.nome}: Aula ${a.n}`, sub: a.titulo, mid: d.m.id, tab: "aulas" };
    if (d.pv && !(P(d.pv.id).pv && P(d.pv.id).pv.last != null)) return { txt: `${d.m.nome}: Prova prevista`, sub: "10 questões, uma por tema", mid: d.pv.id, tab: "prova" };
    if (d.pf && !(P(d.pf.id).pv && P(d.pf.id).pv.last != null)) return { txt: `${d.m.nome}: Prova final`, sub: "o treino da prova da disciplina", mid: d.pf.id, tab: "prova" };
  }
  for (const d of D) {
    for (const x of [d.m, d.pv, d.pf].filter(Boolean)) {
      const t = (x.questoes || []).length, r = resolvidas(x);
      if (t && r < t) return { txt: `${d.m.nome}: ${x === d.m ? "questões" : x === d.pv ? "Prova prevista" : "Prova final"}`, sub: `faltam ${t - r} de ${t} para dominar`, mid: x.id, tab: x === d.m ? "questoes" : "prova" };
    }
  }
  return { txt: "Revisão do dia", sub: "mantenha tudo fresco até a prova", rev: true };
}
function abrirAcao(a) { if (a.rev) return go("revisao"); VIEW = { mid: a.mid, tab: a.tab }; go("m-" + a.mid); }
function conquistas() {
  const g = progressoGeral(), seq = sequencia(), hoje = PERFIL().dias[today()] || 0;
  const D = discs();
  const fez = (x) => x && P(x.id).pv && P(x.id).pv.last != null;
  const dez = DATA.materias.some((m) => { const p = P(m.id); return (p.pv && p.pv.best === 10) || Object.values(p.sims || {}).some((s) => s.best === 10) || (p.sim && p.sim.best === 10); });
  const aulasOk = D.some((d) => d.m.aulas && d.m.aulas.length && d.m.aulas.every((a) => (P(d.m.id).aulas || {})[a.id]));
  return [
    { ico: "🎯", t: "Primeiro passo", d: "Acerte 1 questão", ok: g.res >= 1 },
    { ico: "⚡", t: "Pegou o ritmo", d: "50 questões dominadas", ok: g.res >= 50 },
    { ico: "💯", t: "Centurião", d: "100 questões dominadas", ok: g.res >= 100 },
    { ico: "🏃", t: "Maratonista", d: "300 questões dominadas", ok: g.res >= 300 },
    { ico: "✅", t: "Meta do dia", d: `${META_DIA} respostas hoje`, ok: hoje >= META_DIA },
    { ico: "🔥", t: "Em chamas", d: "3 dias seguidos", ok: seq >= 3 },
    { ico: "🛡️", t: "Disciplina de ferro", d: "7 dias seguidos", ok: seq >= 7 },
    { ico: "📚", t: "Aulas em dia", d: "Todas as aulas de 1 disciplina", ok: aulasOk },
    { ico: "🏅", t: "Nota 10", d: "Gabarite uma prova ou simulado", ok: dez },
    { ico: "📝", t: "Previstas feitas", d: "Todas as provas previstas", ok: D.every((d) => !d.pv || fez(d.pv)) && D.some((d) => d.pv) },
    { ico: "🎖️", t: "Pronto para a final", d: "Nota 7+ em todas as provas finais", ok: D.filter((d) => d.pf).length > 0 && D.filter((d) => d.pf).every((d) => P(d.pf.id).pv && (P(d.pf.id).pv.best || 0) >= 7) },
    { ico: "🏆", t: "Missão cumprida", d: "100% das questões dominadas", ok: g.tot > 0 && g.res >= g.tot },
  ];
}
function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3800); }
function checaConquistas() {
  const pf = PERFIL(); let nova = null;
  conquistas().forEach((c) => { if (c.ok && !pf.conq[c.t]) { pf.conq[c.t] = today(); nova = c; } });
  if (nova) { save("_perfil"); toast(`${nova.ico} Conquista desbloqueada: ${nova.t}!`); }
}
function saudacao() { const h = new Date().getHours(); return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; }
function painelMissao() {
  const pf = PERFIL(), g = progressoGeral(), seq = sequencia(), hoje = pf.dias[today()] || 0;
  const prox = proximaAcao(), C = conquistas(), nOk = C.filter((c) => c.ok).length;
  const nome = pf.nome ? `${esc(pf.gh || "")} ${esc(pf.nome)}`.trim() : "";
  const perfilHTML = pf.nome ? "" : `<div class="perfil-form"><select id="pf-gh" aria-label="Grau hierárquico"><option value="">GH</option>${GH_LISTA.map((x) => `<option>${x}</option>`).join("")}</select><input id="pf-nome" placeholder="Seu nome de guerra" maxlength="30" autocomplete="off"><button class="btn primary small" id="pf-ok">Salvar</button></div><p class="muted small" style="margin:0">Fica só neste aparelho (ou na sua conta, no link do Claude). Serve para a Central falar com você.</p>`;
  const linhas = discs().map((d) => {
    const xs = [d.m, d.pv, d.pf].filter(Boolean);
    const t = xs.reduce((a, x) => a + (x.questoes || []).length, 0), r = xs.reduce((a, x) => a + resolvidas(x), 0);
    const pct = t ? Math.round((r / t) * 100) : 0;
    const nt = (x, l) => x ? `${l}: ${P(x.id).pv && P(x.id).pv.last != null ? "nota " + nota1(P(x.id).pv.last) : "a fazer"}` : "";
    return `<div class="disc-row"><div class="spread"><span class="dn">${esc(d.m.nome)}</span><span class="dp">${pct}%</span></div><div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div><span class="muted">${r} de ${t} questões dominadas${[nt(d.pv, "Prevista"), nt(d.pf, "Final")].filter(Boolean).map((x) => " · " + x).join("")}</span></div>`;
  }).join("");
  return `<section class="card missao">
    <span class="tag">Missão CPOR · dominar todas as matérias</span>
    <h2 class="ola">${saudacao()}${nome ? `, <span>${nome}</span>` : ""}!</h2>
    ${perfilHTML}
    <div class="kpis">
      <div class="kpi"><b>${g.pct}%</b><small>da missão (${g.res} de ${g.tot})</small></div>
      <div class="kpi"><b>${seq} ${seq === 1 ? "dia" : "dias"}</b><small>${seq ? "seguidos estudando 🔥" : "comece hoje a sua sequência"}</small></div>
      <div class="kpi"><b>${Math.min(hoje, META_DIA)}/${META_DIA}</b><small>${hoje >= META_DIA ? "meta de hoje batida ✅" : "respostas na meta de hoje"}</small></div>
    </div>
    <div class="bar" aria-hidden="true"><span style="width:${Math.min(100, Math.round(hoje / META_DIA * 100))}%"></span></div>
    <p class="intro" style="margin:0">${g.res >= g.tot && g.tot ? "Missão cumprida: todas as questões dominadas. Agora é manter com a revisão diária." : `Faltam <b>${g.tot - g.res}</b> questões para fechar a missão. Cada acerto conta e não se perde.`}</p>
    <button class="btn primary" id="pf-continuar">Continuar: ${esc(prox.txt)} →</button>
    <span class="muted small" style="margin-top:-4px">${esc(prox.sub || "")}</span>
    <details><summary class="muted">Progresso por disciplina</summary>${linhas}</details>
    <details${nOk ? "" : " open"}><summary class="muted">Conquistas: ${nOk} de ${C.length}</summary><div class="badges" style="margin-top:8px">${C.map((c) => `<div class="badge ${c.ok ? "on" : "off"}"><span class="ico">${c.ico}</span><b>${esc(c.t)}</b><small>${esc(c.d)}</small></div>`).join("")}</div></details>
  </section>`;
}
function ligaPainel() {
  const b = $("#pf-continuar"); if (b) b.addEventListener("click", () => abrirAcao(proximaAcao()));
  const ok = $("#pf-ok");
  if (ok) ok.addEventListener("click", () => { const n = $("#pf-nome").value.trim().slice(0, 30); if (!n) return $("#pf-nome").focus(); const pf = PERFIL(); pf.nome = n; pf.gh = $("#pf-gh").value; save("_perfil"); renderHome(); toast(`Bem-vindo à missão, ${pf.gh ? pf.gh + " " : ""}${n}!`); });
  checaConquistas();
}
function botaoMissao() { const a = proximaAcao(); return `<button class="btn" data-missao="1">Próxima missão: ${esc(a.txt)} →</button>`; }
document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-missao]"); if (b) { EM_PROVA = false; abrirAcao(proximaAcao()); } });

/* ================= Matéria ================= */
function renderSubject(m) {
  const tabs = [];
  if (m.prova) tabs.push(["prova", "Prova"]);
  if (m.aulas && m.aulas.length) tabs.push(["aulas", "Aulas"]);
  if (m.resumo) tabs.push(["resumo", "Resumo"]);
  if (m.cards && m.cards.length) tabs.push(["cards", "Flashcards"]);
  if (m.questoes && m.questoes.length) tabs.push(["questoes", "Questões"]);
  if (m.texto) tabs.push(["texto", "Decorar"]);
  if (!tabs.find((t) => t[0] === VIEW.tab) || VIEW.mid !== m.id) VIEW = { mid: m.id, tab: tabs[0][0] };
  const app = $("#app");
  app.innerHTML = `
    <button class="btn small back" id="back">← Matérias</button>
    ${m.capa && typeof capaHTML === "function" ? capaHTML(m.capa) : ""}
    <div class="panel" style="gap:4px"><span class="tag">${esc(m.area || "Matéria")}</span><h2>${esc(m.nome)}</h2>${m.fonte ? `<span class="muted" style="font-size:14px">Fonte: ${esc(m.fonte)}</span>` : ""}</div>
    <nav class="tabs" role="tablist">${tabs.map(([k, l]) => `<button class="tab" role="tab" data-k="${k}" aria-selected="${k === VIEW.tab}">${l}</button>`).join("")}</nav>
    <section class="panel" id="tabbody"></section>`;
  $("#back").addEventListener("click", () => go(""));
  app.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
    VIEW.tab = t.dataset.k;
    app.querySelectorAll(".tab").forEach((x) => x.setAttribute("aria-selected", String(x === t)));
    renderTab(m);
  }));
  renderTab(m);
}
function renderTab(m) {
  const body = $("#tabbody");
  body.innerHTML = "";
  if (VIEW.tab === "prova") renderProvaIntro(m, body);
  if (VIEW.tab === "aulas") renderAulas(m, body);
  if (VIEW.tab === "resumo") renderResumo(m, body);
  if (VIEW.tab === "cards") renderCardsIntro(m, body);
  if (VIEW.tab === "questoes") renderQuizIntro(m, body);
  if (VIEW.tab === "texto") renderTexto(m, body);
}

/* ---------- Resumo ---------- */
function renderResumo(m, body) {
  const card = document.createElement("div");
  card.className = "card resumo";
  card.innerHTML = m.resumo.map((s) => `<h3>${esc(s.titulo)}</h3>` + (s.texto ? `<p>${esc(s.texto)}</p>` : "") + (s.itens ? `<ul>${s.itens.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "") + (s.links ? `<div class="row">${s.links.filter((l) => /^https:\/\//.test(l.url)).map((l) => `<a class="btn primary" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.t)}</a>`).join("")}</div>` : "")).join("");
  body.appendChild(card);
}

/* ---------- Flashcards ---------- */
function renderCardsIntro(m, body) {
  const s = stats(m);
  const todo = s.due + Math.min(s.fresh, NEW_PER_SESSION);
  body.innerHTML = `
    <div class="card">
      <div class="big">${todo}<small>para hoje</small></div>
      <p class="intro">${s.due} para revisar, ${Math.min(s.fresh, NEW_PER_SESSION)} novos e ${s.mastered} de ${s.total} já dominados. Leia a pergunta, responda em voz alta ou de cabeça, depois vire o cartão e seja honesto na nota.</p>
      <div class="row">
        <button class="btn primary" id="go-session" ${todo ? "" : "disabled"}>${todo ? "Começar" : "Nada para hoje"}</button>
        <button class="btn" id="go-all">Treinar todos agora</button>
      </div>
    </div>
    <div class="card"><span class="tag">Como funciona a nota</span>
      <ul class="tips">
        <li><b>Errei:</b> o cartão volta ainda nesta sessão.</li>
        <li><b>Difícil:</b> volta em breve, sem avançar.</li>
        <li><b>Acertei:</b> o intervalo cresce (1, 2, 4 e no máximo 7 dias) e encurta na reta final, para tudo estar fresco no fim do curso, em 15/12.</li>
      </ul></div>`;
  $("#go-session").addEventListener("click", () => renderSession(m));
  $("#go-all").addEventListener("click", () => renderSession(m, true));
}
function buildQueue(list, all) {
  const due = [], fresh = [];
  list.forEach((m) => (m.cards || []).forEach((c) => {
    const s = cardState(m.id, c.id);
    if (all) due.push({ m, c });
    else if (!s) fresh.push({ m, c });
    else if (s.d <= today()) due.push({ m, c });
  }));
  return shuffle(due).concat(fresh.slice(0, all ? 0 : NEW_PER_SESSION));
}
function renderSession(m, all) {
  const app = $("#app");
  const list = m ? [m] : DATA.materias;
  let queue = buildQueue(list, all);
  let done = 0, right = 0;
  const total = queue.length;
  app.innerHTML = `
    <button class="btn small back" id="back">← ${m ? esc(m.nome) : "Matérias"}</button>
    <div class="spread"><h2>${m ? "Flashcards" : "Revisão de hoje"}</h2><span class="progress-line" id="prog"></span></div>
    <div class="bar" aria-hidden="true"><span id="pbar" style="width:0%"></span></div>
    <section class="panel" id="sess"></section>`;
  $("#back").addEventListener("click", () => { if (m) { VIEW = { mid: m.id, tab: "cards" }; go("m-" + m.id); renderSubject(m); } else go(""); });
  const sess = $("#sess");
  function show() {
    $("#prog").textContent = `${done} feitos · ${queue.length} na fila`;
    $("#pbar").style.width = (total ? Math.round((done / (done + queue.length)) * 100) : 100) + "%";
    if (!queue.length) {
      sess.innerHTML = `<div class="card empty"><div class="big">${done ? Math.round((right / done) * 100) + "%" : "—"}</div>
        <p>${done ? `Sessão concluída: ${right} acertos de primeira em ${done} respostas.` : "Não há cartões para revisar agora."} Volte amanhã para a próxima revisão.</p>
        <div class="row" style="justify-content:center"><button class="btn primary" id="fin">Voltar</button></div></div>`;
      $("#fin").addEventListener("click", () => $("#back").click());
      return;
    }
    const { m: mm, c } = queue[0];
    sess.innerHTML = `
      <div class="card flash">
        ${m ? "" : `<div class="from">${esc(mm.nome)}</div>`}
        <div class="q">${esc(c.f)}</div>
        <div class="a" id="ans" hidden>${esc(c.v)}</div>
      </div>
      <button class="btn primary" id="flip" style="justify-content:center">Mostrar resposta</button>
      <div class="grade" id="grades" hidden>
        <button class="btn g0" data-g="0">Errei<small>de novo hoje</small></button>
        <button class="btn g1" data-g="1">Difícil<small>volta logo</small></button>
        <button class="btn g2" data-g="2">Acertei<small>intervalo maior</small></button>
      </div>`;
    $("#flip").addEventListener("click", () => { $("#ans").hidden = false; $("#flip").hidden = true; $("#grades").hidden = false; $("#grades .g2").focus(); });
    sess.querySelectorAll("[data-g]").forEach((b) => b.addEventListener("click", () => {
      const g = Number(b.dataset.g);
      const item = queue.shift();
      if (!item.retry && g === 2) right++;
      done++;
      grade(mm.id, c.id, g);
      if (g === 0) queue.push({ ...item, retry: true });
      show();
    }));
  }
  show();
}

/* ---------- Questões comentadas: treino, simulados e caderno de erros ---------- */
const LETRAS = "ABCDE";
const REV = [1, 7, 30];
const KW = /\b(INCORRETA|CORRETA|EXCETO|NÃO|VERDADEIRO|FALSO)\b/g;
const hl = (s) => esc(s).replace(KW, "<b>$1</b>");
const dm = (d) => { const x = new Date(d * 86400000); return String(x.getUTCDate()).padStart(2, "0") + "/" + String(x.getUTCMonth() + 1).padStart(2, "0"); };
const nota1 = (n) => n.toFixed(1).replace(".", ",");
const aulaDe = (m, q) => (m.aulas || []).find((a) => a.id === q.aula);

function view(q) {
  const n = q.tipo === "vf" ? 2 : q.op.length;
  let ord = [...Array(n).keys()];
  if (q.tipo !== "vf" && q.oc && !q.fixa) ord = shuffle(ord);
  return { ord, txt: (k) => (q.tipo === "vf" ? (k ? "Falso" : "Verdadeiro") : q.op[k]), correct: q.tipo === "vf" ? (q.r ? 0 : 1) : q.r };
}
function letra(q, v, k) { return q.tipo === "vf" ? (k ? "F" : "V") : LETRAS[v.ord.indexOf(k)]; }
function optsHTML(q, v) {
  return `<div class="opts">${v.ord.map((k, i) => `<button class="opt" data-k="${k}"><span class="l">${q.tipo === "vf" ? (k ? "F" : "V") : LETRAS[i]}</span><span>${esc(v.txt(k))}</span></button>`).join("")}</div>`;
}
function qHead(m, q) {
  const bits = [q.tipo === "vf" ? "Verdadeiro ou falso" : "Múltipla escolha"];
  const a = aulaDe(m, q);
  if (a) bits.push("Aula " + a.n);
  if (q.dif) bits.push(["", "Fácil", "Média", "Difícil"][q.dif]);
  return `<div class="tag">${bits.join(" · ")}</div>`;
}
function fbHTML(m, q, v, k, helped) {
  const ok = k === v.correct, L = (x) => letra(q, v, x);
  const head = k == null ? `<b>Em branco.</b> Resposta esperada: ${L(v.correct)}.` : ok ? `<b>Você acertou (${L(k)})${helped ? ", com dica" : ""}.</b>` : `<b>Você marcou ${L(k)}. Resposta esperada: ${L(v.correct)}.</b>`;
  let h = `<div class="feedback ${k == null ? "skip" : ok ? "ok" : "bad"}">${head}${q.exp ? `<span>${esc(q.exp)}</span>` : ""}</div>`;
  if (q.oc) {
    if (k != null && !ok) h += `<div class="fbsec"><span class="tag">Onde a resposta marcada falha</span><p>${esc(q.oc[k])}</p></div>`;
    h += `<details class="fbsec"${ok ? "" : " open"}><summary>Comentário de cada alternativa</summary><ul class="altc">${v.ord.map((x) => `<li class="${x === v.correct ? "c" : ""}${x === k && !ok ? " w" : ""}"><b>${L(x)})</b> ${esc(v.txt(x))}<span>${esc(q.oc[x])}</span></li>`).join("")}</ul></details>`;
    h += qslides(q);
  } else if (q.tipo === "vf" && q.fix) {
    h += `<div class="fbsec"><span class="tag">A afirmação corrigida</span><p>${esc(q.fix)}</p></div>`;
  } else if (q.tipo === "mc") {
    h += `<p class="pend">Esta questão ainda não tem o comentário de cada alternativa (revisão pendente).</p>`;
  }
  const meta = [];
  if (q.ref) meta.push(`<b>Referência:</b> ${esc(q.ref)}`);
  const conf = { material: "resposta conferida no material", analise: "resposta apurada por análise do material", gabarito: "gabarito da prova", pesquisa: "resposta conferida em fonte oficial pesquisada na internet" }[q.conf];
  if (conf) meta.push(`<b>Origem:</b> ${q.orig === "autoral" ? "questão autoral" : q.orig === "prova" ? "questão de prova anterior" : "questão do material"}, ${conf}`);
  if (q.rev) meta.push(`<b>Revise:</b> ${esc(q.rev)}`);
  if (meta.length) h += `<div class="fbmeta">${meta.map((x) => `<div>${x}</div>`).join("")}</div>`;
  return h;
}

/* registro: estatística separada (independente, com ajuda, erro, branco) e caderno de erros */
function registra(m, q, k, correct, helped) {
  const p = P(m.id);
  p.st = p.st || { ind: 0, aj: 0, er: 0, br: 0 };
  p.err = p.err || {};
  if (k == null) p.st.br++; else if (k === correct) p.st[helped ? "aj" : "ind"]++; else p.st.er++;
  marcaResposta(m, q, k === correct);
  if (k === correct && !helped) {
    const e = p.err[q.id];
    if (e && e.d <= today()) { e.s = (e.s || 0) + 1; if (e.s >= REV.length) { delete p.err[q.id]; p.fix = (p.fix || 0) + 1; } else e.d = today() + REV[e.s]; }
  } else if (k !== correct) {
    const e = p.err[q.id] || { n: 0 };
    e.n++; e.k = k == null ? -1 : k; e.s = 0; e.d = today() + REV[0]; e.t = today();
    p.err[q.id] = e;
  }
}
function errList(m) { const e = P(m.id).err || {}; return m.questoes.filter((q) => e[q.id]); }
function errDue(m) { const e = P(m.id).err || {}; return m.questoes.filter((q) => e[q.id] && e[q.id].d <= today()); }

function simsDe(m) {
  if (m.simulados) return m.simulados;
  const n = m.questoes.length;
  return [{ id: "rapido", nome: "Simulado rápido", n: Math.min(5, n), min: 0, desc: "5 questões sorteadas, nota de 0 a 10." },
          { id: "completo", nome: "Simulado completo", n: Math.min(20, n), min: 40, desc: "20 questões em 40 minutos." }];
}
function simStat(p, s) { return s.id === "rapido" ? p.sim || {} : (p.sims || {})[s.id] || {}; }

function renderQuizIntro(m, body) {
  const p = P(m.id), st = p.st || { ind: 0, aj: 0, er: 0, br: 0 };
  const due = errDue(m), all = errList(m);
  const temDif = m.questoes.some((q) => q.dif);
  const comentadas = m.questoes.filter((q) => q.oc || (q.tipo === "vf" && q.exp)).length;
  body.innerHTML = `
    <div class="card hero-review">
      <span class="tag">Simulados</span>
      <p class="intro">Sem respostas nem dicas durante a prova. No fim, você vê a nota e a correção comentada de todas as questões, inclusive as que acertou. Questões em branco contam como erro e vão para o caderno.</p>
      <div class="simlist">${simsDe(m).map((s) => { const x = simStat(p, s); return `<div class="simrow"><div><b>${esc(s.nome)}</b><div class="muted small">${s.n} questões${s.min ? ` · ${s.min} min` : ""}${s.desc ? " · " + esc(s.desc) : ""}</div><div class="muted small">${x.last != null ? `Última nota ${nota1(x.last)} · melhor ${nota1(x.best)}` : "Ainda não feito"}</div></div><button class="btn primary" data-sim="${s.id}">Começar</button></div>`; }).join("")}</div>
    </div>
    <div class="card">
      <span class="tag">Treinar</span>
      <p class="intro">Uma questão por vez, com dica opcional e comentário completo depois de cada resposta. Errou? Peça outra questão do mesmo assunto.</p>
      <div class="filters">
        ${m.aulas ? `<label>Assunto <select id="f-aula"><option value="">Todas as aulas</option>${m.aulas.map((a) => `<option value="${a.id}">Aula ${a.n}: ${esc(a.titulo)}</option>`).join("")}</select></label>` : ""}
        ${temDif ? `<label>Dificuldade <select id="f-dif"><option value="0">Todas</option><option value="1">Fácil</option><option value="2">Média</option><option value="3">Difícil</option></select></label>` : ""}
      </div>
      <div class="row"><button class="btn" id="go-treino">Treinar</button></div>
      <p class="muted small">Seu histórico: ${st.ind} acertos sem ajuda · ${st.aj} com dica · ${st.er} erros · ${st.br} em branco.</p>
    </div>
    <div class="card">
      <span class="tag">Caderno de erros</span>
      <p class="intro">${all.length ? `${all.length} ${all.length === 1 ? "questão" : "questões"} no caderno, ${due.length} para revisar hoje. Cada uma volta em 1, 7 e 30 dias e sai do caderno quando você acerta as três revisões sem dica.` : "Vazio. Os erros e as questões em branco dos treinos e simulados aparecem aqui."}${p.fix ? ` Já corrigidas: ${p.fix}.` : ""}</p>
      <div class="row">${due.length ? `<button class="btn primary" id="go-err">Revisar as de hoje</button>` : ""}${all.length ? `<button class="btn" id="ver-cad">Ver caderno</button>` : ""}</div>
    </div>
    <p class="muted small">Banco: ${m.questoes.length} questões. ${comentadas === m.questoes.length ? "Todas com comentário." : `${comentadas} com comentário completo; ${m.questoes.length - comentadas} ainda só com a explicação geral.`}</p>`;
  body.querySelectorAll("[data-sim]").forEach((b) => b.addEventListener("click", () => renderSimulado(m, body, simsDe(m).find((s) => s.id === b.dataset.sim))));
  $("#go-treino").addEventListener("click", () => {
    const fa = $("#f-aula") ? $("#f-aula").value : "", fd = $("#f-dif") ? Number($("#f-dif").value) : 0;
    const pool = m.questoes.filter((q) => (!fa || q.aula === fa) && (!fd || q.dif === fd));
    renderTreino(m, body, pool.length ? pool : m.questoes);
  });
  if (due.length) $("#go-err").addEventListener("click", () => renderTreino(m, body, errDue(m), "Revisão do caderno de erros"));
  if (all.length) $("#ver-cad").addEventListener("click", () => renderCaderno(m, body));
}

function renderCaderno(m, body) {
  const e = P(m.id).err || {};
  const list = errList(m).sort((a, b) => e[a.id].d - e[b.id].d);
  body.innerHTML = `<button class="btn small back" id="cad-back">← Questões</button>
    <h3>Caderno de erros</h3>
    ${list.map((q) => { const x = e[q.id], v = { ord: q.tipo === "vf" ? [0, 1] : q.op.map((_, i) => i), txt: (k) => (q.tipo === "vf" ? (k ? "Falso" : "Verdadeiro") : q.op[k]) }; const certa = q.tipo === "vf" ? (q.r ? 0 : 1) : q.r; const a = aulaDe(m, q);
      return `<div class="card cad">${qimg(q)}<div class="qtext small">${hl(q.p)}</div>
        <div><b>Sua resposta:</b> ${x.k < 0 ? "em branco" : esc(v.txt(x.k))}</div>
        <div><b>Resposta esperada:</b> ${esc(v.txt(certa))}</div>
        ${q.exp ? `<div><b>Explicação:</b> ${esc(q.exp)}</div>` : ""}
        ${x.k >= 0 && q.oc ? `<div><b>Por que a sua falha:</b> ${esc(q.oc[x.k])}</div>` : ""}${qslides(q)}
        <div class="muted small">${a ? "Aula " + a.n + ": " + esc(a.titulo) + " · " : ""}errada ${x.n}x · revisão ${Math.min((x.s || 0) + 1, 3)} de 3 em ${dm(x.d)}${x.d <= today() ? " (hoje)" : ""}</div></div>`; }).join("")}
    <div class="row"><button class="btn primary" id="cad-all">Treinar todas do caderno</button></div>`;
  $("#cad-back").addEventListener("click", () => renderQuizIntro(m, body));
  $("#cad-all").addEventListener("click", () => renderTreino(m, body, list, "Treino do caderno de erros"));
}

function renderTreino(m, body, pool, titulo) {
  let fila = shuffle(pool);
  const vistos = new Set();
  let i = 0;
  const res = { ind: 0, aj: 0, er: 0, br: 0 };
  function fim() {
    save(m.id);
    const tot = res.ind + res.aj + res.er + res.br;
    body.innerHTML = `<div class="card empty"><div class="big">${tot ? Math.round(((res.ind + res.aj) / tot) * 100) + "%" : "—"}</div>
      <p>${res.ind} sem ajuda · ${res.aj} com dica · ${res.er} erradas · ${res.br} em branco.</p>
      <p class="intro">Acerto com dica conta separado: o caderno só considera corrigida a questão acertada sem ajuda.</p>
      <div class="row" style="justify-content:center"><button class="btn primary" id="t-menu">Voltar às questões</button></div></div>`;
    $("#t-menu").addEventListener("click", () => renderQuizIntro(m, body));
  }
  function show() {
    if (i >= fila.length) return fim();
    window.scrollTo(0, 0);
    const q = fila[i], v = view(q);
    vistos.add(q.id);
    let helped = false;
    body.innerHTML = `
      <div class="spread"><span class="progress-line">${titulo ? esc(titulo) + " · " : ""}Questão ${i + 1} de ${fila.length}</span><button class="btn small" id="t-sair">Encerrar</button></div>
      <div class="card">
        ${qHead(m, q)}
        ${qimg(q)}<div class="qtext">${hl(q.p)}</div>
        ${optsHTML(q, v)}
        <div class="row">${q.dica ? `<button class="btn small" id="t-dica">Ver dica</button>` : ""}<button class="btn small" id="t-branco">Não sei</button></div>
        <div id="t-dbox"></div>
        <div id="fb"></div>
      </div>`;
    $("#t-sair").addEventListener("click", fim);
    if (q.dica) $("#t-dica").addEventListener("click", () => { helped = true; $("#t-dbox").innerHTML = `<div class="dica"><b>Dica:</b> ${esc(q.dica)}</div>`; $("#t-dica").disabled = true; });
    const responde = (k) => {
      body.querySelectorAll(".opt").forEach((x) => { x.disabled = true; const kk = Number(x.dataset.k); if (kk === v.correct) x.classList.add("right"); if (kk === k && k !== v.correct) x.classList.add("wrong"); });
      $("#t-branco").disabled = true; if ($("#t-dica")) $("#t-dica").disabled = true;
      registra(m, q, k, v.correct, helped);
      if (k == null) res.br++; else if (k === v.correct) res[helped ? "aj" : "ind"]++; else res.er++;
      save(m.id);
      const mesmo = k !== v.correct ? m.questoes.filter((x) => x.aula && x.aula === q.aula && !vistos.has(x.id) && x !== fila[i + 1]) : [];
      $("#fb").innerHTML = fbHTML(m, q, v, k, helped) + `<div class="row" style="margin-top:10px"><button class="btn primary" id="t-next">${i + 1 < fila.length ? "Próxima" : "Ver resultado"}</button>${mesmo.length ? `<button class="btn" id="t-mesmo">Nova questão sobre o mesmo assunto</button>` : ""}</div>`;
      $("#t-next").addEventListener("click", () => { i++; show(); });
      if (mesmo.length) $("#t-mesmo").addEventListener("click", () => { const nq = shuffle(mesmo)[0]; const j = fila.indexOf(nq, i + 1); if (j > -1) fila.splice(j, 1); fila.splice(i + 1, 0, nq); i++; show(); });
      $("#t-next").focus();
    };
    body.querySelectorAll(".opt").forEach((b) => b.addEventListener("click", () => responde(Number(b.dataset.k))));
    $("#t-branco").addEventListener("click", () => responde(null));
  }
  show();
}

function sorteiaSim(m, s) {
  let pool = m.questoes.filter((q) => (!s.dif || !q.dif || s.dif.includes(q.dif)) && (!s.temas || s.temas.includes(q.tema)));
  const grupos = {};
  shuffle(pool).forEach((q) => { const g = q.aula || q.tema || "x"; (grupos[g] = grupos[g] || []).push(q); });
  const chaves = shuffle(Object.keys(grupos)), out = [];
  while (out.length < Math.min(s.n, pool.length)) for (const c of chaves) { if (grupos[c].length && out.length < s.n) out.push(grupos[c].shift()); }
  return shuffle(out);
}
let SIM_TIMER = null;
function renderSimulado(m, body, s) {
  const p = P(m.id);
  const itens = sorteiaSim(m, s).map((q) => ({ q, v: view(q), k: null }));
  let i = 0, acabou = false;
  EM_PROVA = true;
  const fimEm = s.min ? Date.now() + s.min * 60000 : 0;
  clearInterval(SIM_TIMER);
  if (fimEm) SIM_TIMER = setInterval(() => { const el = $("#s-time"); if (!el || acabou) return clearInterval(SIM_TIMER); const r = Math.max(0, fimEm - Date.now()); el.textContent = Math.floor(r / 60000) + ":" + String(Math.floor((r % 60000) / 1000)).padStart(2, "0"); if (!r) finaliza(true); }, 1000);
  function finaliza(tempo) {
    if (acabou) return; acabou = true; clearInterval(SIM_TIMER); EM_PROVA = false;
    let ac = 0;
    itens.forEach((it) => { if (it.k === it.v.correct) ac++; registra(m, it.q, it.k, it.v.correct, false); });
    const nota = Math.round((ac / itens.length) * 100) / 10;
    const reg = (o) => { o.last = nota; o.best = Math.max(nota, o.best || 0); o.n = (o.n || 0) + 1; o.streak = nota === 10 ? (o.streak || 0) + 1 : 0; o.date = today(); return o; };
    if (s.id === "rapido") p.sim = reg(p.sim || {}); else { p.sims = p.sims || {}; p.sims[s.id] = reg(p.sims[s.id] || {}); }
    save(m.id);
    const br = itens.filter((it) => it.k == null).length, er = itens.length - ac - br;
    body.innerHTML = `<div class="card empty"><div class="big">${nota1(nota)}</div>
      <p>${esc(s.nome)}: ${ac} certas, ${er} erradas e ${br} em branco, de ${itens.length}.${tempo ? " O tempo acabou." : ""}</p>
      <p class="intro">Erradas e em branco foram para o caderno de erros (revisão amanhã, em 7 e em 30 dias). Uma nota sozinha não mede domínio: refaça daqui a alguns dias com outras questões.</p>
      <div class="row" style="justify-content:center"><button class="btn primary" id="s-novo">Novo sorteio</button><button class="btn" id="s-menu">Voltar</button>${botaoMissao()}</div></div>
      <div class="subtabs" id="s-filt"><button aria-pressed="true" data-f="all">Todas (${itens.length})</button><button aria-pressed="false" data-f="er">Erradas (${er})</button><button aria-pressed="false" data-f="br">Em branco (${br})</button><button aria-pressed="false" data-f="ok">Certas (${ac})</button></div>
      <div id="s-rev" class="panel"></div>`;
    const draw = (f) => {
      $("#s-rev").innerHTML = itens.map((it, j) => { const st = it.k == null ? "br" : it.k === it.v.correct ? "ok" : "er"; if (f !== "all" && f !== st) return ""; return `<details class="card rev ${st}"><summary><b>${j + 1}.</b> ${{ ok: "Certa", er: "Errada", br: "Em branco" }[st]} · ${esc(it.q.p.length > 90 ? it.q.p.slice(0, 90) + "…" : it.q.p)}</summary>${qHead(m, it.q)}${qimg(it.q)}<div class="qtext">${hl(it.q.p)}</div><ul class="altc plain">${it.v.ord.map((x) => `<li class="${x === it.v.correct ? "c" : ""}${x === it.k && st === "er" ? " w" : ""}"><b>${letra(it.q, it.v, x)})</b> ${esc(it.v.txt(x))}</li>`).join("")}</ul>${fbHTML(m, it.q, it.v, it.k, false)}</details>`; }).join("") || `<p class="muted">Nenhuma questão neste filtro.</p>`;
    };
    draw("all");
    body.querySelectorAll("#s-filt button").forEach((b) => b.addEventListener("click", () => { body.querySelectorAll("#s-filt button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); draw(b.dataset.f); }));
    $("#s-novo").addEventListener("click", () => renderSimulado(m, body, s));
    $("#s-menu").addEventListener("click", () => renderQuizIntro(m, body));
    window.scrollTo(0, 0);
  }
  function show() {
    window.scrollTo(0, 0);
    const it = itens[i], q = it.q;
    body.innerHTML = `
      <div class="spread"><span class="progress-line">${esc(s.nome)} · Questão ${i + 1} de ${itens.length}</span>${fimEm ? `<span class="progress-line">Tempo: <b id="s-time">${s.min}:00</b></span>` : ""}</div>
      <div class="card">
        ${qHead(m, q)}
        ${qimg(q)}<div class="qtext">${hl(q.p)}</div>
        ${optsHTML(q, it.v)}
        <p class="muted small">Você pode trocar a resposta até finalizar. Sem resposta, a questão conta como em branco.</p>
      </div>
      <div class="row"><button class="btn" id="s-prev" ${i ? "" : "disabled"}>← Anterior</button><button class="btn primary" id="s-next">${i + 1 < itens.length ? "Próxima →" : "Revisar e finalizar"}</button></div>
      <div class="qnav" aria-label="Ir para a questão">${itens.map((x, j) => `<button class="${x.k != null ? "done" : ""}${j === i ? " cur" : ""}" data-j="${j}" aria-label="Questão ${j + 1}${x.k != null ? ", respondida" : ", em branco"}">${j + 1}</button>`).join("")}</div>
      <div class="row"><button class="btn small" id="s-fim">Finalizar agora</button></div>`;
    if (fimEm) { const r = Math.max(0, fimEm - Date.now()); $("#s-time").textContent = Math.floor(r / 60000) + ":" + String(Math.floor((r % 60000) / 1000)).padStart(2, "0"); }
    body.querySelectorAll(".opt").forEach((b) => { const k = Number(b.dataset.k); if (k === it.k) b.classList.add("sel"); b.setAttribute("aria-pressed", String(k === it.k)); b.addEventListener("click", () => { it.k = it.k === k ? null : k; show(); }); });
    $("#s-prev").addEventListener("click", () => { i--; show(); });
    $("#s-next").addEventListener("click", () => { if (i + 1 < itens.length) { i++; show(); } else confirma(); });
    body.querySelectorAll(".qnav button").forEach((b) => b.addEventListener("click", () => { i = Number(b.dataset.j); show(); }));
    $("#s-fim").addEventListener("click", confirma);
  }
  function confirma() {
    const br = itens.filter((it) => it.k == null).length;
    if (!br) return finaliza(false);
    body.innerHTML = `<div class="card"><p><b>${br} ${br === 1 ? "questão está" : "questões estão"} em branco.</b> Elas contam como erro.</p>
      <div class="row"><button class="btn" id="s-volta">Voltar e responder</button><button class="btn primary" id="s-ok">Finalizar assim mesmo</button></div></div>`;
    $("#s-volta").addEventListener("click", () => { i = itens.findIndex((it) => it.k == null); show(); });
    $("#s-ok").addEventListener("click", () => finaliza(false));
  }
  show();
}

/* ---------- Prova prevista (1 questão por tema + questão aberta), correção só no fim ---------- */
function renderProvaIntro(m, body) {
  const p = P(m.id), pv = p.pv || {};
  const T = m.prova.temas;
  const temAberta = !!(m.prova.abertas && m.prova.abertas.length);
  const FM = formsDe(m);
  body.innerHTML = `
    ${FM.length ? `<div class="card fm-head"><span class="tag">Formato Google Forms</span><h3>Faça como na prova real</h3><p class="intro" style="margin:0">Todas as questões numeradas numa página só, com figuras, letras A a E e nota ao enviar.</p><div class="row">${FM.map((f, i) => `<button class="btn ${i ? "" : "primary"}" data-fm="${i}">${esc(f.nome)}${p.forms && p.forms[f.id] ? ` · nota ${nota1(p.forms[f.id].last)}` : ""}</button>`).join("")}</div></div>` : ""}
    <div class="card hero-review">
      <span class="tag">Prova de ${T.length} questões</span>
      <div class="big">${pv.last != null ? nota1(pv.last) : "—"}<small>última nota</small></div>
      <p class="intro">Uma questão sorteada de cada tema, na ordem da prova${temAberta ? ", e a última aberta (você escreve)" : ""}. Cada questão vale 1 ponto. Como numa prova de verdade, a correção comentada aparece só no fim. ${pv.streak ? `Você está com <b>${pv.streak} ${pv.streak === 1 ? "nota 10" : "notas 10"} seguidas</b>.` : ""}</p>
      <div class="row"><button class="btn primary" id="go-pv">Fazer a prova</button>${temAberta ? `<button class="btn" id="go-ab">Treinar só a questão aberta</button>` : ""}${m.simulados ? m.simulados.map((x) => `<button class="btn" data-psim="${x.id}">${esc(x.nome)}</button>`).join("") : ""}</div>
    </div>
    <div class="card"><span class="tag">O que cai em cada questão</span>
      <ol class="temas">${T.map((t) => `<li>${esc(t.titulo)}${t.origem === "previsão" ? ` <span class="prev">(previsão)</span>` : ""}</li>`).join("")}</ol>
      <p class="intro" style="margin-top:10px">${esc(m.prova.aviso || "As questões 1 a 7 seguem as imagens indicadas pelo instrutor. As marcadas como previsão seguem o padrão da apostila e podem mudar.")}</p>
    </div>`;
  body.querySelectorAll("[data-fm]").forEach((b) => b.addEventListener("click", () => renderFormulario(m, body, FM[+b.dataset.fm])));
  if (VIEW.form != null && FM[VIEW.form]) { const f = FM[VIEW.form]; VIEW.form = null; return renderFormulario(m, body, f); }
  $("#go-pv").addEventListener("click", () => renderProva(m, body));
  if (temAberta) $("#go-ab").addEventListener("click", () => renderProva(m, body, true));
  body.querySelectorAll("[data-psim]").forEach((b) => b.addEventListener("click", () => renderSimulado(m, body, m.simulados.find((x) => x.id === b.dataset.psim))));
}
function renderProva(m, body, soAberta) {
  const p = P(m.id);
  const T = m.prova.temas;
  const objetivas = soAberta ? [] : T.filter((t) => m.questoes.some((q) => q.tema === t.n)).map((t) => { const q = shuffle(m.questoes.filter((q) => q.tema === t.n))[0]; return { t, q, v: view(q), k: null }; });
  const ab = (m.prova.abertas && m.prova.abertas.length) ? shuffle(m.prova.abertas)[0] : null;
  const tAb = T.find((t) => !m.questoes.some((q) => q.tema === t.n)) || { n: T.length, titulo: "Questão aberta" };
  const itens = ab ? objetivas.concat([{ t: tAb, aberta: ab }]) : objetivas;
  let i = 0, ptsAb = 0, abFeita = false;
  EM_PROVA = true;
  function fim() {
    EM_PROVA = false;
    let pts = ptsAb;
    objetivas.forEach((it) => { if (it.k === it.v.correct) pts += 1; registra(m, it.q, it.k, it.v.correct, false); });
    const nota = Math.round(pts * 10) / 10;
    if (!soAberta) {
      const s = p.pv || {};
      s.last = nota; s.best = Math.max(nota, s.best || 0); s.n = (s.n || 0) + 1;
      s.streak = nota === 10 ? (s.streak || 0) + 1 : 0;
      p.pv = s;
    }
    save(m.id);
    const head = nota1(nota);
    body.innerHTML = `<div class="card empty"><div class="big">${head}</div>
      <p>${soAberta ? `Questão aberta: ${head} de 1 ponto.` : `Nota ${head} de 10.`} ${!soAberta && nota === 10 ? (p.pv.streak >= 3 ? "Três 10 seguidos: pronto para a prova!" : `Nota máxima! Sequência de ${p.pv.streak}.`) : ""}</p>
      <p class="intro">Veja abaixo a correção comentada de cada questão, inclusive das que você acertou. Erros e brancos foram para o caderno de erros.</p>
      <div class="row" style="justify-content:center">
        <button class="btn primary" id="pv-again">${soAberta ? "Outro caso" : "Nova prova"}</button>
        <button class="btn" id="pv-menu">Voltar</button>
        ${botaoMissao()}
      </div></div>
      ${objetivas.map((it) => { const st = it.k == null ? "br" : it.k === it.v.correct ? "ok" : "er"; return `<details class="card rev ${st}"${st === "ok" ? "" : " open"}><summary><b>Questão ${it.t.n}.</b> ${{ ok: "Certa", er: "Errada", br: "Em branco" }[st]} · ${esc(it.t.titulo)}</summary>${qimg(it.q)}<div class="qtext">${hl(it.q.p)}</div><ul class="altc plain">${it.v.ord.map((x) => `<li class="${x === it.v.correct ? "c" : ""}${x === it.k && st === "er" ? " w" : ""}"><b>${letra(it.q, it.v, x)})</b> ${esc(it.v.txt(x))}</li>`).join("")}</ul>${fbHTML(m, it.q, it.v, it.k, false)}</details>`; }).join("")}`;
    $("#pv-again").addEventListener("click", () => renderProva(m, body, soAberta));
    $("#pv-menu").addEventListener("click", () => renderProvaIntro(m, body));
    window.scrollTo(0, 0);
  }
  function head(t) {
    return `<div class="spread"><span class="progress-line">Questão ${t.n} de ${T.length}</span><span class="progress-line">${objetivas.filter((x) => x.k != null).length} de ${objetivas.length} objetivas respondidas</span></div>`;
  }
  function show() {
    window.scrollTo(0, 0);
    const it = itens[i], t = it.t;
    if (it.aberta) {
      const a = it.aberta;
      body.innerHTML = `${head(t)}
        <div class="card">
          <div class="tag">${esc(t.titulo)}</div>
          <div class="qtext">${esc(a.p)}</div>
          <textarea id="resp" placeholder="Escreva sua resposta aqui: competência, regra, enquadramento e medida."></textarea>
          <div class="row">${i ? `<button class="btn" id="pv-prev">← Anterior</button>` : ""}<button class="btn primary" id="ver">Entregar e ver a resposta modelo</button></div>
          <div id="corr" class="panel" hidden></div>
        </div>`;
      if (i) $("#pv-prev").addEventListener("click", () => { i--; show(); });
      $("#ver").addEventListener("click", () => {
        $("#resp").readOnly = true; $("#ver").hidden = true; if ($("#pv-prev")) $("#pv-prev").hidden = true;
        const c = $("#corr"); c.hidden = false;
        c.innerHTML = `<span class="tag">Resposta modelo</span><div class="modelo">${esc(a.modelo)}</div>
          <span class="tag">Marque o que a sua resposta trouxe (cada item vale ${(1 / a.criterios.length).toFixed(1).replace(".", ",")}). Formulações equivalentes valem.</span>
          ${a.criterios.map((k, j) => `<label class="crit"><input type="checkbox" data-j="${j}"><span>${esc(k)}</span></label>`).join("")}
          <div class="row"><button class="btn primary" id="corrigir">Ver nota e correção</button></div>`;
        $("#corrigir").addEventListener("click", () => {
          const marc = c.querySelectorAll("input:checked").length;
          ptsAb = Math.round((marc / a.criterios.length) * 10) / 10; abFeita = true;
          fim();
        });
      });
      return;
    }
    const q = it.q;
    body.innerHTML = `${head(t)}
      <div class="card">
        <div class="tag">${esc(t.titulo)}</div>
        ${qimg(q)}<div class="qtext">${hl(q.p)}</div>
        ${optsHTML(q, it.v)}
        <p class="muted small">Você pode trocar a resposta. A correção aparece no fim da prova.</p>
      </div>
      <div class="row"><button class="btn" id="pv-prev" ${i ? "" : "disabled"}>← Anterior</button><button class="btn primary" id="pv-next">${i + 1 < itens.length ? "Próxima →" : "Finalizar a prova"}</button></div>`;
    body.querySelectorAll(".opt").forEach((b) => { const k = Number(b.dataset.k); if (k === it.k) b.classList.add("sel"); b.setAttribute("aria-pressed", String(k === it.k)); b.addEventListener("click", () => { it.k = it.k === k ? null : k; show(); }); });
    $("#pv-prev").addEventListener("click", () => { i--; show(); });
    $("#pv-next").addEventListener("click", () => { if (i + 1 < itens.length) { i++; show(); } else fim(); });
  }
  show();
}

/* ================= Capas ilustradas e cenas animadas ================= */
const REDUZ = (() => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })();
function svgCaminhao(x, y, s, cor) {
  return `<g transform="translate(${x},${y}) scale(${s})">
    <rect x="62" y="0" width="160" height="72" rx="6" fill="${cor || "#c98a00"}"/>
    <path d="M70 0 Q140 -34 214 0 Z" fill="#d9b26b"/>
    <rect x="0" y="22" width="60" height="58" rx="8" fill="#2f6fb3"/>
    <rect x="10" y="30" width="30" height="20" rx="3" fill="#cfe6ff"/>
    <rect x="0" y="72" width="224" height="10" fill="#3a3f46"/>
    <circle cx="30" cy="88" r="14" fill="#1b1e22"/><circle cx="30" cy="88" r="6" fill="#9aa1a9"/>
    <circle cx="165" cy="88" r="14" fill="#1b1e22"/><circle cx="165" cy="88" r="6" fill="#9aa1a9"/>
    <circle cx="197" cy="88" r="14" fill="#1b1e22"/><circle cx="197" cy="88" r="6" fill="#9aa1a9"/>
  </g>`;
}
function svgBalancaIcone(x, y, s) {
  return `<g transform="translate(${x},${y}) scale(${s})" fill="none" stroke="#f2b705" stroke-width="6" stroke-linecap="round">
    <line x1="60" y1="10" x2="60" y2="110"/><line x1="10" y1="30" x2="110" y2="30"/>
    <path d="M10 30 L-8 70 H28 Z"/><path d="M110 30 L92 70 H128 Z"/><line x1="30" y1="110" x2="90" y2="110"/>
  </g>`;
}
const CAPAS = {
  lt5: { eb: "Legislação de Trânsito V", t: "Pesos, dimensões e CMT", s: "Fiscalização de veículos de carga, do conceito ao auto de infração.",
         arte: () => svgCaminhao(330, 70, 1.15) + svgBalancaIcone(600, 20, 0.7) },
  balanca: { eb: "Aula 9 · Assunto", t: "Caminhão na balança", s: "Tolerância, excesso, multa e transbordo, numa cena animada.",
             arte: () => `<rect x="300" y="160" width="300" height="14" rx="3" fill="#5d636b"/>` + svgCaminhao(330, 66, 1.05) +
               `<g transform="translate(560,18)"><rect width="140" height="54" rx="8" fill="#0b0c0e" stroke="#f2b705" stroke-width="3"/><text x="70" y="38" text-anchor="middle" font-family="monospace" font-size="26" font-weight="700" fill="#6fd18f">26.000</text></g>` }
};
function capaHTML(chave, mini) {
  const c = CAPAS[chave]; if (!c) return "";
  return `<div class="capa-assunto${mini ? " mini" : ""}" role="img" aria-label="Capa: ${esc(c.t)}">
    <svg class="ca-arte" viewBox="0 0 720 200" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs><linearGradient id="ca-ceu-${chave}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f2a3a"/><stop offset="1" stop-color="#11161d"/></linearGradient></defs>
      <rect width="720" height="200" fill="url(#ca-ceu-${chave})"/>
      <circle cx="640" cy="40" r="26" fill="#f2b705" opacity=".18"/>
      <polygon points="250,200 720,200 720,176 330,176" fill="#2b2f35"/>
      <g fill="#f2b705">${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${360 + i * 60}" y="186" width="34" height="5" rx="2"/>`).join("")}</g>
      ${c.arte()}
    </svg>
    <div class="ca-txt"><div class="ca-eb">${esc(c.eb)}</div><div class="ca-t">${esc(c.t)}</div>${mini ? "" : `<div class="ca-s">${esc(c.s)}</div>`}</div>
  </div>`;
}

/* ---------- Figurinhas ---------- */
const FIGS = { balanca: { nome: "Fiscal da Balança", cor: "#f2b705" } };
function figHTML(id, ganha) {
  const f = FIGS[id];
  return `<div class="fig${ganha ? "" : " bloq"}" title="${esc(f.nome)}">
    <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="${ganha ? f.cor : "#3a3f46"}"/><circle cx="60" cy="60" r="46" fill="#15171a"/>
    ${ganha ? svgBalancaIcone(30, 22, 0.5) + `<rect x="34" y="84" width="52" height="8" rx="2" fill="#f2b705"/>` : `<text x="60" y="72" text-anchor="middle" font-size="34" fill="#5d636b">?</text>`}</svg>
    <span>${ganha ? esc(f.nome) : "A conquistar"}</span></div>`;
}

/* ---------- Cena: caminhão na balança ---------- */
function cenaBalanca(m, host) {
  const p = P(m.id);
  const PASSOS = [
    { t: "1. Chegada", truck: 30, visor: 0, pol: "Bom dia! Caminhão de carga: vamos passar na balança.", mot: "Tô levando areia, chefe. Tá tudo certo!" },
    { t: "2. Pesagem", truck: 280, visor: 26000, plaq: true, pol: "A balança marcou 26.000 kg. Pela plaqueta, o limite dele é 23.000 kg.", mot: "Mas é só um pouquinho a mais..." },
    { t: "3. A folga da balança", truck: 280, visor: 26000, plaq: true, painel: "tol", pol: "Na balança existe uma folga de 5%. 23.000 + 5% = 24.150 kg.", mot: "Ufa! Então eu tô dentro?" },
    { t: "4. O excesso", truck: 280, visor: 26000, plaq: true, painel: "exc", pol: "Não! 26.000 passou dos 24.150. Só conta o que passou da folga: 1.850 kg.", mot: "1.850 quilos?!" },
    { t: "5. A multa", truck: 280, visor: 26000, plaq: true, painel: "multa", pol: "Art. 231, V, código 683-11. São 10 blocos de 200 kg, a R$ 31,92 cada, mais R$ 130,16: R$ 449,36.", mot: "QUANTO?! Socorro!", grita: true },
    { t: "6. Transbordo", truck: 280, visor: 24100, plaq: true, painel: "transb", caixas: true, pol: "Só segue viagem depois de tirar o excesso (art. 275), por sua conta. Sem como fazer, vai para o depósito.", mot: "Tá bom, vou chamar outro caminhão." },
    { t: "7. Sua vez", truck: 280, visor: 24100, painel: "quiz", pol: "Agora é com você: responda e ganhe a figurinha!", mot: "" }
  ];
  const INFO = {
    caminhao: "O caminhão (truck): 1 eixo direcional de 6 t + 1 tandem de 17 t = 23 t de limite legal. PBT = tara + lotação.",
    visor: "A balança aferida e certificada pelo INMETRO prevalece sobre a nota fiscal (Res. 882, art. 49, § 2º). Tolerância: 5% no peso total e 12,5% no eixo.",
    policial: "O policial enquadra no art. 231, V, código 683-11 (excesso no PBT). Medidas: retenção do veículo e transbordo do excesso.",
    motorista: "Quem paga a multa? Depende: único remetente que declarou peso menor → embarcador; vários remetentes ou carga sem nota → transportador (Res. 547/15)."
  };
  const ESE = [
    ["E se fosse pela nota fiscal?", "Pela nota fiscal não há folga: 26.000 − 23.000 = 3.000 kg. 3.000 ÷ 200 = 15 blocos × R$ 31,92 = 478,80 + 130,16 = R$ 608,96."],
    ["E se pesasse 24.000 kg?", "24.000 está dentro dos 24.150 kg (limite + 5%). Não há autuação."],
    ["E se o excesso passasse de 5.000 kg?", "A faixa muda: o valor de TODOS os blocos sobe para R$ 53,20. Ex.: 5.002 kg = 26 blocos × 53,20 + 130,16 = R$ 1.513,36."]
  ];
  let i = 0, voz = false;
  host.innerHTML = `
    <div class="cena">
      <svg class="cena-svg" viewBox="0 0 640 360" role="img" aria-label="Cena animada: caminhão na balança">
        <defs><linearGradient id="cs-ceu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd3ff"/><stop offset="1" stop-color="#dff1ff"/></linearGradient></defs>
        <rect width="640" height="360" fill="url(#cs-ceu)"/>
        <circle cx="590" cy="44" r="22" fill="#ffd54a"/>
        <path d="M0 250 Q120 200 240 240 T480 230 T640 236 V260 H0 Z" fill="#8bc77a"/>
        <rect y="258" width="640" height="102" fill="#4a4f57"/>
        <g fill="#f2b705">${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `<rect x="${10 + k * 82}" y="330" width="44" height="6" rx="2"/>`).join("")}</g>
        <rect x="288" y="256" width="214" height="10" rx="2" fill="#2a2e33"/>
        <text x="395" y="282" text-anchor="middle" font-size="11" font-weight="700" fill="#dfe3e8">BALANÇA</text>
        <g id="cs-visor" class="hot" tabindex="0" role="button" aria-label="Visor da balança">
          <rect x="20" y="16" width="170" height="62" rx="10" fill="#15171a" stroke="#f2b705" stroke-width="3"/>
          <text x="105" y="34" text-anchor="middle" font-size="11" font-weight="700" fill="#f2b705">POSTO DE PESAGEM</text>
          <text id="cs-num" x="105" y="66" text-anchor="middle" font-family="monospace" font-size="28" font-weight="700" fill="#6fd18f">0 kg</text>
        </g>
        <g id="cs-caixas2" opacity="0">${svgCaminhao(10, 214, 0.42, "#6a8f3a")}</g>
        <g id="cs-truck" class="hot" tabindex="0" role="button" aria-label="Caminhão" style="transform: translateX(30px)">
          ${svgCaminhao(0, 170, 1)}
          <g id="cs-caixas">${[0, 1, 2].map((k) => `<rect class="cx" data-k="${k}" x="${120 + k * 30}" y="150" width="24" height="20" rx="3" fill="#8a5d00" stroke="#5a3d00"/>`).join("")}</g>
          <g id="cs-mot" class="hot" tabindex="0" role="button" aria-label="Motorista"><circle cx="25" cy="208" r="10" fill="#f1c27d"/><path d="M14 204 Q25 192 36 204 Z" fill="#c0392b"/><circle cx="22" cy="208" r="1.6" fill="#222"/><circle cx="29" cy="208" r="1.6" fill="#222"/><path id="cs-boca" d="M21 213 Q25 216 29 213" stroke="#222" stroke-width="1.6" fill="none"/></g>
          <g id="cs-plaq" opacity="0"><rect x="96" y="196" width="100" height="24" rx="4" fill="#fff" stroke="#1b1e22"/><text x="146" y="213" text-anchor="middle" font-size="12" font-weight="700" fill="#1b1e22">PBT 23.000 kg</text></g>
        </g>
        <g id="cs-pol" class="hot" tabindex="0" role="button" aria-label="Policial" transform="translate(560,170)">
          <rect x="-16" y="32" width="32" height="52" rx="8" fill="#6b5a3e"/><rect x="-16" y="44" width="32" height="6" fill="#f2b705"/>
          <rect x="-12" y="84" width="10" height="30" fill="#3d3326"/><rect x="2" y="84" width="10" height="30" fill="#3d3326"/>
          <circle cx="0" cy="18" r="15" fill="#c68c53"/><rect x="-17" y="0" width="34" height="9" rx="3" fill="#3d3326"/><rect x="-19" y="7" width="38" height="4" rx="2" fill="#3d3326"/>
          <rect x="-11" y="14" width="22" height="6" rx="3" fill="#1b1e22"/><path d="M-5 26 Q0 29 5 26" stroke="#5a3a22" stroke-width="1.6" fill="none"/>
          <rect id="cs-braco" x="14" y="36" width="8" height="30" rx="4" fill="#6b5a3e" style="transform-origin:18px 38px"/>
        </g>
        <foreignObject id="cs-bp" x="330" y="86" width="300" height="80"><div xmlns="http://www.w3.org/1999/xhtml" class="balao b-pol"></div></foreignObject>
        <foreignObject id="cs-bm" x="14" y="88" width="270" height="70"><div xmlns="http://www.w3.org/1999/xhtml" class="balao b-mot"></div></foreignObject>
      </svg>
      <div class="cena-ctrl">
        <button class="btn small" id="cs-ant" aria-label="Passo anterior">◀</button>
        <div class="cena-pontos" aria-hidden="true">${PASSOS.map((_, k) => `<span data-k="${k}"></span>`).join("")}</div>
        <button class="btn small" id="cs-voz" aria-pressed="false">🔊 Ouvir</button>
        <button class="btn small primary" id="cs-prox" aria-label="Próximo passo">▶</button>
      </div>
      <div class="cena-titulo" id="cs-tit" aria-live="polite"></div>
      <div class="cena-falas" id="cs-falas"></div>
      <div class="cena-painel" id="cs-painel"></div>
      <div class="cena-toque"><span class="muted small">Toque na cena (ou aqui):</span>
        <button class="btn small" data-h="caminhao">Caminhão</button><button class="btn small" data-h="visor">Visor</button><button class="btn small" data-h="policial">Policial</button><button class="btn small" data-h="motorista">Motorista</button></div>
      <div class="cena-info" id="cs-info" hidden></div>
      <div class="cena-ese" id="cs-ese" hidden>${ESE.map(([q], k) => `<button class="btn small" data-e="${k}">${esc(q)}</button>`).join("")}</div>
    </div>`;
  const S = (q) => host.querySelector(q);
  const fala = (txt) => { if (!voz || !window.speechSynthesis) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(txt); u.lang = "pt-BR"; u.rate = 1; speechSynthesis.speak(u); } catch (e) {} };
  const mostraInfo = (k) => { const el = S("#cs-info"); el.hidden = false; el.innerHTML = `<b>${{ caminhao: "Caminhão", visor: "Visor da balança", policial: "Policial", motorista: "Motorista" }[k]}:</b> ${esc(INFO[k])}`; fala(INFO[k]); };
  const conta = (alvo) => {
    const el = S("#cs-num"); const ini = Number(el.dataset.v || 0);
    if (REDUZ || ini === alvo) { el.dataset.v = alvo; el.textContent = alvo.toLocaleString("pt-BR") + " kg"; el.setAttribute("fill", alvo > 24150 ? "#ff8a80" : "#6fd18f"); return; }
    const t0 = performance.now(), dur = 1300;
    const step = (t) => { const f = Math.min(1, (t - t0) / dur); const v = Math.round(ini + (alvo - ini) * (1 - Math.pow(1 - f, 3))); el.textContent = v.toLocaleString("pt-BR") + " kg"; el.setAttribute("fill", v > 24150 ? "#ff8a80" : "#6fd18f"); if (f < 1) requestAnimationFrame(step); else el.dataset.v = alvo; };
    requestAnimationFrame(step);
  };
  function painel(tipo) {
    const el = S("#cs-painel");
    if (tipo === "tol") el.innerHTML = `<div class="cp-linha"><span class="cp-num">23.000 kg</span><span>+ 5%</span><span class="cp-num">1.150 kg</span><span>=</span><span class="cp-num ok">24.150 kg</span></div><p class="small muted">Folga só existe na BALANÇA. Na nota fiscal e na CMT não há folga.</p>`;
    else if (tipo === "exc") el.innerHTML = `<div class="cp-barra" aria-label="26.000 kg contra limite de 24.150 kg"><div class="cp-lim" style="width:${(24150 / 26000) * 100}%"><span>limite 24.150</span></div><div class="cp-sobra"><span>+1.850</span></div></div><div class="cp-linha"><span class="cp-num">26.000</span><span>−</span><span class="cp-num">24.150</span><span>=</span><span class="cp-num bad">1.850 kg</span></div>`;
    else if (tipo === "multa") el.innerHTML = `<p class="small">1.850 ÷ 200 = 9,25 → bloco começado conta inteiro: <b>10 blocos</b></p><div class="cp-blocos">${Array.from({ length: 10 }, (_, k) => `<span style="animation-delay:${REDUZ ? 0 : k * 0.12}s">200</span>`).join("")}</div><div class="cp-linha"><span class="cp-num">10 × R$ 31,92</span><span>+</span><span class="cp-num">R$ 130,16</span><span>=</span><span class="cp-num bad">R$ 449,36</span></div><p class="small muted">R$ 31,92 é o valor da faixa de 1.001 a 3.000 kg de excesso.</p>`;
    else if (tipo === "transb") el.innerHTML = `<p class="small">Transbordo: o excesso vai para outro veículo, às custas do proprietário, e a multa continua. Agora o visor mostra 24.100 kg, dentro do limite.</p>`;
    else if (tipo === "quiz") {
      const ganhou = p.fig && p.fig.balanca;
      el.innerHTML = `<p><b>Caminhão com limite de 16.000 kg pesou 17.300 kg na balança. Qual é o excesso a autuar?</b></p>
        <div class="opts">${[["1.300 kg", 0], ["500 kg", 1], ["Nenhum: está dentro da folga", 0]].map(([o, ok], k) => `<button class="opt" data-q="${ok}"><span class="l">${"ABC"[k]}</span><span>${o}</span></button>`).join("")}</div>
        <div id="cs-qres"></div>${ganhou ? `<div class="cp-fig">${figHTML("balanca", true)}</div>` : ""}`;
      el.querySelectorAll("[data-q]").forEach((b) => b.addEventListener("click", () => {
        const ok = b.dataset.q === "1";
        el.querySelectorAll("[data-q]").forEach((x) => { x.disabled = true; if (x.dataset.q === "1") x.classList.add("right"); });
        if (!ok) b.classList.add("wrong");
        const r = S("#cs-qres");
        if (ok) { p.fig = p.fig || {}; if (!p.fig.balanca) { p.fig.balanca = today(); save(m.id); } r.innerHTML = `<div class="feedback ok"><b>Certo!</b><span>16.000 + 5% = 16.800. 17.300 − 16.800 = 500 kg. Você ganhou a figurinha!</span></div><div class="cp-fig">${figHTML("balanca", true)}</div>`; fala("Certo! Você ganhou a figurinha Fiscal da Balança."); }
        else r.innerHTML = `<div class="feedback bad"><b>Ainda não.</b><span>Primeiro some a folga de 5%: 16.000 + 800 = 16.800 kg. O excesso é o que passa disso: 17.300 − 16.800 = 500 kg.</span></div><button class="btn small" id="cs-de-novo">Tentar de novo</button>`;
        const dn = S("#cs-de-novo"); if (dn) dn.addEventListener("click", () => painel("quiz"));
      }));
    } else el.innerHTML = "";
  }
  function show() {
    const ps = PASSOS[i];
    S("#cs-tit").textContent = ps.t;
    S("#cs-truck").style.transform = `translateX(${ps.truck}px)`;
    conta(ps.visor);
    S("#cs-plaq").setAttribute("opacity", ps.plaq ? 1 : 0);
    const bp = S("#cs-bp div"), bm = S("#cs-bm div");
    bp.textContent = ps.pol; bp.parentNode.style.display = ps.pol ? "" : "none";
    bm.textContent = ps.mot; bm.parentNode.style.display = ps.mot ? "" : "none";
    bm.classList.toggle("grito", !!ps.grita);
    S("#cs-falas").innerHTML = (ps.pol ? `<p><b class="f-pol">Policial:</b> ${esc(ps.pol)}</p>` : "") + (ps.mot ? `<p class="${ps.grita ? "f-grito" : ""}"><b class="f-mot">Motorista:</b> ${esc(ps.mot)}</p>` : "");
    S("#cs-boca").setAttribute("d", ps.grita ? "M21 212 Q25 220 29 212 Z" : "M21 213 Q25 216 29 213");
    S("#cs-braco").classList.toggle("aponta", i >= 1 && i <= 5);
    host.querySelectorAll("#cs-caixas .cx").forEach((c, k) => c.classList.toggle("sai", !!ps.caixas));
    S("#cs-caixas2").setAttribute("opacity", ps.caixas ? 1 : 0);
    painel(ps.painel);
    S("#cs-ese").hidden = i < 3;
    host.querySelectorAll(".cena-pontos span").forEach((d) => d.classList.toggle("on", Number(d.dataset.k) === i));
    S("#cs-ant").disabled = i === 0; S("#cs-prox").disabled = i === PASSOS.length - 1;
    fala([ps.pol, ps.mot].filter(Boolean).join(" "));
  }
  S("#cs-ant").addEventListener("click", () => { if (i > 0) { i--; show(); } });
  S("#cs-prox").addEventListener("click", () => { if (i < PASSOS.length - 1) { i++; show(); } });
  S("#cs-voz").addEventListener("click", () => { voz = !voz; S("#cs-voz").setAttribute("aria-pressed", String(voz)); S("#cs-voz").textContent = voz ? "🔊 Voz ligada" : "🔊 Ouvir"; if (!window.speechSynthesis) { S("#cs-voz").textContent = "Voz indisponível"; S("#cs-voz").disabled = true; return; } if (voz) show(); else try { speechSynthesis.cancel(); } catch (e) {} });
  const hot = { "#cs-truck": "caminhao", "#cs-visor": "visor", "#cs-pol": "policial", "#cs-mot": "motorista" };
  Object.entries(hot).forEach(([sel, k]) => { const el = S(sel); el.addEventListener("click", (e) => { e.stopPropagation(); mostraInfo(k); }); el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); mostraInfo(k); } }); });
  host.querySelectorAll("[data-h]").forEach((b) => b.addEventListener("click", () => mostraInfo(b.dataset.h)));
  host.querySelectorAll("[data-e]").forEach((b) => b.addEventListener("click", () => { const [q, r] = ESE[Number(b.dataset.e)]; const el = S("#cs-info"); el.hidden = false; el.innerHTML = `<b>${esc(q)}</b> ${esc(r)}`; fala(r); }));
  show();
}
const CENAS = { balanca: cenaBalanca };

/* ---------- Aulas (microaulas com atividades) ---------- */
function missao(m) {
  const p = P(m.id), done = p.aulas || {};
  const due = m.questoes ? errDue(m).length : 0;
  if (due) return { txt: `Corrija ${due} ${due === 1 ? "questão" : "questões"} do caderno de erros (revisão de hoje).`, go: "erros" };
  const prox = (m.aulas || []).find((a) => !done[a.id]);
  if (prox) return { txt: `Estude a Aula ${prox.n} (${prox.min} min): ${prox.titulo}. Faça as atividades sem consultar e depois treine as questões dela.`, aula: prox.id };
  const sims = simsDe(m), falta = sims.find((s) => simStat(p, s).last == null);
  if (falta) return { txt: `Faça o ${falta.nome}, sem consulta.`, sim: falta.id };
  return { txt: "Todas as aulas e simulados feitos. Refaça um simulado daqui a 7 dias para ver se o desempenho se mantém." };
}
function renderAulas(m, body) {
  const p = P(m.id), done = p.aulas || {};
  const ms = missao(m);
  const feitas = m.aulas.filter((a) => done[a.id]).length;
  body.innerHTML = `
    <div class="card hero-review"><span class="tag">Sua próxima missão</span><p>${esc(ms.txt)}</p>
      <div class="row">${ms.aula ? `<button class="btn primary" data-a="${ms.aula}">Abrir a aula</button>` : ""}${ms.go === "erros" ? `<button class="btn primary" id="ms-err">Revisar erros</button>` : ""}${ms.sim ? `<button class="btn primary" id="ms-sim">Começar</button>` : ""}</div></div>
    <p class="intro">${feitas} de ${m.aulas.length} aulas estudadas. Em cada aula: pense na situação antes de ler a explicação, faça as atividades e escreva com suas palavras. Ao concluir, a data fica registrada; os erros nas questões da aula voltam pelo caderno em 1, 7 e 30 dias.</p>
    ${(() => { const cs = m.aulas.filter((a) => a.cena && FIGS[a.cena]); if (!cs.length) return ""; const ff = P(m.id).fig || {}; return `<div class="card"><span class="tag">Álbum de figurinhas · ${cs.filter((a) => ff[a.cena]).length} de ${cs.length}</span><div class="album">${cs.map((a) => figHTML(a.cena, !!ff[a.cena])).join("")}</div><p class="muted small">Assista às cenas animadas e acerte a pergunta final para ganhar a figurinha.</p></div>`; })()}
    <div class="subjects">${m.aulas.map((a) => `<button class="card subject${a.capa ? " com-capa" : ""}" data-a="${a.id}">${a.capa ? capaHTML(a.capa, true) : ""}<div class="spread"><span class="tag">Aula ${a.n} · ${a.min} min${a.cena ? " · cena animada" : ""}</span><span class="muted small">${done[a.id] ? "✓ estudada em " + dm(done[a.id]) : "não estudada"}</span></div><div class="name">${esc(a.titulo)}</div></button>`).join("")}</div>`;
  body.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", () => renderAula(m, body, m.aulas.find((a) => a.id === b.dataset.a))));
  if ($("#ms-err")) $("#ms-err").addEventListener("click", () => renderTreino(m, body, errDue(m), "Revisão do caderno de erros"));
  if ($("#ms-sim")) $("#ms-sim").addEventListener("click", () => renderSimulado(m, body, simsDe(m).find((s) => s.id === ms.sim)));
}
function numBR(s) {
  s = String(s).trim().replace(/\s|R\$|kg|km\/h|%|mm|t\b|m\b/gi, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return s === "" ? NaN : Number(s);
}
function atividadeHTML(a, j) {
  const id = "at" + j;
  let h = `<div class="card act" id="${id}"><span class="tag">${esc(a.nome)}</span><div class="qtext small">${esc(a.p)}</div>`;
  if (a.tipo === "decida") h += `<div class="opts">${a.op.map((o, k) => `<button class="opt" data-k="${k}"><span>${esc(o)}</span></button>`).join("")}</div>`;
  else if (a.tipo === "calculo") h += `<div class="row"><input class="num" inputmode="decimal" aria-label="Sua resposta" placeholder="Resposta (${esc(a.unidade || "")})"><button class="btn primary" data-ck>Conferir</button></div>`;
  else if (a.tipo === "ligue") { const dir = shuffle(a.pares.map((x) => x[1])); h += `<div class="liga">${a.pares.map((x, k) => `<label>${esc(x[0])}<select data-k="${k}"><option value="">Escolha…</option>${dir.map((d) => `<option>${esc(d)}</option>`).join("")}</select></label>`).join("")}</div><div class="row"><button class="btn primary" data-ck>Conferir</button></div>`; }
  else if (a.tipo === "ordene") { h += `<p class="muted small">Toque nos itens na ordem certa.</p><div class="pool">${shuffle(a.itens.map((x, k) => [x, k])).map(([x, k]) => `<button class="btn small" data-o="${k}">${esc(x)}</button>`).join("")}</div><ol class="seq"></ol><div class="row"><button class="btn small" data-reset>Recomeçar</button><button class="btn primary" data-ck>Conferir</button></div>`; }
  else h += `<textarea class="short" aria-label="Sua resposta" placeholder="Escreva com suas palavras antes de ver a resposta."></textarea><div class="row"><button class="btn primary" data-ck>Ver a resposta esperada</button></div>`;
  return h + `<div class="res" hidden></div></div>`;
}
function ligaAtividade(el, a) {
  const res = el.querySelector(".res");
  const mostra = (ok, extra) => { res.hidden = false; res.innerHTML = `<div class="feedback ${ok === null ? "skip" : ok ? "ok" : "bad"}"><b>${ok === null ? "Compare com a sua resposta:" : ok ? "Certo." : "Ainda não."}</b>${extra || ""}<span>${esc(a.r)}</span></div>`; };
  if (a.tipo === "decida") el.querySelectorAll(".opt").forEach((b) => b.addEventListener("click", () => { const k = Number(b.dataset.k); el.querySelectorAll(".opt").forEach((x) => { x.disabled = true; if (Number(x.dataset.k) === a.ok) x.classList.add("right"); }); if (k !== a.ok) b.classList.add("wrong"); mostra(k === a.ok); }));
  else if (a.tipo === "calculo") el.querySelector("[data-ck]").addEventListener("click", () => { const v = numBR(el.querySelector(".num").value); const ok = Math.abs(v - a.num) <= Math.max(0.011, Math.abs(a.num) * 0.001); mostra(isNaN(v) ? false : ok, isNaN(v) ? " Digite um número." : ok ? "" : ` Você respondeu ${esc(el.querySelector(".num").value)}.`); });
  else if (a.tipo === "ligue") el.querySelector("[data-ck]").addEventListener("click", () => { let ok = 0; el.querySelectorAll("select").forEach((s) => { const c = s.value === a.pares[Number(s.dataset.k)][1]; s.classList.toggle("bad", !c); s.classList.toggle("okk", c); if (c) ok++; }); mostra(ok === a.pares.length, ` ${ok} de ${a.pares.length} ligações certas.`); });
  else if (a.tipo === "ordene") {
    const seq = el.querySelector(".seq"); let ord = [];
    const draw = () => { seq.innerHTML = ord.map((k) => `<li>${esc(a.itens[k])}</li>`).join(""); el.querySelectorAll("[data-o]").forEach((b) => { b.disabled = ord.includes(Number(b.dataset.o)); }); };
    el.querySelectorAll("[data-o]").forEach((b) => b.addEventListener("click", () => { ord.push(Number(b.dataset.o)); draw(); }));
    el.querySelector("[data-reset]").addEventListener("click", () => { ord = []; draw(); res.hidden = true; });
    el.querySelector("[data-ck]").addEventListener("click", () => { const ok = ord.length === a.itens.length && ord.every((k, j) => k === j); mostra(ok, ord.length < a.itens.length ? " Faltou ordenar itens." : ""); });
  } else el.querySelector("[data-ck]").addEventListener("click", () => mostra(null));
}
function renderAula(m, body, a) {
  const p = P(m.id);
  const sec = (t, html) => `<div class="lsec"><h3>${t}</h3>${html}</div>`;
  const ul = (xs) => `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const nq = m.questoes.filter((q) => q.aula === a.id).length;
  const tm = a.treino && MAT[a.treino.materia];
  const tq = tm ? tm.questoes.filter((q) => q.tema === a.treino.tema) : [];
  body.innerHTML = `<button class="btn small back" id="au-back">← Aulas</button>
    <div class="card lesson">
      ${a.capa ? capaHTML(a.capa) : ""}
      <span class="tag">Aula ${a.n} · ${a.min} min</span><h2>${esc(a.titulo)}</h2>
      ${a.cena && CENAS[a.cena] ? `<div class="lsec"><h3>Cena animada</h3><p class="muted small">Avance com ▶, toque nos personagens e no visor, e teste os botões "E se…?". Ligue a voz se quiser ouvir.</p><div id="au-cena"></div></div>` : ""}
      ${sec("Objetivo", `<p>${esc(a.objetivo)}</p>`)}
      ${a.previo ? sec("Antes de começar, você precisa saber", `<p>${esc(a.previo)}</p>`) : ""}
      ${sec("Situação", `<p>${esc(a.situacao)}</p><textarea class="short" aria-label="O que você faria?" placeholder="O que você pensa ou faria? Escreva antes de continuar."></textarea><div class="row"><button class="btn primary" id="au-rev">Continuar</button></div>`)}
      <div id="au-corpo" hidden>
        ${sec("Explicação simples", `<p>${esc(a.simples)}</p>`)}
        ${a.analogia ? sec("Para lembrar", `<p>${esc(a.analogia.texto)}</p><p class="limite"><b>Até onde a comparação vale:</b> ${esc(a.analogia.limite)}</p>`) : ""}
        ${sec("A regra, em termos técnicos", ul(a.conceitos))}
        ${sec("Exemplo resolvido, passo a passo", `<p>${esc(a.exemplo)}</p>`)}
        ${a.contra ? sec("Contraexemplos, limites e exceções", ul(a.contra)) : ""}
        ${a.pratica ? sec("Na prática do policiamento", `<p>${esc(a.pratica)}</p>`) : ""}
        ${sec("Atividades", `<p class="muted small">Tente sem consultar o texto acima.</p>${a.atividades.map(atividadeHTML).join("")}`)}
        ${sec("Resumo", ul(a.resumo))}
        <p class="muted small"><b>Referência:</b> ${esc(a.ref)}</p>
        <div class="row"><button class="btn primary" id="au-ok">${p.aulas && p.aulas[a.id] ? "Estudada de novo hoje" : "Concluir a aula"}</button>${nq ? `<button class="btn" id="au-q">Treinar as ${nq} questões desta aula</button>` : ""}${tq.length ? `<button class="btn" id="au-t">Treinar as ${tq.length} questões deste tema (Prova Prevista)</button>` : ""}</div>
      </div>
    </div>`;
  $("#au-back").addEventListener("click", () => renderAulas(m, body));
  if (a.cena && CENAS[a.cena]) CENAS[a.cena](m, $("#au-cena"));
  $("#au-rev").addEventListener("click", () => { $("#au-corpo").hidden = false; $("#au-rev").hidden = true; });
  a.atividades.forEach((x, j) => ligaAtividade($("#at" + j), x));
  $("#au-ok").addEventListener("click", () => { p.aulas = p.aulas || {}; p.aulas[a.id] = today(); save(m.id); renderAulas(m, body); });
  if (nq) $("#au-q").addEventListener("click", () => renderTreino(m, body, m.questoes.filter((q) => q.aula === a.id), "Aula " + a.n));
  if (tq.length) $("#au-t").addEventListener("click", () => { VIEW = { mid: tm.id, tab: "questoes" }; go("m-" + tm.id); renderTreino(tm, $("#tabbody"), tq, "Tema " + a.treino.tema + " da prova"); });
  window.scrollTo(0, 0);
}

/* ---------- Decorar texto ---------- */
function renderTexto(m, body) {
  const t = m.texto;
  const mode = VIEW.textMode || "estudar";
  body.innerHTML = `
    <div class="subtabs" role="group" aria-label="Modo">
      ${[["estudar", "Estudar"], ["iniciais", "Iniciais"], ["lacunas", "Lacunas"], ["prova", "Prova"]].map(([k, l]) => `<button data-mode="${k}" aria-pressed="${k === mode}">${l}</button>`).join("")}
    </div>
    <div class="panel" id="tm"></div>`;
  body.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { VIEW.textMode = b.dataset.mode; renderTexto(m, body); }));
  const host = $("#tm");
  if (mode === "estudar") textEstudar(t, host);
  if (mode === "iniciais") textIniciais(t, host);
  if (mode === "lacunas") textLacunas(t, host);
  if (mode === "prova") textProva(m, host);
}
function textEstudar(t, host) {
  host.innerHTML = `<p class="intro">Leia cada bloco em voz alta, toque em <b>Esconder</b> e recite de memória. Some um bloco por vez: 1, depois 1 e 2, depois 1, 2 e 3…</p>
    <div class="row"><button class="btn small" id="ha">Esconder todos</button><button class="btn small" id="sa">Mostrar todos</button></div>`;
  const blocos = t.blocos || t.linhas.map((_, i) => ({ linhas: [i] }));
  blocos.forEach((b, n) => {
    const c = document.createElement("div");
    c.className = "card";
    c.innerHTML = `<div class="spread"><span class="tag">Bloco ${n + 1}${b.chave ? " · " + esc(b.chave) : ""}</span><button class="btn small" data-t>Esconder</button></div>
      <div class="verse">${b.linhas.map((i) => esc(t.linhas[i])).join("<br>")}</div>${b.gancho ? `<div class="hook"><b>Gancho:</b> ${esc(b.gancho)}</div>` : ""}`;
    const btn = $("[data-t]", c), v = $(".verse", c);
    btn.addEventListener("click", () => { btn.textContent = v.classList.toggle("hide") ? "Mostrar" : "Esconder"; });
    host.appendChild(c);
  });
  const all = (h) => host.querySelectorAll(".card").forEach((c) => { $(".verse", c).classList.toggle("hide", h); $("[data-t]", c).textContent = h ? "Mostrar" : "Esconder"; });
  $("#ha").addEventListener("click", () => all(true));
  $("#sa").addEventListener("click", () => all(false));
}
function textIniciais(t, host) {
  host.innerHTML = `<p class="intro">Só a primeira letra de cada palavra. Recite a linha completando de cabeça e toque nela para conferir.</p>
    <div class="row"><button class="btn small" id="oa">Mostrar todas</button><button class="btn small" id="ca">Esconder todas</button></div>`;
  const set = (b, open) => { b.classList.toggle("open", open); b.setAttribute("aria-expanded", String(open)); b.firstChild.textContent = open ? b.dataset.full : initials(b.dataset.full); };
  t.linhas.forEach((l, n) => {
    const b = document.createElement("button");
    b.className = "initial-line"; b.dataset.full = l;
    b.innerHTML = `<span></span><span class="n">${String(n + 1).padStart(2, "0")}</span>`;
    set(b, false);
    b.addEventListener("click", () => set(b, !b.classList.contains("open")));
    host.appendChild(b);
  });
  $("#oa").addEventListener("click", () => host.querySelectorAll(".initial-line").forEach((b) => set(b, true)));
  $("#ca").addEventListener("click", () => host.querySelectorAll(".initial-line").forEach((b) => set(b, false)));
}
function textLacunas(t, host) {
  const PCT = { 1: 0.25, 2: 0.5, 3: 0.75, 4: 1 };
  let level = Number(ls.get("cpor-level")) || 1;
  host.innerHTML = `<p class="intro">Preencha as palavras que sumiram. Suba de nível quando acertar tudo. Enter passa para a próxima lacuna.</p>
    <div class="seg" role="group" aria-label="Nível">${[1, 2, 3, 4].map((l) => `<button data-l="${l}">${l} · ${PCT[l] * 100}%</button>`).join("")}</div>
    <div class="card"><div class="cloze" id="cloze"></div></div>
    <div class="row"><button class="btn primary" id="ck">Conferir</button><button class="btn" id="nw">Sortear outras palavras</button><button class="btn" id="sh">Mostrar respostas</button></div>
    <div class="status" id="st" aria-live="polite"></div>`;
  const st = $("#st");
  function draw() {
    host.querySelectorAll("[data-l]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.l) === level)));
    const lines = t.linhas.map((l) => l.split(/\s+/));
    const all = [];
    lines.forEach((ws, li) => ws.forEach((w, wi) => { if (norm(w)) all.push(li + ":" + wi); }));
    const hidden = new Set(shuffle(all).slice(0, Math.ceil(all.length * PCT[level])));
    const cz = $("#cloze"); cz.innerHTML = "";
    lines.forEach((ws, li) => {
      const ln = document.createElement("span"); ln.className = "ln";
      ws.forEach((w, wi) => {
        if (wi) ln.append(" ");
        if (!hidden.has(li + ":" + wi)) return ln.append(w);
        const core = w.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u);
        if (core[1]) ln.append(core[1]);
        const inp = document.createElement("input");
        inp.type = "text"; inp.autocomplete = "off"; inp.spellcheck = false; inp.setAttribute("autocapitalize", "off");
        inp.setAttribute("aria-label", `Palavra ${wi + 1} da linha ${li + 1}`);
        inp.dataset.answer = core[2]; inp.style.width = Math.max(3, core[2].length + 1) + "ch";
        ln.append(inp);
        if (core[3]) ln.append(core[3]);
      });
      cz.appendChild(ln);
    });
    st.className = "status"; st.textContent = hidden.size + " lacunas para preencher.";
  }
  function check() {
    const ins = [...host.querySelectorAll("#cloze input")];
    let ok = 0;
    ins.forEach((i) => { const r = norm(i.value) === norm(i.dataset.answer); i.classList.toggle("ok", r); i.classList.toggle("bad", !r); if (r) ok++; });
    if (ok === ins.length) { st.className = "status good"; st.textContent = level < 4 ? `Acertou todas (${ok}/${ins.length}). Pode subir para o nível ${level + 1}.` : `Acertou todas no nível máximo. Agora faça a Prova.`; }
    else { st.className = "status"; st.textContent = `Acertou ${ok} de ${ins.length}. Corrija as vermelhas ou toque em Mostrar respostas.`; }
  }
  host.querySelectorAll("[data-l]").forEach((b) => b.addEventListener("click", () => { level = Number(b.dataset.l); ls.set("cpor-level", String(level)); draw(); }));
  $("#ck").addEventListener("click", check);
  $("#nw").addEventListener("click", draw);
  $("#sh").addEventListener("click", () => { host.querySelectorAll("#cloze input").forEach((i) => { if (norm(i.value) !== norm(i.dataset.answer)) { i.value = i.dataset.answer; i.classList.add("bad"); i.classList.remove("ok"); } }); st.className = "status"; st.textContent = "Respostas em vermelho. Leia em voz alta e sorteie outras palavras."; });
  $("#cloze").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
    e.preventDefault();
    const ins = [...host.querySelectorAll("#cloze input")], k = ins.indexOf(e.target);
    if (k < ins.length - 1) ins[k + 1].focus(); else check();
  });
  draw();
}
function diffWords(expected, typed) {
  const E = expected.map(norm), T = typed.map(norm), n = E.length, m = T.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = E[i] === T[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && E[i] === T[j]) { ops.push({ k: "ok", w: expected[i] }); i++; j++; }
    else if (j < m && (i >= n || dp[i][j + 1] > dp[i + 1][j])) { ops.push({ k: "extra", w: typed[j] }); j++; }
    else { ops.push({ k: "miss", w: expected[i] }); i++; }
  }
  return { ops, score: n ? dp[0][0] / n : 0 };
}
function textProva(m, host) {
  const p = P(m.id);
  host.innerHTML = `<p class="intro">Escreva o texto inteiro de memória. Maiúsculas, acentos e pontuação não contam: valem as palavras e a ordem.</p>
    <textarea id="pv" placeholder="Escreva aqui…" spellcheck="false" autocomplete="off"></textarea>
    <div class="row"><button class="btn primary" id="pc">Conferir</button><button class="btn" id="pl">Apagar e tentar de novo</button></div>
    <div class="card" id="pr" hidden>
      <div class="spread"><div class="big" id="ps"></div><span class="status" id="pb"></span></div>
      <div class="status" id="pm"></div><div class="diff" id="pd"></div>
      <div class="legend"><span><span class="w-ok">verde</span> = certo</span><span><span class="w-miss">vermelho</span> = faltou ou errou</span><span><span class="w-extra">riscado</span> = palavra a mais</span></div>
    </div>`;
  $("#pc").addEventListener("click", () => {
    const expected = m.texto.linhas.join(" ").split(/\s+/).filter((w) => norm(w));
    const typed = $("#pv").value.split(/\s+/).filter((w) => norm(w));
    const { ops, score } = diffWords(expected, typed);
    const miss = ops.filter((o) => o.k === "miss").length, extra = ops.filter((o) => o.k === "extra").length;
    const pct = Math.round(score * 100);
    $("#pd").innerHTML = ops.map((o) => `<span class="w-${o.k}">${esc(o.w)}</span>`).join(" ");
    $("#ps").innerHTML = `${pct}%<small>${expected.length - miss}/${expected.length} palavras</small>`;
    if (typed.length) { p.prova.last = pct; p.prova.best = Math.max(pct, p.prova.best || 0); p.prova.date = today(); save(m.id); }
    $("#pb").textContent = p.prova.best != null ? "Melhor: " + p.prova.best + "%" : "";
    const msg = $("#pm");
    if (pct === 100 && !extra) { msg.className = "status good"; msg.textContent = "Perfeito. Repita amanhã, daqui a 3 dias e daqui a 7 dias."; }
    else if (!typed.length) { msg.className = "status"; msg.textContent = "Escreva o texto no campo acima e toque em Conferir."; }
    else { msg.className = "status"; msg.textContent = `Faltaram ou erraram ${miss} palavra(s)` + (extra ? ` e sobraram ${extra}` : "") + ". Estude os trechos em vermelho e tente de novo."; }
    $("#pr").hidden = false;
  });
  $("#pl").addEventListener("click", () => { $("#pv").value = ""; $("#pr").hidden = true; $("#pv").focus(); });
}

/* ================= Início ================= */
route();
connect();
