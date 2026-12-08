import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase URL の正規化（前後の空白・引用符・末尾スラッシュ・余分な /rest/v1 等を除去し、
 * Invalid path specified in request URL エラーを防止する）
 */
export function normalizeSupabaseUrl(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  if (!cleaned) return '';

  try {
    const parsed = new URL(cleaned);
    if (
      parsed.hostname.endsWith('.supabase.co') ||
      parsed.hostname.endsWith('.supabase.in') ||
      parsed.pathname === '/' ||
      /^\/(rest|auth|storage|functions|realtime)(\/|$)/i.test(parsed.pathname)
    ) {
      return parsed.origin;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return cleaned.replace(/\/+$/, '');
  }
}

export function normalizeSupabaseAnonKey(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

export function isSupabaseDashboardUrl(rawUrl: string): boolean {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return false;
  try {
    const parsed = new URL(cleaned);
    return (
      (parsed.hostname === 'supabase.com' || parsed.hostname === 'app.supabase.com') &&
      parsed.pathname.includes('/project')
    );
  } catch {
    return false;
  }
}

/**
 * 環境変数および安全なローカルストレージからSupabase接続情報を取得
 */
export function getSupabaseEnv(): { url: string; anonKey: string } {
  let rawUrl =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
    (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_URL) ||
    (typeof process !== 'undefined' && process.env?.SUPABASE_URL) ||
    '';

  let rawAnonKey =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
    (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_ANON_KEY) ||
    (typeof process !== 'undefined' && process.env?.SUPABASE_ANON_KEY) ||
    '';

  // クライアント側で直接入力された場合の安全なフォールバック
  if (typeof window !== 'undefined') {
    if (!rawUrl) {
      rawUrl = window.localStorage.getItem('supabase_custom_url') || '';
    }
    if (!rawAnonKey) {
      rawAnonKey = window.localStorage.getItem('supabase_anon_key') || '';
    }
  }

  return {
    url: normalizeSupabaseUrl(rawUrl),
    anonKey: normalizeSupabaseAnonKey(rawAnonKey),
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
      !isSupabaseDashboardUrl(url) &&
      anonKey.length > 20
  );
};

/**
 * Supabaseクライアントの初期化（シングルトン）
 */
let clientInstance: SupabaseClient | null = null;
let cachedEnvSignature = '';

export const getSupabaseClient = (): SupabaseClient | null => {
  if (!isSupabaseConfigured()) {
    return null;
  }
  const { url, anonKey } = getSupabaseEnv();
  const signature = `${url}|${anonKey}`;
  if (!clientInstance || cachedEnvSignature !== signature) {
    clientInstance = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
    cachedEnvSignature = signature;
  }
  return clientInstance;
};

/**
 * クライアント側でのキー直接設定（AIや外部に送信せず、ブラウザ内のみで保持）
 */
export const saveSupabaseClientKey = (anonKey: string, url?: string): void => {
  if (typeof window !== 'undefined') {
    if (anonKey) {
      window.localStorage.setItem('supabase_anon_key', normalizeSupabaseAnonKey(anonKey));
    }
    if (url) {
      window.localStorage.setItem('supabase_custom_url', normalizeSupabaseUrl(url));
    }
    clientInstance = null; // キャッシュ破棄
    cachedEnvSignature = '';
  }
};

// 既存のインポートとの後方互換性
export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? getSupabaseClient()
  : null;
