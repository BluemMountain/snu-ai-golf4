import { createClient } from 'npm:@supabase/supabase-js@2';

const ROLE_CONFIG = {
    member: {
        email: 'member@snugolf.com',
        clubPassEnv: 'CLUB_MEMBER_PASSWORD',
        authPassEnv: 'AUTH_MEMBER_PASSWORD',
    },
    readonly: {
        email: 'readonly@snugolf.com',
        clubPassEnv: 'CLUB_READONLY_PASSWORD',
        authPassEnv: 'AUTH_READONLY_PASSWORD',
    },
    super: {
        email: 'admin@snugolf.com',
        clubPassEnv: 'CLUB_SUPER_PASSWORD',
        authPassEnv: 'AUTH_SUPER_PASSWORD',
    },
} as const;

type RoleKey = keyof typeof ROLE_CONFIG;

async function sha256Equal(a: string, b: string): Promise<boolean> {
    const enc = new TextEncoder();
    const [ha, hb] = await Promise.all([
        crypto.subtle.digest('SHA-256', enc.encode(a)),
        crypto.subtle.digest('SHA-256', enc.encode(b)),
    ]);
    const ba = new Uint8Array(ha);
    const bb = new Uint8Array(hb);
    let diff = 0;
    for (let i = 0; i < ba.length; i++) {
        diff |= ba[i] ^ bb[i];
    }
    return diff === 0;
}

function buildCorsHeaders(origin: string): Record<string, string> {
    const rawAllowed = Deno.env.get('ALLOWED_ORIGIN') ?? '';
    const allowedList = rawAllowed
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    let allowOrigin = allowedList[0] ?? '*';
    if (origin && allowedList.includes(origin)) {
        allowOrigin = origin;
    }

    return {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Vary': 'Origin',
    };
}

Deno.serve(async (req) => {
    const origin = req.headers.get('origin') ?? '';
    const corsHeaders = buildCorsHeaders(origin);

    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders });
    }

    if (req.method !== 'POST') {
        return new Response(
            JSON.stringify({ error: 'Method Not Allowed' }),
            { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
    }

    const body = await req.json().catch(() => null);
    const role = body?.role as RoleKey | undefined;
    const password = body?.password;

    const cfg = role ? ROLE_CONFIG[role] : undefined;
    if (!cfg || typeof password !== 'string' || !password) {
        return new Response(
            JSON.stringify({ error: 'Invalid request' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
    }

    const expectedClubPass = Deno.env.get(cfg.clubPassEnv) ?? '';
    const authPass = Deno.env.get(cfg.authPassEnv) ?? '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    if (!expectedClubPass || !authPass || !supabaseUrl || !supabaseAnonKey) {
        return new Response(
            JSON.stringify({ error: 'Login service is not configured' }),
            { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
    }

    const isClubPassValid = await sha256Equal(password, expectedClubPass);
    if (!isClubPassValid) {
        return new Response(
            JSON.stringify({ error: 'Invalid credentials' }),
            { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
        },
    });

    const { data, error } = await supabase.auth.signInWithPassword({
        email: cfg.email,
        password: authPass,
    });

    if (error || !data?.session) {
        return new Response(
            JSON.stringify({ error: 'Authentication failed' }),
            { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
    }

    return new Response(
        JSON.stringify({
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            role,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
});
