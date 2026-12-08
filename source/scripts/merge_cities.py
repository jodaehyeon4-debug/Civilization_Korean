#!/usr/bin/env python3
"""merge_cities.py — bundles/{A..F}.json 검사·병합 → data/cities.json (SCHEMA 1·3·8장).

사용:
  python3 scripts/merge_cities.py                 # 6개 묶음 모두 있어야 하고 오류 0개일 때만 씀
  python3 scripts/merge_cities.py --partial       # 있는 묶음만 합쳐 씀(빠진 고을은 경고)
  python3 scripts/merge_cities.py --force         # 오류가 있어도 씀(검사 결과는 그대로 출력)
  python3 scripts/merge_cities.py --bundles DIR --out PATH --data DIR
하는 일: JSON 형식 → 묶음 소속(key 앞자리) → bundles/X.keys.txt 대조 → 레코드 검사(validate_data.check_city)
→ 합본 검사(중복·167개·goods 대표 산지·정답 위치 등) → units id 순으로 정렬, "id" 붙여 저장.
game 블록은 derive_yields.py가 나중에 붙인다(여기서는 만들지 않음).
"""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate_data as V


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=V.DATA)
    ap.add_argument("--bundles", default=None)
    ap.add_argument("--out", default=None, help="기본: <data>/cities.json")
    ap.add_argument("--partial", action="store_true", help="빠진 묶음·고을을 오류 대신 경고로")
    ap.add_argument("--force", action="store_true", help="오류가 있어도 저장")
    ap.add_argument("--quiet", action="store_true", help="경고는 개수만")
    a = ap.parse_args(argv)
    rep = V.Rep()
    ctx = V.load_ctx(a.data, rep)
    bdir = a.bundles or os.path.join(a.data, "bundles")
    out = a.out or os.path.join(a.data, "cities.json")
    by, recs, found = V.gather_bundles(bdir, rep) if os.path.isdir(bdir) else ({}, [], [])
    print(f"[merge] 묶음 폴더 {bdir}: 찾음 {''.join(found) or '없음'}")
    for b in V.BUNDLES:
        if b not in found:
            (rep.warn if a.partial else rep.err)(f"{b}.json", "없음")
    # keys.txt 대조
    for b, rs in by.items():
        kp = os.path.join(bdir, f"{b}.keys.txt")
        want = [l.strip() for l in open(kp, encoding="utf-8")] if os.path.exists(kp) else \
               [k for k in ctx["units"] if V.PREFIX2BUNDLE.get(k[:2]) == b]
        want = [k for k in want if k]
        have = [r.get("key") for r in rs if isinstance(r, dict)]
        miss = [k for k in want if k not in have]
        if miss: (rep.warn if a.partial else rep.err)(f"{b}.json", f"빠진 고을 {len(miss)}개: {' '.join(miss)}")
        for r in rs: V.check_city(r, ctx, rep, b)
    res = V.check_collection(recs, ctx, rep, expect_full=not a.partial, by_bundle=dict(by))
    good = res["good"]
    # 같은 key가 여러 번이면 첫 번째만
    seen, merged = set(), []
    for r in sorted(good, key=lambda r: ctx["units"][r["key"]]["id"]):
        if r["key"] in seen: continue
        seen.add(r["key"])
        rec = {"id": ctx["units"][r["key"]]["id"]}
        rec.update({k: v for k, v in r.items() if k not in ("id", "game")})
        merged.append(rec)

    print(f"== 경고 {len(rep.warns)}")
    if not a.quiet:
        for m in rep.warns: print("  ?", m)
    print(f"== 오류 {len(rep.errors)}")
    for m in rep.errors: print("  X", m)
    if rep.errors and not a.force:
        print(f"[merge] 오류가 있어 {out}을 쓰지 않았어요(--force로 강제).")
        return 1
    with open(out, "w", encoding="utf-8") as f:
        json.dump(merged, f, ensure_ascii=False, indent=2); f.write("\n")
    print(f"[merge] {len(merged)}고을 → {out}" + (" (오류 있음, --force)" if rep.errors else ""))
    return 1 if rep.errors else 0


if __name__ == "__main__":
    sys.exit(main())
