import { normalizePhone } from './identity.js';

const FONNTE_URL = 'https://api.fonnte.com/send';
let warnedMissingToken = false;

/**
 * Kirim pesan WhatsApp lewat Fonnte ke satu atau beberapa nomor.
 * Tidak pernah melempar error: kegagalan notifikasi tidak boleh menggagalkan proses utama.
 */
export async function sendWhatsApp(phones, message) {
  const token = process.env.FONNTE_TOKEN;
  if (!token) {
    if (!warnedMissingToken) console.warn('[whatsapp] FONNTE_TOKEN belum diisi, notifikasi WhatsApp dilewati');
    warnedMissingToken = true;
    return false;
  }
  const targets = [...new Set([].concat(phones).map(normalizePhone).filter(Boolean))];
  if (!targets.length) return false;

  try {
    const res = await fetch(FONNTE_URL, {
      method: 'POST',
      headers: { Authorization: token },
      body: new URLSearchParams({ target: targets.join(','), message, countryCode: '62' }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.status === false) {
      console.error(`[whatsapp] gagal kirim ke ${targets.length} nomor: ${body.reason || res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[whatsapp] gagal kirim: ${err.message}`);
    return false;
  }
}
