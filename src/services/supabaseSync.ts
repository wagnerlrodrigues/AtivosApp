import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { PulseQuantPayload, SupabaseConfig } from '../types/pulsequant';

const SB_CONFIG_STORAGE_KEY = 'pulsequant_sb_config_v2';

export const DEFAULT_SUPABASE_CONFIG: SupabaseConfig = {
  url: '',
  anonKey: '',
  workspaceId: 'carteira-principal',
};

export function loadSupabaseConfig(): SupabaseConfig {
  try {
    const raw = localStorage.getItem(SB_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SupabaseConfig>;
      return {
        url: parsed.url || '',
        anonKey: parsed.anonKey || '',
        workspaceId: parsed.workspaceId || 'carteira-principal',
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_SUPABASE_CONFIG };
}

export function saveSupabaseConfig(cfg: SupabaseConfig): void {
  try {
    localStorage.setItem(SB_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

/**
 * Magic Hash Link Parser (#sb_url=...&sb_key=...&ws=...)
 * Compatível com acesso rápido multi-dispositivo e Deep Link pulsequant://auth
 */
export function parseMagicHashLink(hashOrUrl: string): Partial<SupabaseConfig> | null {
  const queryPart = hashOrUrl.includes('#')
    ? hashOrUrl.split('#')[1]
    : hashOrUrl.includes('?')
      ? hashOrUrl.split('?')[1]
      : '';
  if (!queryPart) return null;

  const params = new URLSearchParams(queryPart);
  const url = params.get('sb_url') || undefined;
  const anonKey = params.get('sb_key') || undefined;
  const workspaceId = params.get('ws') || undefined;

  if (!url && !anonKey && !workspaceId) return null;
  return { url, anonKey, workspaceId };
}

export function buildMagicHashLink(cfg: SupabaseConfig): string {
  const params = new URLSearchParams();
  if (cfg.url) params.set('sb_url', cfg.url);
  if (cfg.anonKey) params.set('sb_key', cfg.anonKey);
  if (cfg.workspaceId) params.set('ws', cfg.workspaceId);
  return `pulsequant://auth?${params.toString()}`;
}

let cachedClient: { key: string; client: SupabaseClient } | null = null;

export function getSupabaseClient(cfg: SupabaseConfig): SupabaseClient | null {
  if (!cfg.url.trim() || !cfg.anonKey.trim()) return null;
  const cacheKey = `${cfg.url.trim()}|${cfg.anonKey.trim()}`;
  if (cachedClient && cachedClient.key === cacheKey) {
    return cachedClient.client;
  }
  try {
    const client = createClient(cfg.url.trim(), cfg.anonKey.trim());
    cachedClient = { key: cacheKey, client };
    return client;
  } catch {
    return null;
  }
}

export function resolveWorkspaceId(cfg: SupabaseConfig, user: User | null): string {
  if (user?.id) {
    return `user_${user.id}`;
  }
  return cfg.workspaceId.trim() || 'carteira-principal';
}

export async function pullWorkspaceFromSupabase(
  cfg: SupabaseConfig,
  user: User | null
): Promise<{ payload: PulseQuantPayload | null; updatedAt?: string; error?: string }> {
  const client = getSupabaseClient(cfg);
  if (!client) {
    return { payload: null, error: 'Configure a URL e a Anon Key do Supabase.' };
  }
  const workspaceId = resolveWorkspaceId(cfg, user);
  const { data, error } = await client
    .from('pulsequant_workspaces')
    .select('payload, updated_at')
    .eq('workspace_id', workspaceId)
    .maybeSingle();

  if (error) {
    return { payload: null, error: error.message };
  }
  if (!data?.payload) {
    return { payload: null };
  }
  return {
    payload: data.payload as PulseQuantPayload,
    updatedAt: data.updated_at as string | undefined,
  };
}

export async function pushWorkspaceToSupabase(
  cfg: SupabaseConfig,
  user: User | null,
  payload: PulseQuantPayload
): Promise<{ ok: boolean; updatedAt?: string; error?: string }> {
  const client = getSupabaseClient(cfg);
  if (!client) {
    return { ok: false, error: 'Configure a URL e a Anon Key do Supabase.' };
  }
  const workspaceId = resolveWorkspaceId(cfg, user);
  const updatedAt = new Date().toISOString();

  const { error } = await client.from('pulsequant_workspaces').upsert(
    {
      workspace_id: workspaceId,
      user_id: user?.id ?? null,
      payload: { ...payload, savedAt: updatedAt },
      updated_at: updatedAt,
    },
    { onConflict: 'workspace_id' }
  );

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, updatedAt };
}
