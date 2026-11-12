-- Loka — schéma Supabase (Postgres + Auth + Storage)
-- Prototype de location flexible au Bénin : paiements simulés, prix en FCFA.
-- Les prix (location + frais Loka 5 %) sont recalculés côté base pour garantir
-- l'intégrité, et les chevauchements de réservation sont bloqués par trigger.

-- ── Profils ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  name text not null,
  role text not null check (role in ('renter','owner','admin')),
  city text not null default '',
  phone text not null default '',
  bio text not null default '',
  color text not null default '#e6eddf',
  created_at timestamptz not null default now()
);

-- ── Logements ──────────────────────────────────────────────────────────────
create table if not exists public.listings (
  id text primary key,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text not null default '',
  type text not null,
  city text not null,
  neighborhood text not null,
  address text not null default '',
  capacity integer not null default 2 check (capacity between 1 and 30),
  bedrooms integer not null default 1 check (bedrooms between 0 and 20),
  beds integer not null default 1 check (beds between 1 and 30),
  bathrooms integer not null default 1 check (bathrooms between 1 and 20),
  photos text[] not null default '{}',
  amenities text[] not null default '{}',
  rules text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','published','archived')),
  instant_booking boolean not null default true,
  rating numeric not null default 0,
  review_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Offres de durée ────────────────────────────────────────────────────────
create table if not exists public.offers (
  id text primary key,
  listing_id text not null references public.listings (id) on delete cascade,
  unit text not null check (unit in ('hour','half_day','day','night','week','month')),
  label text not null,
  price integer not null check (price between 100 and 10000000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (listing_id, unit)
);

-- ── Blocages de disponibilité ──────────────────────────────────────────────
create table if not exists public.availability_blocks (
  id text primary key,
  listing_id text not null references public.listings (id) on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  reason text not null default 'Indisponible',
  created_at timestamptz not null default now()
);

-- ── Réservations (paiement simulé uniquement) ──────────────────────────────
create table if not exists public.bookings (
  id text primary key,
  listing_id text not null references public.listings (id),
  renter_id uuid not null references public.profiles (id),
  owner_id uuid not null references public.profiles (id),
  offer_id text references public.offers (id) on delete set null,
  status text not null check (status in ('pending','confirmed','declined','cancelled','completed')),
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  unit text not null check (unit in ('hour','half_day','day','night','week','month')),
  quantity integer not null check (quantity >= 1),
  rental_price integer not null check (rental_price >= 0),
  platform_fee integer not null check (platform_fee >= 0),
  total integer not null check (total >= 0),
  unit_price integer not null check (unit_price >= 0),
  listing_title text not null,
  listing_city text not null,
  listing_photo text not null,
  message text not null default '',
  cancellation_reason text not null default '',
  payment_method text not null default 'simulation' check (payment_method = 'simulation'),
  payment_status text not null default 'simulated' check (payment_status = 'simulated'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Favoris ────────────────────────────────────────────────────────────────
create table if not exists public.favorites (
  user_id uuid not null references public.profiles (id) on delete cascade,
  listing_id text not null references public.listings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create index if not exists idx_listings_city_status on public.listings (city, status);
create index if not exists idx_listings_owner on public.listings (owner_id);
create index if not exists idx_offers_listing on public.offers (listing_id);
create index if not exists idx_blocks_listing on public.availability_blocks (listing_id, start_at, end_at);
create index if not exists idx_bookings_renter on public.bookings (renter_id, start_at);
create index if not exists idx_bookings_owner on public.bookings (owner_id, status);
create index if not exists idx_bookings_availability on public.bookings (listing_id, status, start_at, end_at);

-- ── Fonctions utilitaires ──────────────────────────────────────────────────
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Crée le profil automatiquement à l'inscription Supabase Auth.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    case when new.raw_user_meta_data ->> 'role' in ('renter','owner') then new.raw_user_meta_data ->> 'role' else 'renter' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists trg_listings_updated_at on public.listings;
create trigger trg_listings_updated_at
  before update on public.listings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_bookings_updated_at on public.bookings;
create trigger trg_bookings_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

-- Publication complète obligatoire (même règle que l'ancien backend Express).
create or replace function public.assert_publishable()
returns trigger
language plpgsql
as $$
declare
  valid_neighborhood boolean;
  has_active_offer boolean;
begin
  if new.status <> 'published' then
    return new;
  end if;
  valid_neighborhood := (
    (new.city = 'Cotonou' and new.neighborhood in ('Fidjrossè','Haie Vive','Ganhi','Akpakpa','Cadjèhoun','Kindonou'))
    or (new.city = 'Porto-Novo' and new.neighborhood in ('Ouando','Centre-ville','Tokpota','Djassin','Catchi'))
    or (new.city = 'Abomey-Calavi' and new.neighborhood in ('Arconville','Togba','Akassato','Zogbadjè','Calavi-Centre'))
  );
  select exists (select 1 from public.offers where listing_id = new.id and active) into has_active_offer;
  if char_length(coalesce(new.title,'')) < 8
     or char_length(coalesce(new.description,'')) < 30
     or coalesce(array_length(new.photos,1),0) = 0
     or coalesce(array_length(new.rules,1),0) = 0
     or not valid_neighborhood
     or not has_active_offer then
    raise exception 'Pour publier : ajoutez un titre, une description d’au moins 30 caractères, une photo, des règles, un quartier valide et au moins une offre active.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_listings_publishable on public.listings;
create trigger trg_listings_publishable
  before insert or update on public.listings
  for each row execute function public.assert_publishable();

-- Vérifie qu'aucun blocage ni aucune réservation active ne chevauche.
create or replace function public.assert_no_overlap(p_listing_id text, p_start timestamptz, p_end timestamptz, p_exclude_booking text default null)
returns void
language plpgsql
as $$
begin
  if exists (
    select 1 from public.availability_blocks
    where listing_id = p_listing_id and start_at < p_end and end_at > p_start
  ) or exists (
    select 1 from public.bookings
    where listing_id = p_listing_id
      and status in ('pending','confirmed')
      and start_at < p_end and end_at > p_start
      and (p_exclude_booking is null or id <> p_exclude_booking)
  ) then
    raise exception 'Ce logement n’est pas disponible sur cette période. Essayez une autre date ou une durée plus courte.';
  end if;
end;
$$;

-- Calcule les prix côté base, fige les instantanés et bloque les chevauchements.
create or replace function public.prepare_booking()
returns trigger
language plpgsql
as $$
declare
  v_listing public.listings%rowtype;
  v_offer public.offers%rowtype;
  v_max integer;
begin
  select * into v_listing from public.listings where id = new.listing_id;
  if not found then
    raise exception 'Logement introuvable.';
  end if;
  if v_listing.status <> 'published' then
    raise exception 'Ce logement n’est pas encore ouvert à la réservation.';
  end if;
  select * into v_offer from public.offers where id = new.offer_id and listing_id = new.listing_id;
  if not found or not v_offer.active then
    raise exception 'Cette offre n’est plus proposée. Choisissez une autre durée.';
  end if;
  if new.unit <> v_offer.unit then
    raise exception 'L’unité de durée ne correspond pas à l’offre choisie.';
  end if;
  v_max := case new.unit when 'hour' then 12 when 'half_day' then 4 when 'day' then 30 when 'night' then 30 when 'week' then 8 when 'month' then 12 end;
  if new.quantity < 1 or new.quantity > v_max then
    raise exception 'Choisissez entre 1 et % périodes.', v_max;
  end if;
  -- Le contrôle « début dans le futur » est appliqué côté frontend (api.js) ;
  -- il n'est pas en trigger pour permettre l'import d'historique de démo.
  if new.end_at <= new.start_at then
    raise exception 'La fin du séjour doit être après son début.';
  end if;
  if new.renter_id = v_listing.owner_id then
    raise exception 'Vous ne pouvez pas réserver votre propre logement.';
  end if;
  new.owner_id := v_listing.owner_id;
  new.unit_price := v_offer.price;
  new.rental_price := v_offer.price * new.quantity;
  new.platform_fee := round(new.rental_price * 0.05)::integer;
  new.total := new.rental_price + new.platform_fee;
  new.listing_title := v_listing.title;
  new.listing_city := v_listing.city || ' · ' || v_listing.neighborhood;
  new.listing_photo := coalesce(v_listing.photos[1], '/images/loka-hero.webp');
  new.status := case when v_listing.instant_booking then 'confirmed' else 'pending' end;
  perform public.assert_no_overlap(new.listing_id, new.start_at, new.end_at);
  return new;
end;
$$;

drop trigger if exists trg_bookings_prepare on public.bookings;
create trigger trg_bookings_prepare
  before insert on public.bookings
  for each row execute function public.prepare_booking();

-- Machine à états des réservations + contrôle de chevauchement à la confirmation.
create or replace function public.validate_booking_transition()
returns trigger
language plpgsql
as $$
begin
  if old.status = new.status then
    return new;
  end if;
  if not (
    (old.status = 'pending' and new.status in ('confirmed','declined','cancelled'))
    or (old.status = 'confirmed' and new.status in ('cancelled','completed'))
  ) then
    raise exception 'Ce changement de statut n’est pas autorisé pour cette réservation.';
  end if;
  if new.status = 'cancelled' and old.start_at <= now() then
    raise exception 'Seule une réservation à venir peut être annulée.';
  end if;
  if new.status = 'confirmed' then
    perform public.assert_no_overlap(new.listing_id, new.start_at, new.end_at, new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_bookings_transition on public.bookings;
create trigger trg_bookings_transition
  before update of status on public.bookings
  for each row execute function public.validate_booking_transition();

-- ── Row Level Security ─────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.offers enable row level security;
alter table public.availability_blocks enable row level security;
alter table public.bookings enable row level security;
alter table public.favorites enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (true);
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert with check (auth.uid() = id);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists listings_select_published on public.listings;
create policy listings_select_published on public.listings for select using (status = 'published');
drop policy if exists listings_select_own on public.listings;
create policy listings_select_own on public.listings for select using (owner_id = auth.uid() or public.is_admin());
drop policy if exists listings_insert on public.listings;
create policy listings_insert on public.listings for insert with check (owner_id = auth.uid() or public.is_admin());
drop policy if exists listings_update on public.listings;
create policy listings_update on public.listings for update using (owner_id = auth.uid() or public.is_admin()) with check (owner_id = auth.uid() or public.is_admin());
drop policy if exists listings_delete on public.listings;
create policy listings_delete on public.listings for delete using (owner_id = auth.uid() or public.is_admin());

drop policy if exists offers_select on public.offers;
create policy offers_select on public.offers for select using (
  exists (select 1 from public.listings l where l.id = listing_id and (l.status = 'published' or l.owner_id = auth.uid() or public.is_admin()))
);
drop policy if exists offers_insert on public.offers;
create policy offers_insert on public.offers for insert with check (
  exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = auth.uid() or public.is_admin()))
);
drop policy if exists offers_update on public.offers;
create policy offers_update on public.offers for update using (
  exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = auth.uid() or public.is_admin()))
) with check (
  exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = auth.uid() or public.is_admin()))
);
drop policy if exists offers_delete on public.offers;
create policy offers_delete on public.offers for delete using (
  exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = auth.uid() or public.is_admin()))
);

drop policy if exists blocks_select on public.availability_blocks;
create policy blocks_select on public.availability_blocks for select using (
  exists (select 1 from public.listings l where l.id = listing_id and (l.status = 'published' or l.owner_id = auth.uid() or public.is_admin()))
);
drop policy if exists blocks_insert on public.availability_blocks;
create policy blocks_insert on public.availability_blocks for insert with check (
  exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = auth.uid() or public.is_admin()))
);
drop policy if exists blocks_update on public.availability_blocks;
create policy blocks_update on public.availability_blocks for update using (
  exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = auth.uid() or public.is_admin()))
) with check (
  exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = auth.uid() or public.is_admin()))
);
drop policy if exists blocks_delete on public.availability_blocks;
create policy blocks_delete on public.availability_blocks for delete using (
  exists (select 1 from public.listings l where l.id = listing_id and (l.owner_id = auth.uid() or public.is_admin()))
);

drop policy if exists bookings_select on public.bookings;
create policy bookings_select on public.bookings for select using (renter_id = auth.uid() or owner_id = auth.uid() or public.is_admin());
drop policy if exists bookings_insert on public.bookings;
create policy bookings_insert on public.bookings for insert with check (renter_id = auth.uid());
drop policy if exists bookings_update on public.bookings;
create policy bookings_update on public.bookings for update using (renter_id = auth.uid() or owner_id = auth.uid() or public.is_admin()) with check (renter_id = auth.uid() or owner_id = auth.uid() or public.is_admin());

drop policy if exists favorites_select on public.favorites;
create policy favorites_select on public.favorites for select using (user_id = auth.uid());
drop policy if exists favorites_insert on public.favorites;
create policy favorites_insert on public.favorites for insert with check (user_id = auth.uid());
drop policy if exists favorites_delete on public.favorites;
create policy favorites_delete on public.favorites for delete using (user_id = auth.uid());

-- ── Storage : photos des logements ─────────────────────────────────────────
insert into storage.buckets (id, name, public)
values ('listing-photos', 'listing-photos', true)
on conflict (id) do nothing;

drop policy if exists listing_photos_select on storage.objects;
create policy listing_photos_select on storage.objects for select using (bucket_id = 'listing-photos');
drop policy if exists listing_photos_insert on storage.objects;
create policy listing_photos_insert on storage.objects for insert with check (
  bucket_id = 'listing-photos'
  and auth.role() = 'authenticated'
  and (storage.foldername(name))[1] = auth.uid()::text
);
drop policy if exists listing_photos_update on storage.objects;
create policy listing_photos_update on storage.objects for update using (
  bucket_id = 'listing-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
) with check (
  bucket_id = 'listing-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
);
drop policy if exists listing_photos_delete on storage.objects;
create policy listing_photos_delete on storage.objects for delete using (
  bucket_id = 'listing-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
);
