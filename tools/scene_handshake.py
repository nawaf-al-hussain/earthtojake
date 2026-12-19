#!/usr/bin/env python3
"""Replicate the 25d scene handshake: ECDH P-256 + AES-256-GCM, extract plaintext scene buffer and embedded assets."""
import os, sys, json
import requests
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

OUT = "/home/z/my-project/work/25d-analysis/decrypted"
os.makedirs(OUT, exist_ok=True)

BASE = "https://25d.earthtojake.com"
SCENE_PATH = "/scene/36a0d105594b6746-0"
HEADERS = {
    "Origin": BASE,
    "Referer": BASE + "/",
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    "Content-Type": "application/octet-stream",
}

def handshake(scene_path=SCENE_PATH, save=True, tag=""):
    # 1. client keypair
    priv = ec.generate_private_key(ec.SECP256R1())
    pub_bytes = priv.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)  # 65B, 0x04||X||Y
    assert len(pub_bytes) == 65 and pub_bytes[0] == 4, "bad point format"

    # 2. POST public key
    r = requests.post(BASE + scene_path, data=pub_bytes, headers=HEADERS, timeout=60)
    print(f"POST {scene_path} -> {r.status_code}, {len(r.content)} bytes")
    if r.status_code != 200:
        print("headers:", dict(r.headers))
        return None

    blob = r.content
    server_pub_raw, iv, ct = blob[:65], blob[65:77], blob[77:]
    print(f"server pubkey head: {server_pub_raw[:8].hex(' ')} | iv: {iv.hex()} | ct: {len(ct)}")

    # 3. ECDH -> shared secret x-coordinate (32B) == WebCrypto deriveKey material for P-256
    server_pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), server_pub_raw)
    shared = priv.exchange(ec.ECDH(), server_pub)
    print(f"shared secret ({len(shared)}B): {shared[:8].hex(' ')}...")

    # 4. AES-256-GCM decrypt, AAD = pathname
    aad = scene_path.encode()
    try:
        plain = AESGCM(shared).decrypt(iv, ct, aad)
        print(f"DECRYPTED: {len(plain)} bytes | head: {plain[:32].hex(' ')}")
    except Exception as e:
        print("decrypt failed:", str(e)[:120])
        # try variants
        for label, aad2 in [("origin+path", (BASE + scene_path).encode()), ("empty", b""), ("path-no-leading", scene_path.lstrip('/').encode())]:
            try:
                plain = AESGCM(shared).decrypt(iv, ct, aad2)
                print(f"DECRYPTED with AAD={label}: {len(plain)} bytes")
                break
            except Exception as e2:
                print(f"  {label} failed: {str(e2)[:80]}")
        else:
            return None
    if save:
        fn = f"{OUT}/scene-plain{tag}.bin"
        with open(fn, "wb") as f:
            f.write(plain)
        with open(f"{OUT}/scene-meta{tag}.json", "w") as f:
            json.dump({"scene_path": scene_path, "res_len": len(blob), "plain_len": len(plain),
                       "iv": iv.hex(), "server_pub": server_pub_raw.hex(), "shared": shared.hex()}, f, indent=2)
        print("saved:", fn)
    return plain

def scan_assets(plain):
    """Scan plaintext buffer for embedded file magics."""
    magics = [
        (b"RIFF", "webp/avi"), (b"OggS", "ogg"), (b"ID3", "mp3"), (b"\xff\xfb", "mp3-raw"),
        (b"\x89PNG", "png"), (b"\xff\xd8\xff", "jpg"), (b"glTF", "gltf"), (b"KTX 20", "ktx2"),
        (b" PK\x03\x04", "zip"), (b"ustar", "tar"), (b"WEBP", "webp4cc"), (b"fLaC", "flac"),
    ]
    found = []
    for m, label in magics:
        idx = 0
        while True:
            i = plain.find(m, idx)
            if i < 0: break
            found.append((label, i))
            idx = i + 1
            if len(found) > 400: break
    print("magic hits:", found[:60])
    return found

if __name__ == "__main__":
    plain = handshake()
    if plain:
        scan_assets(plain)
