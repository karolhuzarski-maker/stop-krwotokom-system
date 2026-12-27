import { sks, hcore } from '../sks-autoryzacja/invitation-logos.mjs';

const loginPage = 'https://stopkrwotokom-system.pl/konto.html';
const help = 'stop@h-core.edu.pl';
const subject = 'Przyznano Ci uprawnienia instruktora SKS';
const escapeHtml = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

function mailConfig(env) {
  const key = env('RESEND_API_KEY')?.trim();
  const from = env('SKS_EXAM_FROM')?.trim() || '';
  if (!key || /[\r\n]/.test(from)) return null;
  const address = from.match(/^(?:[^<>]*<([^<>\s,;]+@[^<>\s,;]+)>|([^<>\s,;]+@[^<>\s,;]+))$/);
  if (!address) return null;
  return { key, from:'Centrala SKS <' + (address[1] || address[2]) + '>' };
}

// The link comes only from Auth. Never return it to the administrator or save it in the database.
function validatedInvite(response, base) {
  if (response?.verification_type !== 'invite' || response.redirect_to !== loginPage ||
      typeof response.action_link !== 'string') return null;
  const link = new URL(response.action_link);
  if (link.protocol !== 'https:' || link.origin !== new URL(base).origin || link.pathname !== '/auth/v1/verify' ||
      link.username || link.password || link.hash || !link.searchParams.get('token') ||
      link.searchParams.get('type') !== 'invite' || link.searchParams.get('redirect_to') !== loginPage) return null;
  return link.href;
}

function approvalEmail(activationLink, until) {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(until);
  if (!date) throw new Error('invalid validity date');
  const datePL = date[3] + '.' + date[2] + '.' + date[1];
  const heading = 'Uprawnienia instruktora przyznane';
  const decision = 'Centrala SKS potwierdziła Twoje kwalifikacje i przyznała Ci uprawnienia instruktora Stop Krwotokom System.';
  const next = activationLink
    ? 'Ustaw hasło do swojego konta. W portalu znajdziesz legitymację i materiały instruktorskie.'
    : 'Zaloguj się na swoje dotychczasowe konto. W portalu znajdziesz legitymację i materiały instruktorskie.';
  const button = activationLink ? 'Ustaw hasło do portalu' : 'Zaloguj się do portalu';
  const hint = activationLink
    ? 'Link jest jednorazowy. Jeśli wygasł, napisz do nas. Nie przekazuj go innym osobom.'
    : 'Twoje hasło pozostaje bez zmian.';
  const href = activationLink || loginPage;
  const plain = [decision,'Licencja ważna do ' + datePL + ' r.',next,button+'\n'+href,hint,'Centrala SKS\nH-CORE EDU\n'+help];
  const table = 'role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"';
  const font = "font-family:'Segoe UI',Arial,sans-serif;";
  const text = font + 'font-size:16px;line-height:24px;color:#374450;';
  return {
    subject, reply_to:help, text:plain.join('\n\n'),
    attachments:[
      {filename:'sks.jpg',content_id:'sks-logo',content:sks},
      {filename:'h-core-edu.jpg',content_id:'hcore-logo',content:hcore}
    ],
    html:`<!doctype html>
<html lang="pl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${subject}</title>
<style>@media only screen and (max-width:520px){.pad{padding-left:20px!important;padding-right:20px!important}.title{font-size:25px!important;line-height:30px!important}.outer{padding:0!important}.cta{display:block!important;text-align:center;padding:14px 8px!important}.brand{width:128px!important}.hcore{width:94px!important}}</style>
</head><body style="margin:0;padding:0;background:#f2f4f6;">
<table ${table} bgcolor="#f2f4f6"><tr><td class="outer" align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="612" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table ${table} bgcolor="#ffffff" style="width:100%;max-width:612px;border-top:5px solid #c50c17;background:#fff;margin:0 auto;">
<tr><td class="pad" align="left" style="padding:0 40px;">
<table ${table}>
<tr><td style="padding:18px 0;border-bottom:1px solid #e1e4e6;">
<table ${table}><tr><td width="55%"><img class="brand" width="154" style="display:block;width:154px;max-width:100%;height:auto;${font}color:#17212a;" src="cid:sks-logo" alt="Stop Krwotokom System"></td>
<td align="right" style="${font}font-size:14px;line-height:20px;color:#374450;font-weight:bold;">Centrala SKS</td></tr></table>
</td></tr>
<tr><td style="padding:24px 0 12px;"><h1 class="title" style="${font}font-size:31px;line-height:37px;color:#17212a;letter-spacing:-.7px;margin:0;">${heading}</h1></td></tr>
<tr><td style="${text}padding-bottom:18px;">${decision}</td></tr>
<tr><td style="${text}padding:13px 16px;background:#edf7f3;border-left:4px solid #187756;color:#14583f;">Licencja ważna do <strong style="white-space:nowrap;">${datePL}&nbsp;r.</strong></td></tr>
<tr><td style="${text}padding:18px 0 16px;">${next}</td></tr>
<tr><td><a class="cta" href="${escapeHtml(href)}" style="${font}display:inline-block;padding:14px 22px;background:#ba1021;color:#fff;font-size:16px;line-height:22px;border-radius:7px;text-decoration:none;font-weight:bold;mso-padding-alt:14px 22px;">${button}</a></td></tr>
<tr><td style="${font}font-size:14px;line-height:21px;padding:14px 0 20px;color:#526170;border-bottom:1px solid #e1e4e6;">${hint}</td></tr>
<tr><td style="padding:18px 0 24px;">
<table ${table}><tr><td style="${font}font-size:14px;line-height:22px;color:#243340;">
<strong>Centrala SKS</strong><br><a href="mailto:${help}" style="color:#33485c;">${help}</a></td>
<td align="right"><img class="hcore" width="116" src="cid:hcore-logo" alt="H-CORE EDU" style="display:block;width:116px;max-width:100%;height:auto;border-radius:6px;${font}"></td></tr></table>
</td></tr></table>
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`
  };
}

// A lost response can follow a successful submission. Reuse the exact body and key on a transport retry.
async function sendApproval(fetcher, sender, exam, email, activationLink, until) {
  const body = JSON.stringify({from:sender.from,to:[email],...approvalEmail(activationLink,until)});
  const headers = {Authorization:'Bearer '+sender.key,'Content-Type':'application/json',
    'Idempotency-Key':'sks-instructor-approved/'+exam.toLowerCase()};
  for (let attempt=0;attempt<2;attempt++) {
    try {
      const res = await fetcher('https://api.resend.com/emails',{
        method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(7000)
      });
      if (res.ok) {
        const receipt = await res.json();
        if (typeof receipt?.id === 'string' && uuid.test(receipt.id)) return 'accepted';
      } else if (res.status < 500 && res.status !== 408) {
        if (attempt || res.status === 409) return 'unknown';
        if (res.status !== 429) return 'rejected';
      }
    } catch { /* Do not log request content, tokens or provider responses. */ }
    if (!attempt) await new Promise(resolve=>setTimeout(resolve,1100));
  }
  return 'unknown';
}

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
      const sender = mailConfig(env);
      if (!sender) return answer('mail_unavailable');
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
      let target = null, activationLink = null;
      if (permit.confirmed) {
        target = permit.target;
      } else {
        try {
          // Generate only. The default invitation email must not go out before the decision.
          const invited = await call('/auth/v1/admin/generate_link?redirect_to=' + encodeURIComponent(loginPage),
            {type:'invite',email:permit.email,redirect_to:loginPage}, true);
          if (invited?.email?.toLowerCase() === permit.email && uuid.test(invited.id) &&
              !invited.email_confirmed_at && (!permit.target || permit.target === invited.id)) {
            activationLink = validatedInvite(invited,url);
            if (activationLink) target = invited.id;
          }
        } catch { /* Leave access disabled until an explicit retry. */ }
      }
      const result = await call('/rest/v1/rpc/sks_finish_instructor',{
        p_exam:input.exam,p_ticket:permit.ticket,p_user:uuid.test(target) ? target : null
      },true);
      if (result?.status === 'approved' && uuid.test(target)) {
        // A mail failure must never undo a committed decision or cause a second licence extension.
        let notification = 'unknown';
        try {
          notification = await sendApproval(fetcher,sender,input.exam,permit.email,activationLink,result.until);
        } catch { /* Report the independent mail state below. */ }
        return answer('approved',200,{id:result.id, until:result.until,
          invited:!permit.confirmed && notification === 'accepted', notification});
      }
      return answer(result?.status === 'retry' ? 'retry' : 'verify');
    } catch { return answer('verify'); }
  };
}
