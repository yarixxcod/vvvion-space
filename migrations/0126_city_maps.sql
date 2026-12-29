-- The dark outline of a city behind its weather: main streets and rivers, drawn once from OpenStreetMap and kept.
create table if not exists city_maps (
  key text primary key,
  name text not null,
  roads text not null default '',
  streets text not null default '',
  water text not null default '',
  -- false: the source had nothing about this place; it is asked again later.
  found boolean not null default true,
  made_at timestamptz not null default now()
);
