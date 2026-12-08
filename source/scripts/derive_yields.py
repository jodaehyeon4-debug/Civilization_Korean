#!/usr/bin/env python3
"""derive_yields.py — cities.json에 game 블록(산출 5종 + 근거 태그)을 붙인다 (SCHEMA 4장, 작업 D7).

사용(korea-civ/ 폴더에서):
  python3 scripts/derive_yields.py            # cities.json 갱신 + 분포·배치 균형 보고(표준 출력)
  python3 scripts/derive_yields.py --check    # 쓰지 않고 계산·보고만(지금 파일의 game과 다르면 종료 코드 1)
  python3 scripts/derive_yields.py --data DIR # 다른 data 폴더

- 입력: data/cities.json(사실 태그), data/graph.json(terr·coast). 다른 필드는 손대지 않는다.
- 다시 실행해도 같은 결과(game 블록만 덮어씀, 키 순서 유지). 쓰기는 임시 파일 → 이름 바꾸기(중간에 깨지지 않게).
- 반올림 R(x) = floor(x + 0.5). 파이썬 round() 안 씀(은행가 반올림 방지).
- 앱2 엔진(02_build/app2/js/engine/yields.js)에 같은 식이 들어 있다(game 블록이 없을 때 대신 계산 + 단위 테스트로 대조).
- 도읍 최소 보장과 출발 배치 보정은 데이터가 아니라 엔진 규칙(rules.js START)이 맡는다. 여기서는 그 근거가 되는
  배치별 초반 합계를 보고만 한다(보정 전/후).
"""
import argparse, json, math, os, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "02_build", "data")
KEYS = ["food", "prod", "gold", "cult", "sci"]
HEAVY = {"중화학", "철강", "조선", "자동차", "석유화학"}
TECH = {"전자·반도체", "바이오", "항공우주"}


def R(x):
    return int(math.floor(x + 0.5 + 1e-9))


def clip(v):
    return max(0, min(9, v))


def pct(x):
    return int(math.floor(x * 100 + 0.5))


def derive(c, terr, coast):
    ind = set(c.get("industry") or [])
    tr = set(c.get("transport") or [])
    p, h, m, M = terr["p"], terr["h"], terr["m"], terr["M"]
    why = {k: [] for k in KEYS}
    heavy = bool(ind & HEAVY)
    tech = bool(ind & TECH)

    def tp(lst, name, x):
        if x >= 0.10:
            lst.append(f"{name} {pct(x)}%")

    # 식량
    food = R(4 * p + 1.5 * h)
    if R(4 * p + 1.5 * h) > 0:
        tp(why["food"], "평야", p); tp(why["food"], "언덕", h)
    if "곡창" in ind: food += 2; why["food"].append("곡창")
    for t in ("밭농사·과수", "축산"):
        if t in ind: food += 1; why["food"].append(t); break
    for t in ("어업·양식", "염전·갯벌"):
        if t in ind: food += 1; why["food"].append(t); break
    if "고랭지농업" in ind: food += 1; why["food"].append("고랭지농업")
    food = max(1, food)

    # 생산
    prod = R(3 * (m + M) + 1.5 * h)
    if prod > 0:
        tp(why["prod"], "언덕", h); tp(why["prod"], "산지", m); tp(why["prod"], "높은 산", M)
    if "광업" in ind: prod += 2; why["prod"].append("광업")
    if "임업" in ind: prod += 1; why["prod"].append("임업")
    if heavy:
        prod += 3; why["prod"].append([t for t in c["industry"] if t in HEAVY][0])
    for t in ("기계", "섬유"):
        if t in ind: prod += 2; why["prod"].append(t); break
    if "발전" in ind: prod += 1; why["prod"].append("발전")

    # 엽전
    gold = 1
    if "항만물류" in ind or "port" in tr:
        gold += 3; why["gold"].append("무역항")
    elif coast:
        gold += 1; why["gold"].append("바닷가")
    if "상업·금융" in ind: gold += 2; why["gold"].append("상업·금융")
    if "교통결절" in ind or "hub" in tr: gold += 1; why["gold"].append("교통결절")
    pc = int(c.get("popClass") or 1)
    if pc // 2 > 0: gold += pc // 2; why["gold"].append(f"인구 등급 {pc}")

    # 문화
    her = c.get("heritage") or []
    n = min(2, len(her))
    cult = n
    if n:
        u = sum(1 for x in her[:2] if x.get("unesco"))
        if u: why["cult"].append(f"세계유산 {u}")
        if n - u: why["cult"].append(f"문화유산 {n - u}")
    if "역사문화" in ind: cult += 2; why["cult"].append("역사문화")
    if "관광" in ind: cult += 1; why["cult"].append("관광")
    if c.get("festival"): cult += 1; why["cult"].append("축제")

    # 과학
    sci = 0
    if "연구" in ind: sci += 3; why["sci"].append("연구")
    if "대학" in ind: sci += 1; why["sci"].append("대학")
    if tech: sci += 1; why["sci"].append([t for t in c["industry"] if t in TECH][0])
    if pc >= 5: sci += 1; why["sci"].append(f"인구 등급 {pc}")
    if "행정" in ind: sci += 1; why["sci"].append("행정")

    vals = {"food": clip(food), "prod": clip(prod), "gold": clip(gold), "cult": clip(cult), "sci": clip(sci)}
    adj = c.get("adjust")
    if isinstance(adj, dict):
        reason = adj.get("reason") or ""
        for k in KEYS:
            d = adj.get(k)
            if isinstance(d, int) and d in (-1, 1):
                vals[k] = clip(vals[k] + d)
                why[k].append(f"손보기 {'+' if d > 0 else ''}{d}" + (f"({reason})" if reason else ""))
    g = dict(vals)
    g["why"] = why
    return g


def bfs_dist(graph, s, maxd):
    n = graph["n"]
    nb = [set(graph["land"][i]) for i in range(n)]
    for a, b in graph["strait"]:
        nb[a].add(b); nb[b].add(a)
    dist = {s: 0}; fr = [s]
    for d in range(maxd):
        nx = []
        for a in fr:
            for b in sorted(nb[a]):
                if b not in dist: dist[b] = d + 1; nx.append(b)
        fr = nx
    return dist


# 엔진 rules.js START 와 같은 값(보고용 사본). 바꾸면 rules.js도 같이 바꿀 것.
CAP_MIN = {"food": 3, "prod": 3, "gold": 3, "cult": 2, "sci": 2}
PRESETS = {"사방": ["11-서울", "32-강릉시", "24-광주", "21-부산"],
           "내륙": ["32-원주시", "37-안동시", "35-전주시", "38-진주시"]}


def region_value(cities, graph, cap, radius=2):
    """도읍 둘레 가치: 거리 d 고을 산출 합 / (1 + d), 도읍 자신은 최소 보장 후 값. rules.js regionValue와 같은 식."""
    dist = bfs_dist(graph, cap, radius)
    tot = 0.0
    for i, d in dist.items():
        g = cities[i]["game"]
        if d == 0:
            s = sum(max(g[k], CAP_MIN[k]) for k in KEYS)
        else:
            s = sum(g[k] for k in KEYS)
        tot += s / (1 + d)
    return tot, len(dist)


def report(cities, graph):
    out = []
    out.append(f"game 수치 분포({len(cities)}고을): 항목 평균 최대 0개수 [값별 개수 0..9]")
    for k in KEYS:
        v = [c["game"][k] for c in cities]
        hist = [v.count(i) for i in range(10)]
        out.append(f"  {k:5s} {sum(v) / len(v):4.2f} {max(v)} {v.count(0):3d}  {hist}")
    tot = sorted(((sum(c['game'][k] for k in KEYS), c["key"]) for c in cities), reverse=True)
    out.append("  합계 상위 8: " + ", ".join(f"{k} {t}" for t, k in tot[:8]))
    out.append("  합계 하위 5: " + ", ".join(f"{k} {t}" for t, k in tot[-5:]))
    byk = {c["key"]: c["id"] for c in cities}
    for pn, ks in PRESETS.items():
        out.append(f"배치 {pn}: 도읍 자체(최소 보장 후) / 둘레 가치(거리 2까지 산출합÷(1+d)) / 거리 2 안 고을 수")
        vals = []
        for k in ks:
            i = byk[k]; g = cities[i]["game"]
            capv = {kk: max(g[kk], CAP_MIN[kk]) for kk in KEYS}
            rv, nn = region_value(cities, graph, i)
            vals.append(rv)
            out.append(f"  {k:10s} 도읍 {' '.join(str(capv[kk]) for kk in KEYS)} (합 {sum(capv.values())})"
                       f"  둘레 {rv:5.1f}  고을 {nn}")
        mx, mn = max(vals), min(vals)
        out.append(f"  → 둘레 가치 최대/최소 = {mx / mn:.2f} (rules.js START.balance가 출발 보너스로 메움)")
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=DATA)
    ap.add_argument("--check", action="store_true", help="쓰지 않고 비교만")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args(argv)
    cp = os.path.join(a.data, "cities.json")
    gp = os.path.join(a.data, "graph.json")
    with open(cp, encoding="utf-8") as f: cities = json.load(f)
    with open(gp, encoding="utf-8") as f: graph = json.load(f)
    keyidx = {k: i for i, k in enumerate(graph["keys"])}
    changed = 0
    for c in cities:
        gi = keyidx.get(c["key"])
        if gi is None:
            print("graph에 없는 key:", c["key"], file=sys.stderr); return 2
        g = derive(c, graph["terr"][gi], bool(graph["coast"][gi]))
        if c.get("game") != g: changed += 1
        c["game"] = g
    if not a.quiet:
        for line in report(cities, graph): print(line)
    if a.check:
        print(f"[derive] 바뀔 고을 {changed}개 (--check: 쓰지 않음)")
        return 1 if changed else 0
    d = os.path.dirname(cp)
    fd, tmp = tempfile.mkstemp(prefix=".cities.", suffix=".json", dir=d)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(cities, f, ensure_ascii=False, indent=2); f.write("\n")
    os.chmod(tmp, 0o644)
    os.replace(tmp, cp)
    print(f"[derive] {len(cities)}고을 game 블록 기록 (바뀐 고을 {changed}) → {cp}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
