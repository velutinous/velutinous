import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { checksum, decodeTransaction, encodeType, explain, hex, keccak256, typedDigest } from "../signlens/engine.mjs";

const utf8 = (s) => new TextEncoder().encode(s);
const A = "0x" + "11".repeat(20), B = "0x" + "22".repeat(20), T = "0x" + "33".repeat(20);
const MAX = (1n << 256n) - 1n;
const w = (n) => BigInt(n).toString(16).padStart(64, "0");
const has = (r, title) => r.findings.some((f) => f.title === title);
const now = 1_800_000_000;
const ask = (x, o = {}) => explain(x, { now, ...o });
const domain = { name: "Coin", version: "1", chainId: 1, verifyingContract: T };
const f = (s) => s.split(",").map((x) => { const [type, name] = x.split(" "); return { type, name }; });

// The worked example published with EIP-712.
const mail = {
  types: { EIP712Domain: f("string name,string version,uint256 chainId,address verifyingContract"), Person: f("string name,address wallet"), Mail: f("Person from,Person to,string contents") },
  primaryType: "Mail",
  domain: { name: "Ether Mail", version: "1", chainId: 1, verifyingContract: "0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC" },
  message: { from: { name: "Cow", wallet: "0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826" }, to: { name: "Bob", wallet: "0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB" }, contents: "Hello, Bob!" },
};

test("keccak-256 matches published values, including across block edges", () => {
  assert.equal(hex(keccak256(utf8(""))), "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(hex(keccak256(utf8("abc"))), "0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
  // Node has no Keccak-256, but SHA3-256 differs from it only in one padding byte.
  for (let n = 0; n < 420; n += 1) { const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255); assert.equal(hex(keccak256(b, 6)).slice(2), createHash("sha3-256").update(b).digest("hex")); }
});
test("matches the EIP-712 example", () => {
  assert.equal(encodeType(mail.types, "Mail"), "Mail(Person from,Person to,string contents)Person(string name,address wallet)");
  const r = typedDigest(mail);
  assert.equal(r.separator, "0xf2cee375fa42b42143804025fc449deafd50cc031ca257e0b194a650a912090f");
  assert.equal(r.struct, "0xc52c0ee5d84264471806290a3f2c4cecfc5490626bf912d01f240d7a274b371e");
  assert.equal(r.digest, "0xbe609aee343fb3c4b28e1df9e632fca64fcfaede20f02e86244efddf30957bd2");
});
test("matches the EIP-55 address examples", () => {
  for (const a of ["0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed", "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359", "0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb"]) assert.equal(checksum(a.toLowerCase()), a);
});
test("reads the EIP-155 example transaction", () => {
  const unsigned = "0xec098504a817c800825208943535353535353535353535353535353535353535880de0b6b3a764000080018080";
  const t = decodeTransaction(unsigned);
  assert.deepEqual([t.chainId, t.nonce, t.value, t.signed], [1n, 9n, 10n ** 18n, false]);
  const signed = decodeTransaction("0xf86c098504a817c800825208943535353535353535353535353535353535353535880de0b6b3a76400008025a028ef61340bd939bc2195fe537567866003e1a15d3c71ff63e1590620aa636276a067cbe9d8997f761aecb703304b3800ccf555c9f3dc64214b297fb1966a3b6d83");
  assert.deepEqual([signed.chainId, signed.signed], [1n, true]);
  assert.match(ask(unsigned).does.join(), /Sends 1 of the network's own coin/);
});
test("unlimited approval is danger, a near-maximum one too, and removing one is clear", () => {
  const approve = (n) => ask({ chainId: 1, to: T, data: "0x095ea7b3" + w(A) + w(n) });
  assert.equal(approve(MAX).level, "danger");
  assert.equal(approve(MAX - 1n).level, "danger");
  assert.equal(approve(1000n).level, "warning");
  assert.equal(approve(0n).level, "clear");
});
test("a named address lowers unlimited approval to a warning, not to clear", () => {
  const r = ask({ chainId: 1, to: T, data: "0x095ea7b3" + w(A) + w(MAX) }, { names: { [A]: "My exchange" } });
  assert.equal(r.level, "warning");
  assert.match(r.does[0], /My exchange/);
});
test("finds an approval hidden in a multicall", () => {
  const inner = "095ea7b3" + w(A) + w(MAX), len = inner.length / 2;
  const r = ask({ chainId: 1, to: T, data: "0xac9650d8" + w(32) + w(1) + w(32) + w(len) + inner.padEnd(Math.ceil(len / 32) * 64, "0") });
  assert.ok(has(r, "Unlimited spending"));
});
test("explains token permits and their dates", () => {
  const permit = (deadline) => ask({ types: { Permit: f("address owner,address spender,uint256 value,uint256 nonce,uint256 deadline") }, primaryType: "Permit", domain, message: { owner: B, spender: A, value: MAX.toString(), nonce: 0, deadline } });
  assert.ok(has(permit(MAX.toString()), "Never expires"));
  assert.ok(has(permit(now - 5), "Already expired"));
  assert.ok(!has(permit(now + 600), "Long-lived"));
});
test("a listing that pays nothing is danger, a fair one is not", () => {
  const item = "uint8 itemType,address token,uint256 identifierOrCriteria,uint256 startAmount,uint256 endAmount";
  const order = (amount) => ask({
    types: { OrderComponents: f("address offerer,OfferItem[] offer,ConsiderationItem[] consideration,uint256 endTime"), OfferItem: f(item), ConsiderationItem: f(item + ",address recipient") },
    primaryType: "OrderComponents", domain,
    message: { offerer: B, endTime: now + 600, offer: [{ itemType: 2, token: T, identifierOrCriteria: "7", startAmount: "1", endAmount: "1" }], consideration: [{ itemType: 0, token: "0x" + "0".repeat(40), identifierOrCriteria: "0", startAmount: amount, endAmount: amount, recipient: B }] },
  });
  assert.equal(order("1").level, "danger");
  assert.equal(order("1000000000000000000").level, "clear");
});
test("flags fields that are shown but not signed", () => {
  const r = ask({ ...mail, message: { ...mail.message, refund: "100%" } });
  assert.ok(has(r, "Shown but not signed"));
  assert.equal(r.digest, typedDigest(mail).digest);
});
test("flags the wrong network, a mistyped address and a delegate call", () => {
  assert.ok(has(ask(mail, { chainId: 137 }), "Different network"));
  assert.ok(!has(ask({ chainId: "0x1", to: T, value: "0x1" }, { chainId: 1 }), "Different network"));
  assert.ok(has(ask({ chainId: 1, to: "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1Beaed".replace("5aAeb", "5AAeb"), value: 1 }), "Address fails its typo check"));
  const s = ask({ types: { SafeTx: f("address to,uint256 value,bytes data,uint8 operation,uint256 gasPrice") }, primaryType: "SafeTx", domain, message: { to: A, value: 0, data: "0x", operation: 1, gasPrice: 0 } });
  assert.ok(has(s, "Runs outside code as the wallet"));
});
test("flags account delegation, blind hashes and data that disagrees with input", () => {
  assert.ok(has(ask({ chainId: 1, to: A, data: "0x", authorizationList: [{ chainId: 0, address: B }] }), "Valid on every network"));
  assert.ok(has(ask({ method: "personal_sign", params: ["0x" + "ab".repeat(32), A] }), "Unreadable hash"));
  assert.ok(has(ask({ method: "eth_sign", params: [A, "0x" + "ab".repeat(32)] }), "Blank cheque"));
  assert.match(ask({ method: "personal_sign", params: [A, "Sign in to example.org"] }).does[0], /example\.org/);
  assert.ok(has(ask({ chainId: 1, to: A, data: "0x", input: "0x095ea7b3" }), "Two different instructions"));
});
test("unknown calls and broken calls never come back as clear", () => {
  assert.equal(ask({ chainId: 1, to: A, data: "0xdeadbeef" }).level, "warning");
  assert.ok(has(ask({ chainId: 1, to: A, data: "0x095ea7b3" + w(A) }), "Call could not be read"));
  assert.ok(has(ask("0x095ea7b3" + w(A) + w(MAX)), "Unlimited spending"));
});
test("refuses input it cannot hash correctly", () => {
  const one = (type, v) => () => typedDigest({ types: { X: [{ name: "v", type }] }, primaryType: "X", domain, message: { v } });
  assert.throws(one("uint8", 256), /does not fit/);
  assert.throws(one("int8", -129), /does not fit/);
  assert.doesNotThrow(one("int8", -128));
  assert.throws(one("uint256", 2 ** 60), /precision/);
  assert.throws(one("uint8[2]", [1]), /2 entries/);
  assert.throws(one("fancy", 1), /unknown type/);
  for (const bad of ["", "hello", "{", "0xzz", "0xf8ff", [], {}, null]) assert.throws(() => ask(bad), Error);
});
