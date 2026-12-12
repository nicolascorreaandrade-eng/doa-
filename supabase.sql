-- Rode este arquivo inteiro no Supabase: SQL Editor > New query > Run
-- Pode rodar mais de uma vez sem dar erro.
create extension if not exists unaccent with schema extensions;

-- PERFIS (dados extras do usuário; e-mail e senha ficam no login do Supabase)
create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  numero text not null,
  estado text not null check (estado in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'))
);

create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into perfis (id, nome, numero, estado)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'nome', ''),
          coalesce(new.raw_user_meta_data->>'numero', ''),
          upper(coalesce(new.raw_user_meta_data->>'estado', '')));
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users
for each row execute function public.novo_usuario();

-- DOAÇÕES
create table if not exists public.doacoes (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  nome text not null,
  nome_busca text not null,
  descricao text,
  categoria text not null,
  endereco text not null,
  foto text,
  estado text not null,
  doador_nome text not null,
  doador_numero text not null,
  doado boolean not null default false,
  criado_em timestamptz not null default now()
);
create index if not exists idx_doacoes_busca on public.doacoes (estado, doado, nome_busca);

-- Limites e segurança dos campos (foto só pode ser JPEG em base64)
alter table public.doacoes drop constraint if exists doacoes_limites;
alter table public.doacoes add constraint doacoes_limites check (
  char_length(nome) <= 100
  and char_length(coalesce(descricao, '')) <= 1000
  and char_length(endereco) <= 200
  and (foto is null or foto = '' or (length(foto) < 500000 and foto ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'))
) not valid;

-- Estado do usuário logado
create or replace function public.meu_estado() returns text
language sql stable security definer set search_path = public as $$
  select estado from perfis where id = auth.uid()
$$;

-- Preenche os campos sensíveis no servidor (o usuário não consegue burlar)
create or replace function public.preparar_doacao() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare p perfis;
begin
  if tg_op = 'INSERT' then
    select * into p from perfis where id = auth.uid();
    new.usuario_id := auth.uid();
    new.estado := p.estado;
    new.doador_nome := p.nome;
    new.doador_numero := p.numero;
    new.doado := false;
    new.nome_busca := lower(unaccent(new.nome));
  else -- só "doado" pode mudar
    new.usuario_id := old.usuario_id;
    new.nome := old.nome;
    new.nome_busca := old.nome_busca;
    new.descricao := old.descricao;
    new.categoria := old.categoria;
    new.endereco := old.endereco;
    new.foto := old.foto;
    new.estado := old.estado;
    new.doador_nome := old.doador_nome;
    new.doador_numero := old.doador_numero;
  end if;
  return new;
end $$;

drop trigger if exists preparar on public.doacoes;
create trigger preparar before insert or update on public.doacoes
for each row execute function public.preparar_doacao();

-- REGRAS DE ACESSO
alter table public.perfis enable row level security;
alter table public.doacoes enable row level security;

drop policy if exists "ver proprio perfil" on public.perfis;
create policy "ver proprio perfil" on public.perfis
  for select to authenticated using (id = auth.uid());

-- Vê: as próprias doações + doações não doadas do próprio estado
drop policy if exists "ver doacoes" on public.doacoes;
create policy "ver doacoes" on public.doacoes
  for select to authenticated
  using (usuario_id = auth.uid() or (doado = false and estado = public.meu_estado()));

drop policy if exists "publicar" on public.doacoes;
create policy "publicar" on public.doacoes
  for insert to authenticated with check (usuario_id = auth.uid());

drop policy if exists "marcar doado" on public.doacoes;
create policy "marcar doado" on public.doacoes
  for update to authenticated using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());
