import { sks, hcore } from './invitation-logos.mjs';

const font = "font-family:Inter,'Segoe UI',Arial,sans-serif;";
const table = 'role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"';
const copy = font + 'font-size:16px;line-height:25px;color:#374450;';
const eyebrow = font + 'font-size:12px;line-height:18px;color:#59636c;';

function html(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll("'", '&#39;');
}

function stat(value, label, middle = false) {
  const edges = middle ? 'border-left:1px solid #dfe3e6;border-right:1px solid #dfe3e6;' : '';
  return `<td class="metric" align="center" width="33%" style="${font}${edges}vertical-align:middle;">
    <div class="stat" style="font-size:22px;line-height:28px;letter-spacing:-.4px;font-weight:bold;color:#19232c;">${value}</div>
    <div class="label" style="padding-top:3px;font-size:13px;line-height:19px;color:#53606b;">${label}</div>
  </td>`;
}

// Return only the rich part. The worker always supplies the same link and code in plain text.
export function invitationEmail({ href, code, period }) {
  const attachments = [
    { filename: 'sks.jpg', content_id: 'sks-logo', content: sks },
    { filename: 'h-core-edu.jpg', content_id: 'hcore-logo', content: hcore }
  ];
  return {
    attachments,
    html: `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
  <meta name="color-scheme" content="light">
  <meta name="x-apple-disable-message-reformatting">
  <title>Zaproszenie do testu autoryzacyjnego Stop Krwotokom System</title>
  <style>
    table {border-spacing:0;mso-table-lspace:0pt;mso-table-rspace:0pt}
    img {border:0;outline:none}
    a[x-apple-data-detectors] {color:inherit!important;text-decoration:none!important}
    @media screen and (max-width:600px) {
      .stage {padding:0!important}
      .inside {padding:0 24px!important}
      .brand {width:126px!important;height:auto!important}
      .licence {font-size:11px!important;line-height:16px!important}
      .licence strong {font-size:13px!important;line-height:19px!important}
      .intro {padding:25px 0 22px!important}
      .title {font-size:26px!important;line-height:30px!important;letter-spacing:-.8px!important}
      .bodycopy {font-size:15px!important;line-height:23px!important}
      .box {padding:14px 16px 16px!important}
      .code-area,.action {display:block!important;width:100%!important;max-width:none!important;text-align:center!important}
      .code {font-size:29px!important;letter-spacing:4px!important;line-height:36px!important}
      .action {padding-top:12px!important}
      .cta {padding:14px 1px!important}
      .headline {font-size:16px!important;line-height:22px!important}
      .metric {width:30%!important}
      .metric:last-child {width:40%!important}
      .stat {font-size:17px!important;line-height:23px!important}
      .label {font-size:11px!important;line-height:16px!important}
      .foot {font-size:13px!important;line-height:19px!important}
      .hcore {width:105px!important;height:auto!important}
    }
    @media screen and (max-width:359px) {
      .inside {padding:0 16px!important}
      .brand {width:110px!important}
      .licence,.label {font-size:10px!important}
      .title {font-size:24px!important}
      .cta,.stat {font-size:15px!important}
      .hcore {width:90px!important}
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#f3f4f5;${font}color:#18212a;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f3f4f5;">Materiały do nauki i kod dostępu do testu SKS. Samo otwarcie zaproszenia nie rozpoczyna testu.</div>
  <table ${table} bgcolor="#f3f4f5"><tr><td class="stage" align="center" style="padding:30px 16px;">
    <!--[if mso]><table role="presentation" width="612" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
    <table ${table} bgcolor="#ffffff" style="width:100%;max-width:612px;margin:0 auto;border-top:5px solid #c50c17;background:#ffffff;">
      <tr><td class="inside" align="left" style="padding:0 40px;">
        <table ${table}>
          <tr><td style="padding:15px 0 16px;border-bottom:1px solid #e1e4e6;">
            <table ${table}><tr>
              <td align="left" valign="middle" style="width:48%;vertical-align:middle;">
                <img class="brand" width="160" src="cid:sks-logo" alt="Stop Krwotokom System" style="display:block;width:160px;max-width:100%;height:auto;${font}font-size:14px;color:#17212a;">
              </td>
              <td class="licence" align="right" valign="middle" style="${eyebrow}vertical-align:middle;">Licencja instruktorska<br><strong style="font-size:15px;line-height:22px;color:#202932;">Wariant na ${period === 'rok' ? '1 rok' : html(period)}</strong></td>
            </tr></table>
          </td></tr>
          <tr><td class="intro" style="padding:30px 0 24px;">
            <h1 class="title" style="${font}margin:0;font-size:32px;line-height:37px;letter-spacing:-1.1px;font-weight:bold;color:#121b22;">Zaproszenie do testu<br>autoryzacyjnego</h1>
            <div class="bodycopy" style="${copy}padding-top:14px;">Otwórz zaproszenie i&nbsp;wpisz poniższy kod. Zobaczysz wtedy sekcję „Materiały&nbsp;do&nbsp;nauki”.</div>
          </td></tr>
          <tr><td class="box" bgcolor="#f4f6f7" align="center" style="background:#f4f6f7;padding:20px 21px;border-radius:10px;font-size:0;text-align:center;">
            <!--[if mso]><table role="presentation" width="490" border="0" cellspacing="0" cellpadding="0"><tr><td width="235" valign="middle"><![endif]-->
            <div class="code-area" style="display:inline-block;width:100%;max-width:235px;vertical-align:middle;text-align:left;">
              <div style="${font}font-size:11px;font-weight:bold;letter-spacing:1.55px;line-height:16px;color:#505b65;">TWÓJ KOD DOSTĘPU</div>
              <div class="code" dir="ltr" style="${font}font-variant-numeric:tabular-nums;color:#151f27;font-size:30px;font-weight:bold;line-height:38px;letter-spacing:3.3px;white-space:nowrap;padding-top:3px;">${html(code)}</div>
            </div><!--[if mso]></td><td width="255" valign="middle"><![endif]--><div class="action" style="display:inline-block;width:100%;max-width:255px;vertical-align:middle;">
              <table ${table}><tr><td align="center" bgcolor="#c9111e" style="background:#c9111e;border-radius:7px;mso-padding-alt:16px 3px;">
                <a class="cta" href="${html(href)}" style="${font}display:block;padding:16px 3px;color:#ffffff;background:#c9111e;border-radius:7px;text-align:center;text-decoration:none;font-size:16px;font-weight:bold;line-height:22px;">Otwórz zaproszenie&nbsp;&nbsp;<span aria-hidden="true" style="font-family:Arial,sans-serif;font-size:20px;line-height:18px;">&#8594;</span></a>
              </td></tr></table>
            </div>
            <!--[if mso]></td></tr></table><![endif]-->
          </td></tr>
          <tr><td style="padding:25px 0 23px;">
            <div class="headline" style="${font}font-size:17px;line-height:25px;font-weight:bold;color:#17212a;letter-spacing:-.22px;">Otwarcie zaproszenia nie rozpoczyna testu.</div>
            <div class="bodycopy" style="${copy}padding-top:8px;">Materiały możesz czytać we własnym tempie, wydrukować lub zapisać jako PDF. Odliczanie zacznie się dopiero po kliknięciu <strong style="color:#17212a;">„Rozpocznij&nbsp;test”</strong>.</div>
          </td></tr>
          <tr><td style="border-top:1px solid #dfe3e6;border-bottom:1px solid #dfe3e6;padding:20px 0;">
            <table ${table}><tr>
              ${stat('30', 'Liczba pytań')}
              ${stat('45 min', 'Czas na test', true)}
              ${stat('21/30 (70%)', 'Próg zaliczenia')}
            </tr></table>
          </td></tr>
          <tr><td style="padding:20px 0 24px;">
            <table ${table}><tr>
              <td valign="middle" align="left" class="foot" style="${font}vertical-align:middle;font-size:14px;line-height:21px;color:#53606b;padding-right:12px;">
                Wynik zapiszemy przy Twoim zgłoszeniu.
                <div style="padding-top:13px;font-weight:bold;color:#1b252c;">Stop Krwotokom System</div>
              </td>
              <td align="right" valign="middle" style="vertical-align:middle;">
                <img class="hcore" src="cid:hcore-logo" width="126" alt="H-CORE EDU" style="display:block;width:126px;height:auto;border-radius:6px;margin-left:auto;${font}font-size:13px;color:#17212a;">
              </td>
            </tr></table>
          </td></tr>
        </table>
      </td></tr>
    </table>
    <!--[if mso]></td></tr></table><![endif]-->
  </td></tr></table>
</body></html>`
  };
}
