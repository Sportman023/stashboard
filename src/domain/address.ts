export const WALLET_KINDS = ['evm', 'solana', 'ton', 'hedera'] as const;
export type WalletKind = (typeof WALLET_KINDS)[number];

interface ParsedAddress {
  kind: WalletKind;
  address: string;
  key: string;
}

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58ByteLength(s: string): number | null {
  let n = 0n;
  for (const ch of s) {
    const i = BASE58.indexOf(ch);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  let bytes = 0;
  for (; n > 0n; n >>= 8n) bytes++;
  for (const ch of s) {
    if (ch !== '1') break;
    bytes++;
  }
  return bytes;
}

function crc16(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function tonRaw(input: string): string | null {
  const raw = /^(-?\d+):([0-9a-fA-F]{64})$/.exec(input);
  if (raw) return `${raw[1]}:${raw[2]!.toLowerCase()}`;
  if (!/^[A-Za-z0-9_\-+/]{48}$/.test(input)) return null;
  const buf = Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (buf.length !== 36) return null;
  if (crc16(buf.subarray(0, 34)) !== buf.readUInt16BE(34)) return null;
  return `${buf.readInt8(1)}:${buf.subarray(2, 34).toString('hex')}`;
}

function hederaChecksum(id: string): string {
  const p3 = 26 ** 3;
  const p5 = 26 ** 5;
  let sum = 0;
  let even = 0;
  let odd = 0;
  [...id].forEach((ch, i) => {
    const d = ch === '.' ? 10 : Number(ch);
    sum = (31 * sum + d) % p3;
    if (i % 2 === 0) even = (even + d) % 11;
    else odd = (odd + d) % 11;
  });
  let c = ((((((id.length % 5) * 11 + even) * 11 + odd) * p3 + sum) % p5) * 1_000_003) % p5;
  let out = '';
  for (let i = 0; i < 5; i++, c = Math.floor(c / 26)) out = String.fromCharCode(97 + (c % 26)) + out;
  return out;
}

function hederaId(input: string): string | null {
  const parsed = /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?:-([a-z]{5}))?$/.exec(input);
  if (!parsed) return null;
  const id = parsed[1]!;
  if (parsed[2] !== undefined && parsed[2] !== hederaChecksum(id)) {
    throw new Error(`The checksum does not match account ${id}. Check the ID, or paste it without the checksum.`);
  }
  return id;
}

function parseAs(kind: WalletKind, address: string): ParsedAddress | null {
  if (kind === 'evm') {
    return /^0x[0-9a-fA-F]{40}$/.test(address) ? { kind, address, key: address.toLowerCase() } : null;
  }
  if (kind === 'solana') {
    return address.length >= 32 && address.length <= 44 && base58ByteLength(address) === 32
      ? { kind, address, key: address }
      : null;
  }
  if (kind === 'hedera') {
    const id = hederaId(address);
    return id ? { kind, address: id, key: id } : null;
  }
  const raw = tonRaw(address);
  return raw ? { kind, address, key: raw } : null;
}

export function parseAddress(input: string): ParsedAddress {
  const address = input.trim();
  for (const k of WALLET_KINDS) {
    const parsed = parseAs(k, address);
    if (parsed) return parsed;
  }
  throw new Error(`Cannot detect the network of address: ${address}`);
}
