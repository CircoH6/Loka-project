// Seed Loka sur Supabase (Auth + Postgres).
// Usage : VITE_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run seed
// Crée les comptes de démonstration, les profils, les logements, les offres,
// un blocage, l'historique de réservations et les favoris. Idempotent.
import { createClient } from '@supabase/supabase-js';

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Manquant : VITE_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY (voir .env.example).');
  process.exit(1);
}
const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const PASSWORD = 'Loka2026!';

const USERS = [
  { id: '11111111-1111-4111-8111-111111111111', email: 'grace@loka.demo', name: 'Grâce Hounkpatin', role: 'renter', city: 'Cotonou', color: '#f1dfcb', bio: 'Curieuse, toujours partante pour découvrir le Bénin.' },
  { id: '22222222-2222-4222-8222-222222222222', email: 'rodrigue@loka.demo', name: 'Rodrigue Dossou', role: 'owner', city: 'Cotonou', color: '#dfe8d9', bio: 'Des lieux accueillants, des séjours à votre rythme. Bienvenue chez vous.' },
  { id: '33333333-3333-4333-8333-333333333333', email: 'nadege@loka.demo', name: 'Nadège Assogba', role: 'admin', city: 'Porto-Novo', color: '#e6e0ef', bio: 'L’équipe Loka, au service des voyageurs et des propriétaires.' },
  { id: '44444444-4444-4444-8444-444444444444', email: 'ami@loka.demo', name: 'Ami Tokpo', role: 'renter', city: 'Porto-Novo', color: '#e4e9d8', bio: 'Compte de démonstration Loka.' },
  { id: '55555555-5555-4555-8555-555555555555', email: 'selom@loka.demo', name: 'Sélom Agbodjan', role: 'renter', city: 'Abomey-Calavi', color: '#eee0d7', bio: 'Compte de démonstration Loka.' },
  { id: '66666666-6666-4666-8666-666666666666', email: 'farid@loka.demo', name: 'Faridath Ali', role: 'renter', city: 'Cotonou', color: '#dce8eb', bio: 'Compte de démonstration Loka.' },
  { id: '77777777-7777-4777-8777-777777777777', email: 'joel@loka.demo', name: 'Joël Kpadonou', role: 'owner', city: 'Porto-Novo', color: '#e4e9d8', bio: 'Compte de démonstration Loka.' },
  { id: '88888888-8888-4888-8888-888888888888', email: 'lea@loka.demo', name: 'Léa Gbaguidi', role: 'renter', city: 'Cotonou', color: '#eee0d7', bio: 'Compte de démonstration Loka.' },
];
const byEmail = Object.fromEntries(USERS.map(u => [u.email, u]));
const RULES = ['Respecter le calme du voisinage après 22 h.', 'Ne pas fumer à l’intérieur du logement.', 'Prévenir le propriétaire de votre heure d’arrivée.', 'Les fêtes et événements ne sont pas autorisés.'];
const DESC = {
  apartment: 'Posez vos valises dans ce logement lumineux, pensé pour vous faire sentir chez vous. Un salon accueillant, une cuisine équipée et une connexion Wi-Fi fiable vous accompagnent, le temps d’une escapade ou d’un séjour professionnel. Le quartier vivant vous permet de rejoindre facilement les marchés, les cafés et les transports. Les tarifs s’adaptent à votre rythme, de quelques heures à plusieurs mois.',
  villa: 'Une parenthèse de douceur dans un écrin de verdure. Cette villa spacieuse associe les matières naturelles au confort contemporain : chambres aérées, séjour ouvert sur le jardin et espaces extérieurs invitants. Profitez d’un cadre calme pour vos retrouvailles en famille, votre télétravail ou un séjour longue durée. Le propriétaire vous accueille avec les bonnes adresses du quartier.',
  studio: 'Un petit cocon fonctionnel, idéal pour une escapade à deux ou un déplacement professionnel. Vous trouverez un coin nuit confortable, un espace pour travailler et tout le nécessaire pour préparer vos repas. Situé à proximité des commerces et des axes de transport, ce studio est une adresse pratique pour découvrir la ville à votre rythme.',
};
const LISTINGS = [
  { id: 'l-01', title: 'Le patio des possibles', type: 'Villa', city: 'Cotonou', neighborhood: 'Fidjrossè', address: 'Rue de la plage, Fidjrossè', capacity: 6, bedrooms: 3, beds: 4, bathrooms: 2, photos: ['loka-hero', 'interior-1', 'apartment-1'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Piscine', 'Parking', 'Jardin', 'Groupe électrogène'], prices: { hour: 8000, half_day: 25000, day: 35000, night: 45000, week: 245000, month: 780000 }, instant: true, rating: 4.96, reviews: 38, description: DESC.villa },
  { id: 'l-02', title: 'Un appartement, un peu de soleil', type: 'Appartement', city: 'Cotonou', neighborhood: 'Haie Vive', address: 'Avenue Jean-Paul II, Haie Vive', capacity: 4, bedrooms: 2, beds: 2, bathrooms: 2, photos: ['apartment-1', 'interior-2', 'apartment-2'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Parking', 'Espace de travail', 'Sécurité 24/7'], prices: { hour: 4000, half_day: 12000, day: 18000, night: 25000, week: 145000, month: 460000 }, instant: true, rating: 4.92, reviews: 26, description: DESC.apartment },
  { id: 'l-03', title: 'Le cocon de Porto-Novo', type: 'Studio', city: 'Porto-Novo', neighborhood: 'Ouando', address: 'Rue des marchés, Ouando', capacity: 2, bedrooms: 1, beds: 1, bathrooms: 1, photos: ['studio-1', 'apartment-3', 'interior-2'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Espace de travail', 'Eau chaude'], prices: { hour: 2500, half_day: 7500, day: 11000, night: 15000, week: 85000, month: 270000 }, instant: true, rating: 4.88, reviews: 19, description: DESC.studio },
  { id: 'l-04', title: 'La résidence aux palmiers', type: 'Résidence', city: 'Abomey-Calavi', neighborhood: 'Arconville', address: 'Route d’Arconville, près du carrefour', capacity: 4, bedrooms: 2, beds: 2, bathrooms: 1, photos: ['residence-1', 'apartment-2', 'interior-1'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Parking', 'Balcon', 'Groupe électrogène', 'Sécurité 24/7'], prices: { hour: 3500, half_day: 10000, day: 15000, night: 20000, week: 115000, month: 350000 }, instant: false, rating: 4.85, reviews: 31, description: DESC.apartment },
  { id: 'l-05', title: 'Les jours tranquilles', type: 'Appartement', city: 'Cotonou', neighborhood: 'Cadjèhoun', address: 'Rue de l’entente, Cadjèhoun', capacity: 3, bedrooms: 1, beds: 2, bathrooms: 1, photos: ['apartment-2', 'interior-2', 'apartment-3'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Balcon', 'Espace de travail', 'Lave-linge'], prices: { night: 22000, week: 130000, month: 390000 }, instant: true, rating: 4.90, reviews: 22, description: DESC.apartment },
  { id: 'l-06', title: 'La maison du manguier', type: 'Villa', city: 'Porto-Novo', neighborhood: 'Tokpota', address: 'Quartier Tokpota, rue du manguier', capacity: 8, bedrooms: 4, beds: 5, bathrooms: 3, photos: ['villa-2', 'interior-1', 'apartment-1'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Parking', 'Jardin', 'Eau chaude', 'Groupe électrogène'], prices: { day: 30000, night: 40000, week: 230000, month: 720000 }, instant: false, rating: 4.94, reviews: 17, description: DESC.villa },
  { id: 'l-07', title: 'Votre escale à Zogbadjè', type: 'Studio', city: 'Abomey-Calavi', neighborhood: 'Zogbadjè', address: 'À proximité du campus d’Abomey-Calavi', capacity: 2, bedrooms: 1, beds: 1, bathrooms: 1, photos: ['studio-2', 'apartment-3', 'interior-2'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Espace de travail', 'Parking'], prices: { hour: 2000, half_day: 6000, day: 9000, night: 12000, week: 70000, month: 210000 }, instant: true, rating: 4.81, reviews: 43, description: DESC.studio },
  { id: 'l-08', title: 'L’adresse des artistes', type: 'Chambre privée', city: 'Porto-Novo', neighborhood: 'Centre-ville', address: 'Rue Toffa, Centre-ville', capacity: 2, bedrooms: 1, beds: 1, bathrooms: 1, photos: ['room-1', 'interior-1', 'apartment-3'], amenities: ['Wi-Fi', 'Climatisation', 'Eau chaude', 'Espace de travail'], prices: { hour: 2000, day: 8000, night: 12000, week: 65000, month: 190000 }, instant: true, rating: 4.87, reviews: 14, description: DESC.studio },
  { id: 'l-09', title: 'Le refuge de Ganhi', type: 'Appartement', city: 'Cotonou', neighborhood: 'Ganhi', address: 'Boulevard Saint-Michel, Ganhi', capacity: 4, bedrooms: 2, beds: 2, bathrooms: 1, photos: ['apartment-3', 'interior-1', 'interior-2'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Parking', 'Lave-linge', 'Sécurité 24/7'], prices: { night: 28000, week: 160000, month: 480000 }, instant: false, rating: 4.83, reviews: 29, description: DESC.apartment },
  { id: 'l-10', title: 'La villa aux heures dorées', type: 'Villa', city: 'Cotonou', neighborhood: 'Kindonou', address: 'Quartier Kindonou, voie pavée', capacity: 6, bedrooms: 3, beds: 3, bathrooms: 2, photos: ['villa-3', 'interior-1', 'apartment-2'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Parking', 'Jardin', 'Piscine', 'Groupe électrogène'], prices: { night: 50000, week: 280000, month: 850000 }, instant: false, rating: 4.97, reviews: 12, description: DESC.villa },
  { id: 'l-11', title: 'Le nid d’Akassato', type: 'Appartement', city: 'Abomey-Calavi', neighborhood: 'Akassato', address: 'Route d’Akassato, zone résidentielle', capacity: 4, bedrooms: 2, beds: 2, bathrooms: 1, photos: ['interior-1', 'interior-2', 'apartment-3'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Parking', 'Balcon', 'Jardin'], prices: { night: 18000, week: 100000, month: 300000 }, instant: true, rating: 4.80, reviews: 21, description: DESC.apartment },
  { id: 'l-12', title: 'Le jardin de Djassin', type: 'Villa', city: 'Porto-Novo', neighborhood: 'Djassin', address: 'Voie de Djassin, quartier résidentiel', capacity: 5, bedrooms: 3, beds: 3, bathrooms: 2, photos: ['villa-4', 'interior-1', 'apartment-1'], amenities: ['Wi-Fi', 'Climatisation', 'Cuisine équipée', 'Piscine', 'Parking', 'Jardin'], prices: { night: 35000, week: 195000, month: 620000 }, instant: false, rating: 4.89, reviews: 16, status: 'draft', description: DESC.villa },
  { id: 'l-13', title: 'L’atelier de Catchi', type: 'Studio', city: 'Porto-Novo', neighborhood: 'Catchi', address: 'Rue de Catchi, Porto-Novo', capacity: 2, bedrooms: 1, beds: 1, bathrooms: 1, photos: ['studio-1', 'apartment-3'], amenities: ['Wi-Fi', 'Climatisation', 'Espace de travail'], prices: { night: 14000, month: 240000 }, instant: true, rating: 4.70, reviews: 8, status: 'archived', description: DESC.studio },
];
const LABELS = { hour: 'À l’heure', half_day: 'La demi-journée', day: 'La journée', night: 'La nuit', week: 'La semaine', month: 'Le mois' };
const HOURS = { hour: 1, half_day: 6, day: 12, night: 12, week: 168 };
function addMonths(date, months) { const d = new Date(date); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return d; }
function price(price, qty) { const rental = price * qty; const fee = Math.round(rental * 0.05); return { rental, fee, total: rental + fee }; }

async function ensureUser(u) {
  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const existing = (list?.users || []).find(x => x.email === u.email);
  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing.id, { password: PASSWORD, email_confirm: true, user_metadata: { name: u.name, role: u.role } });
    if (error) throw error;
    // Si l'UUID diffère de celui attendu, on recrée proprement.
    if (existing.id !== u.id) {
      await admin.auth.admin.deleteUser(existing.id);
    } else {
      return;
    }
  }
  const { error } = await admin.auth.admin.createUser({ id: u.id, email: u.email, password: PASSWORD, email_confirm: true, user_metadata: { name: u.name, role: u.role } });
  if (error) throw error;
}

async function main() {
  console.log('Seed Loka →', url);
  for (const u of USERS) { await ensureUser(u); console.log('  compte', u.email); }
  for (const u of USERS) {
    const { error } = await admin.from('profiles').upsert({ id: u.id, email: u.email, name: u.name, role: u.role, city: u.city, color: u.color, bio: u.bio }, { onConflict: 'id' });
    if (error) throw error;
  }
  // Nettoyage idempotent des données de seed.
  await admin.from('bookings').delete().like('id', 'LK-DEMO%');
  await admin.from('favorites').delete().in('user_id', USERS.map(u => u.id));
  await admin.from('availability_blocks').delete().eq('id', 'block-demo-1');
  await admin.from('offers').delete().like('id', 'l-%');
  await admin.from('listings').delete().like('id', 'l-%');

  const ownerOf = id => ['l-03', 'l-06', 'l-08', 'l-12', 'l-13'].includes(id) ? byEmail['joel@loka.demo'].id : byEmail['rodrigue@loka.demo'].id;
  for (const l of LISTINGS) {
    const { error } = await admin.from('listings').insert({
      id: l.id, owner_id: ownerOf(l.id), title: l.title, description: l.description, type: l.type, city: l.city,
      neighborhood: l.neighborhood, address: l.address, capacity: l.capacity, bedrooms: l.bedrooms, beds: l.beds,
      bathrooms: l.bathrooms, photos: l.photos.map(p => `/images/${p}.webp`), amenities: l.amenities, rules: RULES,
      status: 'draft', instant_booking: l.instant, rating: l.rating, review_count: l.reviews,
    });
    if (error) throw error;
    const { error: offersError } = await admin.from('offers').insert(Object.entries(l.prices).map(([unit, p]) => ({ id: `${l.id}-${unit}`, listing_id: l.id, unit, label: LABELS[unit], price: p, active: true })));
    if (offersError) throw offersError;
    const { error: pubError } = await admin.from('listings').update({ status: l.status || 'published' }).eq('id', l.id);
    if (pubError) throw pubError;
  }
  console.log(`  ${LISTINGS.length} logements`);

  const todayBenin = new Date(Date.now() + 3600000).toISOString().slice(0, 10);
  const at = (days, hour = 13) => { const d = new Date(`${todayBenin}T${String(hour).padStart(2, '0')}:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString(); };
  const { error: blockError } = await admin.from('availability_blocks').insert({ id: 'block-demo-1', listing_id: 'l-01', start_at: at(5), end_at: at(7), reason: 'Entretien de la piscine' });
  if (blockError) throw blockError;

  const BOOKINGS = [
    ['LK-DEMO1001', 'l-02', 'grace@loka.demo', 'night', 2, at(3, 19), 'confirmed'],
    ['LK-DEMO1002', 'l-04', 'grace@loka.demo', 'week', 1, at(14, 13), 'pending'],
    ['LK-DEMO1003', 'l-01', 'grace@loka.demo', 'night', 2, at(-20, 19), 'completed'],
    ['LK-DEMO1004', 'l-04', 'grace@loka.demo', 'night', 1, at(-40, 19), 'cancelled'],
    ['LK-DEMO1005', 'l-10', 'ami@loka.demo', 'week', 1, at(8, 13), 'pending'],
    ['LK-DEMO1006', 'l-05', 'selom@loka.demo', 'night', 3, at(10, 19), 'confirmed'],
    ['LK-DEMO1007', 'l-06', 'farid@loka.demo', 'month', 2, at(20, 13), 'pending'],
    ['LK-DEMO1008', 'l-07', 'lea@loka.demo', 'month', 1, at(-35, 13), 'completed'],
    ['LK-DEMO1009', 'l-08', 'ami@loka.demo', 'night', 1, at(4, 19), 'confirmed'],
    ['LK-DEMO1010', 'l-09', 'selom@loka.demo', 'week', 1, at(12, 13), 'pending'],
  ];
  for (const [id, lid, renterEmail, unit, qty, start, desired] of BOOKINGS) {
    const l = LISTINGS.find(x => x.id === lid);
    const p = price(l.prices[unit], qty);
    const startDate = new Date(start);
    const end = unit === 'month' ? addMonths(startDate, qty) : new Date(startDate.getTime() + qty * HOURS[unit] * 3600000);
    const { error } = await admin.from('bookings').insert({
      id, listing_id: lid, renter_id: byEmail[renterEmail].id, owner_id: ownerOf(lid), offer_id: `${lid}-${unit}`,
      status: 'pending', start_at: start, end_at: end.toISOString(), unit, quantity: qty,
      rental_price: p.rental, platform_fee: p.fee, total: p.total, unit_price: l.prices[unit],
      listing_title: l.title, listing_city: `${l.city} · ${l.neighborhood}`, listing_photo: `/images/${l.photos[0]}.webp`,
      message: 'Bonjour, j’ai hâte de découvrir votre logement. Séjour de démonstration.',
      payment_method: 'simulation', payment_status: 'simulated',
    });
    if (error) throw error;
    // Le trigger a figé le statut (confirmé si réservation immédiate, sinon en attente).
    // On applique ensuite le statut historique souhaité quand la transition l'autorise.
    const { data: current } = await admin.from('bookings').select('status').eq('id', id).single();
    if (current?.status !== desired) {
      const { error: updateError } = await admin.from('bookings').update({ status: desired }).eq('id', id);
      if (updateError) console.warn(`  ${id} : statut ${current?.status} conservé (${updateError.message})`);
    }
  }
  console.log(`  ${BOOKINGS.length} réservations`);

  const { error: favError } = await admin.from('favorites').insert([
    { user_id: byEmail['grace@loka.demo'].id, listing_id: 'l-01' },
    { user_id: byEmail['grace@loka.demo'].id, listing_id: 'l-03' },
    { user_id: byEmail['ami@loka.demo'].id, listing_id: 'l-02' },
  ]);
  if (favError) throw favError;
  console.log('Seed terminé. Comptes démo (mot de passe Loka2026!) : grace@loka.demo, rodrigue@loka.demo, nadege@loka.demo');
}
main().catch(e => { console.error(e.message || e); process.exit(1); });
