import { createClient } from '@insforge/sdk';

const INSFORGE_API_URL = import.meta.env.VITE_INSFORGE_API_URL || '';
const INSFORGE_ANON_KEY = import.meta.env.VITE_INSFORGE_ANON_KEY || '';

export const insforge = createClient({
  baseUrl: INSFORGE_API_URL,
  anonKey: INSFORGE_ANON_KEY,
});

export const PROJECT_ID = import.meta.env.VITE_INSFORGE_PROJECT_ID || '';
