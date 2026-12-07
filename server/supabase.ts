import { createClient } from '@supabase/supabase-js';
import type { AgentChatThread, ScanSession } from '../src/types/index.js';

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
export interface UserProfile {
  github_id: string;
  username: string;
  name: string;
  avatar_url: string;
  last_login?: string;
}

export async function saveUserProfile(profile: UserProfile): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase
    .from('user_profiles')
    .upsert({ ...profile, last_login: new Date().toISOString() });
  if (error) console.error('Supabase profile save error:', error.message);
}

export async function getUserProfile(githubId: string): Promise<UserProfile | null> {
  if (!supabase || !githubId) return null;
  const { data, error } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('github_id', githubId)
    .single();
  if (error) return null;
  return data as UserProfile;
}

export async function saveChatToDb(chat: AgentChatThread, clientId = ''): Promise<void> {
  if (!supabase || !clientId) return;
  const { error } = await supabase
    .from('agent_chats')
    .upsert({
      id: chat.id,
      client_id: clientId,
      data: chat,
      updated_at: chat.updatedAt || new Date().toISOString(),
    });
  if (error) console.error('Supabase chat save error:', error.message);
}

export async function loadChatsFromDb(clientId: string): Promise<AgentChatThread[]> {
  if (!supabase || !clientId) return [];
  const { data, error } = await supabase
    .from('agent_chats')
    .select('data')
    .eq('client_id', clientId)
    .order('updated_at', { ascending: false });
  if (error) {
    console.error('Supabase chat load error:', error.message);
    return [];
  }
  return (data ?? []).map((row) => row.data as AgentChatThread);
}

export async function deleteChatFromDb(id: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('agent_chats').delete().eq('id', id);
  if (error) console.error('Supabase chat delete error:', error.message);
}
