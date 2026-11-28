import { createClient } from '@supabase/supabase-js';
import type { ScanSession } from '../src/types/index.js';

const url = process.env.SUPABASE_URL?.trim();
const key = process.env.SUPABASE_SECRET_KEY?.trim();
const supabase = url && key ? createClient(url, key) : null;

export async function saveSessionToDb(session: ScanSession, clientId = ''): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('scan_sessions')
    .upsert({ id: session.id, client_id: clientId, data: session });
  if (error) console.error('Supabase save error:', error.message);
}

export async function loadSessionsFromDb(clientId: string): Promise<ScanSession[]> {
  if (!supabase || !clientId) return [];
  const { data, error } = await supabase
    .from('scan_sessions')
    .select('data')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });
  if (error) {
    console.error('Supabase load error:', error.message);
    return [];
  }
  return (data ?? []).map((row) => row.data as ScanSession);
}

export async function deleteSessionFromDb(id: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('scan_sessions').delete().eq('id', id);
  if (error) console.error('Supabase delete error:', error.message);
}
export async function testDb() {
  if (!supabase) {
    return { ok: false, reason: `Missing env vars: url=${Boolean(url)}, key=${Boolean(key)}` };
  }
  const { error } = await supabase.from('scan_sessions').select('id').limit(1);
  if (error) return { ok: false, reason: error.message };
  return { ok: true, message: 'Supabase connected and scan_sessions table is ready!' };
}
