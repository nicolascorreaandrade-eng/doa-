const CATEGORIAS = ['Móveis', 'Roupas', 'Eletrônicos', 'Livros', 'Brinquedos', 'Utensílios', 'Outros'];
const ESTADOS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const $ = s => document.querySelector(s);

// ---------- Conexão com o Supabase ----------
let sb = null;
let motivoConfig = '';
if (typeof SUPABASE_URL === 'undefined') motivoConfig = 'O arquivo config.js não foi encontrado no site.';
else if (SUPABASE_URL.startsWith('COLE_') || SUPABASE_ANON_KEY.startsWith('COLE_')) motivoConfig = 'O config.js ainda está com os textos de exemplo (COLE_AQUI...).';
else {
  try { sb = supabase.createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim()); }
  catch (e) { motivoConfig = typeof supabase === 'undefined' ? 'A biblioteca do Supabase não carregou (internet ou bloqueador).' : 'URL ou chave inválida no config.js. A URL deve ser tipo https://xxxx.supabase.co'; }
}
const configurado = !!sb;
let usuario = null; // { id, nome, numero, estado }

// ---------- Utilidades ----------
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const esc = t => { const d = document.createElement('div'); d.textContent = t ?? ''; return d.innerHTML; };
const fotoOk = f => /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(f || '');

const telas = ['inicio', 'perfil', 'cadastro', 'login', 'nova'];
function mostrar(nome) {
  telas.forEach(t => $('#tela-' + t).hidden = t !== nome);
  if (nome === 'inicio') carregar();
}

function opcoes(sel, lista, primeiro) {
  sel.innerHTML = (primeiro ? `<option value="">${primeiro}</option>` : '') + lista.map(x => `<option>${x}</option>`).join('');
}
opcoes($('#filtro-categoria'), CATEGORIAS, 'Todas as categorias');
opcoes($('#form-cadastro [name=estado]'), ESTADOS, 'Estado');
opcoes($('#form-nova [name=categoria]'), CATEGORIAS, 'Categoria');

function traduzir(m) {
  m = (m || '').toLowerCase();
  if (m.includes('already')) return 'Este e-mail já está cadastrado.';
  if (m.includes('rate limit')) return 'Limite de e-mails do Supabase atingido. Desligue "Confirm email" em Authentication > Providers > Email.';
  if (m.includes('database error')) return 'Banco não configurado: rode o supabase.sql inteiro no SQL Editor.';
  if (m.includes('not confirmed')) return 'Confirme seu e-mail antes de entrar (ou desligue "Confirm email" no Supabase).';
  if (m.includes('invalid login')) return 'E-mail ou senha incorretos.';
  if (m.includes('password')) return 'A senha precisa ter ao menos 6 caracteres.';
  if (m.includes('fetch')) return 'Não consegui falar com o Supabase. Confira a URL no config.js.';
  return m;
}

// ---------- Cabeçalho e início ----------
function cabecalho() {
  const a = $('#area-perfil');
  if (usuario) {
    a.innerHTML = `<button class="btn link" id="ir-perfil">👤 ${esc(usuario.nome.split(' ')[0])}</button>`;
    $('#ir-perfil').onclick = abrirPerfil;
  } else {
    a.innerHTML = `<button class="btn link" id="ir-login">Entrar</button><button class="btn link" id="ir-cadastro">Cadastrar</button>`;
    $('#ir-login').onclick = () => mostrar('login');
    $('#ir-cadastro').onclick = () => mostrar('cadastro');
  }
  $('#btn-nova').hidden = !usuario;
  $('#aviso-login').hidden = !!usuario;
}

async function iniciar() {
  usuario = null;
  let problema = '';
  cabecalho(); // mostra Entrar/Cadastrar já, antes de falar com o servidor
  if (configurado) {
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (session) {
        const { data, error } = await sb.from('perfis').select('*').eq('id', session.user.id).single();
        usuario = data;
        if (error || !data) {
          problema = 'Login feito, mas o perfil não foi encontrado. Rode o supabase.sql inteiro e crie a conta de novo com outro e-mail.';
          await sb.auth.signOut();
        }
      }
    } catch (e) { problema = 'Não consegui falar com o Supabase. Confira o config.js.'; }
  }
  cabecalho();
  if (problema) { $('#aviso-login').textContent = '⚠️ ' + problema; $('#aviso-login').hidden = false; }
  mostrar('inicio');
}

function cartao(d, minha) {
  const foto = fotoOk(d.foto) ? `<img src="${d.foto}" alt="">` : `<img alt="">`;
  let tel = (d.doador_numero || '').replace(/\D/g, '');
  if (tel.length <= 11) tel = '55' + tel;
  const extra = minha
    ? (d.doado ? '<p><small>✔ Já doado</small></p>' : `<button class="btn" data-doado="${Number(d.id)}">Doado</button>`)
    : `<p><small>Doador: ${esc(d.doador_nome)}</small></p><a class="btn sec" target="_blank" rel="noopener" href="https://wa.me/${tel}">Quero receber</a>`;
  return `<div class="card">${foto}<h3>${esc(d.nome)}</h3><p>${esc(d.descricao)}</p><p><small>${esc(d.categoria)} • ${esc(d.endereco)}</small></p>${extra}</div>`;
}

// Consulta: só não doadas (o banco já limita ao seu estado)
function consulta(campos) {
  let q = sb.from('doacoes').select(campos).eq('doado', false);
  const texto = norm($('#busca').value).replace(/[,()"%*\\_]/g, '');
  const cat = $('#filtro-categoria').value;
  if (texto) q = q.or(`nome_busca.ilike.${texto}%,nome_busca.ilike."% ${texto}%"`);
  if (cat) q = q.eq('categoria', cat);
  return q;
}

let seqLista = 0;
async function carregar() {
  const minha = ++seqLista;
  if (!usuario) { $('#lista').innerHTML = ''; return; }
  const { data, error } = await consulta('id,nome,descricao,categoria,endereco,foto,doador_nome,doador_numero').order('id', { ascending: false }).limit(60);
  if (minha !== seqLista) return; // chegou uma busca mais nova
  if (error) { $('#lista').innerHTML = '<p>Erro ao carregar as doações.</p>'; return; }
  $('#lista').innerHTML = data.length ? data.map(d => cartao(d, false)).join('') : '<p>Nenhuma doação encontrada no seu estado.</p>';
}

// ---------- Busca com sugestões ----------
let timer, seqSug = 0;
$('#busca').addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const ul = $('#sugestoes'), minha = ++seqSug;
    if (!usuario || !$('#busca').value.trim()) { ul.hidden = true; carregar(); return; }
    const { data } = await consulta('nome').limit(20);
    if (minha !== seqSug) return;
    const nomes = [...new Set((data || []).map(r => r.nome))].slice(0, 6);
    ul.innerHTML = nomes.map(n => `<li>${esc(n)}</li>`).join('');
    ul.hidden = !nomes.length;
    carregar();
  }, 200);
});
$('#sugestoes').addEventListener('click', e => {
  if (e.target.tagName !== 'LI') return;
  $('#busca').value = e.target.textContent;
  $('#sugestoes').hidden = true;
  carregar();
});
document.addEventListener('click', e => { if (!e.target.closest('.busca-box')) $('#sugestoes').hidden = true; });
$('#filtro-categoria').onchange = carregar;
$('#logo').onclick = () => mostrar('inicio');
$('#btn-nova').onclick = () => mostrar('nova');

// ---------- Perfil ----------
function abrirPerfil() {
  $('#p-nome').textContent = usuario.nome;
  $('#p-numero').textContent = '📱 ' + usuario.numero;
  $('#lista-minhas').innerHTML = '';
  mostrar('perfil');
}
$('#btn-minhas').onclick = async () => {
  const { data } = await sb.from('doacoes').select('id,nome,descricao,categoria,endereco,foto,doado').eq('usuario_id', usuario.id).order('id', { ascending: false });
  $('#lista-minhas').innerHTML = data?.length ? data.map(d => cartao(d, true)).join('') : '<p>Você ainda não publicou doações.</p>';
};
$('#lista-minhas').addEventListener('click', async e => {
  const id = e.target.dataset.doado;
  if (!id) return;
  await sb.from('doacoes').update({ doado: true }).eq('id', id);
  $('#btn-minhas').click();
});
$('#btn-sair').onclick = async () => { await sb.auth.signOut(); iniciar(); };

// ---------- Formulários ----------
function formulario(sel, acao) {
  const f = $(sel);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const erro = f.querySelector('.erro'), botao = f.querySelector('button');
    erro.textContent = '';
    botao.disabled = true;
    try {
      if (!configurado) throw new Error('Não foi possível conectar: ' + motivoConfig);
      await acao(Object.fromEntries(new FormData(f)));
      f.reset();
    } catch (err) { erro.textContent = err.message; }
    botao.disabled = false;
  });
}

formulario('#form-cadastro', async d => {
  const { data, error } = await sb.auth.signUp({
    email: d.email.trim().toLowerCase(), password: d.senha,
    options: { data: { nome: d.nome.trim(), numero: d.numero.trim(), estado: d.estado } }
  });
  if (error) throw new Error(traduzir(error.message));
  if (!data.session) throw new Error('Cadastro feito! Confirme seu e-mail para entrar.');
  await iniciar();
});

formulario('#form-login', async d => {
  const { error } = await sb.auth.signInWithPassword({ email: d.email.trim().toLowerCase(), password: d.senha });
  if (error) throw new Error(traduzir(error.message));
  await iniciar();
});

// Foto reduzida no navegador (para o banco não ficar pesado)
function lerFoto(file) {
  return new Promise(res => {
    if (!file || !file.size) return res('');
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => res('');
    img.src = URL.createObjectURL(file);
  });
}

formulario('#form-nova', async d => {
  const foto = await lerFoto(d.foto);
  const { error } = await sb.from('doacoes').insert({ nome: d.nome.trim(), descricao: d.descricao.trim(), categoria: d.categoria, endereco: d.endereco.trim(), foto });
  if (error) throw new Error('Não foi possível publicar. Confira se fez login e se rodou o supabase.sql.');
  mostrar('inicio');
});

iniciar();
