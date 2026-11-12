import { useEffect, useState, useCallback } from 'react';
import { supabase, DEMO_ACCOUNTS, DEMO_PASSWORD } from './supabase.js';
import { DURATIONS, CITIES, TYPES, AMENITIES, PLATFORM_FEE_RATE, AppError, normalizeText, rentalInterval, calculatePrice, overlaps } from './domain.js';

export class ApiError extends Error { constructor(message, status, details) { super(message); this.status = status; this.details = details; } }

// ── Helpers ────────────────────────────────────────────────────────────────
const newId = prefix => `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
const nowIso = () => new Date().toISOString();
const isForm = body => body instanceof FormData;

async function getProfile() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  if (error || !data) return null;
  return data;
}
async function requireUser(roles) {
  const user = await getProfile();
  if (!user) throw new ApiError('Connectez-vous pour continuer. Un compte de démonstration est disponible.', 401);
  if (roles?.length && !roles.includes(user.role)) throw new ApiError(`Cet espace est réservé au rôle ${roles.map(r => ({ owner: 'propriétaire', admin: 'administrateur', renter: 'voyageur' }[r])).join(' ou ')}.`, 403);
  return user;
}
function mapError(error, fallback = 400) {
  if (error instanceof ApiError) return error;
  const message = error?.message || 'Une erreur est survenue. Réessayez.';
  if (/n.est pas disponible|chevauchement|réservations en cours/i.test(message)) return new ApiError(message, 409);
  if (/Pour publier|n’est plus proposée|n’est pas encore ouvert/i.test(message)) return new ApiError(message, 400);
  if (/row-level security|permission denied/i.test(message)) return new ApiError('Vous n’avez pas l’autorisation pour cette action.', 403);
  if (/JWT|auth/i.test(message)) return new ApiError('Votre session a expiré. Reconnectez-vous.', 401);
  return new ApiError(message, fallback);
}
function throwIf(error, fallback) { if (error) throw mapError(error, fallback); }

async function fetchOwners(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await supabase.from('profiles').select('id,name,color,bio,created_at').in('id', unique);
  throwIf(error);
  return new Map((data || []).map(p => [p.id, p]));
}
async function fetchOffers(listingIds) {
  if (!listingIds.length) return new Map();
  const { data, error } = await supabase.from('offers').select('id,unit,label,price,active').in('listing_id', listingIds).order('price', { ascending: true });
  throwIf(error);
  const map = new Map(listingIds.map(id => [id, []]));
  for (const o of data || []) map.get(o.listing_id)?.push(o);
  return map;
}
async function fetchAvailability(listingIds) {
  if (!listingIds.length) return new Map();
  const { data: blocks, error: e1 } = await supabase.from('availability_blocks').select('id,start_at,end_at,reason').in('listing_id', listingIds).order('start_at');
  throwIf(e1);
  const { data: bookings, error: e2 } = await supabase.from('bookings').select('id,listing_id,start_at,end_at').in('listing_id', listingIds).in('status', ['pending', 'confirmed']).gt('end_at', nowIso()).order('start_at');
  throwIf(e2);
  const map = new Map(listingIds.map(id => [id, []]));
  for (const b of blocks || []) map.get(b.listing_id)?.push({ id: b.id, startAt: b.start_at, endAt: b.end_at, reason: b.reason });
  for (const b of bookings || []) map.get(b.listing_id)?.push({ id: b.id, startAt: b.start_at, endAt: b.end_at, reason: 'Réservé ou en attente' });
  return map;
}
function shapeListing(row, owner, offers, availability) {
  const { instant_booking, ...rest } = row;
  const result = { ...rest, photos: row.photos || [], amenities: row.amenities || [], rules: row.rules || [], instantBooking: Boolean(instant_booking), owner: owner || { id: row.owner_id, name: 'Hôte Loka', color: '#e6eddf', bio: '', created_at: row.created_at }, offers: offers || [] };
  if (availability) result.availability = availability;
  return result;
}
async function hydrateListings(rows, { full = false } = {}) {
  if (!rows?.length) return [];
  const ids = rows.map(r => r.id);
  const [owners, offersMap, availMap] = await Promise.all([
    fetchOwners(rows.map(r => r.owner_id)),
    fetchOffers(ids),
    full ? fetchAvailability(ids) : Promise.resolve(new Map()),
  ]);
  return rows.map(r => shapeListing(r, owners.get(r.owner_id), offersMap.get(r.id) || [], full ? availMap.get(r.id) || [] : undefined));
}
async function hydrateListing(row, { full = false } = {}) {
  const [list] = await hydrateListings(row ? [row] : [], { full });
  return list || null;
}
function preferredOffer(listing, unit) {
  const active = listing.offers.filter(o => o.active);
  return active.find(o => o.unit === unit) || ['day', 'night', 'week', 'month', 'half_day', 'hour'].map(u => active.find(o => o.unit === u)).find(Boolean) || active[0];
}
function assertPublishable(listing, offers) {
  if (!listing.title || listing.title.length < 8 || !listing.description || listing.description.length < 30 || !listing.photos?.length || !listing.rules?.length || !CITIES[listing.city]?.includes(listing.neighborhood) || !offers.some(o => o.active)) {
    throw new ApiError('Pour publier : ajoutez un titre, une description d’au moins 30 caractères, une photo, des règles, un quartier valide et au moins une offre active.', 400);
  }
}
const PHOTO_RE = /^(\/(images|uploads)\/[\w.-]+$|https:\/\/[^\s]+$)/;
function validateListingInput(input, partial = false) {
  const errors = [];
  if (!partial || input.title !== undefined) { if (typeof input.title !== 'string' || input.title.trim().length < 3 || input.title.trim().length > 100) errors.push('title : 3 à 100 caractères.'); }
  if (!partial || input.type !== undefined) { if (!TYPES.includes(input.type)) errors.push('type : type de logement invalide.'); }
  if (!partial || input.city !== undefined) { if (!CITIES[input.city]) errors.push('city : ville invalide.'); }
  if (!partial || input.neighborhood !== undefined) { if (typeof input.neighborhood !== 'string' || input.neighborhood.trim().length < 2 || input.neighborhood.trim().length > 80) errors.push('neighborhood : quartier invalide.'); }
  if (input.photos !== undefined) { if (!Array.isArray(input.photos) || input.photos.length > 8 || input.photos.some(p => typeof p !== 'string' || !PHOTO_RE.test(p))) errors.push('photos : utilisez des images importées ou des adresses HTTPS valides (8 maximum).'); }
  if (input.amenities !== undefined) { if (!Array.isArray(input.amenities) || input.amenities.some(a => !AMENITIES.includes(a))) errors.push('amenities : équipement inconnu.'); }
  if (input.rules !== undefined) { if (!Array.isArray(input.rules) || input.rules.length > 12 || input.rules.some(r => typeof r !== 'string' || r.trim().length < 3 || r.trim().length > 250)) errors.push('rules : 12 règles maximum, 3 à 250 caractères chacune.'); }
  if (errors.length) throw new ApiError(errors.join(' '), 400);
}
function validateOfferInput(input, partial = false) {
  const errors = [];
  if (!partial || input.unit !== undefined) { if (!DURATIONS[input.unit]) errors.push('unit : durée invalide.'); }
  if (!partial || input.price !== undefined) { if (!Number.isInteger(input.price) || input.price < 100 || input.price > 10000000) errors.push('price : entre 100 et 10 000 000 FCFA.'); }
  if (input.label !== undefined && (typeof input.label !== 'string' || input.label.trim().length < 2 || input.label.trim().length > 60)) errors.push('label : 2 à 60 caractères.');
  if (errors.length) throw new ApiError(errors.join(' '), 400);
}
async function assertListingAccess(user, listing) {
  if (!listing) throw new ApiError('Ce logement est introuvable.', 404);
  if (user.role !== 'admin' && listing.owner_id !== user.id) throw new ApiError('Vous ne pouvez pas modifier le logement d’un autre propriétaire.', 403);
}
async function checkAvailability(listingId, interval) {
  if (new Date(interval.startAt).getTime() < Date.now() - 60000) throw new ApiError('Le début du séjour doit être dans le futur. Choisissez une autre date.', 400);
  const { data: blocks, error: e1 } = await supabase.from('availability_blocks').select('start_at,end_at').eq('listing_id', listingId);
  throwIf(e1);
  const { data: bookings, error: e2 } = await supabase.from('bookings').select('start_at,end_at').eq('listing_id', listingId).in('status', ['pending', 'confirmed']).gt('end_at', nowIso());
  throwIf(e2);
  const periods = [...(blocks || []), ...(bookings || [])].map(p => ({ startAt: p.start_at, endAt: p.end_at }));
  if (periods.some(p => overlaps(interval, p))) throw new ApiError('Ce logement n’est pas disponible sur cette période. Essayez une autre date ou une durée plus courte.', 409);
}
async function enrichBooking(row) {
  if (!row) return null;
  const [renter, owner, listing] = await Promise.all([
    supabase.from('profiles').select('name,email').eq('id', row.renter_id).single(),
    supabase.from('profiles').select('name').eq('id', row.owner_id).single(),
    supabase.from('listings').select('neighborhood,address,photos,status').eq('id', row.listing_id).single(),
  ]);
  return {
    ...row,
    renter_name: renter.data?.name || 'Voyageur',
    renter_email: renter.data?.email || '',
    owner_name: owner.data?.name || 'Hôte',
    neighborhood: listing.data?.neighborhood || '',
    address: listing.data?.address || '',
    current_photos: listing.data?.photos || [],
    listing_status: listing.data?.status || '',
  };
}
async function enrichBookings(rows) { return Promise.all((rows || []).map(enrichBooking)); }
function parsePath(path) {
  const [pathname, search] = path.split('?');
  return { pathname, query: new URLSearchParams(search || '') };
}

// ── Routeurs ───────────────────────────────────────────────────────────────
async function handleSession() {
  const user = await getProfile();
  let favorites = [];
  if (user) {
    const { data, error } = await supabase.from('favorites').select('listing_id').eq('user_id', user.id);
    throwIf(error);
    favorites = (data || []).map(x => x.listing_id);
  }
  return { user, favorites };
}
async function handleAuthDemo(body) {
  const account = DEMO_ACCOUNTS.find(a => a.id === body?.userId);
  if (!account) throw new ApiError('Ce compte de démonstration est introuvable.', 404);
  const { data, error } = await supabase.auth.signInWithPassword({ email: account.email, password: DEMO_PASSWORD });
  if (error) throw new ApiError('Le compte de démonstration n’est pas encore prêt. Lancez le script de seed Supabase (voir README).', 401);
  const user = await getProfile();
  if (!user) throw new ApiError('Profil introuvable pour ce compte de démonstration.', 404);
  return { user };
}
async function handleLogin(body) {
  if (!body?.email || !body?.password) throw new ApiError('E-mail et mot de passe requis.', 400);
  const { error } = await supabase.auth.signInWithPassword({ email: body.email.toLowerCase().trim(), password: body.password });
  if (error) throw new ApiError('E-mail ou mot de passe incorrect. Essayez un compte de démonstration ci-dessous.', 401);
  const user = await getProfile();
  if (!user) throw new ApiError('Profil introuvable. Reconnectez-vous.', 404);
  return { user };
}
async function handleRegister(body) {
  if (!body?.name || body.name.trim().length < 2 || !body?.email || !body?.password || body.password.length < 8 || !['renter', 'owner'].includes(body?.role)) {
    throw new ApiError('Vérifiez votre nom, votre e-mail, un mot de passe de 8 caractères minimum et votre rôle.', 400);
  }
  const { data, error } = await supabase.auth.signUp({ email: body.email.toLowerCase().trim(), password: body.password, options: { data: { name: body.name.trim(), role: body.role } } });
  if (error) {
    if (/already registered|already exists/i.test(error.message)) throw new ApiError('Un compte existe déjà avec cet e-mail. Connectez-vous.', 409);
    throw new ApiError(error.message, 400);
  }
  if (!data.session) throw new ApiError('Compte créé. Vérifiez votre e-mail pour vous connecter, ou utilisez un compte de démonstration.', 400);
  const user = await getProfile();
  if (!user) throw new ApiError('Profil en cours de création. Reconnectez-vous dans un instant.', 400);
  return { user };
}
async function handleListingsSearch(query) {
  const { data: rows, error } = await supabase.from('listings').select('*').eq('status', 'published');
  throwIf(error);
  let listings = await hydrateListings(rows || []);
  const text = normalizeText(query.get('q'));
  if (text) listings = listings.filter(l => normalizeText(`${l.title} ${l.city} ${l.neighborhood} ${l.description}`).includes(text));
  for (const field of ['city', 'neighborhood', 'type']) if (query.get(field)) listings = listings.filter(l => l[field] === query.get(field));
  if (query.get('guests')) listings = listings.filter(l => l.capacity >= Number(query.get('guests')));
  if (query.get('bedrooms')) listings = listings.filter(l => l.bedrooms >= Number(query.get('bedrooms')));
  if (query.get('instant') === 'true') listings = listings.filter(l => l.instantBooking);
  if (query.get('amenities')) { const requested = String(query.get('amenities')).split(','); listings = listings.filter(l => requested.every(a => l.amenities.includes(a))); }
  const duration = query.get('duration');
  if (duration && !DURATIONS[duration]) throw new ApiError('Durée de recherche invalide.', 400);
  listings = listings.map(l => ({ ...l, displayOffer: preferredOffer(l, duration) })).filter(l => l.displayOffer);
  if (duration) listings = listings.filter(l => l.displayOffer.unit === duration);
  if (query.get('minPrice')) listings = listings.filter(l => l.displayOffer.price >= Number(query.get('minPrice')));
  if (query.get('maxPrice')) listings = listings.filter(l => l.displayOffer.price <= Number(query.get('maxPrice')));
  if (query.get('startAt')) {
    if (!DURATIONS[duration]) throw new ApiError('Choisissez une unité de durée pour vérifier les disponibilités.', 400);
    const quantity = Number(query.get('quantity')) || 1;
    const availMap = await fetchAvailability(listings.map(l => l.id));
    listings = listings.filter(l => {
      try {
        const interval = rentalInterval(query.get('startAt'), l.displayOffer.unit, quantity);
        if (new Date(interval.startAt).getTime() < Date.now() - 60000) return false;
        return !(availMap.get(l.id) || []).some(p => overlaps(interval, p));
      } catch { return false; }
    });
  }
  const sort = query.get('sort') || 'recommended';
  listings.sort((a, b) => sort === 'price-asc' ? a.displayOffer.price - b.displayOffer.price : sort === 'price-desc' ? b.displayOffer.price - a.displayOffer.price : sort === 'rating' ? b.rating - a.rating : sort === 'newest' ? String(b.created_at).localeCompare(String(a.created_at)) : (b.rating - a.rating) || (b.review_count - a.review_count));
  const limit = Math.min(48, Math.max(1, Number(query.get('limit')) || 12));
  const page = Math.max(1, Number(query.get('page')) || 1);
  return { listings: listings.slice((page - 1) * limit, page * limit), total: listings.length, page, pages: Math.ceil(listings.length / limit) };
}
async function handleQuote(listingId, body) {
  const { data: listingRow, error } = await supabase.from('listings').select('*').eq('id', listingId).single();
  if (error || !listingRow) throw new ApiError('Logement introuvable.', 404);
  if (listingRow.status !== 'published') throw new ApiError('Ce logement n’est pas encore ouvert à la réservation.', 409);
  const { data: offer, error: offerError } = await supabase.from('offers').select('*').eq('id', body?.offerId).eq('listing_id', listingId).single();
  if (offerError || !offer || !offer.active) throw new ApiError('Cette offre n’est plus proposée. Choisissez une autre durée.', 400);
  let interval;
  try { interval = rentalInterval(body.startAt, offer.unit, body.quantity ?? 1); }
  catch (e) { throw new ApiError(e.message, e.status || 400); }
  await checkAvailability(listingId, interval);
  return { ...interval, ...calculatePrice(offer.price, interval.quantity), offerId: offer.id, offerLabel: offer.label, unitPrice: offer.price };
}
async function handleCreateBooking(body) {
  const user = await requireUser(['renter']);
  if (body?.paymentMethod !== 'simulation') throw new ApiError('Seul le paiement de démonstration est accepté.', 400);
  if (body.cardNumber || body.card_number || body.cardExpiry) throw new ApiError('Aucune coordonnée bancaire n’est acceptée dans cette démo.', 400);
  if (!body?.listingId || !body?.offerId) throw new ApiError('Logement et offre requis.', 400);
  const { data: offer, error: offerError } = await supabase.from('offers').select('*').eq('id', body.offerId).eq('listing_id', body.listingId).single();
  if (offerError || !offer) throw new ApiError('Cette offre n’est plus proposée. Choisissez une autre durée.', 400);
  let interval;
  try { interval = rentalInterval(body.startAt, offer.unit, body.quantity ?? 1); }
  catch (e) { throw new ApiError(e.message, e.status || 400); }
  const prices = calculatePrice(offer.price, interval.quantity);
  const bookingId = newId('LK').toUpperCase();
  const { data, error } = await supabase.from('bookings').insert({
    id: bookingId, listing_id: body.listingId, renter_id: user.id, owner_id: user.id,
    offer_id: offer.id, status: 'pending', start_at: interval.startAt, end_at: interval.endAt,
    unit: interval.unit, quantity: interval.quantity,
    rental_price: prices.rentalPrice, platform_fee: prices.platformFee, total: prices.total, unit_price: offer.price,
    listing_title: '', listing_city: '', listing_photo: '', message: (body.message || '').slice(0, 1000),
    payment_method: 'simulation', payment_status: 'simulated',
  }).select('*').single();
  throwIf(error);
  return enrichBooking(data);
}

export async function api(path, { method = 'GET', body, signal, ..._options } = {}) {
  void signal;
  try {
    const { pathname, query } = parsePath(path);
    const parts = pathname.split('/').filter(Boolean);
    // Session / meta / démo
    if (pathname === '/session') return handleSession();
    if (pathname === '/meta') return { cities: CITIES, types: TYPES, amenities: AMENITIES, durations: DURATIONS, feeRate: PLATFORM_FEE_RATE, currency: 'XOF', timezone: 'Africa/Porto-Novo', prototype: true };
    if (pathname === '/demo-accounts') return DEMO_ACCOUNTS.map(({ id, email, name, role, color, city }) => ({ id, email, name, role, color, city }));
    if (pathname === '/auth/demo' && method === 'POST') return handleAuthDemo(body);
    if (pathname === '/auth/login' && method === 'POST') return handleLogin(body);
    if (pathname === '/auth/register' && method === 'POST') return handleRegister(body);
    if (pathname === '/auth/logout' && method === 'POST') { await supabase.auth.signOut(); return { ok: true }; }
    if (pathname === '/profile' && method === 'PATCH') {
      const user = await requireUser();
      const { data, error } = await supabase.from('profiles').update({ name: body.name, phone: body.phone || '', city: body.city || '', bio: body.bio || '' }).eq('id', user.id).select('*').single();
      throwIf(error);
      return { user: data };
    }
    // Favoris
    if (pathname === '/favorites' && method === 'GET') {
      const user = await requireUser();
      const { data, error } = await supabase.from('favorites').select('listing_id').eq('user_id', user.id);
      throwIf(error);
      return (data || []).map(x => x.listing_id);
    }
    if (pathname === '/favorites/listings' && method === 'GET') {
      const user = await requireUser();
      const { data: favs, error } = await supabase.from('favorites').select('listing_id').eq('user_id', user.id);
      throwIf(error);
      const ids = (favs || []).map(f => f.listing_id);
      if (!ids.length) return [];
      const { data: rows, error: e2 } = await supabase.from('listings').select('*').in('id', ids).order('created_at', { ascending: false });
      throwIf(e2);
      return hydrateListings(rows || []);
    }
    if (parts[0] === 'favorites' && parts[1] && (method === 'PUT' || method === 'DELETE')) {
      const user = await requireUser();
      if (method === 'PUT') {
        const { data: listing, error } = await supabase.from('listings').select('id').eq('id', parts[1]).eq('status', 'published').single();
        if (error || !listing) throw new ApiError('Ce logement n’est plus disponible.', 404);
        const { error: insertError } = await supabase.from('favorites').insert({ user_id: user.id, listing_id: parts[1] });
        if (insertError && !/duplicate|unique/i.test(insertError.message)) throw mapError(insertError);
        return { ok: true };
      }
      const { error } = await supabase.from('favorites').delete().eq('user_id', user.id).eq('listing_id', parts[1]);
      throwIf(error);
      return { ok: true };
    }
    // Logements
    if (pathname === '/listings/mine' && method === 'GET') {
      const user = await requireUser(['owner', 'admin']);
      let q = supabase.from('listings').select('*').order('updated_at', { ascending: false });
      if (user.role !== 'admin') q = q.eq('owner_id', user.id);
      const { data, error } = await q;
      throwIf(error);
      return hydrateListings(data || [], { full: true });
    }
    if (pathname === '/listings' && method === 'GET') return handleListingsSearch(query);
    if (pathname === '/listings' && method === 'POST') {
      const user = await requireUser(['owner', 'admin']);
      const { offers = [], ...input } = body || {};
      validateListingInput(input);
      if (new Set(offers.map(o => o.unit)).size !== offers.length) throw new ApiError('Une seule offre par unité de durée est autorisée.', 400);
      for (const o of offers) validateOfferInput(o);
      const listingId = newId('l');
      const { error: insertError } = await supabase.from('listings').insert({
        id: listingId, owner_id: user.id, title: input.title.trim(), description: input.description || '', type: input.type,
        city: input.city, neighborhood: input.neighborhood.trim(), address: input.address || '',
        capacity: input.capacity ?? 2, bedrooms: input.bedrooms ?? 1, beds: input.beds ?? 1, bathrooms: input.bathrooms ?? 1,
        photos: input.photos || [], amenities: input.amenities || [], rules: input.rules || [],
        status: 'draft', instant_booking: input.instantBooking ?? true,
      });
      throwIf(insertError);
      if (offers.length) {
        const { error: offersError } = await supabase.from('offers').insert(offers.map(o => ({ id: newId('offer'), listing_id: listingId, unit: o.unit, label: o.label || DURATIONS[o.unit].label, price: o.price, active: o.active ?? true })));
        throwIf(offersError);
      }
      if (input.status === 'published') {
        const { data: created, error: fetchError } = await supabase.from('listings').select('*').eq('id', listingId).single();
        throwIf(fetchError);
        const hydrated = await hydrateListing(created, { full: true });
        assertPublishable(hydrated, hydrated.offers);
        const { data: published, error: pubError } = await supabase.from('listings').update({ status: 'published' }).eq('id', listingId).select('*').single();
        throwIf(pubError);
        return hydrateListing(published, { full: true });
      }
      const { data: created } = await supabase.from('listings').select('*').eq('id', listingId).single();
      return hydrateListing(created, { full: true });
    }
    if (parts[0] === 'listings' && parts[1] && parts[2] === 'quote' && method === 'POST') return handleQuote(parts[1], body);
    if (parts[0] === 'listings' && parts[1] && parts[2] === 'status' && method === 'PATCH') {
      const user = await requireUser(['owner', 'admin']);
      const { data: row, error } = await supabase.from('listings').select('*').eq('id', parts[1]).single();
      if (error || !row) throw new ApiError('Ce logement est introuvable.', 404);
      await assertListingAccess(user, row);
      if (!['draft', 'published', 'archived'].includes(body?.status)) throw new ApiError('Statut invalide.', 400);
      if (body.status === 'published') {
        const hydrated = await hydrateListing(row);
        assertPublishable(hydrated, hydrated.offers);
      }
      const { data: updated, error: updateError } = await supabase.from('listings').update({ status: body.status }).eq('id', parts[1]).select('*').single();
      throwIf(updateError);
      return hydrateListing(updated, { full: true });
    }
    if (parts[0] === 'listings' && parts[1] && parts[2] === 'offers' && method === 'POST') {
      const user = await requireUser(['owner', 'admin']);
      const { data: row, error } = await supabase.from('listings').select('*').eq('id', parts[1]).single();
      if (error || !row) throw new ApiError('Ce logement est introuvable.', 404);
      await assertListingAccess(user, row);
      validateOfferInput(body);
      const { data: existing } = await supabase.from('offers').select('id').eq('listing_id', parts[1]).eq('unit', body.unit).single();
      if (existing) throw new ApiError('Une offre existe déjà pour cette durée. Modifiez-la ou choisissez une autre unité.', 409);
      const offerId = newId('offer');
      const { error: insertError } = await supabase.from('offers').insert({ id: offerId, listing_id: parts[1], unit: body.unit, label: body.label || DURATIONS[body.unit].label, price: body.price, active: body.active ?? true });
      throwIf(insertError);
      return { ...body, id: offerId };
    }
    if (parts[0] === 'listings' && parts[1] && parts[2] === 'availability' && method === 'POST') {
      const user = await requireUser(['owner', 'admin']);
      const { data: row, error } = await supabase.from('listings').select('*').eq('id', parts[1]).single();
      if (error || !row) throw new ApiError('Ce logement est introuvable.', 404);
      await assertListingAccess(user, row);
      const startAt = new Date(body?.startAt).toISOString();
      const endAt = new Date(body?.endAt).toISOString();
      if (!body?.startAt || !body?.endAt || !Number.isFinite(Date.parse(startAt)) || !Number.isFinite(Date.parse(endAt))) throw new ApiError('Dates invalides.', 400);
      if (endAt <= startAt) throw new ApiError('La fin du blocage doit être après son début.', 400);
      await checkAvailability(parts[1], { startAt, endAt });
      const blockId = newId('block');
      const { error: insertError } = await supabase.from('availability_blocks').insert({ id: blockId, listing_id: parts[1], start_at: startAt, end_at: endAt, reason: body.reason || 'Indisponible' });
      throwIf(insertError);
      return { id: blockId, startAt, endAt, reason: body.reason || 'Indisponible' };
    }
    if (parts[0] === 'listings' && parts[1] && method === 'GET') {
      const { data: row, error } = await supabase.from('listings').select('*').eq('id', parts[1]).single();
      if (error || !row) throw new ApiError('Ce logement est introuvable ou n’est plus publié.', 404);
      const user = await getProfile();
      if (row.status !== 'published' && row.owner_id !== user?.id && user?.role !== 'admin') throw new ApiError('Ce logement est introuvable ou n’est plus publié.', 404);
      return hydrateListing(row, { full: true });
    }
    if (parts[0] === 'listings' && parts[1] && method === 'PATCH') {
      const user = await requireUser(['owner', 'admin']);
      const { data: row, error } = await supabase.from('listings').select('*').eq('id', parts[1]).single();
      if (error || !row) throw new ApiError('Ce logement est introuvable.', 404);
      await assertListingAccess(user, row);
      const { offers: inputOffers, ...fieldsInput } = body || {};
      validateListingInput(fieldsInput, true);
      const current = await hydrateListing(row);
      const next = { ...current, ...fieldsInput };
      const nextOffers = inputOffers ? inputOffers.map(o => ({ ...o, id: o.id || current.offers.find(x => x.unit === o.unit)?.id || newId('offer') })) : current.offers;
      if (inputOffers) {
        if (new Set(nextOffers.map(o => o.unit)).size !== nextOffers.length) throw new ApiError('Une seule offre par unité de durée est autorisée.', 400);
        if (inputOffers.some(o => o.id && !current.offers.some(x => x.id === o.id))) throw new ApiError('Une offre ne correspond pas à ce logement.', 400);
        for (const o of nextOffers) validateOfferInput(o);
      }
      if (fieldsInput.status === 'published' || (row.status === 'published' && !fieldsInput.status)) assertPublishable(next, nextOffers);
      if (inputOffers) {
        const keep = nextOffers.map(o => o.id);
        for (const old of current.offers.filter(o => !keep.includes(o.id))) {
          const { data: busy } = await supabase.from('bookings').select('id').eq('offer_id', old.id).in('status', ['pending', 'confirmed']).gt('end_at', nowIso()).limit(1);
          if (busy?.length) throw new ApiError(`L’offre « ${old.label} » a des réservations en cours. Conservez-la en la désactivant plutôt que de la supprimer.`, 409);
          const { error: delError } = await supabase.from('offers').delete().eq('id', old.id);
          throwIf(delError);
        }
        for (const o of nextOffers) {
          const { error: upsertError } = await supabase.from('offers').upsert({ id: o.id, listing_id: parts[1], unit: o.unit, label: o.label || DURATIONS[o.unit].label, price: o.price, active: o.active ?? true }, { onConflict: 'id' });
          throwIf(upsertError);
        }
      }
      const { error: updateError } = await supabase.from('listings').update({
        title: next.title, description: next.description, type: next.type, city: next.city, neighborhood: next.neighborhood,
        address: next.address, capacity: next.capacity, bedrooms: next.bedrooms, beds: next.beds, bathrooms: next.bathrooms,
        photos: next.photos, amenities: next.amenities, rules: next.rules, instant_booking: next.instantBooking, status: next.status,
      }).eq('id', parts[1]);
      throwIf(updateError);
      const { data: updated } = await supabase.from('listings').select('*').eq('id', parts[1]).single();
      return hydrateListing(updated, { full: true });
    }
    if (parts[0] === 'listings' && parts[1] && method === 'DELETE') {
      const user = await requireUser(['owner', 'admin']);
      const { data: row, error } = await supabase.from('listings').select('*').eq('id', parts[1]).single();
      if (error || !row) throw new ApiError('Ce logement est introuvable.', 404);
      await assertListingAccess(user, row);
      const { data: bookings } = await supabase.from('bookings').select('id').eq('listing_id', parts[1]).limit(1);
      if (bookings?.length) {
        const { error: archiveError } = await supabase.from('listings').update({ status: 'archived' }).eq('id', parts[1]);
        throwIf(archiveError);
        return { ok: true, archived: true, message: 'L’historique est conservé : le logement a été archivé.' };
      }
      const { error: deleteError } = await supabase.from('listings').delete().eq('id', parts[1]);
      throwIf(deleteError);
      return { ok: true, archived: false, message: 'Le logement a été supprimé.' };
    }
    if (parts[0] === 'offers' && parts[1] && (method === 'PATCH' || method === 'DELETE')) {
      const user = await requireUser(['owner', 'admin']);
      const { data: offer, error } = await supabase.from('offers').select('*, listings!inner(owner_id,status)').eq('id', parts[1]).single();
      if (error || !offer) throw new ApiError('Cette offre est introuvable.', 404);
      const listingRow = { owner_id: offer.listings.owner_id, id: offer.listing_id };
      await assertListingAccess(user, listingRow);
      if (method === 'DELETE') {
        const { data: busy } = await supabase.from('bookings').select('id').eq('offer_id', parts[1]).in('status', ['pending', 'confirmed']).gt('end_at', nowIso()).limit(1);
        if (busy?.length) throw new ApiError('Cette offre a des réservations en cours. Désactivez-la plutôt que de la supprimer.', 409);
        if (offer.listings.status === 'published' && offer.active) {
          const { data: remaining } = await supabase.from('offers').select('active').eq('listing_id', offer.listing_id).neq('id', parts[1]);
          const { data: listingFull } = await supabase.from('listings').select('*').eq('id', offer.listing_id).single();
          const hydrated = await hydrateListing(listingFull);
          assertPublishable(hydrated, (remaining || []).map(r => ({ active: r.active })));
        }
        const { error: deleteError } = await supabase.from('offers').delete().eq('id', parts[1]);
        throwIf(deleteError);
        return { ok: true };
      }
      validateOfferInput(body, true);
      const next = { ...offer, ...body };
      const { data: dup } = await supabase.from('offers').select('id').eq('listing_id', offer.listing_id).eq('unit', next.unit).neq('id', parts[1]).single();
      if (dup) throw new ApiError('Une offre existe déjà pour cette durée.', 409);
      if (!next.active && offer.active) {
        const { data: listingFull } = await supabase.from('listings').select('*').eq('id', offer.listing_id).single();
        if (listingFull.status === 'published') {
          const { data: all } = await supabase.from('offers').select('id,active').eq('listing_id', offer.listing_id);
          const hydrated = await hydrateListing(listingFull);
          assertPublishable(hydrated, (all || []).filter(o => o.id !== parts[1]).concat([{ active: next.active }]));
        }
      }
      const { data: updated, error: updateError } = await supabase.from('offers').update({ unit: next.unit, label: next.label, price: next.price, active: next.active }).eq('id', parts[1]).select('*').single();
      throwIf(updateError);
      return { ...updated, active: Boolean(updated.active) };
    }
    if (parts[0] === 'availability' && parts[1] && method === 'DELETE') {
      const user = await requireUser(['owner', 'admin']);
      const { data: block, error } = await supabase.from('availability_blocks').select('*, listings!inner(owner_id)').eq('id', parts[1]).single();
      if (error || !block) throw new ApiError('Cette période est introuvable.', 404);
      await assertListingAccess(user, { owner_id: block.listings.owner_id });
      const { error: deleteError } = await supabase.from('availability_blocks').delete().eq('id', parts[1]);
      throwIf(deleteError);
      return { ok: true };
    }
    // Réservations
    if (pathname === '/bookings' && method === 'GET') {
      const user = await requireUser();
      let q = supabase.from('bookings').select('*').order('created_at', { ascending: false });
      if (user.role === 'owner') q = q.eq('owner_id', user.id);
      else if (user.role === 'renter') q = q.eq('renter_id', user.id);
      if (query.get('status')) q = q.eq('status', query.get('status'));
      const { data, error } = await q;
      throwIf(error);
      return enrichBookings(data || []);
    }
    if (pathname === '/bookings' && method === 'POST') return handleCreateBooking(body);
    if (parts[0] === 'bookings' && parts[1] && parts[2] === 'status' && method === 'PATCH') {
      const user = await requireUser();
      const { data: booking, error } = await supabase.from('bookings').select('*').eq('id', parts[1]).single();
      if (error || !booking) throw new ApiError('Cette réservation est introuvable.', 404);
      if (user.role !== 'admin' && booking.renter_id !== user.id && booking.owner_id !== user.id) throw new ApiError('Vous n’avez pas accès à cette réservation.', 403);
      const status = body?.status;
      if (!['confirmed', 'declined', 'cancelled'].includes(status)) throw new ApiError('Statut invalide.', 400);
      const isManager = user.role === 'admin' || booking.owner_id === user.id;
      if (status === 'cancelled') {
        if (!['pending', 'confirmed'].includes(booking.status) || new Date(booking.start_at) <= new Date()) throw new ApiError('Seule une réservation à venir, en attente ou confirmée, peut être annulée.', 409);
      } else if (!isManager || booking.status !== 'pending') {
        throw new ApiError('Seul le propriétaire peut répondre à une demande en attente.', 409);
      }
      if (status === 'confirmed') {
        const { data: listing } = await supabase.from('listings').select('status').eq('id', booking.listing_id).single();
        if (listing?.status !== 'published') throw new ApiError('Le logement doit être publié pour confirmer une demande.', 409);
      }
      const { data: updated, error: updateError } = await supabase.from('bookings').update({ status, cancellation_reason: (body.reason || '').slice(0, 500) }).eq('id', parts[1]).select('*').single();
      throwIf(updateError);
      return enrichBooking(updated);
    }
    if (parts[0] === 'bookings' && parts[1] && method === 'GET') {
      const user = await requireUser();
      const { data: booking, error } = await supabase.from('bookings').select('*').eq('id', parts[1]).single();
      if (error || !booking) throw new ApiError('Cette réservation est introuvable.', 404);
      if (user.role !== 'admin' && booking.renter_id !== user.id && booking.owner_id !== user.id) throw new ApiError('Vous n’avez pas accès à cette réservation.', 403);
      return enrichBooking(booking);
    }
    // Uploads (Supabase Storage)
    if (pathname === '/uploads' && method === 'POST') {
      const user = await requireUser(['owner', 'admin']);
      const file = body?.get?.('photo');
      if (!file) throw new ApiError('Choisissez une photo à importer.', 400);
      if (file.size > 5 * 1024 * 1024) throw new ApiError('La photo dépasse la limite de 5 Mo.', 400);
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
      if (!ext) throw new ApiError('Formats acceptés : JPG, PNG ou WebP.', 400);
      const filePath = `${user.id}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from('listing-photos').upload(filePath, file, { contentType: file.type, upsert: false });
      throwIf(uploadError);
      const { data } = supabase.storage.from('listing-photos').getPublicUrl(filePath);
      return { url: data.publicUrl };
    }
    // Tableaux de bord
    if (pathname === '/owner/overview' && method === 'GET') {
      const user = await requireUser(['owner', 'admin']);
      let listingsQ = supabase.from('listings').select('status');
      let bookingsQ = supabase.from('bookings').select('status,rental_price');
      if (user.role !== 'admin') { listingsQ = listingsQ.eq('owner_id', user.id); bookingsQ = bookingsQ.eq('owner_id', user.id); }
      const [{ data: listings }, { data: bookings }] = await Promise.all([listingsQ, bookingsQ]);
      const group = (rows, amountField) => {
        const map = new Map();
        for (const r of rows || []) { const cur = map.get(r.status) || { status: r.status, n: 0, amount: 0 }; cur.n += 1; cur.amount += Number(r[amountField]) || 0; map.set(r.status, cur); }
        return [...map.values()];
      };
      const bookingGroups = group(bookings, 'rental_price');
      return { listings: group(listings, null).map(({ status, n }) => ({ status, n })), bookings: bookingGroups, pending: bookingGroups.find(b => b.status === 'pending')?.n || 0, revenue: bookingGroups.filter(b => ['confirmed', 'completed'].includes(b.status)).reduce((n, b) => n + b.amount, 0) };
    }
    if (pathname === '/admin/overview' && method === 'GET') {
      await requireUser(['admin']);
      const [{ data: users }, { data: listingsRows }, { data: bookingsRows }] = await Promise.all([
        supabase.from('profiles').select('*').order('created_at', { ascending: false }),
        supabase.from('listings').select('*').order('updated_at', { ascending: false }),
        supabase.from('bookings').select('*').order('created_at', { ascending: false }),
      ]);
      const bookings = await enrichBookings(bookingsRows || []);
      return {
        stats: {
          users: users?.length || 0, listings: listingsRows?.length || 0,
          published: (listingsRows || []).filter(l => l.status === 'published').length,
          bookings: bookingsRows?.length || 0,
          pending: (bookingsRows || []).filter(b => b.status === 'pending').length,
          volume: (bookingsRows || []).filter(b => ['confirmed', 'completed'].includes(b.status)).reduce((n, b) => n + Number(b.total), 0),
        },
        users: users || [],
        listings: await hydrateListings(listingsRows || []),
        bookings,
      };
    }
    throw new ApiError('Cette ressource est introuvable.', 404);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof AppError) throw new ApiError(error.message, error.status || 400);
    throw mapError(error, 500);
  }
}

export function useResource(path) {
  const [state, setState] = useState({ data: null, loading: !!path, error: null });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  useEffect(() => {
    if (!path) { setState({ data: null, loading: false, error: null }); return; }
    let active = true;
    setState({ data: null, loading: true, error: null });
    api(path).then(data => { if (active) setState({ data, loading: false, error: null }); }).catch(error => { if (active) setState({ data: null, loading: false, error }); });
    return () => { active = false; };
  }, [path, version]);
  return { ...state, reload, setData: data => setState(s => ({ ...s, data: typeof data === 'function' ? data(s.data) : data })) };
}
export function queryString(values) { const p = new URLSearchParams(); Object.entries(values).forEach(([k, v]) => { if (v !== '' && v != null && v !== false) p.set(k, String(v)); }); return p.toString(); }
