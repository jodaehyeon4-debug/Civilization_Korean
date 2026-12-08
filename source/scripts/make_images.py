#!/usr/bin/env python3
"""make_images.py — 02_build/images/*.jpg|png → 목표 비율·크기·용량에 맞춘 JPEG(out/) + images.json(data URI).

목표(01_plan 7.2). 파일 이름(확장자 뺀 것)으로 찾는다. 앞부분이 같으면 그 규칙(a1_inq_river → a1_inq_).
  이름          비율   최대 크기(px)   용량 상한
  a1_title      16:9   1600×900        280KB
  a1_inq_*      4:3    1024×768        180KB
  a2_title      16:9   1600×900        300KB
  a2_leader_*   1:1    512×512          90KB
  a2_era_pan    21:9   2100×900        320KB
  a2_victory    16:9   1600×900        260KB
  (그 밖)       원래 비율  긴 변 1600     200KB  (경고)

하는 일: 비율이 2% 넘게 다르면 가운데를 잘라 맞춤(--no-crop이면 안 자름) → 최대 크기 안으로 줄임(키우지 않음)
→ JPEG 품질을 이분 탐색(85~40, --qmax)해 상한 안에서 가장 높은 품질 → 품질 40에서도 넘으면 10%씩 줄여 다시.
원본 JPEG가 크기 변화 없고 다시 압축한 것보다 작으면 원본 바이트(EXIF만 뺌)를 그대로 쓴다.
투명 PNG는 한지색(#efe6d2) 바탕에 합성. 그림 메타데이터(EXIF)는 지움.
images.json = out/*.jpg 전체 {이름(확장자 뺀 것): "data:image/jpeg;base64,..."} (build.py는 a1_/a2_ 앞붙이로 앱별로 나눔).

사용:
  python3 scripts/make_images.py                    # images/ 안의 모든 원본
  python3 scripts/make_images.py --only a1_title a2_victory
  python3 scripts/make_images.py --spec a1_title    # 모든 대상에 a1_title 규칙 적용(시험용)
  python3 scripts/make_images.py --dir DIR          # 다른 폴더(out/·images.json도 그 폴더에)
  python3 scripts/make_images.py --only a2_era_pan --set a2_era_pan=1680x720@230   # 이번 실행만 상한을 바꿈(용량 줄이기)

앱2 그림을 WebP로(2.5MB 맞추기, E3): --webp a2_ --webp-q 72  (JPEG 방식과 같은 --set 값을 함께 줌; 앱1은 그대로 JPEG)
  python3 scripts/make_images.py --only a2_title a2_victory a2_era_pan a2_leader_baekho a2_leader_cheongryong a2_leader_hyeonmu a2_leader_jujak \\
      --webp a2_ --set a2_leader_=320x320@38 a2_era_pan=1512x648@236 a2_victory=1152x644@206 a2_title=1280x716@226

4단계 검토에서 쓴 값(앱2 배포본 2.5MB 맞추기): 
  --set a2_leader_=320x320@38 a2_era_pan=1680x720@236 a2_victory=1280x720@206 a2_title=1280x720@226
"""
import argparse, base64, io, json, os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, "02_build", "images")

SPECS = {  # 이름: (비율 w/h 또는 None, 최대 w, 최대 h, 상한 KB)
    "a1_title": (16 / 9, 1600, 900, 280),
    "a1_inq_": (4 / 3, 1024, 768, 180),
    "a2_title": (16 / 9, 1600, 900, 300),
    "a2_leader_": (1.0, 512, 512, 90),
    "a2_era_pan": (21 / 9, 2100, 900, 320),
    "a2_victory": (16 / 9, 1600, 900, 260),
}
DEFAULT = (None, 1600, 1600, 200)
PAPER = (0xEF, 0xE6, 0xD2)
Q_HI, Q_LO = 85, 40  # 85 넘게 올려도 눈으로는 차이가 적고 용량만 커짐(--qmax로 바꿈)


def spec_for(stem):
    if stem in SPECS: return stem, SPECS[stem]
    for k, v in SPECS.items():
        if k.endswith("_") and stem.startswith(k): return k, v
    return None, DEFAULT


def strip_exif(raw):
    """JPEG에서 APP1(EXIF·XMP)·APP13·COM 구획만 뺀다(화질 손실 없음)."""
    if raw[:2] != b"\xff\xd8": return raw
    out, i = bytearray(raw[:2]), 2
    while i + 4 <= len(raw) and raw[i] == 0xFF:
        m = raw[i + 1]
        if m == 0xDA: break  # 이미지 자료 시작
        n = int.from_bytes(raw[i + 2:i + 4], "big")
        if m not in (0xE1, 0xED, 0xFE): out += raw[i:i + 2 + n]
        i += 2 + n
    return bytes(out + raw[i:])


def encode(im, q):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=q, optimize=True, progressive=True, subsampling="4:2:0")
    return b.getvalue()


def fit(im, ratio, mw, mh, crop=True):
    w, h = im.size
    if ratio and crop and abs((w / h) / ratio - 1) > 0.02:
        if w / h > ratio: nw = round(h * ratio); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
        else: nh = round(w / ratio); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
        w, h = im.size
    s = min(1.0, mw / w, mh / h)
    if s < 1: im = im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
    return im


def best_quality(im, limit, qmax=Q_HI):
    lo, hi, best = Q_LO, qmax, None
    while lo <= hi:
        mid = (lo + hi) // 2
        data = encode(im, mid)
        if len(data) <= limit: best = (mid, data); lo = mid + 1
        else: hi = mid - 1
    return best


def process(path, out_dir, force_spec=None, crop=True, qmax=Q_HI, webp_q=None):
    stem = os.path.splitext(os.path.basename(path))[0]
    name, (ratio, mw, mh, kb) = (force_spec, SPECS[force_spec]) if force_spec else spec_for(stem)
    im = Image.open(path)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA"); bg = Image.new("RGB", im.size, PAPER); bg.paste(im, mask=im.split()[3]); im = bg
    else:
        im = im.convert("RGB")
    src_size, src_kb = im.size, os.path.getsize(path) / 1024
    im = fit(im, ratio, mw, mh, crop)
    same_geom = im.size == src_size
    limit, notes = kb * 1024, []
    if name is None: notes.append("규칙 없는 이름 — 기본(긴 변 1600, 200KB)")
    if ratio and abs((im.size[0] / im.size[1]) / ratio - 1) > 0.02: notes.append("비율이 목표와 달라요(--no-crop)")
    if im.size[0] < mw * 0.6 and im.size[1] < mh * 0.6: notes.append(f"원본이 작아요(목표 {mw}×{mh}, 키우지 않음)")
    if webp_q:   # WebP 고정 품질(같은 눈높이에서 JPEG보다 15~25% 작음). 상한은 점검만
        b = io.BytesIO(); im.save(b, "WEBP", quality=webp_q, method=6); data = b.getvalue()
        for ext in (".jpg",):                       # 같은 이름의 옛 JPEG 결과는 지움(images.json에 두 번 안 들어가게)
            old = os.path.join(out_dir, stem + ext)
            if os.path.exists(old): os.remove(old)
        with open(os.path.join(out_dir, stem + ".webp"), "wb") as f: f.write(data)
        if len(data) > limit: notes.append(f"WebP q{webp_q}가 상한 {kb}KB 넘음")
        return {"stem": stem, "rule": name, "src": f"{src_size[0]}×{src_size[1]} {src_kb:.0f}KB",
                "out": f"{im.size[0]}×{im.size[1]}", "q": "w" + str(webp_q), "kb": len(data) / 1024, "limit": kb,
                "notes": sorted(set(notes), key=notes.index)}
    res = best_quality(im, limit, qmax)
    while res is None and min(im.size) > 64:
        im = im.resize((round(im.size[0] * 0.9), round(im.size[1] * 0.9)), Image.LANCZOS)
        notes.append("품질 40으로도 넘어서 줄임"); same_geom = False
        res = best_quality(im, limit, qmax)
    q, data = res
    # 원본이 JPEG이고 크기가 그대로이며 다시 압축한 것보다 작으면 원본(EXIF 뺀 것) 그대로
    if same_geom and path.lower().endswith((".jpg", ".jpeg")) and src_kb * 1024 <= min(len(data), limit):
        with open(path, "rb") as fh: raw = fh.read()
        data, q = strip_exif(raw), "원본"
    if isinstance(q, int) and q < 60: notes.append(f"품질 {q} — 낮음, 원본 확인")
    old = os.path.join(out_dir, stem + ".webp")
    if os.path.exists(old): os.remove(old)
    with open(os.path.join(out_dir, stem + ".jpg"), "wb") as f: f.write(data)
    return {"stem": stem, "rule": name, "src": f"{src_size[0]}×{src_size[1]} {src_kb:.0f}KB",
            "out": f"{im.size[0]}×{im.size[1]}", "q": q, "kb": len(data) / 1024, "limit": kb,
            "notes": sorted(set(notes), key=notes.index)}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=IMG)
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--spec", choices=sorted(SPECS))
    ap.add_argument("--no-crop", action="store_true")
    ap.add_argument("--qmax", type=int, default=Q_HI, help=f"품질 상한(기본 {Q_HI})")
    ap.add_argument("--set", nargs="*", default=[], metavar="규칙=가로x세로@KB",
                    help="규칙의 최대 크기·용량 상한을 이번 실행만 바꿈. 예: --set a2_leader_=320x320@40 a2_era_pan=1680x720@230")
    ap.add_argument("--webp", nargs="*", default=[], metavar="이름 또는 앞붙이",
                    help="이 이름(또는 a2_ 같은 앞붙이)의 그림은 JPEG 대신 WebP로 만듦. 예: --webp a2_ (앱2 그림 전부)")
    ap.add_argument("--webp-q", type=int, default=72, help="WebP 품질(기본 72)")
    a = ap.parse_args(argv)
    for item in a.set:
        try:
            k, v = item.split("="); wh, kb = v.split("@"); w, h = wh.lower().split("x")
            SPECS[k] = (SPECS[k][0], int(w), int(h), int(kb))
        except (ValueError, KeyError):
            print(f"--set 형식이 틀렸거나 모르는 규칙: {item}"); return 2
    out_dir = os.path.join(a.dir, "out"); os.makedirs(out_dir, exist_ok=True)
    srcs = sorted(f for f in os.listdir(a.dir) if f.lower().endswith((".jpg", ".jpeg", ".png")))
    if a.only: srcs = [f for f in srcs if os.path.splitext(f)[0] in a.only]
    stems = [os.path.splitext(f)[0] for f in srcs]
    for s in {s for s in stems if stems.count(s) > 1}: print(f"  ! 같은 이름 두 개(jpg·png): {s} — 마지막 것이 남아요")
    if not srcs: print("[images] 원본 없음");
    for f in srcs:
        stem = os.path.splitext(f)[0]
        wq = a.webp_q if any(stem == w or (w.endswith("_") and stem.startswith(w)) for w in a.webp) else None
        r = process(os.path.join(a.dir, f), out_dir, a.spec, not a.no_crop, a.qmax, wq)
        print(f"  {r['stem']:22s} 규칙 {r['rule'] or '-':12s} {r['src']:>16s} → {r['out']:>9s} q{str(r['q']):<4s} {r['kb']:6.1f}KB / {r['limit']}KB"
              + ("  ! " + "; ".join(r["notes"]) if r["notes"] else ""))
    # images.json = out/ 전체
    out = {}
    for f in sorted(os.listdir(out_dir)):
        stem, ext = os.path.splitext(f)
        if ext in (".jpg", ".webp"):
            mime = "image/webp" if ext == ".webp" else "image/jpeg"
            with open(os.path.join(out_dir, f), "rb") as fh:
                out[stem] = f"data:{mime};base64," + base64.b64encode(fh.read()).decode()
    jp = os.path.join(a.dir, "images.json")
    with open(jp, "w", encoding="utf-8") as fh: json.dump(out, fh, ensure_ascii=False, indent=0)
    for app in ("a1_", "a2_"):
        raw = sum(os.path.getsize(os.path.join(out_dir, k + (".webp" if out[k].startswith("data:image/webp") else ".jpg"))) for k in out if k.startswith(app)) / 1024
        b64 = sum(len(v) for k, v in out.items() if k.startswith(app)) / 1024
        flag = "  ! 1.5MB 넘음" if b64 > 1536 else ""
        print(f"[images] {app}* {sum(k.startswith(app) for k in out)}장: 그림 {raw:.0f}KB, data URI {b64:.0f}KB{flag}")
    other = [k for k in out if not k.startswith(("a1_", "a2_"))]
    if other: print(f"[images] 앱 앞붙이 없는 그림(빌드에 안 들어감): {other}")
    print(f"[images] {len(out)}장 → {jp}")


if __name__ == "__main__":
    sys.exit(main())
