// Fixed endpoints and redirect, no user-controlled Auth metadata, keys or e-mail destination.
const site = 'https://stopkrwotokom-system.pl';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const cors = {
  'Access-Control-Allow-Origin': site,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Vary': 'Origin', 'Cache-Control': 'no-store'
};
const answer = (status, code = 200, extra = {}) => Response.json({status, ...extra}, {status:code,headers:cors});
const blocked = new Set(['mismatch','locked','stale','already','conflict','busy','ineligible']);
export function createInstructorHandler({env, fetcher = fetch}) {
  return async request => {
    if (request.headers.get('origin') !== site) return answer('denied',403);
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:cors});
    if (request.method !== 'POST') return answer('denied',405);
    const token = request.headers.get('authorization') || '';
    if (!/^Bearer [A-Za-z0-9._-]{20,8192}$/i.test(token)) return answer('denied',401);
    if (!/^application\/json\b/i.test(request.headers.get('content-type') || '') ||
        Number(request.headers.get('content-length')) > 4096) return answer('invalid',400);
    let input;
    try {
      const raw = await request.text();
      if (raw.length > 4096) return answer('invalid',400);
      input = JSON.parse(raw);
    } catch { return answer('invalid',400); }
    if (!['check','invite','activate'].includes(input?.action)) return answer('invalid',400);
    const check = input.action === 'check';
    if (!check && (!uuid.test(input.exam) || !['email','first','last','version'].every(k =>
        typeof input[k] === 'string' && input[k].trim() && input[k].length <= 254))) return answer('invalid',400);
    try {
      const url = env('SUPABASE_URL');
      const pub = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default || env('SUPABASE_ANON_KEY');
      const secret = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || env('SUPABASE_SERVICE_ROLE_KEY');
      if (!url || !pub || !secret) return answer('unavailable',503);
      async function call(path, body, privileged = false) {
        const headers = { apikey: privileged ? secret : pub, 'Content-Type':'application/json' };
        if (!privileged) headers.Authorization = token;
        else if (!secret.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + secret;
        const response = await fetcher(url + path, {method:body ? 'POST':'GET',headers,
          redirect:'error', signal:AbortSignal.timeout(12000), body:body ? JSON.stringify(body):undefined});
        if (!response.ok) return null;
        return response.json();
      }
      const user = await call('/auth/v1/user');
      if (!user?.id || !user.email_confirmed_at) return answer('denied',401);
      if (check) return (await call('/rest/v1/rpc/portal_is_admin',{})) === true ?
        answer('ready') : answer('denied',403);
      // The pooled function must run as the owner. Never forward a service credential here.
      const permit = await call('/rest/v1/rpc/portal_admin_instructor_decision',{
        p_exam:input.exam,p_email:input.email,p_first:input.first,p_last:input.last,
        p_action:input.action,p_version:input.version
      });
      if (!permit) return answer('denied',403);
      if (blocked.has(permit.status)) return answer(permit.status);
      if (permit.status !== 'reserved' || !uuid.test(permit.ticket) || !permit.email ||
          permit.confirmed !== (input.action === 'activate')) return answer('unavailable',503);
      let target = null;
      if (permit.confirmed) {
        target = permit.target;
      } else {
        try {
          const response = await call('/auth/v1/invite?redirect_to=' + encodeURIComponent(site + '/konto.html'),
            {email:permit.email}, true);
          const invited = response?.user || response;
          if (invited?.email?.toLowerCase() === permit.email && uuid.test(invited.id) &&
              (!permit.target || permit.target === invited.id)) target = invited.id;
        } catch { /* Leave access disabled until an explicit retry. */ }
      }
      const result = await call('/rest/v1/rpc/sks_finish_instructor',{
        p_exam:input.exam,p_ticket:permit.ticket,p_user:uuid.test(target) ? target : null
      },true);
      if (result?.status === 'approved' && target) return answer('approved',200,
        {id:result.id, until:result.until, invited:!permit.confirmed});
      return answer(result?.status === 'retry' ? 'retry' : 'verify');
    } catch { return answer('verify'); }
  };
}
