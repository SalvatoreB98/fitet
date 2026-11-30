-- ============================================================
--  Iscrizioni Tornei In Programma - Supabase (PostgreSQL)
--  Tabella leggera indicizzata per mostrare in "I miei tornei"
--  i tornei ai quali un atleta risulta iscritto ma non ancora
--  disputati, senza fare scraping on-demand sul server.
-- ============================================================

create table if not exists public.torneo_registrations (
  id bigint generated always as identity primary key,
  torneo_key text not null,
  idt integer not null,
  com integer not null default 30,
  anno integer not null default 41,
  torneo_titolo text not null,
  luogo text not null default '',
  data text not null default '',
  regione text not null default '',
  categoria_label text not null default '',
  gara_id text not null,
  gara_nome text not null,
  athlete_name text not null,
  athlete_name_norm text not null,
  societa text not null default '',
  societa_norm text not null default '',
  status_label text not null default 'Iscritto',
  updated_at timestamp with time zone not null default now(),
  constraint torneo_registrations_unique unique (torneo_key, gara_id, athlete_name_norm, societa_norm)
);

comment on table public.torneo_registrations is 'Indice delle iscrizioni ai tornei FITeT in programma, aggiornato dal crawler in background';

create index if not exists idx_torneo_registrations_athlete
  on public.torneo_registrations (athlete_name_norm);

create index if not exists idx_torneo_registrations_torneo_key
  on public.torneo_registrations (torneo_key);

alter table public.torneo_registrations enable row level security;
