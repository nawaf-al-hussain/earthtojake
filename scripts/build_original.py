#!/usr/bin/env python3
"""Stage the verbatim original bundle for hosting.

Copies reference/assets/index-bWaQDrg1.js to prototype/public/assets/ and
applies exactly one surgical patch: the ECDH handshake function Hnt() is
replaced with `return null`, so the scene loader issues a plain GET for the
already-decrypted container we host at /scene/36a0d105594b6746-0 instead of
POSTing a public key to the origin and decrypting on the fly.

Everything else in the bundle is byte-for-byte the original game module.
"""
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SRC = REPO / "reference" / "assets" / "index-bWaQDrg1.js"
DST = REPO / "prototype" / "public" / "assets" / "index-bWaQDrg1.js"

OLD = ('async function Hnt(){const t=await crypto.subtle.generateKey(nH1,!1,'
       '["deriveKey"]);return{bytes:await crypto.subtle.exportKey("raw",t.publicKey),'
       'privateKey:t.privateKey}}')
NEW = "async function Hnt(){return null}"

js = SRC.read_bytes().decode("utf-8")
count = js.count(OLD)
assert count == 1, f"expected exactly one handshake definition, found {count}"
js = js.replace(OLD, NEW)

DST.parent.mkdir(parents=True, exist_ok=True)
DST.write_text(js, encoding="utf-8")
print(f"wrote {DST} ({len(js)/1e6:.2f} MB), handshake patched -> null")
