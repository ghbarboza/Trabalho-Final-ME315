const $ = id => document.getElementById(id);
const sb = window.supabase ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
const retorno = location.origin + location.pathname;
let criando = false, recuperando = false, usuario = null;
let db = null, carregamento = null, avaliacao = null, pagina = 0;
let versao = 0;

// Login
function aviso(texto, erro = false) {
    $("authMsg").textContent = texto;
    $("authMsg").className = "msg" + (erro ? " erro" : "");
}
function modoLogin() {
    $("authTitulo").textContent = recuperando ? "Nova senha" : criando ? "Criar conta" : "Entrar";
    $("btnAuth").textContent = recuperando ? "Salvar senha" : criando ? "Criar conta" : "Entrar";
    $("btnToggle").textContent = criando ? "Já tenho conta" : "Criar conta";
    $("senha").autocomplete = criando || recuperando ? "new-password" : "current-password";
    $("btnToggle").disabled = recuperando;
    $("btnGoogle").disabled = recuperando;
    $("btnRecuperar").disabled = recuperando;
}
$("btnToggle").onclick = () => { criando = !criando; modoLogin(); aviso(""); };
async function autenticar() {
    if (!sb) return aviso("Não foi possível carregar o Supabase.", true);
    const email = $("email").value.trim(), password = $("senha").value;
    if ((!recuperando && !email) || !password) return aviso("Preencha os campos.", true);
    if ((criando || recuperando) && password.length < 6) return aviso("Use pelo menos 6 caracteres na senha.", true);
    $("btnAuth").disabled = true;
    try {
        if (recuperando) {
            const { error } = await sb.auth.updateUser({ password });
            if (error) throw error;
            recuperando = false; criando = false; modoLogin();
            const { data } = await sb.auth.getSession(); mostrarApp(data.session);
        } else if (criando) {
            const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: retorno } });
            if (error) throw error;
            if (!data.session) { criando = false; modoLogin(); aviso("Se o cadastro foi aceito, confira seu e-mail (inclusive spam) para confirmar a conta."); }
        } else {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) throw error;
        }
        $("senha").value = "";
    } catch (e) { aviso(e.message, true); }
    finally { $("btnAuth").disabled = false; }
}
$("btnAuth").onclick = autenticar;
$("senha").onkeydown = e => { if (e.key === "Enter") autenticar(); };
$("btnGoogle").onclick = async () => {
    if (!sb) return aviso("Supabase indisponível.", true);
    try {
        const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: retorno } });
        if (error) throw error;
    } catch (e) { aviso(e.message, true); }
};
$("btnRecuperar").onclick = async () => {
    if (!sb) return aviso("Supabase indisponível.", true);
    const email = $("email").value.trim();
    if (!email) return aviso("Informe seu e-mail.", true);
    try {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: retorno });
        if (error) throw error;
        aviso("Confira seu e-mail para redefinir a senha.");
    } catch (e) { aviso(e.message, true); }
};
$("btnLogout").onclick = async () => {
    if (!sb) return;
    const { error } = await sb.auth.signOut();
    if (error) alert(error.message);
};
function limparDados() {
    versao++; invalidar();
    $("docente").value = ""; $("anoFim").value = "2026";
    $("artigos").replaceChildren(); $("beneficios").replaceChildren(); $("historicoRows").replaceChildren();
    $("arquivo").value = ""; $("nomeArquivo").textContent = "XML, ZIP, CSV, Excel, JSON ou PDF";
    $("pdfTexto").value = ""; $("pdfBox").classList.add("hidden");
    for (const id of ["importMsg", "avaliacaoMsg", "salvarMsg", "historicoMsg", "sPeriodico"]) {
        if (id === "sPeriodico") $(id).value = ""; else $(id).textContent = "";
    }
    if (db) db.run("DELETE FROM ANALISE_ARTIGOS; DELETE FROM SIMULACOES; DELETE FROM ARTIGOS; DELETE FROM BENEFICIOS; DELETE FROM DOCENTES;");
}
function mostrarApp(session) {
    const id = session ? session.user.id : null;
    if (id !== usuario) { limparDados(); usuario = id; }
    const entrou = !!session && !recuperando;
    $("authView").classList.toggle("hidden", entrou);
    $("appView").classList.toggle("hidden", !entrou);
    if (entrou) carregarBanco().then(mostrarTela).catch(e => $("bancoMsg").textContent = e.message);
}
if (sb) {
    sb.auth.onAuthStateChange((evento, session) => {
        if (evento === "PASSWORD_RECOVERY") { recuperando = true; modoLogin(); }
        setTimeout(() => mostrarApp(session), 0);
    });
} else aviso("Não foi possível carregar o serviço de login.", true);

// Banco de dados
function consulta(sql, parametros = []) {
    const stmt = db.prepare(sql);
    const linhas = [];
    try { stmt.bind(parametros); while (stmt.step()) linhas.push(stmt.getAsObject()); }
    finally { stmt.free(); }
    return linhas;
}
async function carregarBanco() {
    if (db) return;
    if (!carregamento) carregamento = (async () => {
        $("bancoMsg").textContent = "Carregando rankings e consultas SQL...";
        const [base, script, SQL] = await Promise.all([
            fetch("./ranking.sqlite"), fetch("./banco.sql"),
            initSqlJs({ locateFile: arquivo => "https://cdn.jsdelivr.net/npm/sql.js@1.13.0/dist/" + arquivo })
        ]);
        if (!base.ok || !script.ok) throw Error("Não foi possível baixar ranking.sqlite ou banco.sql. Confira os arquivos no GitHub.");
        const banco = new SQL.Database(new Uint8Array(await base.arrayBuffer()));
        try { banco.run(await script.text()); } catch (e) { banco.close(); throw e; }
        db = banco;
        const anos = consulta("SELECT ANO FROM ANOS_RANKING ORDER BY ANO DESC");
        for (const id of ["fAno", "sAno"]) for (const a of anos) $(id).add(new Option(a.ANO, a.ANO));
        for (const a of consulta("SELECT DISTINCT AREA FROM RANKING ORDER BY AREA")) $("fArea").add(new Option(a.AREA, a.AREA));
        $("bancoMsg").textContent = "Banco disponível: " + anos.map(a => a.ANO).reverse().join(", ") + ".";
        $("btnAvaliar").disabled = false;
    })().catch(e => { carregamento = null; throw e; });
    return carregamento;
}

// Navegação
const telas = ["avaliacao", "rankings", "simulador", "historico"];
function mostrarTela() {
    const atual = telas.includes(location.hash.slice(1)) ? location.hash.slice(1) : "avaliacao";
    telas.forEach(t => $("view-" + t).classList.toggle("hidden", t !== atual));
    document.querySelectorAll(".tabbar a").forEach(a => a.classList.toggle("active", a.dataset.view === atual));
    if (!usuario || recuperando) return;
    if (atual === "rankings" && db) mostrarRanking();
    if (atual === "simulador" && db) mostrarMeta();
    if (atual === "historico") carregarHistorico();
}
window.addEventListener("hashchange", mostrarTela);
function numero(n) { return n == null ? "—" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 4 }); }
function tabela(id, linhas, colunas, vazio = "Nenhum resultado.") {
    const corpo = $(id); corpo.replaceChildren();
    for (const linha of linhas) {
        const tr = corpo.insertRow();
        for (const valor of linha) tr.insertCell().textContent = valor == null ? "—" : valor;
    }
    if (!linhas.length) { const td = corpo.insertRow().insertCell(); td.colSpan = colunas; td.className = "vazio"; td.textContent = vazio; }
}
function invalidar() {
    avaliacao = null;
    $("nota").textContent = "–"; $("situacao").textContent = "–"; $("resumo").textContent = "";
    tabela("resultadoArtigos", [], 7, "Calcule a avaliação."); tabela("sugestoes", [], 3);
    $("metaMsg").textContent = "Nenhuma avaliação calculada."; $("simMsg").textContent = "";
    $("sEscolha").replaceChildren(); $("salvarMsg").textContent = "";
    for (const id of ["btnPDF", "btnCSV", "btnExcel", "btnJSON", "btnSalvar", "btnSimular"]) $(id).disabled = true;
}
for (const id of ["docente", "anoFim", "artigos", "beneficios"]) $(id).addEventListener("input", invalidar);

// Entrada dos artigos
function campo(valor, tipo = "text") { const input = document.createElement("input"); input.type = tipo; input.value = valor == null ? "" : valor; return input; }
function adicionarArtigo(a = {}) {
    const tr = $("artigos").insertRow();
    const campos = [campo(a.titulo), campo(a.ano, "number"), campo(a.issn), campo(a.periodico), campo(a.sourceid), campo(a.data_publicacao, "date")];
    for (const c of campos) tr.insertCell().append(c);
    const botao = document.createElement("button"); botao.type = "button"; botao.className = "btn btn-secondary"; botao.textContent = "Remover";
    botao.onclick = () => { tr.remove(); invalidar(); }; tr.insertCell().append(botao);
}
$("btnArtigo").onclick = () => { adicionarArtigo(); invalidar(); };
$("btnBeneficio").onclick = () => {
    const div = document.createElement("div"); div.className = "form-group";
    const tipo = document.createElement("select");
    for (const [v, n] of [["MATERNIDADE","Maternidade"],["PATERNIDADE","Paternidade"],["MEDICA","Licença médica"],["PCD","Docente PCD"],["CUIDADOR_PCD","Cuidador de PCD"]]) tipo.add(new Option(n,v));
    const dias = campo("", "number"); dias.min = "0"; dias.placeholder = "Dias adicionais"; dias.disabled = true;
    tipo.onchange = () => { dias.disabled = ["MATERNIDADE", "PATERNIDADE"].includes(tipo.value); if (dias.disabled) dias.value = ""; invalidar(); };
    const remover = document.createElement("button"); remover.type = "button"; remover.className = "btn btn-secondary"; remover.textContent = "Remover"; remover.onclick = () => { div.remove(); invalidar(); };
    div.append(tipo, dias, remover); $("beneficios").append(div); invalidar();
};
function textoArquivo(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 255 && b[1] === 254) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 254 && b[1] === 255) return new TextDecoder("utf-16be").decode(b);
    const inicio = new TextDecoder("ascii").decode(b.slice(0, 300));
    if (/encoding\s*=\s*["'](?:ISO-8859-1|windows-1252)["']/i.test(inicio)) return new TextDecoder("windows-1252").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); }
    catch { return new TextDecoder("windows-1252").decode(b); }
}
function lerLattes(texto) {
    const doc = new DOMParser().parseFromString(texto, "application/xml");
    if (doc.querySelector("parsererror")) throw Error("XML inválido.");
    if (!doc.querySelector("CURRICULO-VITAE")) throw Error("XML não reconhecido como Currículo Lattes.");
    const nome = doc.querySelector("DADOS-GERAIS")?.getAttribute("NOME-COMPLETO") || "";
    const artigos = [];
    for (const no of doc.querySelectorAll("ARTIGO-PUBLICADO")) {
        const b = no.querySelector("DADOS-BASICOS-DO-ARTIGO"), d = no.querySelector("DETALHAMENTO-DO-ARTIGO");
        artigos.push({ titulo: b?.getAttribute("TITULO-DO-ARTIGO"), ano: b?.getAttribute("ANO-DO-ARTIGO"), issn: d?.getAttribute("ISSN"), periodico: d?.getAttribute("TITULO-DO-PERIODICO-OU-REVISTA") });
    }
    return { nome, artigos };
}
function normalizarLinha(a) {
    const campos = Object.create(null);
    for (const chave of Object.keys(a)) campos[chave.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "_")] = a[chave];
    return { titulo: campos.titulo || campos.title || campos.artigo || "", ano: campos.ano || campos.year || "", issn: campos.issn || "", periodico: campos.periodico || campos.revista || "", sourceid: campos.sourceid || "", data_publicacao: campos.data_publicacao || "" };
}
async function lerArquivo(f) {
    const ext = f.name.split(".").pop().toLowerCase();
    if (f.size > 20 * 1024 * 1024) throw Error("Arquivo maior que 20 MB.");
    const bytes = await f.arrayBuffer();
    if (ext === "xml") return lerLattes(textoArquivo(bytes));
    if (ext === "zip") {
        const zip = await JSZip.loadAsync(bytes);
        const xmls = Object.values(zip.files).filter(x => !x.dir && /\.xml$/i.test(x.name) && !x.name.includes("__MACOSX/"));
        if (xmls.length !== 1) throw Error("O ZIP deve conter exatamente um XML Lattes. Extraia e selecione o XML desejado.");
        const dados = await xmls[0].async("uint8array");
        if (dados.length > 20 * 1024 * 1024) throw Error("XML descompactado maior que 20 MB.");
        return lerLattes(textoArquivo(dados));
    }
    if (ext === "csv") {
        const r = Papa.parse(textoArquivo(bytes), { header: true, skipEmptyLines: "greedy" });
        if (r.errors.some(e => e.type !== "Delimiter")) throw Error("CSV inválido. Use o modelo do site.");
        return { artigos: r.data.map(normalizarLinha) };
    }
    if (ext === "xlsx" || ext === "xls") {
        const livro = XLSX.read(bytes, { type: "array" });
        return { artigos: XLSX.utils.sheet_to_json(livro.Sheets[livro.SheetNames.includes("Artigos") ? "Artigos" : livro.SheetNames[0]], { defval: "", raw: false }).map(normalizarLinha) };
    }
    if (ext === "json") {
        const d = JSON.parse(textoArquivo(bytes));
        const artigos = Array.isArray(d) ? d : d.artigos;
        if (!Array.isArray(artigos)) throw Error("JSON deve conter uma lista de artigos ou a chave artigos.");
        return { nome: d.nome || d.resumo?.NOME, artigos: artigos.map(normalizarLinha) };
    }
    if (ext === "pdf") {
        const pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
        const partes = [];
        try {
            for (let i = 1; i <= Math.min(pdf.numPages, 100); i++) {
                const pag = await pdf.getPage(i); const c = await pag.getTextContent(); partes.push(c.items.map(x => x.str + (x.hasEOL ? "\n" : " ")).join(""));
            }
            return { pdf: partes.join("\n\n"), paginas: pdf.numPages };
        } finally { await pdf.destroy(); }
    }
    throw Error("Formato não suportado.");
}
$("arquivo").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const v = ++versao; invalidar(); $("nomeArquivo").textContent = f.name; $("importMsg").textContent = "Lendo arquivo...";
    $("artigos").replaceChildren(); $("pdfBox").classList.add("hidden"); $("pdfTexto").value = "";
    $("btnAvaliar").disabled = true;
    try {
        const dados = await lerArquivo(f); if (v !== versao || !usuario) return;
        $("pdfBox").classList.toggle("hidden", dados.pdf === undefined);
        if (dados.pdf !== undefined) {
            $("artigos").replaceChildren();
            $("pdfTexto").value = dados.pdf;
            $("importMsg").textContent = dados.pdf.trim() ? "Texto extraído de até 100 páginas. Adicione os artigos manualmente abaixo." : "Nenhum texto encontrado. PDF digitalizado: use XML/CSV ou digite os artigos.";
            return;
        }
        if (dados.artigos.length > 2000) throw Error("Limite de 2.000 artigos por avaliação.");
        $("artigos").replaceChildren();
        if (dados.nome) $("docente").value = dados.nome;
        for (const a of dados.artigos) adicionarArtigo(a);
        $("importMsg").textContent = dados.artigos.length + " artigos importados. Confira antes de calcular.";
    } catch (e) { if (v === versao) $("importMsg").textContent = e.message; }
    finally { if (v === versao) $("btnAvaliar").disabled = !db; }
};

// Avaliação em SQL
function inteiro(valor, nome, min, max) {
    const n = Number(valor);
    if (valor === "" || !Number.isSafeInteger(n) || n < min || n > max) throw Error(nome + " inválido.");
    return n;
}
function lerArtigos() {
    const artigos = [];
    for (const tr of $("artigos").rows) {
        const [titulo, ano, issn, periodico, sourceid, data] = [...tr.querySelectorAll("input")].map(x => x.value.trim());
        if (![titulo, ano, issn, periodico, sourceid, data].some(Boolean)) continue;
        if (!titulo) throw Error("Preencha o título de cada artigo.");
        const y = inteiro(ano, "Ano do artigo", 1900, 2100);
        if (data && Number(data.slice(0, 4)) !== y) throw Error("A data de publicação deve corresponder ao ano do artigo.");
        artigos.push([titulo, y, issn || null, periodico || null, sourceid ? inteiro(sourceid, "Sourceid", 1, Number.MAX_SAFE_INTEGER) : null, data || null]);
    }
    return artigos;
}
function calcular() {
    if (!db || !usuario) return;
    invalidar(); $("avaliacaoMsg").textContent = "";
    try {
        const nome = $("docente").value.trim(); if (!nome) throw Error("Informe o nome do docente.");
        const fim = inteiro($("anoFim").value, "Ano final", 1900, 2100);
        const artigos = lerArtigos();
        if (!artigos.length && !confirm("Calcular com zero artigos?")) return;
        const beneficios = [...$("beneficios").children].map(div => {
            const tipo = div.querySelector("select").value, valor = div.querySelector("input").value;
            return [tipo, valor === "" ? null : inteiro(valor, "Dias do benefício", 0, 36525)];
        });
        db.run("BEGIN");
        try {
            db.run("DELETE FROM ANALISE_ARTIGOS; DELETE FROM SIMULACOES; DELETE FROM ARTIGOS; DELETE FROM BENEFICIOS; DELETE FROM DOCENTES;");
            db.run("INSERT INTO DOCENTES VALUES (1, ?, ?, ?)", [nome, fim - 3, fim]);
            for (const b of beneficios) db.run("INSERT INTO BENEFICIOS(ID_DOCENTE,TIPO,DIAS) VALUES (1,?,?)", b);
            for (const a of artigos) db.run("INSERT INTO ARTIGOS(ID_DOCENTE,TITULO,ANO,ISSN,REVISTA,SOURCEID,DATA_PUBLICACAO) VALUES (1,?,?,?,?,?,?)", a);
            db.run("INSERT INTO ANALISE_ARTIGOS SELECT * FROM CALCULO_ARTIGOS");
            db.run("COMMIT");
        } catch (e) { db.run("ROLLBACK"); throw e; }
        const r = consulta("SELECT * FROM RESULTADO WHERE ID_DOCENTE = 1")[0];
        const relatorio = consulta("SELECT * FROM RELATORIO_ARTIGOS WHERE ID_DOCENTE = 1 ORDER BY POS IS NULL, POS, ANO DESC, ID_ARTIGO");
        avaliacao = { resumo: r, artigos: relatorio, ativa: true };
        exibirResultado();
        if (location.hash === "#simulador") mostrarMeta();
        $("avaliacaoMsg").textContent = "Avaliação concluída.";
    } catch (e) { $("avaliacaoMsg").textContent = e.message; }
}
$("btnAvaliar").onclick = calcular;
function exibirResultado() {
    const r = avaliacao.resumo;
    $("nota").textContent = numero(r.PONTUACAO); $("situacao").textContent = r.SITUACAO;
    $("resumo").textContent = `${r.NOME} | Período: ${r.DATA_INICIO} a ${r.DATA_FIM} | ${r.QTD_ARTIGOS} artigos contados | Faltam ${numero(r.PONTOS_FALTANTES)} pontos | ${r.ANOS_FALTANTES} anos sem ranking próprio (utilizado o mais recente), ${r.ANOS_EM_REVISAO} anos em revisão, ${r.ARTIGOS_PENDENTES} artigos pendentes, ${r.BENEFICIOS_PENDENTES} benefícios pendentes.` + (avaliacao.ativa ? "" : " Avaliação histórica (somente leitura).");
    tabela("resultadoArtigos", avaliacao.artigos.map(a => [a.TITULO,a.ANO,a.ANO_RANKING ?? a.ANO,a.PERIODICO,numero(a.PERCENTIL),a.POS,a.SITUACAO]), 7);
    for (const id of ["btnPDF", "btnCSV", "btnExcel", "btnJSON"]) $(id).disabled = false;
    $("btnSalvar").disabled = !avaliacao.ativa;
}

// Rankings
function mostrarRanking() {
    const ano = Number($("fAno").value), area = $("fArea").value, busca = $("fBusca").value.trim();
    const linhas = consulta(`SELECT * FROM CONSULTA_RANKING WHERE ANO = ? AND (? = '' OR AREA = ?)
        AND (TITLE LIKE '%' || ? || '%' OR REPLACE(ISSN,'-','') LIKE '%' || REPLACE(?,'-','') || '%')
        ORDER BY AREA, RANK, SOURCEID LIMIT 101 OFFSET ?`, [ano, area, area, busca, busca, pagina * 100]);
    tabela("rankingRows", linhas.slice(0,100).map(r => [r.AREA,r.RANK,r.TITLE,r.ISSN,numero(r.SJR),numero(r.P)]), 6);
    $("rankingMsg").textContent = "Página " + (pagina + 1);
    $("prevRanking").disabled = pagina === 0; $("nextRanking").disabled = linhas.length <= 100;
}
for (const id of ["fArea","fAno","fBusca"]) $(id).addEventListener("input", () => { pagina = 0; if (db) mostrarRanking(); });
$("prevRanking").onclick = () => { if (pagina > 0) { pagina--; mostrarRanking(); } };
$("nextRanking").onclick = () => { pagina++; mostrarRanking(); };

// Simulador
function mostrarMeta() {
    if (!avaliacao || !avaliacao.ativa) { $("metaMsg").textContent = "Faça uma nova avaliação para simular."; $("btnSimular").disabled = true; tabela("sugestoes", [], 3); return; }
    const m = consulta("SELECT * FROM META_NOVO_ARTIGO WHERE ID_DOCENTE = 1")[0];
    $("metaMsg").textContent = m.CENARIO + (m.P_MINIMO == null ? "" : " | Percentil mínimo: " + numero(m.P_MINIMO)) + (m.SITUACAO_AVALIACAO === "INCONCLUSIVO" ? " | Avaliação parcial." : "");
    const linhas = consulta("SELECT * FROM REVISTAS_SUGERIDAS WHERE ID_DOCENTE = 1 AND ANO = ? ORDER BY PERCENTIL, PERIODICO LIMIT 30", [Number($("sAno").value)]);
    tabela("sugestoes", linhas.map(r => [r.PERIODICO,numero(r.PERCENTIL),r.SOURCEID]), 3);
}
$("sAno").onchange = () => { $("sEscolha").replaceChildren(); $("btnSimular").disabled = true; $("simMsg").textContent = ""; if (db) mostrarMeta(); };
function buscarRevista() {
    $("sEscolha").replaceChildren();
    $("btnSimular").disabled = true;
    if (!db) { $("simMsg").textContent = "Aguarde o carregamento do banco."; return; }
    const ano = Number($("sAno").value), busca = $("sPeriodico").value.trim();
    if (!busca) { $("simMsg").textContent = "Informe o nome, ISSN ou Sourceid do periódico."; return; }
    try {
        const linhas = consulta(`SELECT SOURCEID, PERIODICO, MAX(P) AS P FROM CONSULTA_PERIODICOS
            WHERE ANO = ? AND (PERIODICO LIKE '%' || ? || '%' OR REPLACE(ISSN,'-','') LIKE '%' || REPLACE(?,'-','') || '%' OR SOURCEID = ?)
            GROUP BY SOURCEID, PERIODICO ORDER BY PERIODICO LIMIT 100`, [ano,busca,busca,busca]);
        for (const r of linhas) $("sEscolha").add(new Option(r.PERIODICO + " (" + numero(r.P) + ")", r.SOURCEID));
        $("btnSimular").disabled = !linhas.length || !avaliacao?.ativa;
        $("simMsg").textContent = !linhas.length ? "Nenhum periódico encontrado." :
            linhas.length + " resultado(s). " + (avaliacao?.ativa ? "Selecione o periódico e clique em Simular." : "Faça uma avaliação para calcular a simulação.");
    } catch (e) { $("simMsg").textContent = "Erro na busca: " + e.message; }
}
$("btnBuscarRevista").onclick = buscarRevista;
$("sPeriodico").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); buscarRevista(); } });
$("sPeriodico").addEventListener("input", () => { $("sEscolha").replaceChildren(); $("btnSimular").disabled = true; $("simMsg").textContent = ""; });
$("btnSimular").onclick = () => {
    if (!avaliacao?.ativa || !$("sEscolha").value) return;
    try {
        db.run("DELETE FROM SIMULACOES");
        db.run("INSERT INTO SIMULACOES VALUES (1,1,?,?)", [Number($("sEscolha").value),Number($("sAno").value)]);
        const r = consulta("SELECT * FROM RESULTADO_SIMULACAO WHERE ID_SIMULACAO = 1")[0];
        $("simMsg").textContent = `Atual: ${numero(r.PONTUACAO_ATUAL)} | Simulada: ${numero(r.PONTUACAO_SIMULADA)} | Faltam: ${numero(r.PONTOS_FALTANTES)} | ${r.SITUACAO}. Projeção hipotética.`;
    } catch (e) { $("simMsg").textContent = e.message; }
};

// Exportação
function baixar(nome, texto, tipo) {
    const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
    const a = document.createElement("a"); a.href = url; a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$("btnModelo").onclick = () => baixar("modelo.csv", "\uFEFFtitulo;ano;issn;periodico;sourceid;data_publicacao\nExemplo;2025;0028-0836;Nature;;\n", "text/csv;charset=utf-8");
function dadosExportacao() {
    const r = avaliacao.resumo;
    return avaliacao.artigos.map(a => ({ ...a, DOCENTE:r.NOME, DATA_INICIO:r.DATA_INICIO, DATA_FIM:r.DATA_FIM, PONTUACAO_TOTAL:r.PONTUACAO, RESULTADO:r.SITUACAO }));
}
function seguroPlanilha(linhas) {
    return linhas.map(l => Object.fromEntries(Object.entries(l).map(([k,v]) => [k, typeof v === "string" && /^[\s]*[=+\-@]/.test(v) ? "'" + v : v])));
}
$("btnCSV").onclick = () => { if (avaliacao) baixar("avaliacao.csv", "\uFEFF" + Papa.unparse(seguroPlanilha(dadosExportacao().length ? dadosExportacao() : [avaliacao.resumo]), { delimiter:";" }), "text/csv;charset=utf-8"); };
$("btnJSON").onclick = () => { if (avaliacao) baixar("avaliacao.json", JSON.stringify({ resumo:avaliacao.resumo, artigos:avaliacao.artigos }, null, 2), "application/json"); };
$("btnExcel").onclick = () => {
    if (!avaliacao) return;
    const livro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(livro, XLSX.utils.json_to_sheet(seguroPlanilha([avaliacao.resumo])), "Resumo");
    XLSX.utils.book_append_sheet(livro, XLSX.utils.json_to_sheet(seguroPlanilha(avaliacao.artigos)), "Artigos");
    XLSX.writeFile(livro, "avaliacao.xlsx");
};
$("btnPDF").onclick = () => {
    if (!avaliacao) return;
    const w = window.open("", "_blank"); if (!w) return alert("Permita pop-ups para imprimir o relatório.");
    const doc = w.document; doc.title = "Avaliação ME315";
    const h = doc.createElement("h1"); h.textContent = "Relatório de credenciamento";
    const resumo = doc.createElement("p"); resumo.textContent = $("resumo").textContent + " | Resultado: " + avaliacao.resumo.SITUACAO + " | Pontuação: " + numero(avaliacao.resumo.PONTUACAO);
    const t = $("resultadoArtigos").closest("table").cloneNode(true); t.border = "1"; doc.body.append(h,resumo,t);
    w.focus(); w.print();
};

// Histórico na nuvem
$("btnSalvar").onclick = async () => {
    if (!avaliacao?.ativa || !usuario) return;
    const id = usuario, dados = avaliacao;
    $("btnSalvar").disabled = true;
    try {
        const { error } = await sb.from("historico_avaliacoes").insert({ user_id:id, resumo:dados.resumo, artigos:dados.artigos });
        if (error) throw error;
        if (usuario === id) $("salvarMsg").textContent = "Avaliação salva no histórico.";
    } catch (e) { if (usuario === id) $("salvarMsg").textContent = "Não foi possível salvar: " + e.message; }
    finally { if (usuario === id && avaliacao === dados) $("btnSalvar").disabled = false; }
};
async function carregarHistorico() {
    if (!sb || !usuario) return;
    const id = usuario; $("historicoMsg").textContent = "Carregando...";
    try {
        const { data, error } = await sb.from("historico_avaliacoes").select("id,created_at,resumo,artigos").eq("user_id", id).order("created_at", { ascending:false }).limit(100);
        if (error) throw error; if (usuario !== id) return;
        const corpo = $("historicoRows"); corpo.replaceChildren();
        for (const item of data) {
            const tr = corpo.insertRow();
            for (const v of [new Date(item.created_at).toLocaleString("pt-BR"),item.resumo.NOME,numero(item.resumo.PONTUACAO),item.resumo.SITUACAO]) tr.insertCell().textContent = v;
            const td = tr.insertCell();
            const abrir = document.createElement("button"); abrir.className = "btn btn-secondary"; abrir.textContent = "Abrir";
            abrir.onclick = () => { invalidar(); avaliacao = { resumo:item.resumo, artigos:item.artigos, ativa:false }; exibirResultado(); location.hash = "avaliacao"; };
            const excluir = document.createElement("button"); excluir.className = "btn btn-secondary"; excluir.textContent = "Excluir";
            excluir.onclick = async () => { if (usuario !== id || !confirm("Excluir esta avaliação do histórico?")) return; const { error } = await sb.from("historico_avaliacoes").delete().eq("id",item.id).eq("user_id",id); if (error) $("historicoMsg").textContent = error.message; else carregarHistorico(); };
            td.append(abrir,excluir);
        }
        $("historicoMsg").textContent = data.length ? `${data.length} avaliações recentes.` : "Nenhuma avaliação salva.";
    } catch (e) { if (usuario === id) $("historicoMsg").textContent = "Histórico indisponível: " + e.message; }
}
$("btnAtualizarHistorico").onclick = carregarHistorico;
invalidar(); mostrarTela();
