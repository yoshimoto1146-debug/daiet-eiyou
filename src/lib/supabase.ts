import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * 環境変数および安全なローカルストレージからSupabase接続情報を取得
 */
export function getSupabaseEnv(): { url: string; anonKey: string } {
  let url =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
    (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_URL) ||
    (typeof process !== 'undefined' && process.env?.SUPABASE_URL) ||
    '';

  let anonKey =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
    (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_ANON_KEY) ||
    (typeof process !== 'undefined' && process.env?.SUPABASE_ANON_KEY) ||
    '';

  // クライアント側で直接入力された場合の安全なフォールバック
  if (typeof window !== 'undefined') {
    if (!url) {
      url = window.localStorage.getItem('supabase_custom_url') || '';
    }
    if (!anonKey) {
      anonKey = window.localStorage.getItem('supabase_anon_key') || '';
    }
  }

  return {
    url: String(url).trim(),
    anonKey: String(anonKey).trim(),
  };
}

/**
 * Supabaseが有効に設定されているかを判定
 */
export const isSupabaseConfigured = (): boolean => {
  const { url, anonKey } = getSupabaseEnv();
  return Boolean(
    url &&
      anonKey &&
      url.startsWith('https://') &&
      !url.includes('placeholder') &&
      !url.includes('your-project') &&
      anonKey.length > 20
  );
};

/**
 * Supabaseクライアントの初期化（シングルトン）
 */
let clientInstance: SupabaseClient | null = null;

export const getSupabaseClient = (): SupabaseClient | null => {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!clientInstance) {
    const { url, anonKey } = getSupabaseEnv();
    clientInstance = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return clientInstance;
};

/**
 * クライアント側でのキー直接設定（AIや外部に送信せず、ブラウザ内のみで保持）
 */
export const saveSupabaseClientKey = (anonKey: string, url?: string): void => {
  if (typeof window !== 'undefined') {
    if (anonKey) {
      window.localStorage.setItem('supabase_anon_key', anonKey.trim());
    }
    if (url) {
      window.localStorage.setItem('supabase_custom_url', url.trim());
    }
    clientInstance = null; // キャッシュ破棄
  }
};

// 既存のインポートとの後方互換性
export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? getSupabaseClient()
  : null;
