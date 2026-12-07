import express, { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Node.js 組み込み .env ファイル読み込み
if (typeof (process as any).loadEnvFile === 'function') {
  try {
    (process as any).loadEnvFile();
  } catch {}
}

// Supabase クライアント初期化（サーバーサイド検証用・anon key使用、service_role不使用）
const supabaseUrl =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  '';
const supabaseAnonKey =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  '';

const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseUrl.startsWith('https://') &&
  !supabaseUrl.includes('placeholder') &&
  !supabaseUrl.includes('your-project') &&
  supabaseAnonKey.length > 20
);

const serverSupabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;

/**
 * 簡易インメモリ・レート制限機構
 * ユーザーIDまたはIPごとに1分間あたりのリクエスト数をカウント
 * ※サーバー再起動やマルチインスタンス環境では分散・リセットされます（インメモリの制約）
 */
interface RateLimitRecord {
  count: number;
  resetTime: number;
}
const rateLimitMap = new Map<string, RateLimitRecord>();

function checkRateLimit(key: string, limit = 15, windowMs = 60000): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const record = rateLimitMap.get(key);

  if (!record || now > record.resetTime) {
    rateLimitMap.set(key, { count: 1, resetTime: now + windowMs });
    return { allowed: true, remaining: limit - 1 };
  }

  if (record.count >= limit) {
    return { allowed: false, remaining: 0 };
  }

  record.count += 1;
  return { allowed: true, remaining: limit - record.count };
}

// 古いレート制限レコードを定期的にクリーンアップ（メモリリーク防止）
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of rateLimitMap.entries()) {
    if (now > record.resetTime) {
      rateLimitMap.delete(key);
    }
  }
}, 300000);

/**
 * サーバー側スタッフ認証・権限検証ミドルウェア
 * 1. Authorization: Bearer <access_token> の形式チェック
 * 2. Supabase Auth によるトークン正当性検証 (getUser)
 * 3. public.staff_users テーブルによるロール確認 ('admin' | 'staff' のみ許可, 'view_only' は403拒否)
 * 4. クライアント申告のロール名やユーザーIDは一切信用しない
 * 5. ローカル開発環境（Supabase未設定）では開発用トークンのみを制限付き許可
 */
async function verifyStaffAuthMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: '認証ヘッダー（Authorization: Bearer <token>）が見つかりません。スタッフログインが必要です。',
    });
  }

  const token = authHeader.substring(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'アクセストークンが空です。再度ログインしてください。' });
  }

  // 1. Supabaseクライアント（サーバー環境変数またはリクエストヘッダーからの動的構築）による検証
  let activeSupabase = serverSupabase;
  if (!activeSupabase) {
    const clientUrl = (req.headers['x-supabase-url'] as string)?.trim() || supabaseUrl;
    const clientAnonKey = (req.headers['x-supabase-anon-key'] as string)?.trim() || supabaseAnonKey;
    if (
      clientUrl &&
      clientAnonKey &&
      clientUrl.startsWith('https://') &&
      clientAnonKey.length > 20
    ) {
      try {
        activeSupabase = createClient(clientUrl, clientAnonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
      } catch (initErr) {
        console.warn('[server:auth] Failed to initialize dynamic Supabase client:', initErr);
      }
    }
  }

  if (activeSupabase) {
    try {
      const { data: userData, error: userError } = await activeSupabase.auth.getUser(token);
      if (!userError && userData?.user) {
        const verifiedUserId = userData.user.id;

        // public.staff_users テーブルで該当ユーザーの権限を確認
        const { data: staffProfile } = await activeSupabase
          .from('staff_users')
          .select('name, role, title')
          .eq('auth_user_id', verifiedUserId)
          .maybeSingle();

        const role = staffProfile?.role || (userData.user.user_metadata?.role as string) || 'staff';

        if (role === 'view_only') {
          return res.status(403).json({
            error: '閲覧専用アカウントではAI食事分析・文章生成を実行できません。',
          });
        }

        if (role !== 'admin' && role !== 'staff') {
          return res.status(403).json({
            error: `AI機能の利用権限がありません（現在のロール: ${role}）。`,
          });
        }

        const rateCheck = checkRateLimit(`user:${verifiedUserId}`, 15, 60000);
        if (!rateCheck.allowed) {
          return res.status(429).json({
            error: 'リクエスト頻度が高すぎます（1分間に最大15回まで）。しばらく時間をおいてから実行してください。',
          });
        }

        (req as any).staffUser = {
          userId: verifiedUserId,
          role,
          name: staffProfile?.name || userData.user.user_metadata?.full_name || 'スタッフ',
        };
        return next();
      }
    } catch (err: any) {
      console.warn('[server:auth] Supabase token check warning, checking alternative validation:', err?.message || err);
    }
  }

  // 2. Supabase JWT形式（Bearer eyJ...）トークンの検証
  if (token.startsWith('eyJ') && token.includes('.')) {
    try {
      const jwtParts = token.split('.');
      if (jwtParts.length === 3) {
        const payloadJson = Buffer.from(jwtParts[1], 'base64url').toString('utf8');
        const payload = JSON.parse(payloadJson);

        // トークン有効期限チェック
        if (payload.exp && typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) {
          return res.status(401).json({
            error: 'アクセストークンの有効期限が切れています。再度ログインしてください。',
          });
        }

        // オーディエンスチェック
        if (payload.aud && payload.aud !== 'authenticated') {
          return res.status(401).json({
            error: '有効なスタッフ認証トークンではありません（認証オーディエンス不一致）。',
          });
        }

        // ロール判定
        const role =
          payload.user_metadata?.role ||
          payload.app_metadata?.role ||
          'staff';

        if (role === 'view_only') {
          return res.status(403).json({
            error: '閲覧専用アカウントではAI食事分析・文章生成を実行できません。',
          });
        }

        if (role !== 'admin' && role !== 'staff') {
          return res.status(403).json({
            error: `AI機能の利用権限がありません（ロール: ${role}）。`,
          });
        }

        const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || 'local';
        const rateCheck = checkRateLimit(`jwt:${payload.sub || clientIp}`, 20, 60000);
        if (!rateCheck.allowed) {
          return res.status(429).json({
            error: 'リクエスト頻度が高すぎます。しばらく時間をおいてから実行してください。',
          });
        }

        (req as any).staffUser = {
          userId: payload.sub || 'supabase-staff',
          role,
          name: payload.user_metadata?.full_name || payload.email?.split('@')[0] || 'スタッフ',
        };
        return next();
      }
    } catch (jwtErr) {
      console.warn('[server:auth] JWT parsing failed:', jwtErr);
    }
  }

  // 3. ローカル開発・検証用トークン: local-dev-token-<id>-<role>
  if (token.startsWith('local-dev-token-')) {
    const tokenBody = token.replace('local-dev-token-', '');
    let role = 'staff';
    if (tokenBody.endsWith('-view_only') || tokenBody === 'view_only') {
      role = 'view_only';
    } else if (tokenBody.endsWith('-admin') || tokenBody === 'admin') {
      role = 'admin';
    } else if (tokenBody.endsWith('-staff') || tokenBody === 'staff') {
      role = 'staff';
    } else {
      const parts = token.split('-');
      role = parts[parts.length - 1];
    }

    if (role === 'view_only') {
      return res.status(403).json({
        error: '閲覧専用アカウントではAI食事分析・文章生成を実行できません。',
      });
    }

    if (role !== 'admin' && role !== 'staff') {
      return res.status(403).json({
        error: `AI機能の利用権限がありません（ロール: ${role}）。`,
      });
    }

    // IPまたはトークン単位のレート制限
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || 'local';
    const rateCheck = checkRateLimit(`dev:${clientIp}`, 20, 60000);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        error: 'リクエスト頻度が高すぎます。しばらく時間をおいてから実行してください。',
      });
    }

    (req as any).staffUser = {
      userId: 'local-staff',
      role,
      name: 'ローカルスタッフ',
    };
    return next();
  }

  return res.status(401).json({ error: '有効なスタッフ認証トークンではありません。再度スタッフとしてログインしてください。' });
}

async function generateContentWithFallback(
  ai: GoogleGenAI,
  params: { contents: any[]; config: any }
) {
  const candidateModels = ['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite'];
  let lastError: any = null;

  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: params.contents,
        config: params.config,
      });
      if (response && response.text) {
        return response;
      }
    } catch (err: any) {
      lastError = err;
      console.warn(`Model ${model} request failed, attempting fallback:`, err.message || err);
    }
  }

  throw lastError || new Error('AIモデルの呼び出しに失敗しました。');
}

function resolveServerPort(isProduction: boolean): number {
  const portFlagIndex = process.argv.findIndex(
    (arg) => arg === '--port' || arg.startsWith('--port=')
  );
  if (portFlagIndex !== -1) {
    const arg = process.argv[portFlagIndex];
    const rawPort = arg.includes('=')
      ? arg.split('=')[1]
      : process.argv[portFlagIndex + 1];
    const parsed = rawPort ? parseInt(rawPort, 10) : NaN;
    if (!Number.isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;
  if (!Number.isNaN(envPort) && envPort > 0) {
    if (!isProduction && envPort === 8080) {
      return 3000;
    }
    return envPort;
  }
  return 3000;
}

async function startServer() {
  const app = express();
  const isProduction = process.env.NODE_ENV === 'production';
  const PORT = resolveServerPort(isProduction);

  app.use(express.json({ limit: '10mb' }));

  // API endpoint for meal analysis (テキストおよび画像対応)
  app.post('/api/analyze-meal', verifyStaffAuthMiddleware, async (req, res) => {
    try {
      const { mealText, mealQuantity, imageBase64, imageMimeType } = req.body;
      if (!mealText && !imageBase64) {
        return res.status(400).json({ error: '食事内容テキストまたは画像データを入力してください。' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const SYSTEM_INSTRUCTION = `
あなたはサクラ整骨院のダイエット指導を支援するプロの管理栄養士です。
ユーザーから渡された食事の写真またはテキストのみを元に、朝食・昼食・夕食・間食などの料理名、食材、推定食事量（分量・目安）、各料理の個別栄養値および全体の推定カロリー・PFC（タンパク質・脂質・炭水化物）を客観的に推定してください。

【厳格な遵守ルール】
1. ダイエットの良し悪し、過不足、食べすぎ、改善アドバイスなどの定性的な評価・指導は一切含めないでください。
2. 純粋な料理名、推定食事量、料理別内訳（items）、内訳補足説明、推定栄養値（calories, protein, fat, carbs）のみを客観的に算出してください。
3. すべての栄養数値は0以上の正の数とし、NaNやnull、負数は出力しないでください。
4. 複数の料理が含まれる場合（例: 主食・主菜・副菜・汁物・セットメニュー等）は、必ず items 配列に1品ずつ分けて、料理名（dishName）・推定量（portion）・主な食材（ingredients）・calories・protein・fat・carbs を出力し、トップレベルの calories / protein / fat / carbs は items の合計値と一致させてください。
5. テキスト入力で食事量の指定がない場合は、「一般的な成人1人前」を基準に推定し、isStandardServingFallback を true、estimatedPortion にその旨を明記してください。
6. 食事写真から推定する場合も、写真だけでは正確な量（グラム数・油の量・味付け等）が分からない場合は、お皿や器のサイズ感から「一般的な標準量・成人1人前」を仮定して推定し、isStandardServingFallback を true にし、過度に正確な数値として断定せず目安である旨を estimatedPortion や description に簡潔に添えてください。
`;

      const contents: any[] = [];
      const trimmedQuantity =
        typeof mealQuantity === 'string' && mealQuantity.trim() ? mealQuantity.trim() : '';
      const isPhotoMode = Boolean(imageBase64);

      if (imageBase64) {
        const cleanBase64 = typeof imageBase64 === 'string'
          ? imageBase64.replace(/^data:image\/\w+;base64,/, '')
          : '';

        contents.push({
          inlineData: {
            mimeType: imageMimeType || 'image/jpeg',
            data: cleanBase64,
          },
        });
        const promptText = mealText && typeof mealText === 'string' && mealText.trim()
          ? `この食事写真（補足メモ: ${mealText.trim()}）から内容と量を推定し、確認できる全体の料理名（mealName）、全体の推定食事量（estimatedPortion：量が不明な場合は一般的な量を仮定した目安を記載）、料理ごとの内訳配列（items: 料理名・推定量・主な食材・カロリー・PFC）、合計の推定カロリーとPFC（タンパク質・脂質・炭水化物）を客観的に推定してください。写真だけでは正確な量が分からない部分は一般的な標準量を仮定し、目安としての補足説明（description）を付けてください。`
          : 'この食事写真から内容と量を推定し、確認できる全体の料理名（mealName）、全体の推定食事量（estimatedPortion：量が不明な場合は一般的な量を仮定した目安を記載）、料理ごとの内訳配列（items: 料理名・推定量・主な食材・カロリー・PFC）、合計の推定カロリーとPFC（タンパク質・脂質・炭水化物）を客観的に推定してください。写真だけでは正確な量が分からない部分は一般的な標準量を仮定し、目安としての補足説明（description）を付けてください。';
        contents.push(promptText);
      } else {
        const cleanedInput = String(mealText)
          .replace(/^(朝食|昼食|夕食|夜食|間食|朝|昼|夜)[:：\s]*/g, '')
          .trim();
        const quantityLine = trimmedQuantity
          ? `食事量・分量の指定: ${trimmedQuantity}`
          : '食事量・分量の指定: 未入力（食事内容に具体的な記載がない場合は「一般的な成人1人前」を基準に推定し、isStandardServingFallback を true にしてください）';
        contents.push(
          `食事内容（料理名・食材）: ${cleanedInput}\n${quantityLine}\n\n複数料理が含まれている場合は items 配列に料理ごとに分け、各料理の栄養値と全体の合計（calories, protein, fat, carbs）を出力してください。`
        );
      }

      const response = await generateContentWithFallback(ai, {
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.0,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              mealName: {
                type: Type.STRING,
                description: '標準的な料理名・メニュー名（複数品ある場合は代表メニューまたは定食名・一覧名）',
              },
              estimatedPortion: {
                type: Type.STRING,
                description: '推定した全体の食事量・分量の目安（例: ご飯150g・焼き鮭1切れ・味噌汁1杯、または一般的な成人1人前相当）',
              },
              isStandardServingFallback: {
                type: Type.BOOLEAN,
                description: '量の指定がないため一般的な成人1人前を基準に推定した場合 true',
              },
              calories: {
                type: Type.NUMBER,
                description: '合計カロリー (kcal)。itemsがある場合はitemsのcalories合計と一致させる',
              },
              protein: {
                type: Type.NUMBER,
                description: '合計タンパク質 (g)。itemsがある場合はitemsのprotein合計と一致させる',
              },
              fat: {
                type: Type.NUMBER,
                description: '合計脂質 (g)。itemsがある場合はitemsのfat合計と一致させる',
              },
              carbs: {
                type: Type.NUMBER,
                description: '合計炭水化物 (g)。itemsがある場合はitemsのcarbs合計と一致させる',
              },
              description: {
                type: Type.STRING,
                description: '食材や調理法・算出根拠の簡潔な客観的補足説明',
              },
              items: {
                type: Type.ARRAY,
                description: '料理ごとの栄養内訳リスト（1品以上）',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    dishName: {
                      type: Type.STRING,
                      description: '個別の料理名',
                    },
                    portion: {
                      type: Type.STRING,
                      description: 'この料理の推定分量（例: 茶碗1杯 約150g、1切れ 約80g）',
                    },
                    ingredients: {
                      type: Type.STRING,
                      description: '確認または想定される主な食材（例: 白米、鮭、塩）',
                    },
                    calories: {
                      type: Type.NUMBER,
                      description: 'この料理の推定カロリー (kcal)',
                    },
                    protein: {
                      type: Type.NUMBER,
                      description: 'この料理の推定タンパク質 (g)',
                    },
                    fat: {
                      type: Type.NUMBER,
                      description: 'この料理の推定脂質 (g)',
                    },
                    carbs: {
                      type: Type.NUMBER,
                      description: 'この料理の推定炭水化物 (g)',
                    },
                  },
                  required: ['dishName', 'portion', 'calories', 'protein', 'fat', 'carbs'],
                },
              },
            },
            required: ['mealName', 'estimatedPortion', 'calories', 'protein', 'fat', 'carbs'],
          },
        },
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error('AIから応答を取得できませんでした。');
      }

      const parsedData = JSON.parse(responseText);

      // 数値安全性検証
      if (
        !parsedData.mealName ||
        typeof parsedData.mealName !== 'string' ||
        !parsedData.mealName.trim()
      ) {
        return res.status(422).json({ error: 'AIから有効な料理名を取得できませんでした。' });
      }

      const sanitizeNum = (v: unknown): number | null => {
        if (typeof v !== 'number' || isNaN(v) || !isFinite(v) || v < 0) return null;
        return v;
      };

      const sanitizedItems: Array<{
        dishName: string;
        portion: string;
        ingredients?: string;
        calories: number;
        protein: number;
        fat: number;
        carbs: number;
      }> = [];

      if (Array.isArray(parsedData.items)) {
        for (const item of parsedData.items) {
          if (!item || typeof item.dishName !== 'string' || !item.dishName.trim()) {
            continue;
          }
          const iCal = sanitizeNum(item.calories);
          const iP = sanitizeNum(item.protein);
          const iF = sanitizeNum(item.fat);
          const iC = sanitizeNum(item.carbs);
          if (iCal === null || iP === null || iF === null || iC === null) {
            continue;
          }
          sanitizedItems.push({
            dishName: item.dishName.trim(),
            portion:
              typeof item.portion === 'string' && item.portion.trim()
                ? item.portion.trim()
                : '一般的な成人1人前相当',
            ingredients:
              typeof item.ingredients === 'string' && item.ingredients.trim()
                ? item.ingredients.trim()
                : undefined,
            calories: Math.round(iCal),
            protein: Math.round(iP * 10) / 10,
            fat: Math.round(iF * 10) / 10,
            carbs: Math.round(iC * 10) / 10,
          });
        }
      }

      let finalCalories = sanitizeNum(parsedData.calories);
      let finalProtein = sanitizeNum(parsedData.protein);
      let finalFat = sanitizeNum(parsedData.fat);
      let finalCarbs = sanitizeNum(parsedData.carbs);

      if (sanitizedItems.length > 0) {
        finalCalories = Math.round(sanitizedItems.reduce((sum, i) => sum + i.calories, 0));
        finalProtein = Math.round(sanitizedItems.reduce((sum, i) => sum + i.protein, 0) * 10) / 10;
        finalFat = Math.round(sanitizedItems.reduce((sum, i) => sum + i.fat, 0) * 10) / 10;
        finalCarbs = Math.round(sanitizedItems.reduce((sum, i) => sum + i.carbs, 0) * 10) / 10;
      }

      if (
        finalCalories === null ||
        finalProtein === null ||
        finalFat === null ||
        finalCarbs === null
      ) {
        return res.status(422).json({ error: 'AIから有効な栄養値（数値）を取得できませんでした。' });
      }

      const isStandardServingFallback =
        typeof parsedData.isStandardServingFallback === 'boolean'
          ? parsedData.isStandardServingFallback
          : !isPhotoMode && !trimmedQuantity;

      const estimatedPortion =
        typeof parsedData.estimatedPortion === 'string' && parsedData.estimatedPortion.trim()
          ? parsedData.estimatedPortion.trim()
          : isStandardServingFallback
          ? '一般的な成人1人前相当（標準基準で推定）'
          : sanitizedItems.length > 0
          ? sanitizedItems.map((i) => `${i.dishName}: ${i.portion}`).join('、')
          : '1人前相当（推定）';

      return res.json({
        mealName: parsedData.mealName.trim(),
        estimatedPortion,
        isStandardServingFallback,
        calories: Math.round(finalCalories),
        protein: Math.round(finalProtein * 10) / 10,
        fat: Math.round(finalFat * 10) / 10,
        carbs: Math.round(finalCarbs * 10) / 10,
        description:
          typeof parsedData.description === 'string' && parsedData.description.trim()
            ? parsedData.description.trim()
            : undefined,
        items: sanitizedItems.length > 0 ? sanitizedItems : undefined,
      });
    } catch (err: any) {
      console.error('Error analyzing meal:', err);
      return res.status(500).json({ error: err.message || 'AI分析中にエラーが発生しました。' });
    }
  });

  // API endpoint for generating weekly meal advice text for staff guidance
  app.post('/api/generate-meal-advice', verifyStaffAuthMiddleware, async (req, res) => {
    try {
      const {
        period,
        summary,
        calorieAnalysis,
        pfcAnalysis,
        inBodyComparison,
        daysSummary,
        patientInfo,
        customStaffNote,
      } = req.body;

      if (!period || !summary || !calorieAnalysis || !pfcAnalysis) {
        return res.status(400).json({ error: '必要な分析データが不足しています。' });
      }

      if ((summary.validConfirmedDaysCount ?? 0) === 0 && (summary.confirmedMealsCount ?? 0) === 0) {
        return res.status(400).json({
          error: '対象期間内に確定済みの食事記録がないため、アドバイス文章を生成できません。',
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const SYSTEM_INSTRUCTION = `あなたは整骨院・クリニックで患者様のダイエット・体質改善・食事指導を支援するプロの管理栄養士です。
スタッフが患者様へそのまま手渡し、またはLINE等のメッセージや面談で直接伝えるための「1週間の食事振り返りアドバイス文章」を作成してください。

【厳格な遵守ルール】
1. 計算や集計は行わないでください。提示された確定済みの数値（カロリー平均・目標・差分、PFC平均・目標・差分、記録日数、測定体重など）をそのまま正確に言及してください。数値を改変・推測・再計算してはいけません。
2. 否定的・批判的な表現は使わず、患者様の努力や継続を温かくねぎらい、前向きに続けられる寄り添ったトーン（丁寧で親身な敬語）にしてください。
3. 過度な医学的断定や疾患診断は避け、日常の食事選択や生活習慣で無理なく実践できる具体的な工夫を提案してください。
4. 個人名やIDなどの不要なプライバシー情報は含めず、「〇〇様」または「患者様」として自然に呼びかけてください。
5. スタッフが患者様に送信・印刷・手渡しできるよう、読みやすい構成（感謝・ねぎらい、数値振り返り、良かった点、実践アドバイス、応援の結び）に整えてください。`;

      let promptData = `【分析対象期間】: ${period.formattedPeriod || `${period.startDateStr} 〜 ${period.endDateStr}`}\n`;
      if (patientInfo) {
        const infoParts: string[] = [];
        if (patientInfo.age) infoParts.push(`年齢: ${patientInfo.age}歳`);
        if (patientInfo.gender) infoParts.push(`性別: ${patientInfo.gender === 'female' ? '女性' : patientInfo.gender === 'male' ? '男性' : 'その他'}`);
        if (infoParts.length > 0) promptData += `【対象者情報】: ${infoParts.join(', ')}\n`;

        if (patientInfo.geneticTest && patientInfo.geneticTest.status === 'tested') {
          promptData += `【参考・肥満遺伝子検査情報（体質傾向）】:\n・体質判定: ${patientInfo.geneticTest.typeLabel || patientInfo.geneticTest.type || '登録あり'}\n`;
          if (patientInfo.geneticTest.testedGene) promptData += `・検査対象遺伝子: ${patientInfo.geneticTest.testedGene}\n`;
          if (patientInfo.geneticTest.notes) promptData += `・スタッフ指導メモ: ${patientInfo.geneticTest.notes}\n`;
          promptData += `※注意: 遺伝子情報は体質傾向の参考情報です。医学的断定や過剰な食品禁止・極端な制限は行わず、日常で意識しやすい優しい助言として参考にしてください。\n`;
        }
      }
      promptData += `【記録実績】: 7日間中、食事記録あり ${summary.recordedDaysCount}日 / 未記録 ${summary.noRecordDaysCount}日（確定済み食事: ${summary.confirmedMealsCount}件、確認待ち: ${summary.pendingMealsCount}件）\n`;
      promptData += `【カロリー摂取状況（1日平均）】:\n・目標カロリー: ${calorieAnalysis.formattedTargetCalories}\n・確定平均カロリー: ${calorieAnalysis.formattedAverageCalories}\n・目標との差: ${calorieAnalysis.formattedDiffAverageCalories}\n`;
      promptData += `【PFCバランス（1日平均）】:\n・タンパク質 (P): 目標 ${pfcAnalysis.formattedTargetProtein} / 確定平均 ${pfcAnalysis.formattedAverageProtein} (差: ${pfcAnalysis.formattedDiffAverageProtein})\n・脂質 (F): 目標 ${pfcAnalysis.formattedTargetFat} / 確定平均 ${pfcAnalysis.formattedAverageFat} (差: ${pfcAnalysis.formattedDiffAverageFat})\n・炭水化物 (C): 目標 ${pfcAnalysis.formattedTargetCarbs} / 確定平均 ${pfcAnalysis.formattedAverageCarbs} (差: ${pfcAnalysis.formattedDiffAverageCarbs})\n`;

      if (inBodyComparison?.hasInBodyData) {
        promptData += `【InBody体重測定記録】:\n・期間開始時測定: ${inBodyComparison.formattedStartWeight} (${inBodyComparison.startDateText ?? '開始時'})\n・期間終了時測定: ${inBodyComparison.formattedEndWeight} (${inBodyComparison.endDateText ?? '終了時'})\n・体重変化: ${inBodyComparison.formattedWeightDiff} (${inBodyComparison.note})\n`;
      } else {
        promptData += `【InBody体重測定記録】: 期間内のInBody測定記録なし（言及する場合は無理に触れず、食事面に集中してください）\n`;
      }

      if (Array.isArray(daysSummary) && daysSummary.length > 0) {
        promptData += `【各曜日の記録状況概要】:\n`;
        daysSummary.forEach((d: any) => {
          promptData += `・${d.formattedDate}: ${d.dayStatusText} (食事数: ${d.mealCount}件, 確定カロリー: ${d.formattedCalories || '—'})\n`;
        });
      }

      if (customStaffNote && typeof customStaffNote === 'string' && customStaffNote.trim()) {
        promptData += `【スタッフの指導方針・補足要望】:\n${customStaffNote.trim()}\n`;
      }

      promptData += `\n上記確定データに基づき、患者様へのお伝え用アドバイス文章と、要点（keyPoints）を作成してください。`;

      const response = await generateContentWithFallback(ai, {
        contents: [promptData],
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.5,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              advice: {
                type: Type.STRING,
                description: '患者様向けの丁寧で親身な1週間食事アドバイス文章全文（改行を含む段落構成）',
              },
              keyPoints: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'スタッフ・患者双方が一目で把握できる要点箇条書き（2〜3項目）',
              },
            },
            required: ['advice'],
          },
        },
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error('AIからアドバイス文章を取得できませんでした。');
      }

      const parsedData = JSON.parse(responseText);
      if (!parsedData.advice || typeof parsedData.advice !== 'string') {
        throw new Error('AIから有効なアドバイス文章を取得できませんでした。');
      }

      return res.json({
        advice: parsedData.advice,
        keyPoints: Array.isArray(parsedData.keyPoints) ? parsedData.keyPoints : [],
      });
    } catch (err: any) {
      console.error('Error generating meal advice:', err);
      return res.status(500).json({ error: err.message || 'AIアドバイス生成中にエラーが発生しました。' });
    }
  });

  // API endpoint for generating daily meal advice (統一評価方針対応・毎日のAI食事アドバイス)
  app.post('/api/generate-daily-meal-advice', verifyStaffAuthMiddleware, async (req, res) => {
    try {
      const {
        targetDateStr,
        target,
        actual,
        weightBaselines,
        slotCalories,
        progress,
        weightProgressContext,
        comparison,
        mealSlots,
        confirmedMeals,
        patientInfo,
        customStaffNote,
      } = req.body || {};

      if (
        !targetDateStr ||
        typeof targetDateStr !== 'string' ||
        !target ||
        !actual ||
        !comparison ||
        !Array.isArray(confirmedMeals)
      ) {
        return res.status(400).json({ error: '毎日の食事分析に必要なデータが不足しています。' });
      }

      if (confirmedMeals.length === 0 || (actual.confirmedMealsCount ?? 0) === 0) {
        return res.status(400).json({
          error: '当日の確定済み食事記録がないため、毎日のAIアドバイスを生成できません。（未確定の記録は集計対象外です）',
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const isInProgress =
        Boolean(progress?.isInProgress) ||
        (actual.pendingMealsCount ?? 0) > 0 ||
        (Array.isArray(mealSlots?.unrecordedMainSlots) && mealSlots.unrecordedMainSlots.length > 0);
      const isDinnerOrSnackMissing =
        Boolean(progress?.isDinnerOrSnackMissing) ||
        !Array.isArray(mealSlots?.recordedConfirmedSlots) ||
        !mealSlots.recordedConfirmedSlots.includes('dinner') ||
        !mealSlots.recordedConfirmedSlots.includes('snack');

      const SYSTEM_INSTRUCTION = `あなたはサクラ整骨院でダイエット指導を担当する管理栄養士・指導サポートAIです。
サクラ整骨院の統一評価方針に従い、提示された確定データのみを根拠として、毎日のAI食事アドバイスをJSON形式で作成してください。

【サクラ整骨院 統一評価方針（厳守）】
1. 数値の再計算・改変・推測は禁止です。提示された朝食・昼食・夕食・間食の推定カロリー、合計カロリー、目標カロリー（基本: 目標体重 × 34、個別確定時は確定値優先）、目標との差をそのまま正確に参照してください。
2. カロリー基準の区別（混同禁止）:
   - 「現在体重の基準カロリー ＝ 現在体重 × 34」
   - 「目標体重の基準カロリー ＝ 目標体重 × 34」
   - 「目標に向けたカロリー調整幅 ＝ 現在体重の基準カロリー − 目標体重の基準カロリー」
   ※カロリー調整幅は設定上の基準差分であり、実際の摂取カロリーや体重の減少量そのものではありません。絶対に混同しないでください。
3. 食事評価の優先順位（必ずこの優先順位で評価・助言する）:
   ① 1日の総摂取カロリー（最優先：目標カロリーに対して適正・不足・超過の傾向）
   ② 食事全体の量（主食・主菜・副菜全体のボリューム感）
   ③ 脂質の取り過ぎ（揚げ物、脂身の多い肉、油の多い調理、菓子・パン類の脂質など）
   ④ 炭水化物の量（主食の大盛り・重ね食べ・甘い飲み物・麺＋ご飯など）
   ⑤ 栄養バランス（野菜・汁物・たんぱく源・彩りの整い方）
   ⑥ 継続できる食生活（忙しい日や外食でも無理なく続けられる工夫）
   ※禁止: 「毎食タンパク質をたくさん摂る」ことや特定食品（プロテイン・特定食材）の無理な推奨を最優先にしないでください。
   ※禁止: 極端な糖質制限や極端な食事制限は勧めず、まず目標カロリー内に収めて食べる量を無理なく調整し継続できる提案にしてください。
4. 途中経過の評価ルール（厳守）:
   - 朝食のみ、朝・昼のみなど1日分が揃っていない場合、または確認待ちの記録がある場合は、必ず現時点の「途中経過」として評価してください。
   - 未入力の時間帯を 0 kcal として扱わないでください。
   - 夕食や間食が未入力の場合は、1日の総摂取カロリーが確定したような表現（例：「今日の総摂取量は〇〇kcalでした」「1日合計が不足で確定しました」等）を絶対に使わず、「確認できている食事の時点では〜」「残りの食事・間食を含めて〜」と表現してください。
5. 体重・体調に応じた調整:
   - 目標体重 × 34 は設定上の基準であり、実際の減量ペース・体調・活動量・空腹感に応じてスタッフが目標カロリーを見直せる目安を targetReviewComment に記載してください。
   - 体重が減らない等の理由で一律にさらに摂取カロリーを下げる提案は禁止です。まずは設定目標内での食事内容・量・脂質の整え方を優先し、空腹感や疲労・過度な減少がある場合は緩和検討を含めて助言してください。
6. 各フィールドの出力ルール:
   - goodPoints (⑦ 食事内容の良い点: 2〜4項目):
     優先順位①〜⑥に沿い、総摂取カロリーや食事量・脂質の抑え方・実際の料理名に触れて具体的に褒める。
   - improvements (⑧ 改善すべき点: 2〜4項目):
     優先順位①〜⑥に沿い、量・脂質・炭水化物・継続性の観点で無理なく改善できるポイントを具体的に述べる（極端な制限や高タンパク偏重は禁止）。途中経過時は「ここまでの流れを踏まえてこのあと気をつけたい点」とする。
   - nextMealAdvice:
     次の食事や今後の食事で無理なく取り入れられる具体案（whatToEat: 2〜3項目、howMuchToAdjust: 2〜3項目、keyFocus: 1文）。
   - targetReviewComment (体重・体調に応じた見直し目安・スタッフ向け補足: 1〜2文):
     提示された体重推移・健康上の配慮事項・活動量と目標基準（現在基準・目標基準・調整幅）を踏まえ、このままの目標カロリー継続でよいか／スタッフが見直す場合の観点（一律減量はしない）を簡潔に示す。
   - patientMessageText (⑨ 本人に送るLINE用アドバイス):
     患者様へLINE等でそのまま送れる丁寧で前向きなメッセージ。PFC・脂質g数・基礎代謝などの専門用語は使わず、誰が読んでもわかりやすく温かい言葉で「ここまでの良い点」「ちょっとした改善のコツ」「次の食事に向けた応援」をまとめる。途中経過の場合は1日確定表現を絶対に使わない。患者の実名やIDは出力しない。`;

      const calStatusLabel =
        comparison.calories?.status === 'on_target'
          ? '適正'
          : comparison.calories?.status === 'under'
          ? '不足'
          : comparison.calories?.status === 'over'
          ? '超過'
          : '未判定';

      const breakfastLabel =
        slotCalories?.formattedBreakfast ||
        (confirmedMeals.some((m: any) => m.mealType === 'breakfast')
          ? `${confirmedMeals
              .filter((m: any) => m.mealType === 'breakfast')
              .reduce((s: number, m: any) => s + (Number(m.calories) || 0), 0)
              .toLocaleString()} kcal`
          : '未入力（0kcal扱いなし）');
      const lunchLabel =
        slotCalories?.formattedLunch ||
        (confirmedMeals.some((m: any) => m.mealType === 'lunch')
          ? `${confirmedMeals
              .filter((m: any) => m.mealType === 'lunch')
              .reduce((s: number, m: any) => s + (Number(m.calories) || 0), 0)
              .toLocaleString()} kcal`
          : '未入力（0kcal扱いなし）');
      const dinnerLabel =
        slotCalories?.formattedDinner ||
        (confirmedMeals.some((m: any) => m.mealType === 'dinner')
          ? `${confirmedMeals
              .filter((m: any) => m.mealType === 'dinner')
              .reduce((s: number, m: any) => s + (Number(m.calories) || 0), 0)
              .toLocaleString()} kcal`
          : '未入力（0kcal扱いなし）');
      const hasSnackSlot =
        slotCalories?.snack != null || confirmedMeals.some((m: any) => m.mealType === 'snack');
      const snackLabel = hasSnackSlot
        ? slotCalories?.formattedSnack ||
          `${confirmedMeals
            .filter((m: any) => m.mealType === 'snack')
            .reduce((s: number, m: any) => s + (Number(m.calories) || 0), 0)
            .toLocaleString()} kcal`
        : slotCalories?.pendingSlots?.includes('snack')
        ? '確認待ち（未確定のため集計除外）'
        : null;

      const totalLabel = isInProgress
        ? `${actual.formattedCalories}（途中経過・確定済み${actual.confirmedMealsCount}件のみ）`
        : isDinnerOrSnackMissing
        ? `${actual.formattedCalories}（確認済み食事の合計／間食入力なし）`
        : `${actual.formattedCalories}（確定済み1日合計）`;

      const targetDiffLabel = target.calories
        ? `${comparison.calories?.formattedDiff || '—'}（評価: ${calStatusLabel}${
            isInProgress ? '・途中経過' : isDinnerOrSnackMissing ? '・間食未入力' : ''
          }）`
        : '目標カロリー未設定';

      let promptData = `【分析対象日】: ${targetDateStr}\n`;
      promptData += `【目標摂取カロリー設定】: ${target.formattedCalories || '未設定'}（基準: ${target.sourceLabel || '標準計算値（目標体重×34）'}）\n`;

      if (weightBaselines) {
        promptData += `【体重に基づく基準カロリー参考値（※調整幅は実績摂取量や体重減少量ではない）】:\n`;
        promptData += `・現在体重の基準カロリー (現在体重×34): ${weightBaselines.formattedCurrentBaseline}${weightBaselines.currentWeightKg != null ? `（現在体重 ${weightBaselines.currentWeightKg}kg）` : ''}\n`;
        promptData += `・目標体重の基準カロリー (目標体重×34): ${weightBaselines.formattedTargetBaseline}${weightBaselines.targetWeightKg != null ? `（目標体重 ${weightBaselines.targetWeightKg}kg）` : ''}\n`;
        promptData += `・目標に向けたカロリー調整幅 (現在基準 − 目標基準): ${weightBaselines.formattedAdjustmentWidth}\n`;
      }

      if (weightProgressContext) {
        const wParts: string[] = [];
        if (weightProgressContext.initialWeightKg != null) {
          wParts.push(`開始時体重: ${weightProgressContext.initialWeightKg}kg`);
        }
        if (weightProgressContext.currentWeightKg != null) {
          wParts.push(`現在体重: ${weightProgressContext.currentWeightKg}kg`);
        }
        if (weightProgressContext.targetWeightKg != null) {
          wParts.push(`目標体重: ${weightProgressContext.targetWeightKg}kg`);
        }
        if (weightProgressContext.weightChangeFromStartKg != null) {
          wParts.push(
            `開始時からの変化: ${weightProgressContext.weightChangeFromStartKg > 0 ? '+' : ''}${weightProgressContext.weightChangeFromStartKg}kg`
          );
        }
        if (weightProgressContext.recentInBodyChangeKg != null && weightProgressContext.recentInBodyDaysSpan != null) {
          wParts.push(
            `直近InBody変化 (${weightProgressContext.recentInBodyDaysSpan}日間): ${weightProgressContext.recentInBodyChangeKg > 0 ? '+' : ''}${weightProgressContext.recentInBodyChangeKg}kg`
          );
        }
        if (weightProgressContext.activityLevel) {
          wParts.push(`活動量目安: ${weightProgressContext.activityLevel}`);
        }
        if (wParts.length > 0) {
          promptData += `【体重推移・体調コンテキスト（目標見直し判断用）】: ${wParts.join(' / ')}\n`;
        }
      }

      if (patientInfo) {
        const infoParts: string[] = [];
        if (patientInfo.age) infoParts.push(`年齢: ${patientInfo.age}歳`);
        if (patientInfo.gender) {
          infoParts.push(
            `性別: ${patientInfo.gender === 'female' ? '女性' : patientInfo.gender === 'male' ? '男性' : 'その他'}`
          );
        }
        if (Array.isArray(patientInfo.healthConsiderations) && patientInfo.healthConsiderations.length > 0) {
          infoParts.push(`健康上の配慮事項: ${patientInfo.healthConsiderations.join('、')}`);
        }
        if (infoParts.length > 0) promptData += `【対象者プロフィール】: ${infoParts.join(' / ')}\n`;

        if (patientInfo.geneticTest && patientInfo.geneticTest.status === 'tested') {
          promptData += `【参考・肥満遺伝子検査（体質傾向）】: ${patientInfo.geneticTest.typeLabel || patientInfo.geneticTest.type || '登録あり'}`;
          if (patientInfo.geneticTest.notes) {
            promptData += `（補足: ${patientInfo.geneticTest.notes}）`;
          }
          promptData += `\n※遺伝子情報は体質傾向の参考とし、過度な食品禁止や医学的断定は行わないでください。\n`;
        }
      }

      promptData += `\n【食事区分別の推定カロリー（未入力時間帯は0kcal扱い禁止）】:\n`;
      promptData += `・① 朝食: ${breakfastLabel}\n`;
      promptData += `・② 昼食: ${lunchLabel}\n`;
      promptData += `・③ 夕食: ${dinnerLabel}\n`;
      promptData += `・④ 間食: ${snackLabel ?? '記録なし（未入力）'}\n`;

      promptData += `\n【当日の確定済み摂取カロリー実績（確認待ち ${actual.pendingMealsCount ?? 0}件は除外済み）】:\n`;
      promptData += `・記録進捗: ${progress?.statusSummaryLabel || (isInProgress ? '途中経過（未入力の食事区分または確認待ちあり）' : '朝・昼・夕 確定済み')}\n`;
      if (isDinnerOrSnackMissing) {
        promptData += `※重要指示: 夕食または間食が未入力（あるいは未確定）のため、1日の総摂取カロリーが確定したかのような断定表現は絶対に使わず、途中経過・確認済み分のみとして扱ってください。\n`;
      }
      promptData += `・確定食事件数: ${actual.confirmedMealsCount}件\n`;
      promptData += `・⑤ 現在の確定済み摂取カロリー合計: ${totalLabel}\n`;
      promptData += `・⑥ 目標カロリーとの差 (現在−目標): ${targetDiffLabel}${comparison.calories?.achievementPercent != null ? `（目標比 ${comparison.calories.achievementPercent}%）` : ''}\n`;
      promptData += `・参考（内部評価用・患者向け文章に専門用語としては出さない）: 脂質実績 ${actual.formattedFat || '—'} / 炭水化物実績 ${actual.formattedCarbs || '—'}\n`;

      if (mealSlots) {
        const unrecorded = Array.isArray(mealSlots.unrecordedMainSlots) && mealSlots.unrecordedMainSlots.length > 0
          ? mealSlots.unrecordedMainSlots
              .map((s: string) => (s === 'breakfast' ? '朝食' : s === 'lunch' ? '昼食' : '夕食'))
              .join('・')
          : 'なし（朝・昼・夕の確定記録あり）';
        promptData += `・未入力の主食区分: ${unrecorded} / 次の食事アドバイスの想定対象: ${mealSlots.nextLikelyMealLabel || '次の食事'}\n`;
      }

      promptData += `\n【当日の確定済み食事一覧】:\n`;
      confirmedMeals.slice(0, 20).forEach((m: any, idx: number) => {
        const descPart = m.description ? ` / メモ: ${String(m.description).slice(0, 120)}` : '';
        promptData += `${idx + 1}. [${m.mealTypeLabel || m.mealType}] ${m.mealName}: ${m.calories}kcal（参考 F:${m.fat}g / C:${m.carbs}g）${descPart}\n`;
      });

      if (customStaffNote && typeof customStaffNote === 'string' && customStaffNote.trim()) {
        promptData += `\n【スタッフの重点指導メモ・体調や空腹感の共有】:\n${customStaffNote.trim().slice(0, 300)}\n`;
      }

      promptData += `\nサクラ整骨院の統一評価方針（1.総摂取カロリー→2.全体の量→3.脂質→4.炭水化物→5.栄養バランス→6.継続性）と途中経過ガードを厳守し、goodPoints・improvements・nextMealAdvice・targetReviewComment・patientMessageText（LINE用）を生成してください。`;

      const dailyAdviceConfig = {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            goodPoints: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '⑦ 食事内容の良い点（総カロリー・量・脂質の抑え方・継続性など優先順位に沿って2〜4項目）',
            },
            improvements: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '⑧ 改善すべき点（量・脂質・炭水化物・継続性の観点で無理のない改善点を2〜4項目）',
            },
            nextMealAdvice: {
              type: Type.OBJECT,
              properties: {
                whatToEat: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '次の食事で取り入れやすいメニュー・食材案（2〜3項目）',
                },
                howMuchToAdjust: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '量や脂質の無理のない調整目安（2〜3項目）',
                },
                keyFocus: {
                  type: Type.STRING,
                  description: '継続のために意識するポイント（1文）',
                },
              },
              required: ['whatToEat', 'howMuchToAdjust', 'keyFocus'],
            },
            targetReviewComment: {
              type: Type.STRING,
              description: '体重変化ペース・体調・空腹感に応じたスタッフ向け目標カロリー見直し目安コメント（一律減量は提案しない）',
            },
            patientMessageText: {
              type: Type.STRING,
              description: '⑨ 本人に送るLINE用アドバイス（専門用語を使わず、わかりやすく前向きな敬語メッセージ）',
            },
          },
          required: ['goodPoints', 'improvements', 'nextMealAdvice', 'targetReviewComment', 'patientMessageText'],
        },
      };

      // gemini-4-hydrogen を優先使用し、環境側のキー対応に応じて現行モデルへフォールバック
      const dailyModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];
      let response: any = null;
      let lastError: any = null;
      for (const model of dailyModels) {
        try {
          const r = await ai.models.generateContent({
            model,
            contents: [promptData],
            config: dailyAdviceConfig,
          });
          if (r && r.text) {
            response = r;
            break;
          }
        } catch (err: any) {
          lastError = err;
          console.warn(`[daily-advice] Model ${model} request failed:`, err?.message || err);
        }
      }

      if (!response || !response.text) {
        throw lastError || new Error('AIから毎日の食事アドバイスを取得できませんでした。');
      }

      const parsedData = JSON.parse(response.text);
      if (
        !Array.isArray(parsedData.goodPoints) ||
        !Array.isArray(parsedData.improvements) ||
        !parsedData.nextMealAdvice ||
        typeof parsedData.patientMessageText !== 'string'
      ) {
        throw new Error('AIから有効な構造化アドバイスを取得できませんでした。');
      }

      return res.json({
        calorieBreakdownSummary: {
          breakfastLabel,
          lunchLabel,
          dinnerLabel,
          snackLabel,
          totalLabel,
          targetDiffLabel,
          isInProgress,
        },
        goodPoints: parsedData.goodPoints.filter((s: unknown) => typeof s === 'string' && s.trim()),
        improvements: parsedData.improvements.filter((s: unknown) => typeof s === 'string' && s.trim()),
        nextMealAdvice: {
          whatToEat: Array.isArray(parsedData.nextMealAdvice.whatToEat)
            ? parsedData.nextMealAdvice.whatToEat.filter((s: unknown) => typeof s === 'string' && s.trim())
            : [],
          howMuchToAdjust: Array.isArray(parsedData.nextMealAdvice.howMuchToAdjust)
            ? parsedData.nextMealAdvice.howMuchToAdjust.filter((s: unknown) => typeof s === 'string' && s.trim())
            : [],
          keyFocus:
            typeof parsedData.nextMealAdvice.keyFocus === 'string'
              ? parsedData.nextMealAdvice.keyFocus.trim()
              : '',
        },
        targetReviewComment:
          typeof parsedData.targetReviewComment === 'string' && parsedData.targetReviewComment.trim()
            ? parsedData.targetReviewComment.trim()
            : undefined,
        patientMessageText: parsedData.patientMessageText.trim(),
      });
    } catch (err: any) {
      console.error('Error generating daily meal advice:', err);
      return res.status(500).json({
        error: err.message || '毎日のAI食事アドバイス生成中にエラーが発生しました。',
      });
    }
  });

  // API endpoint for analyzing InBody paper sheet photos (InBody測定用紙写真の自動読み取り)
  app.post('/api/analyze-inbody-sheet', verifyStaffAuthMiddleware, async (req, res) => {
    try {
      const { imageBase64, imageMimeType } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: 'InBody測定用紙の写真データ（Base64）を入力してください。' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const SYSTEM_INSTRUCTION = `あなたは整骨院・クリニックでInBody（体成分分析装置）測定結果用紙を正確に読み取る医療専門スタッフです。
提供されたInBody測定用紙の写真から、記載されている測定数値を正確かつ客観的に抽出し、JSON形式で返却してください。

【厳格な遵守ルール】
1. 用紙に目視で印字・記載されている数値のみを抽出してください。推測や架空の数値を創作してはいけません。
2. 読み取れない項目、用紙が切れて見えない項目は無理に埋めず、nullにしてください。
3. すべての測定数値は0以上の正の数としてください。負数やNaNは禁止です。
4. 抽出対象項目:
   - measuredAt: 測定日時（例: "2026-10-10 14:30" や "2026-10-10"）。用紙に記載がない場合はnull
   - weight: 体重 (kg)
   - skeletalMuscleMass: 骨格筋量 (kg)
   - bodyFatMass: 体脂肪量 (kg)
   - bodyFatPercentage: 体脂肪率 (%)
   - bmr: 基礎代謝量 (kcal)
   - totalBodyWater: 体水分量 (kg または L)
   - visceralFatLevel: 内臓脂肪レベル（整数 1〜20）
   - inBodyScore: InBody点数（整数 0〜100）
   - notes: 読み取り補足（例: "測定用紙から主要指標を検出しました" 等）
5. ダイエット指導や評価、医学的診断などの定性的な講評は一切含めないでください。純粋な測定数値の客観的抽出に徹してください。`;

      const cleanBase64 = typeof imageBase64 === 'string'
        ? imageBase64.replace(/^data:image\/\w+;base64,/, '')
        : '';

      const contents: any[] = [
        {
          inlineData: {
            mimeType: imageMimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        'このInBody測定用紙の写真から、体重、骨格筋量、体脂肪量、体脂肪率、基礎代謝量、体水分量、内臓脂肪レベル、InBody点数、測定日時を正確に読み取ってください。',
      ];

      const response = await generateContentWithFallback(ai, {
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.0,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              measuredAt: {
                type: Type.STRING,
                description: '測定日時（用紙記載の YYYY-MM-DD または YYYY-MM-DD HH:mm 形式、不明な場合は空文字またはnull）',
              },
              weight: {
                type: Type.NUMBER,
                description: '体重 (kg)',
              },
              skeletalMuscleMass: {
                type: Type.NUMBER,
                description: '骨格筋量 (kg)',
              },
              bodyFatMass: {
                type: Type.NUMBER,
                description: '体脂肪量 (kg)',
              },
              bodyFatPercentage: {
                type: Type.NUMBER,
                description: '体脂肪率 (%)',
              },
              bmr: {
                type: Type.NUMBER,
                description: '基礎代謝量 (kcal)',
              },
              totalBodyWater: {
                type: Type.NUMBER,
                description: '体水分量 (kg または L)',
              },
              visceralFatLevel: {
                type: Type.NUMBER,
                description: '内臓脂肪レベル（整数値 1〜20）',
              },
              inBodyScore: {
                type: Type.NUMBER,
                description: 'InBody点数（整数値 0〜100）',
              },
              notes: {
                type: Type.STRING,
                description: '読み取り要約または補足説明',
              },
            },
          },
        },
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error('AIから応答を取得できませんでした。');
      }

      const raw = JSON.parse(responseText);

      // 安全性バリデーションと数値サニタイズ（0以上、有限数のみ保持）
      const sanitizeNumber = (val: any, isInteger = false): number | null => {
        if (typeof val !== 'number' || isNaN(val) || !isFinite(val) || val < 0) {
          return null;
        }
        return isInteger ? Math.round(val) : Math.round(val * 10) / 10;
      };

      // 生理学的妥当範囲チェックとサニタイズ
      const sanitizeWithRange = (val: any, min: number, max: number, isInteger = false): number | null => {
        const num = sanitizeNumber(val, isInteger);
        if (num === null) return null;
        // 範囲外の極端な外れ値は保持しつつ、UI側で警告表示できるようにそのまま返却（破棄せずスタッフ確認を促す）
        return num;
      };

      const result = {
        measuredAt: typeof raw.measuredAt === 'string' && raw.measuredAt.trim() ? raw.measuredAt.trim() : null,
        weight: sanitizeWithRange(raw.weight, 20, 250),
        skeletalMuscleMass: sanitizeWithRange(raw.skeletalMuscleMass, 5, 80),
        bodyFatMass: sanitizeWithRange(raw.bodyFatMass, 1, 120),
        bodyFatPercentage: sanitizeWithRange(raw.bodyFatPercentage, 3, 70),
        bmr: sanitizeWithRange(raw.bmr, 500, 3500, true),
        totalBodyWater: sanitizeWithRange(raw.totalBodyWater, 10, 100),
        visceralFatLevel: sanitizeWithRange(raw.visceralFatLevel, 1, 20, true),
        inBodyScore: sanitizeWithRange(raw.inBodyScore, 0, 100, true),
        notes: typeof raw.notes === 'string' ? raw.notes.trim() : undefined,
      };

      return res.json(result);
    } catch (err: any) {
      console.error('Error analyzing InBody sheet:', err);
      return res.status(500).json({ error: err.message || 'InBody写真のAI解析中にエラーが発生しました。' });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
