"""Fetch validated CC0 assets from Poly Haven, or check the bundled files with --verify."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1] / "client/public"
CANDIDATES = {
    "brick": ["worn_brick_wall", "factory_brick", "dark_brick_wall", "brick_wall_001"],
    "plaster": ["worn_cracked_plaster", "damaged_plaster", "rough_plaster_broken"],
    "wood_table": ["dark_wooden_planks", "wood_table_worn", "wooden_rough_planks"],
    "wood_mannequin": ["fine_grained_wood", "kitchen_wood", "dark_wood"],
    "rusted_iron": ["rusty_metal_03", "rusty_metal", "rusty_metal_02", "rust_coarse_01"],
    "models": ["barrel_03", "wine_barrel_01", "wooden_barrels_01"],
}
MAPS = ("Diffuse", "nor_gl", "Rough")


def get(url):
    return subprocess.check_output([
        "curl", "-fsSL", "--retry", "2", "--max-time", "55",
        "-A", "LAN Dentist asset installer", url,
    ])


def api(path):
    return json.loads(get("https://api.polyhaven.com/" + path))


def download(info):
    data = get(info["url"])
    if len(data) != info["size"] or hashlib.md5(data).hexdigest() != info["md5"]:
        raise ValueError("Poly Haven checksum mismatch for " + info["url"])
    return data


def check_image(data):
    if len(data) <= 5120 or not data.startswith(b"\xff\xd8\xff"):
        raise ValueError("Invalid 1K JPEG")


def check_glb(data):
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, size, kind) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError("Invalid GLB header")
    doc = json.loads(data[20:20 + length])
    for image in doc["images"]:
        view = doc["bufferViews"][image["bufferView"]]
        offset = 28 + length + view.get("byteOffset", 0)
        check_image(data[offset:offset + view["byteLength"]])


def pack(meta):
    """Embed the glTF's binary mesh and JPEG dependencies as aligned GLB chunks."""
    doc = json.loads(download(meta))
    files = meta["include"]
    buf = bytearray(download(files[doc["buffers"][0].pop("uri")]))
    for image in doc["images"]:
        data = download(files[image.pop("uri")])
        check_image(data)
        buf.extend(bytes(-len(buf) % 4))
        image.update(mimeType="image/jpeg", bufferView=len(doc["bufferViews"]))
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(buf), byteLength=len(data)))
        buf.extend(data)
    doc["buffers"][0]["byteLength"] = len(buf)
    buf.extend(bytes(-len(buf) % 4))
    text = json.dumps(doc).encode()
    text += b" " * (-len(text) % 4)
    header = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(text) + len(buf), len(text), b"JSON")
    return header + text + struct.pack("<I4s", len(buf), b"BIN\0") + buf


def folder(key):
    return ROOT / "models" if key == "models" else ROOT / "textures" / key


def fetch(key):
    for name in CANDIDATES[key]:
        if name not in catalogs[key == "models"]:
            continue
        try:
            files = api("files/" + name)
            if key == "models":
                glb = files.get("glb", {}).get("1k", {}).get("glb")
                data = download(glb) if glb else pack(files["gltf"]["1k"]["gltf"])
                check_glb(data)
                batch = {"barrel.glb": data}
            else:
                batch = {k + ".jpg": download(files[k]["1k"]["jpg"]) for k in MAPS}
                for data in batch.values():
                    check_image(data)
        except (ValueError, KeyError, subprocess.CalledProcessError, struct.error) as exc:
            print(name, exc, file=sys.stderr)
            continue
        folder(key).mkdir(parents=True, exist_ok=True)
        for filename, data in batch.items():
            (folder(key) / filename).write_bytes(data)
        return key, name
    raise RuntimeError("No verified asset available for " + key)


if __name__ == "__main__":
    sources = ROOT / "sources.json"
    environment = ROOT / "textures/env.hdr"
    hdri = "industrial_workshop_foundry"
    if "--verify" not in sys.argv:
        catalogs = api("assets?t=textures"), api("assets?t=models")
        with concurrent.futures.ThreadPoolExecutor(6) as pool:
            manifest = dict(pool.map(fetch, CANDIDATES))
        sources.write_text(json.dumps(manifest, indent=2))
        if hdri not in api("assets?t=hdris"):
            raise RuntimeError("Missing HDRI " + hdri)
        data = download(api("files/" + hdri)["hdri"]["1k"]["hdr"])
        if not data.startswith(b"#?RADIANCE"):
            raise ValueError("Invalid Radiance header")
        environment.write_bytes(data)
    if not environment.read_bytes().startswith(b"#?RADIANCE"):
        raise ValueError("Invalid local environment map")
    print(hdri, "OK")
    for key, asset in json.loads(sources.read_text()).items():
        if key == "models":
            check_glb((folder(key) / "barrel.glb").read_bytes())
        else:
            for channel in MAPS:
                check_image((folder(key) / (channel + ".jpg")).read_bytes())
        print(key, asset, "OK")
