import { createClient } from '@supabase/supabase-js';

const url = import.meta.env?.VITE_SUPABASE_URL;
const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(url && anonKey);

if (!isSupabaseConfigured) {
  console.warn('[Loka] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY manquants — voir .env.example et le README.');
}

// Client Supabase (Postgres + Auth + Storage). La clé anon est publique :
// la sécurité est assurée par les politiques RLS côté base.
export const supabase = createClient(url || 'http://localhost:54321', anonKey || 'anon-key-manquant', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const DEMO_PASSWORD = 'Loka2026!';
export const DEMO_ACCOUNTS = [
  { id: 'user-grace', email: 'grace@loka.demo', name: 'Grâce Hounkpatin', role: 'renter', city: 'Cotonou', color: '#f1dfcb' },
  { id: 'user-rodrigue', email: 'rodrigue@loka.demo', name: 'Rodrigue Dossou', role: 'owner', city: 'Cotonou', color: '#dfe8d9' },
  { id: 'user-nadege', email: 'nadege@loka.demo', name: 'Nadège Assogba', role: 'admin', city: 'Porto-Novo', color: '#e6e0ef' },
];
