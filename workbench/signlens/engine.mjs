// signlens: says what an Ethereum wallet request does before anyone signs it.
// Works offline. It never needs, asks for or accepts a private key.

// ---------- bytes and keccak-256 ----------

export const hex = (b) => "0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export function bytes(h) {
  if (typeof h !== "string" || !/^0x([0-9a-f]{2})*$/i.test(h)) throw new Error("Expected hex that starts with 0x and has an even number of digits");
  return Uint8Array.from(h.slice(2).match(/../g) ?? [], (x) => parseInt(x, 16));
}
const utf8 = (s) => new TextEncoder().encode(s);
const concat = (...xs) => { const out = new Uint8Array(xs.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of xs) { out.set(x, i); i += x.length; } return out; };

const M64 = (1n << 64n) - 1n;
const rotl = (x, n) => (n ? ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64 : x);
const RC = [];
const ROT = Array(25).fill(0);
{
  let r = 1;
  for (let round = 0; round < 24; round++) {
    let c = 0n;
    for (let j = 0; j < 7; j++) {
      if (r & 1) c |= 1n << BigInt((1 << j) - 1);
      r = r & 0x80 ? ((r << 1) ^ 0x171) & 0xff : r << 1;
    }
    RC.push(c);
  }
  let x = 1, y = 0;
  for (let t = 0; t < 24; t++) { ROT[x + 5 * y] = (((t + 1) * (t + 2)) / 2) % 64; [x, y] = [y, (2 * x + 3 * y) % 5]; }
}
/** `pad` 1 is Keccak as Ethereum uses it. 6 gives the later SHA3-256 standard, used in tests. */
export function keccak256(input, pad = 1) {
  const rate = 136, a = Array(25).fill(0n);
  const padded = new Uint8Array((Math.floor(input.length / rate) + 1) * rate);
  padded.set(input);
  padded[input.length] ^= pad;
  padded[padded.length - 1] ^= 0x80;
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) { let w = 0n; for (let j = 7; j >= 0; j--) w = (w << 8n) | BigInt(padded[off + i * 8 + j]); a[i] ^= w; }
    for (let round = 0; round < 24; round++) {
      const c = [0, 1, 2, 3, 4].map((x) => a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20]);
      for (let x = 0; x < 5; x++) { const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) a[x + y] ^= d; }
      const b = Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(a[x + 5 * y], ROT[x + 5 * y]);
      for (let y = 0; y < 25; y += 5) for (let x = 0; x < 5; x++) a[x + y] = b[x + y] ^ (~b[((x + 1) % 5) + y] & M64 & b[((x + 2) % 5) + y]);
      a[0] ^= RC[round];
    }
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = Number((a[i >> 3] >> BigInt((i % 8) * 8)) & 255n);
  return out;
}

export function checksum(address) {
  if (!/^0x[0-9a-f]{40}$/i.test(address)) throw new Error(`"${address}" is not an address`);
  const low = address.slice(2).toLowerCase(), h = hex(keccak256(utf8(low))).slice(2);
  return "0x" + [...low].map((c, i) => (parseInt(h[i], 16) > 7 ? c.toUpperCase() : c)).join("");
}
const mixedCaseWrong = (a) => /[a-f]/.test(a.slice(2)) && /[A-F]/.test(a.slice(2)) && checksum(a) !== a;

// ---------- EIP-712 typed data ----------

const ARRAY = /^(.*)\[(\d*)\]$/;
const big = (v) => {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") { if (!Number.isSafeInteger(v)) throw new Error(`The number ${v} has lost precision. Put it in quotes`); return BigInt(v); }
  if (typeof v === "string" && /^(-?\d+|0x[0-9a-f]+)$/i.test(v)) return BigInt(v);
  throw new Error(`"${v}" is not a whole number`);
};
const word = (n) => { const out = new Uint8Array(32); let x = BigInt.asUintN(256, n); for (let i = 31; i >= 0; i--) { out[i] = Number(x & 255n); x >>= 8n; } return out; };

export function encodeType(types, primary) {
  const seen = new Set();
  const walk = (t) => {
    while (ARRAY.test(t)) t = t.match(ARRAY)[1];
    if (!Object.hasOwn(types, t) || seen.has(t)) return;
    seen.add(t);
    for (const f of types[t]) walk(f.type);
  };
  walk(primary);
  seen.delete(primary);
  return [primary, ...[...seen].sort()].map((t) => `${t}(${types[t].map((f) => `${f.type} ${f.name}`).join(",")})`).join("");
}
function encodeField(types, type, value, where) {
  const arr = type.match(ARRAY);
  if (arr) {
    if (!Array.isArray(value)) throw new Error(`${where} should be a list`);
    if (arr[2] && value.length !== Number(arr[2])) throw new Error(`${where} should have ${arr[2]} entries`);
    return keccak256(concat(...value.map((v, i) => encodeField(types, arr[1], v, `${where}[${i}]`))));
  }
  if (Object.hasOwn(types, type)) return hashStruct(types, type, value, where);
  if (value === undefined || value === null) throw new Error(`${where} is missing`);
  if (type === "string") { if (typeof value !== "string") throw new Error(`${where} should be text`); return keccak256(utf8(value)); }
  if (type === "bytes") return keccak256(bytes(value));
  if (type === "bool") { if (typeof value !== "boolean") throw new Error(`${where} should be true or false`); return word(value ? 1n : 0n); }
  if (type === "address") { checksum(value); return word(BigInt(value)); }
  let m = type.match(/^bytes(\d+)$/);
  if (m && m[1] >= 1 && m[1] <= 32) { const b = bytes(value); if (b.length !== Number(m[1])) throw new Error(`${where} should be ${m[1]} bytes long`); const out = new Uint8Array(32); out.set(b); return out; }
  m = type.match(/^(u?)int(\d*)$/);
  if (m) {
    const bits = Number(m[2] || 256), n = big(value);
    if (bits % 8 || bits < 8 || bits > 256) throw new Error(`${where} has the unknown type ${type}`);
    if (m[1] ? n < 0n || n >> BigInt(bits) : BigInt.asIntN(bits, n) !== n) throw new Error(`${where} does not fit in ${type}`);
    return word(n);
  }
  throw new Error(`${where} has the unknown type ${type}`);
}
export function hashStruct(types, type, value, where = type) {
  if (!Object.hasOwn(types, type)) throw new Error(`The type ${type} is not defined`);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${where} should be an object`);
  return keccak256(concat(keccak256(utf8(encodeType(types, type))), ...types[type].map((f) => encodeField(types, f.type, value[f.name], `${where}.${f.name}`))));
}
const DOMAIN = [["name", "string"], ["version", "string"], ["chainId", "uint256"], ["verifyingContract", "address"], ["salt", "bytes32"]];
export function typedDigest({ types, primaryType, domain = {}, message }) {
  const all = Object.hasOwn(types, "EIP712Domain") ? types : { ...types, EIP712Domain: DOMAIN.filter(([n]) => domain[n] !== undefined).map(([name, type]) => ({ name, type })) };
  const separator = hashStruct(all, "EIP712Domain", domain, "domain");
  if (primaryType === "EIP712Domain") return { separator: hex(separator), struct: null, digest: hex(keccak256(concat(Uint8Array.of(0x19, 1), separator))) };
  const struct = hashStruct(all, primaryType, message, "message");
  return { separator: hex(separator), struct: hex(struct), digest: hex(keccak256(concat(Uint8Array.of(0x19, 1), separator, struct))) };
}
/** Fields in the message that the types leave out. They are not signed. */
function unsigned(types, type, value, where = "message") {
  const arr = type.match(ARRAY);
  if (arr) return Array.isArray(value) ? value.flatMap((v, i) => unsigned(types, arr[1], v, `${where}[${i}]`)) : [];
  if (!Object.hasOwn(types, type) || !value || typeof value !== "object") return [];
  const known = new Map(types[type].map((f) => [f.name, f.type]));
  return Object.keys(value).flatMap((k) => (known.has(k) ? unsigned(types, known.get(k), value[k], `${where}.${k}`) : [`${where}.${k}`]));
}

// ---------- contract calls ----------

const SIGNATURES = [
  "approve(address spender,uint256 amount)", "increaseAllowance(address spender,uint256 amount)", "decreaseAllowance(address spender,uint256 amount)",
  "transfer(address to,uint256 amount)", "transferFrom(address from,address to,uint256 amount)",
  "safeTransferFrom(address from,address to,uint256 id)", "safeTransferFrom(address from,address to,uint256 id,bytes data)",
  "safeTransferFrom(address from,address to,uint256 id,uint256 amount,bytes data)", "safeBatchTransferFrom(address from,address to,uint256[] ids,uint256[] amounts,bytes data)",
  "setApprovalForAll(address operator,bool approved)",
  "permit(address owner,address spender,uint256 value,uint256 deadline,uint8 v,bytes32 r,bytes32 s)",
  "permit(address holder,address spender,uint256 nonce,uint256 expiry,bool allowed,uint8 v,bytes32 r,bytes32 s)",
  "approve(address token,address spender,uint160 amount,uint48 expiration)",
  "multicall(bytes[] calls)", "multicall(uint256 deadline,bytes[] calls)",
  "execTransaction(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,bytes signatures)",
  "transferOwnership(address newOwner)", "renounceOwnership()", "upgradeTo(address implementation)", "upgradeToAndCall(address implementation,bytes data)",
  "grantRole(bytes32 role,address account)", "delegate(address delegatee)", "deposit()", "withdraw(uint256 amount)",
  "execute(bytes commands,bytes[] inputs,uint256 deadline)", "execute(bytes commands,bytes[] inputs)",
  "addOwnerWithThreshold(address owner,uint256 threshold)", "enableModule(address module)", "setGuard(address guard)",
  "burn(uint256 amount)", "mint(address to,uint256 amount)",
];
const CALLS = new Map(SIGNATURES.map((s) => {
  const [, name, inside] = s.match(/^(\w+)\((.*)\)$/);
  const args = inside ? inside.split(",").map((a) => { const [type, label] = a.split(" "); return { type, name: label }; }) : [];
  const plain = `${name}(${args.map((a) => a.type).join(",")})`;
  return [hex(keccak256(utf8(plain)).slice(0, 4)), { name, plain, args }];
}));

function decodeArgs(args, data) {
  const at = (i) => { if (i < 0 || i + 32 > data.length) throw new Error("The call data is cut short"); return BigInt(hex(data.slice(i, i + 32))); };
  const size = (n) => { if (n > BigInt(data.length)) throw new Error("The call data points outside itself"); return Number(n); };
  const raw = (i) => { const n = size(at(i)); if (i + 32 + n > data.length) throw new Error("The call data is cut short"); return hex(data.slice(i + 32, i + 32 + n)); };
  const one = (type, i) => {
    const n = at(i);
    if (type === "address") { if (n >> 160n) throw new Error("An address in the call data has extra bytes"); return checksum("0x" + n.toString(16).padStart(40, "0")); }
    if (type === "bool") { if (n > 1n) throw new Error("A true or false value in the call data is neither"); return n === 1n; }
    if (type === "bytes32") return "0x" + n.toString(16).padStart(64, "0");
    const bits = Number(type.slice(4));
    if (n >> BigInt(bits)) throw new Error(`A ${type} in the call data is too large`);
    return n;
  };
  return Object.fromEntries(args.map(({ type, name }, i) => {
    const head = i * 32;
    if (type === "bytes") return [name, raw(size(at(head)))];
    if (type.endsWith("[]")) {
      const base = size(at(head)), n = size(at(base));
      const inner = type.slice(0, -2);
      return [name, Array.from({ length: n }, (_, j) => (inner === "bytes" ? raw(base + 32 + size(at(base + 32 + j * 32))) : one(inner, base + 32 + j * 32)))];
    }
    return [name, one(type, head)];
  }));
}
export function decodeCall(data) {
  const b = bytes(data);
  if (b.length < 4) return null;
  const selector = hex(b.slice(0, 4)), f = CALLS.get(selector);
  if (!f) return { selector, known: false };
  try { return { selector, known: true, name: f.name, signature: f.plain, args: decodeArgs(f.args, b.slice(4)) }; }
  catch (e) { return { selector, known: false, name: f.name, signature: f.plain, problem: e.message }; }
}

// ---------- raw transactions ----------

export function decodeRlp(b) {
  const len = (i, n) => { if (!n || i + n > b.length || b[i] === 0) throw new Error("The transaction bytes are malformed"); let x = 0; for (let j = 0; j < n; j++) x = x * 256 + b[i + j]; if (x < 56 || x > b.length) throw new Error("The transaction bytes are malformed"); return x; };
  const read = (i, depth) => {
    if (i >= b.length || depth > 16) throw new Error("The transaction bytes are malformed");
    const p = b[i];
    if (p < 0x80) return [hex(b.slice(i, i + 1)), i + 1];
    const list = p >= 0xc0, short = p - (list ? 0xc0 : 0x80);
    const n = short < 56 ? short : len(i + 1, short - 55), start = i + 1 + (short < 56 ? 0 : short - 55), end = start + n;
    if (end > b.length) throw new Error("The transaction bytes are cut short");
    if (!list) { if (n === 1 && b[start] < 0x80) throw new Error("The transaction bytes are malformed"); return [hex(b.slice(start, end)), end]; }
    const out = [];
    for (let j = start; j < end;) { const [v, k] = read(j, depth + 1); if (k > end) throw new Error("The transaction bytes are malformed"); out.push(v); j = k; }
    return [out, end];
  };
  const [v, end] = read(0, 0);
  if (end !== b.length) throw new Error("There are extra bytes after the transaction");
  return v;
}
const num = (h) => (h === "0x" || h === undefined ? 0n : BigInt(h));
export function decodeTransaction(raw) {
  const b = bytes(raw);
  const typed = b[0] < 0x80 ? b[0] : null;
  const f = decodeRlp(typed === null ? b : b.slice(1));
  if (!Array.isArray(f)) throw new Error("That is not a transaction");
  const need = (...n) => { if (!n.includes(f.length)) throw new Error(`A type ${typed ?? 0} transaction cannot have ${f.length} fields`); };
  const pick = (chainId, to, value, data, extra = {}) => ({ type: typed ?? 0, chainId, to: to === "0x" ? null : checksum(to), value: num(value), data, ...extra });
  if (typed === null) {
    need(6, 9);
    const v = num(f[6]);
    const chain = f.length === 6 ? undefined : v >= 35n ? (v - 35n) / 2n : v === 27n || v === 28n || (num(f[7]) !== 0n) ? undefined : v;
    return pick(chain, f[3], f[4], f[5], { nonce: num(f[0]), signed: f.length === 9 && num(f[7]) !== 0n });
  }
  if (typed === 1) { need(8, 11); return pick(num(f[0]), f[4], f[5], f[6], { nonce: num(f[1]), signed: f.length === 11 }); }
  if (typed === 2) { need(9, 12); return pick(num(f[0]), f[5], f[6], f[7], { nonce: num(f[1]), signed: f.length === 12 }); }
  if (typed === 4) { need(10, 13); return pick(num(f[0]), f[5], f[6], f[7], { nonce: num(f[1]), signed: f.length === 13, authorizationList: f[9].map((a) => ({ chainId: num(a[0]), address: checksum(a[1]) })) }); }
  throw new Error(`Transaction type ${typed} is not supported`);
}

// ---------- explanations ----------

const CHAINS = { 1: "Ethereum", 10: "OP Mainnet", 56: "BNB Smart Chain", 100: "Gnosis", 137: "Polygon", 324: "ZKsync Era", 8453: "Base", 42161: "Arbitrum One", 43114: "Avalanche", 11155111: "Sepolia (test network)" };
const chainName = (id) => CHAINS[big(id)] ?? `chain ${big(id)}`;
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
// "Unlimited" is anything no real balance reaches, so max-minus-one does not slip through.
const endless = (n, bits = 256) => n >= 1n << BigInt(bits - 2);
export function units(n, decimals) {
  const s = n.toString().padStart(decimals + 1, "0"), i = s.length - decimals;
  const frac = decimals ? s.slice(i).replace(/0+$/, "") : "";
  return s.slice(0, i).replace(/\B(?=(\d{3})+$)/g, ",") + (frac ? "." + frac : "");
}
const WEIGHT = { danger: 3, warning: 2, note: 1 };

class Findings {
  constructor(ctx) { this.ctx = ctx; this.list = []; this.does = []; }
  add(level, title, why) { if (!this.list.some((f) => f.title === title && f.why === why)) this.list.push({ level, title, why }); }
  say(s) { this.does.push(s); }
  who(a) { const known = this.ctx.names[a.toLowerCase()]; return known ? `${known} (${a})` : a === checksum(PERMIT2) ? `Permit2 (${a})` : a; }
  trusted(a) { return !!this.ctx.names[a.toLowerCase()]; }
  time(n, what = "This permission") {
    const now = BigInt(this.ctx.now), year = 31536000n;
    if (n === 0n) return;
    if (n < now) this.add("note", "Already expired", `${what} ended before now, so it may simply fail.`);
    else if (n > now + 10n * year) this.add("warning", "Never expires", `${what} has no real end date. It stays usable until you revoke it.`);
    else if (n > now + 30n * 86400n) this.add("warning", "Long-lived", `${what} stays usable until ${new Date(Number(n) * 1000).toISOString().slice(0, 10)}.`);
  }
  allowance(spender, token, amount, bits = 256) {
    if (amount === 0n) { this.say(`Removes ${this.who(spender)}'s permission to spend ${token}.`); return; }
    if (endless(amount, bits)) {
      this.say(`Lets ${this.who(spender)} take every unit you hold of ${token}, now and later.`);
      this.add(this.trusted(spender) ? "warning" : "danger", "Unlimited spending", `${this.who(spender)} could take every token of this kind you hold or receive. ${this.trusted(spender) ? "You have named this address, but the permission is still unlimited." : "Approve only the amount you need."}`);
    } else {
      this.say(`Lets ${this.who(spender)} take up to ${amount} base units of ${token}.`);
      if (!this.trusted(spender)) this.add("warning", "Spending permission", `Check that ${spender} is the app you mean to use. Base units are not whole tokens: most tokens have 18 decimal places, some have 6.`);
    }
  }
}

function explainCall(f, to, data, value, depth = 0) {
  const target = to ? f.who(to) : "a new contract";
  if (depth > 5) { f.add("danger", "Too many nested calls", "Calls are wrapped inside calls more than five deep, so the rest was not read."); return null; }
  if (value > 0n) f.say(`Sends ${units(value, 18)} of the network's own coin to ${target}.`);
  if (!to) { f.say("Creates a new contract."); f.add("warning", "Creates a contract", "The code in this transaction was not analysed."); return null; }
  if (data === "0x") { if (value === 0n) f.say(`Sends an empty transaction to ${target}.`); return null; }
  const c = decodeCall(data);
  if (!c?.known) {
    f.say(`Calls ${c?.name ? `"${c.name}"` : "an unrecognised function"} on ${target}.`);
    f.add("warning", c?.problem ? "Call could not be read" : "Unrecognised function", c?.problem ?? `The function code ${c?.selector ?? data} is not one signlens knows, so what it does is unknown.`);
    return c;
  }
  const a = c.args, token = `the token at ${target}`;
  const inner = (calls, dest) => { c.inner = calls.map((d) => explainCall(f, dest, d, 0n, depth + 1)); };
  switch (c.signature) {
    case "approve(address,uint256)":
      f.allowance(a.spender, token, a.amount);
      if (a.amount && !endless(a.amount)) f.add("note", "Could be an NFT", "For an NFT collection this same call hands over one item, and the number is the item's id.");
      break;
    case "increaseAllowance(address,uint256)": f.allowance(a.spender, token, a.amount); break;
    case "decreaseAllowance(address,uint256)": f.say(`Lowers what ${f.who(a.spender)} may spend of ${token}.`); break;
    case "transfer(address,uint256)": f.say(`Sends ${a.amount} base units of ${token} to ${f.who(a.to)}.`); if (/^0x0+$/.test(a.to)) f.add("danger", "Sends to nobody", "The receiver is the zero address. The tokens would be lost."); if (a.to === checksum(to)) f.add("danger", "Sends tokens to their own contract", "Tokens sent to the token contract are usually lost."); break;
    case "transferFrom(address,address,uint256)": case "safeTransferFrom(address,address,uint256)": case "safeTransferFrom(address,address,uint256,bytes)":
      f.say(`Moves ${a.amount !== undefined ? `amount or item ${a.amount}` : `item ${a.id}`} of ${token} from ${f.who(a.from)} to ${f.who(a.to)}.`); break;
    case "safeTransferFrom(address,address,uint256,uint256,bytes)": f.say(`Moves ${a.amount} of item ${a.id} of ${token} from ${f.who(a.from)} to ${f.who(a.to)}.`); break;
    case "safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)": f.say(`Moves ${a.ids.length} kinds of item of ${token} from ${f.who(a.from)} to ${f.who(a.to)}.`); break;
    case "setApprovalForAll(address,bool)":
      if (a.approved) { f.say(`Lets ${f.who(a.operator)} move every item you own in the collection at ${target}.`); f.add(f.trusted(a.operator) ? "warning" : "danger", "Control of a whole collection", `${f.who(a.operator)} could take every item you hold or receive in this collection. Marketplaces ask for this, and so do most NFT thefts.`); }
      else f.say(`Removes ${f.who(a.operator)}'s control of the collection at ${target}.`);
      break;
    case "permit(address,address,uint256,uint256,uint8,bytes32,bytes32)": f.allowance(a.spender, `${token} held by ${f.who(a.owner)}`, a.value); break;
    case "permit(address,address,uint256,uint256,bool,uint8,bytes32,bytes32)": f.allowance(a.spender, `${token} held by ${f.who(a.holder)}`, a.allowed ? (1n << 256n) - 1n : 0n); break;
    case "approve(address,address,uint160,uint48)": f.allowance(a.spender, `the token at ${f.who(a.token)}`, a.amount, 160); if (a.amount) f.time(a.expiration); break;
    case "multicall(bytes[])": case "multicall(uint256,bytes[])": f.say(`Runs ${a.calls.length} bundled call${a.calls.length === 1 ? "" : "s"} on ${target}:`); inner(a.calls, to); break;
    case "execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)":
      f.say(`Runs a transaction from the shared wallet ${target}:`); safe(f, a); c.inner = [explainCall(f, a.to, a.data, a.value, depth + 1)]; break;
    case "transferOwnership(address)": f.say(`Gives ownership of ${target} to ${f.who(a.newOwner)}.`); f.add("danger", "Gives away ownership", "The new owner gets every owner-only power over this contract."); break;
    case "renounceOwnership()": f.say(`Gives up ownership of ${target} for good.`); f.add("danger", "Gives up ownership", "This usually cannot be undone."); break;
    case "upgradeTo(address)": case "upgradeToAndCall(address,bytes)": f.say(`Replaces the code behind ${target} with ${f.who(a.implementation)}.`); f.add("danger", "Replaces contract code", "The new code can do anything with what the contract holds."); break;
    case "grantRole(bytes32,address)": f.say(`Gives ${f.who(a.account)} the role ${a.role} on ${target}.`); f.add(/^0x0+$/.test(a.role) ? "danger" : "warning", "Grants a role", /^0x0+$/.test(a.role) ? "This is normally the administrator role." : "Check what this role is allowed to do."); break;
    case "addOwnerWithThreshold(address,uint256)": f.say(`Adds ${f.who(a.owner)} as an owner of ${target}, with ${a.threshold} signature(s) needed.`); f.add("danger", "Changes wallet owners", "A new owner can approve spending from this wallet."); break;
    case "enableModule(address)": f.say(`Turns on the module ${f.who(a.module)} for ${target}.`); f.add("danger", "Adds a wallet module", "A module can move this wallet's funds without any owner's signature."); break;
    case "setGuard(address)": f.say(`Changes the guard of ${target} to ${f.who(a.guard)}.`); f.add("warning", "Changes a wallet guard", "A guard can block or allow this wallet's transactions."); break;
    case "delegate(address)": f.say(`Gives your voting power in ${target} to ${f.who(a.delegatee)}. Your tokens do not move.`); break;
    case "deposit()": f.say(`Deposits into ${target}.`); break;
    case "execute(bytes,bytes[],uint256)": case "execute(bytes,bytes[])": f.say(`Runs ${bytes(a.commands).length} packed router commands on ${target}.`); f.add("warning", "Packed commands not read", "signlens does not unpack router commands, so check the amounts in your wallet's simulation."); break;
    default: f.say(`Calls ${c.name} on ${target}.`);
  }
  return c;
}
function safe(f, m) {
  if (big(m.operation) === 1n) f.add("danger", "Runs outside code as the wallet", "This is a delegate call. The other contract's code runs with full control of the shared wallet, including its owners and funds.");
  if (big(m.gasPrice) > 0n) f.add("warning", "Pays a refund", `The wallet also pays the person who submits this, to ${m.refundReceiver}.`);
}

function explainTyped(f, d) {
  const m = d.message, p = d.primaryType, dom = d.domain ?? {}, has = (...ks) => ks.every((k) => m?.[k] !== undefined);
  const token = dom.verifyingContract ? `${dom.name ? `"${dom.name}" ` : ""}at ${f.who(dom.verifyingContract)}` : `"${dom.name ?? "unnamed"}"`;
  const off = () => f.add("note", "Works without a transaction", "Nothing appears on the chain when you sign. Whoever holds the signature can use it later.");
  const permit2 = (x, spender) => {
    f.allowance(spender, `the token at ${f.who(x.token)}`, big(x.amount), x.expiration !== undefined ? 160 : 256);
    if (x.expiration !== undefined) f.time(big(x.expiration));
  };
  if (p === "Permit" && has("spender", "value")) { f.allowance(checksum(m.spender), token, big(m.value)); if (m.deadline !== undefined) f.time(big(m.deadline), "This signature"); off(); }
  else if (p === "Permit" && has("spender", "allowed")) { f.allowance(checksum(m.spender), token, m.allowed ? (1n << 256n) - 1n : 0n); if (m.allowed && big(m.expiry) === 0n) f.add("warning", "Never expires", "An expiry of 0 means this signature has no end date."); else f.time(big(m.expiry ?? 0), "This signature"); off(); }
  else if (/^Permit(Single|Batch)$/.test(p) && has("details", "spender")) { for (const x of [].concat(m.details)) permit2(x, checksum(m.spender)); off(); }
  else if (/^Permit(Batch)?(Witness)?TransferFrom$/.test(p) && has("permitted", "spender")) { for (const x of [].concat(m.permitted)) permit2(x, checksum(m.spender)); f.time(big(m.deadline ?? 0), "This signature"); off(); }
  else if (p === "OrderComponents" && has("offer", "consideration", "offerer")) {
    const mine = m.consideration.filter((c) => c.recipient?.toLowerCase() === m.offerer.toLowerCase());
    const list = (xs) => xs.map((x) => { const t = Number(x.itemType); return t === 0 ? `${units(big(x.startAmount), 18)} of the network's own coin` : t === 1 ? `${x.startAmount} base units of the token at ${f.who(x.token)}` : `item ${x.identifierOrCriteria} from ${f.who(x.token)}`; }).join(", ") || "nothing";
    f.say(`Offers ${list(m.offer)}.`);
    f.say(`In return you receive ${list(mine)}.`);
    const worth = mine.reduce((s, c) => s + (big(c.startAmount) < big(c.endAmount) ? big(c.startAmount) : big(c.endAmount)), 0n);
    if (m.offer.length && worth <= 1n) f.add("danger", "You get nothing back", "This order gives away what it offers for nothing, or next to nothing. That is how listing scams work.");
    if (m.endTime !== undefined) f.time(big(m.endTime), "This order");
    off();
  } else if (p === "SafeTx" && has("to", "data", "operation")) {
    f.say(`Approves a transaction from the shared wallet ${dom.verifyingContract ?? ""}:`);
    safe(f, m);
    return explainCall(f, checksum(m.to), m.data, big(m.value ?? 0), 1);
  } else if (/order/i.test(p)) { f.say(`Signs a "${p}" for ${token}.`); f.add("warning", "Order format not recognised", "This looks like a trade. Check what leaves your wallet and what comes back before you sign."); off(); }
  else { f.say(`Signs a "${p}" message for ${token}.`); f.add("warning", "Message type not recognised", "signlens can show the contents but does not know what the receiving app will do with them."); }
  return null;
}

const KINDS = "a typed-data request, a transaction, call data or a raw signed transaction";
/**
 * Explain a wallet request. `input` is an object, JSON text or hex.
 * Options: chainId (the network you are on), now (seconds), names ({address: label}).
 */
export function explain(input, { chainId, now = Math.floor(Date.now() / 1000), names = {} } = {}) {
  const f = new Findings({ now, names: Object.fromEntries(Object.entries(names).map(([a, n]) => [checksum(a).toLowerCase(), String(n)])) });
  let d = input;
  if (typeof d === "string") {
    d = d.trim();
    if (!d) throw new Error(`Paste ${KINDS}`);
    if (d[0] === "{" || d[0] === "[") { try { d = JSON.parse(d); } catch (e) { throw new Error(`That is not valid JSON: ${e.message}`); } }
  }
  // Unwrap a whole JSON-RPC request.
  if (d && typeof d === "object" && typeof d.method === "string" && Array.isArray(d.params)) {
    const { method, params } = d;
    if (/^eth_signTypedData/.test(method)) { d = params.find((x) => typeof x === "object" || (typeof x === "string" && x.trim()[0] === "{")); if (typeof d === "string") d = JSON.parse(d); }
    else if (/^eth_(send|sign)Transaction$/.test(method)) d = params[0];
    else if (method === "personal_sign" || method === "eth_sign") {
      const isAddress = (x) => /^0x[0-9a-f]{40}$/i.test(x);
      // Some apps send personal_sign with the two values swapped.
      const msg = method === "eth_sign" || (isAddress(params[0]) && !isAddress(params[1])) ? params[1] : params[0];
      const isHex = typeof msg === "string" && /^0x([0-9a-f]{2})*$/i.test(msg);
      const body = isHex ? bytes(msg) : utf8(String(msg));
      if (method === "eth_sign") f.add("danger", "Blank cheque", "eth_sign can authorise any transaction at all. Wallets have mostly removed it. Refuse.");
      if (isHex && body.length === 32) { f.say("Signs a 32-byte code with no readable meaning."); f.add("danger", "Unreadable hash", "You cannot tell what this stands for. It may be the fingerprint of a transfer or an order."); }
      else { const text = new TextDecoder().decode(body); f.say(`Signs this text: ${JSON.stringify(text.slice(0, 2000))}`); f.add("note", "Text message", "Plain text normally proves who you are. Check that the site named in it is the one you are on."); }
      return finish(f, { kind: "message", digest: hex(keccak256(concat(utf8(`\x19Ethereum Signed Message:\n${body.length}`), body))) });
    }
  }
  if (!d || (typeof d !== "object" && typeof d !== "string")) throw new Error(`Paste ${KINDS}`);

  const chain = (id) => {
    if (id === undefined) { f.add("warning", "No network named", "The request does not say which network it is for, so it might be replayed on another."); return; }
    f.chain = chainName(id);
    if (chainId !== undefined && big(chainId) !== big(id)) f.add("danger", "Different network", `This is for ${chainName(id)}, but you said you are on ${chainName(chainId)}.`);
  };
  if (typeof d === "object" && d.types && d.primaryType) {
    const hashes = typedDigest(d);
    chain(d.domain?.chainId);
    if (!d.domain?.verifyingContract) f.add("warning", "No contract named", "The request does not say which contract will accept the signature.");
    for (const where of unsigned(d.types, d.primaryType, d.message)) f.add("danger", "Shown but not signed", `${where} is in the request but not covered by the signature. It may be there to mislead you.`);
    const call = explainTyped(f, d);
    scan(f, d);
    return finish(f, { kind: "typed data", ...hashes, call });
  }
  let tx = d, kind = "transaction";
  if (typeof d === "string") {
    if (!/^0x[0-9a-f]*$/i.test(d)) throw new Error(`That is not ${KINDS}`);
    // Call data is 4 bytes plus whole 32-byte words; anything else is tried as a transaction first.
    const known = CALLS.has(d.slice(0, 10).toLowerCase());
    let parsed = null, err;
    if (!known) try { parsed = decodeTransaction(d); } catch (e) { err = e; }
    if (parsed) { tx = parsed; if (tx.signed) f.add("note", "Already signed", "Anyone holding these bytes can send this transaction."); }
    else if (known || (d.length - 10) % 64 === 0) {
      f.add("note", "Only part of the picture", "Call data does not say which contract or network it is for.");
      f.who = ((who) => function (a) { return a === UNNAMED ? "the contract being called" : who.call(f, a); })(f.who);
      const call = explainCall(f, UNNAMED, d.toLowerCase(), 0n);
      return finish(f, { kind: "call data", call });
    } else throw err;
  }
  if (tx.to === undefined && tx.data === undefined && tx.input === undefined) throw new Error(`That is not ${KINDS}`);
  if (tx.data !== undefined && tx.input !== undefined && tx.data !== tx.input) f.add("danger", "Two different instructions", "The request carries both data and input, and they disagree. Different wallets may run different ones.");
  const list = tx.authorizationList ?? [];
  for (const a of list) {
    const target = checksum(a.address ?? a.contractAddress);
    if (BigInt(target) === 0n) f.say("Removes the code currently attached to your account.");
    else { f.say(`Attaches the code at ${f.who(target)} to your account.`); f.add("danger", "Hands your account to a contract", `After this, the code at ${target} controls your whole account until you replace it. Only your own wallet's upgrade should ask for this.`); }
    if (big(a.chainId) === 0n) f.add("danger", "Valid on every network", "The attachment can be replayed on any network where your account exists.");
  }
  chain(tx.chainId);
  const call = explainCall(f, tx.to ? checksum(tx.to) : null, (tx.data ?? tx.input ?? "0x").toLowerCase(), big(tx.value ?? 0));
  scan(f, d);
  return finish(f, { kind, call });
}
const UNNAMED = "0x" + "c0de".repeat(10); // stands in for the contract when only call data is given

/** Addresses whose capital letters fail the built-in typo check. */
function scan(f, v) {
  if (typeof v === "string") { if (/^0x[0-9a-f]{40}$/i.test(v) && mixedCaseWrong(v)) f.add("danger", "Address fails its typo check", `${v} has been mistyped or altered.`); }
  else if (v && typeof v === "object") Object.values(v).forEach((x) => scan(f, x));
}
function finish(f, more) {
  f.list.sort((a, b) => WEIGHT[b.level] - WEIGHT[a.level]);
  const top = f.list[0]?.level;
  return {
    verdict: top === "danger" ? "Do not sign unless you can explain every warning" : top === "warning" ? "Check the details first" : "No known danger found",
    level: top === "danger" || top === "warning" ? top : "clear",
    does: f.does, findings: f.list, network: f.chain ?? null, ...more,
    limits: "signlens reads the request only. It cannot tell whether an address or app is honest, and it does not simulate the result.",
  };
}
export const toJson = (x) => JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
