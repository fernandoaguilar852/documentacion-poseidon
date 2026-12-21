// Prueba de conectividad desde la MISMA red que el worker (subredes privadas + SG + NAT).
// Solo resuelve nombres y abre/cierra conexiones TCP. NO envia XML, usuario ni clave al RNDC.
import dns from 'node:dns/promises';
import net from 'node:net';
import https from 'node:https';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const HOSTS = [
  'rndcpruebas.mintransporte.gov.co', // pruebas (todo)
  'rndcws2.mintransporte.gov.co',     // produccion: expedir
  'plc.mintransporte.gov.co',         // produccion: consultas
  'rndcws.mintransporte.gov.co',      // produccion: general
];
const PUERTOS = [8080, 443];
const TIMEOUT_MS = 8000;

const tcp = (host, port) =>
  new Promise((resolve) => {
    const t0 = Date.now();
    const s = net.connect({ host, port, timeout: TIMEOUT_MS });
    const fin = (resultado, detalle) => { s.destroy(); resolve({ resultado, ms: Date.now() - t0, ...(detalle && { detalle }) }); };
    s.once('connect', () => fin('ABIERTO'));
    s.once('timeout', () => fin('TIMEOUT', 'sin respuesta (filtrado por NAT/SG/firewall)'));
    s.once('error', (e) => fin('ERROR', e.code ?? e.message));
  });

const ipPublica = () =>
  new Promise((resolve) => {
    const req = https.get('https://checkip.amazonaws.com', { timeout: TIMEOUT_MS }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve(d.trim()));
    });
    req.on('timeout', () => { req.destroy(); resolve('TIMEOUT'); });
    req.on('error', (e) => resolve('ERROR ' + (e.code ?? e.message)));
  });

// --- Modo proxy (VPS en Bogota): { "modo": "proxy" } ---
// GET /rndc-check con Basic y POST SINTETICO con credenciales FALSAS (no se envian datos reales).
const PROXY_BASE = 'https://rndc-pruebas.poseidonrndc.com';
const SOBRE = (xml) => `<?xml version="1.0" encoding="ISO-8859-1"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:urn="urn:BPMServicesIntf-IBPMServices"><soapenv:Body><urn:AtenderMensajeRNDC soapenv:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><Request xsi:type="xsd:string">${xml.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</Request></urn:AtenderMensajeRNDC></soapenv:Body></soapenv:Envelope>`;
const SINTETICO = "<?xml version='1.0' encoding='ISO-8859-1' ?><root><acceso><username>PRUEBA-SINTETICA</username><password>PRUEBA-SINTETICA</password></acceso><solicitud><tipo>3</tipo><procesoid>9</procesoid></solicitud><variables>NUMNITEMPRESATRANSPORTE</variables><documento><NUMNITEMPRESATRANSPORTE>0</NUMNITEMPRESATRANSPORTE></documento></root>";

async function pedir(url, { method = 'GET', headers = {}, body } = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(75000) });
    const texto = await r.text();
    const m = /<return[^>]*>([\s\S]*?)<\/return>/.exec(texto); const mensaje = m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/password[^<]*/gi, 'password***') : undefined;
    return { http: r.status, ms: Date.now() - t0, contentType: r.headers.get('content-type'), bytes: texto.length, mensajeRndc: mensaje, inicio: texto.slice(0, 600).replace(/password[^<]*/gi, 'password***') };
  } catch (e) { return { error: e.name + ': ' + (e.cause?.code ?? e.message), ms: Date.now() - t0 }; }
}

async function modoProxy(rutas, real) {
  const arn = process.env.RNDC_PROXY_SECRET_ARN;
  if (!arn) return { error: 'Falta RNDC_PROXY_SECRET_ARN' };
  let basic;
  try {
    const r = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: arn }));
    const { username, password } = JSON.parse(r.SecretString);
    basic = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
  } catch (e) { return { secretoDelProxy: 'ERROR ' + e.name }; }
  const salida = { secretoDelProxy: 'leido (contenido no mostrado)' };
  salida.sinAutenticacion = await pedir(PROXY_BASE + '/rndc-check'); // debe ser 401
  salida.rndcCheck = await pedir(PROXY_BASE + '/rndc-check', { headers: { Authorization: basic } });
  salida.postSinteticoSinBasic = await pedir(PROXY_BASE + '/ws', { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=ISO-8859-1', SOAPAction: '"urn:BPMServicesIntf-IBPMServices#AtenderMensajeRNDC"' }, body: SOBRE(SINTETICO) }); // debe ser 401
  salida.postSintetico = await pedir(PROXY_BASE + '/ws', { method: 'POST', headers: { Authorization: basic, 'Content-Type': 'text/xml; charset=ISO-8859-1', SOAPAction: '"urn:BPMServicesIntf-IBPMServices#AtenderMensajeRNDC"' }, body: SOBRE(SINTETICO) });
  if (real) {
    const arnRndc = process.env.RNDC_TENANT_SECRET_ARN;
    if (!arnRndc) { salida.postRealidad = 'Falta RNDC_TENANT_SECRET_ARN'; }
    else {
      try {
        const r = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: arnRndc }));
        const { username, password } = JSON.parse(r.SecretString);
        const xml = SINTETICO.replace(/<username>[^<]*<\/username>/, `<username>${username}</username>`).replace(/<password>[^<]*<\/password>/, `<password>${password}</password>`);
        const x = await pedir(PROXY_BASE + '/ws', { method: 'POST', headers: { Authorization: basic, 'Content-Type': 'text/xml; charset=ISO-8859-1', SOAPAction: '"urn:BPMServicesIntf-IBPMServices#AtenderMensajeRNDC"' }, body: SOBRE(xml) });
        delete x.inicio;
        salida.postConCredencialRndcDePruebas = x; // consulta de solo lectura, NIT inexistente 0
      } catch (e) { salida.postConCredencialRndcDePruebas = 'ERROR ' + e.name; }
    }
  }
  if (rutas?.length) {
    salida.rutas = {};
    for (const r of rutas) {
      if (!/^\/[A-Za-z0-9_\/.-]*$/.test(r)) { salida.rutas[r] = 'ruta no valida'; continue; }
      const x = await pedir(PROXY_BASE + r, { method: 'POST', headers: { Authorization: basic, 'Content-Type': 'text/xml; charset=ISO-8859-1', SOAPAction: '"urn:BPMServicesIntf-IBPMServices#AtenderMensajeRNDC"' }, body: SOBRE(SINTETICO) });
      salida.rutas[r] = { http: x.http, ms: x.ms, bytes: x.bytes, esSobreSoap: /Envelope/.test((x.inicio ?? '').slice(0, 300)), tipo: x.contentType, inicio: (x.inicio ?? x.error ?? '').slice(0, 160).replace(/\s+/g, ' ') };
    }
  }
  return salida;
}

export async function handler(event = {}) {
  if (event.modo === 'proxy') { const s = await modoProxy(event.rutas, event.real === true); console.log(JSON.stringify({ ...s })); return s; }
  const hosts = Array.isArray(event.hosts) && event.hosts.length ? event.hosts : HOSTS;
  const puertos = Array.isArray(event.puertos) && event.puertos.length ? event.puertos : PUERTOS;
  const salida = { ipPublicaDeSalida: await ipPublica(), hosts: {} };
  for (const host of hosts) {
    const r = { dns: null, tcp: {} };
    try { r.dns = (await dns.resolve4(host)); } catch (e) { r.dns = 'ERROR ' + (e.code ?? e.message); }
    if (Array.isArray(r.dns)) for (const p of puertos) r.tcp[p] = await tcp(r.dns[0], p);
    salida.hosts[host] = r;
  }
  console.log(JSON.stringify(salida));
  return salida;
}
