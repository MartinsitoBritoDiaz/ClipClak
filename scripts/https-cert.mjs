// https-cert.mjs — certificado HTTPS LOCAL para abrir el dashboard desde el iPad/iPhone con conexión segura.
// Hace falta porque Safari solo deja «guardar en Fotos» (compartir el archivo directo) en páginas seguras (https); por http solo baja a «Archivos».
// El certificado es propio (autofirmado): vale para el nombre Bonjour del Mac (Nombre.local) y sus IPs. Se instala UNA vez en el iPad (ver /certificado).
// La llave privada se queda en panel/certs/ (solo en este Mac, nunca se comparte). Se crea sola; se regenera solo si cambia el nombre del Mac o vence.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const DIR_CERTS = path.join(aqui, '..', 'panel', 'certs');
const F = { key: path.join(DIR_CERTS, 'key.pem'), cert: path.join(DIR_CERTS, 'cert.pem'), meta: path.join(DIR_CERTS, 'meta.json') };

export function nombreLocal() {
  const r = spawnSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8' });
  const n = (r.status === 0 && r.stdout.trim()) || os.hostname().replace(/\.local$/i, '').replace(/[^\w-]/g, '-');
  return n + '.local';
}
export const ipsLocales = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);

// Devuelve { key, cert, certPath, host, dias } o null si no se pudo (sin openssl)
export function asegurarCert() {
  const host = nombreLocal();
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(F.meta, 'utf8')); } catch { }
  const vigente = meta && meta.host === host && Date.now() < meta.vence - 15 * 86400e3 && fs.existsSync(F.key) && fs.existsSync(F.cert);
  if (!vigente) {
    fs.mkdirSync(DIR_CERTS, { recursive: true });
    const ips = ipsLocales();
    const san = [`DNS:${host}`, 'DNS:localhost', 'IP:127.0.0.1', ...ips.map((i) => 'IP:' + i)].join(',');
    // iOS exige: SAN con el nombre o IP, serverAuth y vigencia ≤ 825 días
    const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '365', '-keyout', F.key, '-out', F.cert,
      '-subj', '/CN=Casa Clips (local)', '-addext', 'subjectAltName=' + san, '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign', '-addext', 'extendedKeyUsage=serverAuth'], { encoding: 'utf8' });
    if (r.status !== 0) { console.error('No pude crear el certificado HTTPS: ' + (r.stderr || r.error)); return null; }
    fs.chmodSync(F.key, 0o600);
    meta = { host, ips, creado: Date.now(), vence: Date.now() + 365 * 86400e3 };
    fs.writeFileSync(F.meta, JSON.stringify(meta));
  }
  return { key: fs.readFileSync(F.key), cert: fs.readFileSync(F.cert), certPath: F.cert, host, dias: Math.round((meta.vence - Date.now()) / 86400e3) };
}
