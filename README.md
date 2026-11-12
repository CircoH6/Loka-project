# Loka — React + Supabase, hébergeable sur Vercel

**Un lieu à vous, à votre rythme.** Prototype full-stack de location flexible au Bénin : quelques heures, une demi-journée, une journée, une nuit, une semaine ou plusieurs mois. Interface en français, prix en FCFA, paiements **simulés**.

## Architecture

| Couche | Technologie |
|---|---|
| Frontend | React 19 + Vite + React Router (site statique) |
| Backend | Supabase : Postgres + Auth + Storage (RLS) |
| Hébergement | Vercel (build statique `dist/`, rewrites SPA) |

Le frontend parle **directement** à Supabase via `@supabase/supabase-js` (PostgREST + Auth + Storage). Il n’y a plus de serveur Express : la sécurité est assurée par les politiques RLS, et les prix / chevauchements sont recalculés par des triggers Postgres.

```
src/lib/supabase.js   client Supabase (clés VITE_*)
src/lib/api.js        couche d’accès données (mêmes routes que l’ancien backend)
src/lib/domain.js     règles métier (durées, prix FCFA, intervalles)
supabase/migrations/  schéma Postgres, RLS, triggers, bucket Storage
scripts/seed-supabase.mjs  seed démo (comptes + logements + réservations)
```

## Démarrer en local

Prérequis : Node.js >= 20.

```bash
npm install
cp .env.example .env.local   # renseignez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY
npm run dev                  # http://localhost:3000
```

## Supabase : créer le backend

1. Créez un projet sur [supabase.com](https://supabase.com) (région `eu-west-1` recommandée).
2. Appliquez le schéma : ouvrez **SQL Editor** et exécutez `supabase/migrations/20261112000000_loka_schema.sql`.
3. Dans **Authentication → Providers**, activez **Email** et cochez **Confirm email** décoché (ou activez l’auto-confirmation) pour que l’inscription démo soit immédiate.
4. Récupérez **Project URL** et **anon public key** (Settings → API) dans `.env.local`.
5. Amorcez les données de démonstration :

```bash
# SUPABASE_SERVICE_ROLE_KEY = clé service_role (Settings → API, à ne jamais exposer côté client)
VITE_SUPABASE_URL=https://votre-projet.supabase.co SUPABASE_SERVICE_ROLE_KEY=... npm run seed
```

## Comptes de démonstration

Connexion en un clic depuis l’écran de connexion, ou avec le mot de passe commun `Loka2026!` :

| Rôle | E-mail |
|---|---|
| Voyageur | `grace@loka.demo` |
| Propriétaire | `rodrigue@loka.demo` |
| Administrateur | `nadege@loka.demo` |

## Déployer sur Vercel

1. Poussez ce dépôt sur GitHub.
2. Sur [vercel.com](https://vercel.com) → **Add New → Project** → importez le dépôt.
   - Framework : **Vite**, Build : `npm run build`, Output : `dist` (déjà décrit dans `vercel.json`).
3. Ajoutez les variables d’environnement : `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (Production + Preview).
4. Dans Supabase (**Authentication → URL Configuration**), ajoutez l’URL Vercel à **Site URL** et **Redirect URLs**.
5. Déployez : chaque push sur la branche déploie automatiquement une preview.

## Fonctionnalités

- Recherche par ville/quartier, date, durée, voyageurs et filtres.
- fiches logements, photos (Storage Supabase), équipements, règles, calendrier de disponibilité.
- Devis en temps réel : prix du séjour + frais Loka de 5 % séparés, en FCFA (recalculés côté base).
- Réservation de démonstration : immédiate ou sur demande, statuts clairs, protection anti-chevauchement.
- Espace voyageur : favoris, séjours, profil.
- Espace propriétaire : CRUD logements/offres, publication/archivage, disponibilités, demandes.
- Espace administrateur : vue d’ensemble logements, membres, réservations.
- Persistance Supabase : profils, logements, offres, blocages, réservations, favoris.

## Tests

```bash
npm test       # règles métier + couche d’accès (sans réseau Supabase)
npm run build  # build de production
```

## Important

Loka est un **prototype** : logements, prix, avis et paiements sont fictifs. Aucun paiement réel n’est traité, aucune coordonnée bancaire n’est demandée. Les photos sont des illustrations (voir `public/images/SOURCES.md`).
