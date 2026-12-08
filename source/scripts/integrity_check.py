#!/usr/bin/env python3
"""integrity_check.py — 두 앱 배포 전 무결성 검사(데이터·글·빌드·실행·결정성).

사용(korea-civ/ 폴더에서):
  python3 scripts/integrity_check.py               # 전부(e2e 두 개 포함, 십수 분)
  python3 scripts/integrity_check.py --skip-e2e    # e2e(Playwright) 빼고
  python3 scripts/integrity_check.py --quick       # 짧게: sim 3판(빠른 판)·net_sim --quick·e2e는 1366 한 크기만
  python3 scripts/integrity_check.py --tmp DIR     # 임시 폴더(기본 /tmp/integrity)
  python3 scripts/integrity_check.py --out-dir DIR # 보고서 폴더(기본 korea-civ/)

쓰는 것: <out-dir>/05_integrity_report.md, 05_integrity_report.json. 그 밖의 산출물(빌드·복사본·스크린샷)은 모두 --tmp 아래.
소스(02_build/·data/·dist/)는 읽기만 한다. validate_data는 check_list를 --tmp로, build.py는 --out으로, e2e 스크린샷도 --tmp로 보낸다.
종료 코드: 실패 0개면 0, 아니면 1.

검사 묶음
  A 데이터: validate_data, merge_cities·derive_yields 재현성(사본), key 일치(units·cities·graph·map.pack·bundles·시·도),
           key 참조(routes·goods·W4·W7·W16·임무·코드 속 key 문자열·CQ id), 퀴즈 형식·정답 분포, 그림 디코딩·용량
  B 글: 코드가 부르는 d-text 경로 ↔ 글 파일, 엔진 id 집합 ↔ 글 키, 자리표시자 짝, 이모지, 느낌표, 실존 기업명
  C 빌드: cdnjs판·local-three판 빌드, HTML 구조·d-* JSON·외부 URL·기본 대화상자·localStorage·이모지·크기·재현성·dist 비교
  D 실행: run_all.js, a1_unit.js, net_sim.js, sim.js, a1_e2e.py, a2_e2e.py
  E 결정성·저장: 같은 시드 해시·행동 재생·저장/불러오기(sim.js det), 저장 형식 버전 필드
"""
import argparse, base64, hashlib, importlib.util, io, json, os, re, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                      # korea-civ
B = os.path.join(ROOT, "02_build")
DATA = os.path.join(B, "data")
TEXT = os.path.join(B, "text")
DIST = os.path.join(ROOT, "dist")
OUT_NAMES = {"1": "app1_답사첩.html", "2": "app2_문명한국.html"}
PY, NODE = sys.executable, shutil.which("node") or "node"

sys.path.insert(0, HERE)
try:
    import validate_data as V
    EMOJI_RE = V.EMOJI_RE
except Exception:  # validate_data가 깨져 있어도 검사기는 돈다
    V = None
    EMOJI_RE = re.compile("[\U0001F000-\U0001FAFF☀-➿️‍⃣\U000E0020-\U000E007F]")

# 실존 기업명(글·데이터에 0이어야 함). "현대"(=modern)·"기아"(=굶주림)·"삼성혈"(제주 유적)처럼 일반 낱말과 겹치는 건 좁혀 씀.
COMPANY_RE = re.compile(r"삼성(?:전자|SDI|중공업|바이오|디스플레이|물산|그룹)|삼성(?![가-힣])|현대(?:자동차|중공업|제철|차|미포|모비스|건설)|기아(?:자동차|차)|엘지|LG|SK하이닉스|하이닉스|\bSK\b|"
                        r"포스코|POSCO|롯데|한화|네이버|카카오|쿠팡|두산|\bGS\b|CJ|대우조선|셀트리온|아모레|농심|오뚜기|코카콜라|스타벅스|"
                        r"한국전력|한전|KT&G|코레일|대한항공|아시아나")
ALLOWED_HOSTS = {"cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"}
NS_URLS = re.compile(r"^https?://www\.w3\.org/")   # createElementNS 이름공간(불러오지 않음)
SIZE_LIMIT = int(2.5 * 1024 * 1024)
IMG_APP_LIMIT = int(1.5 * 1024 * 1024)
IMG_ONE_LIMIT = 512 * 1024

W12_LINES = ["first_meet", "trade_offer", "trade_accept", "refuse", "declare_war", "truce_ask", "alliance", "defeat"]  # IDS_NOTE
ST_PASS, ST_WARN, ST_FAIL, ST_SKIP = "통과", "경고", "실패", "건너뜀"


# ---------------------------------------------------------------- 보고
class Report:
    def __init__(self):
        self.items = []

    def add(self, sec, name, status, summary, details=None, secs=None):
        it = {"section": sec, "name": name, "status": status, "summary": summary,
              "details": list(details or [])[:200], "seconds": None if secs is None else round(secs, 1)}
        self.items.append(it)
        print(f"  [{status}] {sec} {name}: {summary}", flush=True)
        return it

    def count(self, st):
        return sum(1 for i in self.items if i["status"] == st)


R = Report()


def check(sec, name):
    """검사 함수 꾸미개: 예외가 나면 실패로 적고 다음 검사로 넘어간다. 함수는 (status, summary, details) 반환."""
    def deco(fn):
        def run(*a, **k):
            t0 = time.time()
            try:
                st, summ, det = fn(*a, **k)
            except Exception as e:
                import traceback
                st, summ, det = ST_FAIL, f"검사 중 예외: {type(e).__name__}: {e}", traceback.format_exc().splitlines()[-12:]
            return R.add(sec, name, st, summ, det, time.time() - t0)
        run.__name__ = fn.__name__
        return run
    return deco


def worst(*sts):
    for s in (ST_FAIL, ST_WARN, ST_PASS, ST_SKIP):
        if s in sts: return s
    return ST_PASS


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
    return h.hexdigest()


def rd(path):
    with open(path, encoding="utf-8") as f: return json.load(f)


def run(cmd, timeout=600, env=None, cwd=ROOT):
    t0 = time.time()
    e = dict(os.environ); e.update(env or {})
    try:
        p = subprocess.run(cmd, cwd=cwd, env=e, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout or "") + (("\n[stderr]\n" + p.stderr) if p.stderr.strip() else ""), time.time() - t0
    except subprocess.TimeoutExpired as ex:
        out = ex.stdout.decode("utf-8", "replace") if isinstance(ex.stdout, bytes) else (ex.stdout or "")
        return -999, out + f"\n[시간 초과 {timeout}s]", time.time() - t0


def tail(s, n=25):
    return [l for l in s.splitlines() if l.strip()][-n:]


def strings(obj, path=""):
    """JSON 안 모든 문자열 (경로, 값)."""
    if isinstance(obj, str): yield path, obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if str(k).startswith("_"): continue
            yield from strings(v, f"{path}.{k}" if path else str(k))
    elif isinstance(obj, list):
        for i, v in enumerate(obj): yield from strings(v, f"{path}[{i}]")


def app_text(app):
    """build.py와 같은 규칙: text/appN_text*.json 이름순, 맨 위 키 합침(_ 제외, 뒤 파일 우선)."""
    merged = {}
    for fn in sorted(os.listdir(TEXT)):
        if re.match(rf"app{app}_text.*\.json$", fn):
            for k, v in rd(os.path.join(TEXT, fn)).items():
                if not k.startswith("_"): merged[k] = v
    return merged


def app_js(app):
    p = os.path.join(B, f"app{app}", "order.txt")
    fs = [l.strip() for l in open(p, encoding="utf-8") if l.strip() and not l.strip().startswith("#")]
    return [f for f in fs if os.path.exists(os.path.join(B, f))]


def read_src(rel):
    with open(os.path.join(B, rel), encoding="utf-8") as f: return f.read()


def strip_js_comments(s):
    s = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), s, flags=re.S)
    return re.sub(r"(?m)(^|[^:\\\"'])//[^\n]*", r"\1", s)


def b64len(s):
    return len(base64.b64decode(s))


# ---------------------------------------------------------------- 엔진 정보(node)
ENGINE_DUMP_JS = r"""
const H = require(process.argv[1]); const {E} = H(); const R = E.rules;
const st = E.newGame({seed: 1, mode: "quick", preset: "sabang", difficulty: "normal"});
const sv = E.save(st);
console.log(JSON.stringify({FACTION_ORDER: R.FACTION_ORDER, TECHS: Object.keys(R.TECHS), POLICY: R.POLICY.order,
  WONDERS: Object.fromEntries(Object.entries(R.WONDERS).map(([k, v]) => [k, v.keys])), WONDER_ORDER: R.WONDER_ORDER,
  MERCHANT_ORDER: R.MERCHANT_ORDER, FAC_ORDER: R.FAC_ORDER, PRESETS: R.PRESETS, SAVE_VERSION: R.SAVE_VERSION,
  save: {fmt: sv.fmt, v: sv.v, dataSig: sv.dataSig, keys: Object.keys(sv)},
  stateHas: {fmt: st.fmt, v: st.v}}));
"""
_ENGINE = None


def engine_info():
    global _ENGINE
    if _ENGINE is None:
        rc, out, _ = run([NODE, "-e", ENGINE_DUMP_JS, os.path.join(B, "tests", "harness.js")], timeout=120)
        line = [l for l in out.splitlines() if l.startswith("{")]
        _ENGINE = json.loads(line[-1]) if rc == 0 and line else {"_error": tail(out, 8)}
    return _ENGINE


# ================================================================ A 데이터
@check("A", "A1 validate_data 오류 0")
def a_validate(tmp):
    rc, out, _ = run([PY, "scripts/validate_data.py", "--check-out", os.path.join(tmp, "check_list.md")], timeout=300)
    ne = re.search(r"== 오류 (\d+)", out); nw = re.search(r"== 경고 (\d+)", out)
    ne = int(ne.group(1)) if ne else -1; nw = int(nw.group(1)) if nw else -1
    errs = [l for l in out.splitlines() if l.startswith("  X")]
    if rc != 0 or ne != 0:
        return ST_FAIL, f"오류 {ne}, 경고 {nw} (종료 코드 {rc})", errs[:60] or tail(out)
    groups = {}
    for l in out.splitlines():
        if not l.startswith("  ?"): continue
        msg = re.sub(r"^\s*\?\s*(\[[A-F]\]\s*)?[\w\-가-힣.#\[\]]+:\s*", "", l)       # "[A] 11-서울: " 같은 머리 떼기
        msg = re.sub(r"\d+", "N", msg)[:90]
        groups.setdefault(msg, []).append(l.strip()[2:60])
    det = [f"{len(v)}건 — {k} (예: {v[0]})" for k, v in sorted(groups.items(), key=lambda kv: -len(kv[1]))]
    return (ST_WARN if nw > 0 else ST_PASS), f"오류 0, 경고 {nw}({len(groups)}종)", det


@check("A", "A2 merge_cities 재현성(사본에서 두 번)")
def a_merge(tmp, ctx):
    cp = os.path.join(tmp, "data_copy")
    if os.path.exists(cp): shutil.rmtree(cp)
    shutil.copytree(DATA, cp, ignore=shutil.ignore_patterns("*.png"))
    m1, m2 = os.path.join(tmp, "merge1.json"), os.path.join(tmp, "merge2.json")
    r1 = run([PY, "scripts/merge_cities.py", "--data", cp, "--out", m1, "--quiet"], timeout=300)
    r2 = run([PY, "scripts/merge_cities.py", "--data", cp, "--out", m2, "--quiet"], timeout=300)
    ctx["data_copy"], ctx["merge1"] = cp, m1
    if r1[0] != 0 or r2[0] != 0 or not (os.path.exists(m1) and os.path.exists(m2)):
        return ST_FAIL, f"merge 실패(종료 코드 {r1[0]}, {r2[0]})", tail(r1[1]) + tail(r2[1])
    h1, h2 = sha(m1), sha(m2)
    det = [f"1회 {h1[:16]}", f"2회 {h2[:16]}"]
    if h1 != h2: return ST_FAIL, "두 번 결과 해시가 달라요", det
    # 지금 cities.json(game 뺀 것)과 같은지
    cur = [{k: v for k, v in c.items() if k != "game"} for c in rd(os.path.join(DATA, "cities.json"))]
    if cur != rd(m1):
        return ST_WARN, "재현성은 같음. 단 지금 cities.json(game 제외)이 bundles 병합 결과와 달라요(merge를 다시 돌려야 함)", det
    return ST_PASS, "두 번 해시 같음, 지금 cities.json(game 제외)과도 같음", det


@check("A", "A3 derive_yields 재현성(사본에서 두 번)")
def a_derive(tmp, ctx):
    cp = ctx.get("data_copy")
    if not cp or not os.path.exists(ctx.get("merge1", "")):
        return ST_SKIP, "A2 결과가 없어 건너뜀", []
    shutil.copy(ctx["merge1"], os.path.join(cp, "cities.json"))
    hs = []
    for i in range(2):
        rc, out, _ = run([PY, "scripts/derive_yields.py", "--data", cp, "--quiet"], timeout=300)
        if rc != 0: return ST_FAIL, f"derive {i + 1}회 실패(종료 코드 {rc})", tail(out)
        hs.append(sha(os.path.join(cp, "cities.json")))
    det = [f"1회 {hs[0][:16]}", f"2회 {hs[1][:16]}"]
    if hs[0] != hs[1]: return ST_FAIL, "두 번 결과가 달라요", det
    if hs[0] != sha(os.path.join(DATA, "cities.json")):
        a, b = rd(os.path.join(cp, "cities.json")), rd(os.path.join(DATA, "cities.json"))
        diff = [x["key"] for x, y in zip(a, b) if x != y]
        return ST_WARN, f"재현성은 같음. 단 merge→derive 결과가 지금 cities.json과 {len(diff)}고을 달라요", det + diff[:20]
    return ST_PASS, "두 번 해시 같음, merge→derive 결과 = 지금 cities.json(바이트 같음)", det


@check("A", "A4 key 일치(units·cities·graph·map.pack·bundles·시·도)")
def a_keys(ctx):
    hexd = rd(os.path.join(DATA, "korea_hex.json")); pack = rd(os.path.join(DATA, "map.pack.json"))
    graph = rd(os.path.join(DATA, "graph.json")); cities = rd(os.path.join(DATA, "cities.json"))
    fails, warns, det = [], [], []
    uk = [u["key"] for u in hexd["units"]]
    ctx["unit_keys"] = set(uk)
    if len(uk) != 167 or len(set(uk)) != 167: fails.append(f"korea_hex units {len(uk)}개(중복 제외 {len(set(uk))})")
    if [u["id"] for u in hexd["units"]] != list(range(len(uk))): fails.append("korea_hex units id가 0..N-1 순서가 아님")
    if [c["key"] for c in cities] != uk: fails.append("cities.json key 순서 ≠ units 순서")
    if [c.get("id") for c in cities] != list(range(len(uk))): fails.append("cities.json id ≠ 0..166")
    if graph.get("keys") != uk: fails.append("graph.json keys ≠ units")
    if graph.get("n") != len(uk): fails.append(f"graph.n {graph.get('n')}")
    for f in ("land", "sea", "seaSteps", "river", "terr", "dom", "coast", "seas", "seatXY", "elevMean", "latlon"):
        if f in graph and len(graph[f]) != len(uk): fails.append(f"graph.{f} 길이 {len(graph[f])}")
    pk = [u["key"] for u in pack["units"]]
    if pk != uk: fails.append("map.pack units key ≠ korea_hex units")
    n = pack["meta"].get("n"); lens = {k: b64len(v) for k, v in pack["cells"].items()}
    det.append(f"map.pack 셀 {n}, 필드별 바이트 {lens}, korea_hex 셀 {len(hexd['cells'])}")
    if any(v != n for v in lens.values()) or n != len(hexd["cells"]): fails.append(f"map.pack 셀 수 불일치 {lens} / n={n} / hex {len(hexd['cells'])}")
    unit_arr = base64.b64decode(pack["cells"]["unit"])
    used = {b - 1 for b in unit_arr if b > 0}
    if used != set(range(len(uk))): fails.append(f"map.pack 셀이 가리키는 unit {len(used)}개(167이어야), 칸 없는 unit {sorted(set(range(len(uk))) - used)[:10]}")
    tiles_pack = [0] * len(uk)
    for b in unit_arr:
        if b > 0: tiles_pack[b - 1] += 1
    bad_tiles = [pk[i] for i, u in enumerate(pack["units"]) if u.get("tiles") is not None and u["tiles"] != tiles_pack[i]]
    if bad_tiles: warns.append(f"units.tiles ≠ 셀 수: {bad_tiles[:10]}")
    # bundles
    bdir = os.path.join(DATA, "bundles"); bk, txt = [], []
    for b in "ABCDEF":
        jp, kp = os.path.join(bdir, f"{b}.json"), os.path.join(bdir, f"{b}.keys.txt")
        if os.path.exists(jp): bk += [r.get("key") for r in rd(jp)]
        else: fails.append(f"bundles/{b}.json 없음")
        if os.path.exists(kp): txt += [l.strip() for l in open(kp, encoding="utf-8") if l.strip()]
    if sorted(bk) != sorted(uk): fails.append(f"bundles key {len(bk)}개 ≠ units (빠짐 {sorted(set(uk) - set(bk))[:5]}, 남음 {sorted(set(bk) - set(uk))[:5]})")
    if txt and sorted(txt) != sorted(uk): warns.append(f"bundles/*.keys.txt {len(txt)}개 ≠ units")
    # 시·도
    for label, units in (("map.pack", pack["units"]), ("cities", cities), ("korea_hex", hexd["units"])):
        sd = [u.get("sido") for u in units]
        s = set(sd); nj = sd.count("전남광주통합특별시")
        det.append(f"{label}: 시·도 {len(s)}개, 전남광주통합특별시 {nj}곳")
        if len(s) != 16 or nj != 23:
            (warns if label == "korea_hex" else fails).append(f"{label} 시·도 {len(s)}개 / 전남광주통합특별시 {nj}곳 (16 / 23이어야)")
        if label == "cities":
            pass
    if [u.get("sido") for u in pack["units"]] != [c.get("sido") for c in cities]: fails.append("map.pack units sido ≠ cities sido")
    st = ST_FAIL if fails else ST_WARN if warns else ST_PASS
    return st, (f"167곳·셀 {n}·시·도 16·통합특별시 23 모두 일치" if st == ST_PASS else f"실패 {len(fails)}, 경고 {len(warns)}"), fails + warns + det


@check("A", "A5 key 참조(routes·goods·W4·W7·W16·임무·코드 속 key·CQ id)")
def a_refs(ctx):
    uk = ctx.get("unit_keys") or {u["key"] for u in rd(os.path.join(DATA, "korea_hex.json"))["units"]}
    routes = rd(os.path.join(DATA, "routes.json")); goods = rd(os.path.join(DATA, "goods.json"))
    cities = rd(os.path.join(DATA, "cities.json")); cq = rd(os.path.join(DATA, "concept_quiz.json"))
    t1, t2 = app_text(1), app_text(2)
    bad, warns, det = [], [], []
    def need(where, k):
        if k not in uk: bad.append(f"{where}: 없는 key '{k}'")
    nref = 0
    for ln in routes.get("lines", []):
        for k in ln.get("stops", []): need(f"routes.lines[{ln.get('id')}]", k); nref += 1
    for grp in ("airports", "ports", "plains"):
        for x in routes.get(grp, []): need(f"routes.{grp}[{x.get('name')}]", x.get("key")); nref += 1
    for m in routes.get("markers", []):
        if m.get("unit") is None: det.append(f"routes.markers[{m.get('id')}]: unit 없음(바다 위 표식, 확인만)"); continue
        need(f"routes.markers[{m.get('id')}]", m.get("unit")); nref += 1
    gid = {g["id"] for g in goods}
    for g in goods:
        for k in g.get("src", []) + g.get("srcCheck", []): need(f"goods[{g['id']}].src", k); nref += 1
        for k in g.get("srcCheck", []):
            if k not in g.get("src", []): warns.append(f"goods[{g['id']}].srcCheck '{k}'가 src에 없음")
    for c in cities:
        for gg in c.get("goods", []):
            if gg not in gid: bad.append(f"cities[{c['key']}].goods 없는 id '{gg}'")
    for k in t1.get("W4", {}): need("W4 탐구 카드", k); nref += 1
    w7 = set(t1.get("W7", {})); mk = {m["id"] for m in routes.get("markers", [])}
    det.append(f"W7 키 {sorted(w7)}, routes.markers {sorted(mk)}")
    for k in mk - w7: warns.append(f"routes.markers '{k}'에 W7 카드가 없음")
    w16 = t2.get("W16", {})
    for wid, w in w16.items():
        for k in w.get("keys", []): need(f"W16[{wid}].keys", k); nref += 1
    eng = engine_info()
    if "_error" in eng: warns.append("엔진 정보를 못 읽음(harness): " + " / ".join(eng["_error"]))
    else:
        for wid, ks in eng["WONDERS"].items():
            for k in ks: need(f"rules.WONDERS[{wid}]", k); nref += 1
            if wid in w16 and sorted(ks) != sorted(w16[wid].get("keys", [])):
                bad.append(f"rules.WONDERS[{wid}].keys ≠ W16[{wid}].keys (W16이 정답)")
        for p, ks in eng["PRESETS"].items():
            for k in ks: need(f"rules.PRESETS[{p}]", k); nref += 1
    # 코드 속 key·CQ·그림 문자열
    cqids = {q["id"] for q in cq}
    imgs = set(rd(os.path.join(B, "images", "images.json")).keys()) if os.path.exists(os.path.join(B, "images", "images.json")) else set()
    seen_files = sorted(set(app_js(1)) | set(app_js(2)))
    ncode = 0
    for f in seen_files:
        s = strip_js_comments(read_src(f))
        for k in re.findall(r"[\"'](\d{2}-[가-힣]+)[\"']", s):
            need(f"코드 {f}", k); ncode += 1
        for q in re.findall(r"[\"'](CQ-[a-z]+-\d+)[\"']", s):
            if q not in cqids: bad.append(f"코드 {f}: 없는 개념 퀴즈 id '{q}'")
            ncode += 1
        for im in re.findall(r"\bimg\.(a[12]_\w+)", s):
            if im not in imgs: bad.append(f"코드 {f}: images.json에 없는 그림 '{im}'")
            ncode += 1
    for q in cq:
        for k in q.get("keys", []) or []: need(f"concept_quiz[{q['id']}].keys", k); nref += 1
    # 임무 정의(a1_missions)
    ms = read_src("app1/js/a1_missions.js")
    mids = re.findall(r"id:\s*\"(m_\w+)\"", ms)
    w5 = set(t1.get("W5", {}))
    det.append(f"임무 정의 {len(mids)}개, W5 {len(w5)}개")
    for m in set(mids) - w5: bad.append(f"임무 {m}에 W5 글이 없음")
    for m in w5 - set(mids): warns.append(f"W5 '{m}'에 해당하는 임무 정의가 없음")
    if len(mids) != len(set(mids)): bad.append("임무 id 중복")
    det.insert(0, f"데이터 key 참조 {nref}건, 코드 문자열 참조 {ncode}건")
    st = ST_FAIL if bad else ST_WARN if warns else ST_PASS
    return st, f"없는 key {len(bad)}건, 경고 {len(warns)}건", bad + warns + det


@check("A", "A6 퀴즈(고을 501 + 개념 84) 형식·정답 분포")
def a_quiz():
    cities = rd(os.path.join(DATA, "cities.json")); cq = rd(os.path.join(DATA, "concept_quiz.json"))
    bad, warns, det = [], [], []
    def chk(where, q):
        ch, a = q.get("choices"), q.get("answer")
        if not isinstance(ch, list) or len(ch) != 3: bad.append(f"{where}: 보기 {len(ch) if isinstance(ch, list) else ch}개"); return None
        if not isinstance(a, int) or not 0 <= a < len(ch): bad.append(f"{where}: 정답 인덱스 {a} 범위 밖"); return None
        if len(set(c.strip() for c in ch)) != len(ch): bad.append(f"{where}: 보기 중복 {ch}")
        if any(not str(c).strip() for c in ch): bad.append(f"{where}: 빈 보기")
        if not str(q.get("q", "")).strip(): bad.append(f"{where}: 문제 글 없음")
        return a
    pos_c, pos_q = [0, 0, 0], [0, 0, 0]
    n_c = 0
    for c in cities:
        qs = c.get("quiz") or []
        if len(qs) != 3: bad.append(f"{c['key']}: 퀴즈 {len(qs)}개")
        for i, q in enumerate(qs):
            n_c += 1; a = chk(f"{c['key']}#{i}", q)
            if a is not None: pos_c[a] += 1
    for q in cq:
        a = chk(q.get("id"), q)
        if a is not None: pos_q[a] += 1
    if n_c != 501: bad.append(f"고을 퀴즈 {n_c}문항(501이어야)")
    if len(cq) != 84: bad.append(f"개념 퀴즈 {len(cq)}문항(84여야)")
    if len({q.get('id') for q in cq}) != len(cq): bad.append("개념 퀴즈 id 중복")
    for label, pos in (("고을", pos_c), ("개념", pos_q)):
        tot = sum(pos) or 1; pct = [round(100 * p / tot, 1) for p in pos]
        det.append(f"{label} 정답 위치 1·2·3번 = {pos} ({pct}%)")
        if any(p < 25 or p > 40 for p in pct): warns.append(f"{label} 정답 위치가 25~40% 밖: {pct}")
    st = ST_FAIL if bad else ST_WARN if warns else ST_PASS
    return st, f"고을 {n_c}·개념 {len(cq)}문항, 형식 오류 {len(bad)}", bad + warns + det


@check("A", "A7 그림(images.json a1_*/a2_*) 디코딩·용량")
def a_images():
    from PIL import Image
    p = os.path.join(B, "images", "images.json")
    imgs = rd(p)
    bad, warns, det = [], [], []
    tot = {"1": 0, "2": 0}
    for k, v in sorted(imgs.items()):
        if not re.match(r"a[12]_", k):
            det.append(f"{k}: 앱 접두가 없어 빌드에 안 들어감(무시)"); continue
        m = re.match(r"data:(image/[a-z]+);base64,(.*)$", v, re.S)
        if not m: bad.append(f"{k}: data URI 형식이 아님"); continue
        raw = base64.b64decode(m.group(2))
        try:
            im = Image.open(io.BytesIO(raw)); im.load()
        except Exception as e:
            bad.append(f"{k}: PIL 디코딩 실패 {e}"); continue
        tot[k[1]] += len(v)
        det.append(f"{k}: {im.format} {im.size[0]}×{im.size[1]} {len(raw) // 1024}KB")
        if len(raw) > IMG_ONE_LIMIT: warns.append(f"{k}: {len(raw) // 1024}KB (512KB 넘음)")
        if m.group(1) == "image/jpeg" and im.format != "JPEG": warns.append(f"{k}: MIME jpeg인데 {im.format}")
    for a, t in tot.items():
        det.append(f"앱{a} 그림 data URI 합 {t / 1048576:.2f}MB")
        if t > IMG_APP_LIMIT: warns.append(f"앱{a} 그림 합 {t / 1048576:.2f}MB (1.5MB 권장 넘음)")
    st = ST_FAIL if bad else ST_WARN if warns else ST_PASS
    return st, f"앱1 {tot['1'] / 1048576:.2f}MB · 앱2 {tot['2'] / 1048576:.2f}MB, 디코딩 실패 {len(bad)}", bad + warns + det


# ================================================================ B 글
def expected_ids(app):
    """글 경로 접두 → 코드·엔진이 쓰는 id 집합(동적 참조 검사용)."""
    routes = rd(os.path.join(DATA, "routes.json")); enums = rd(os.path.join(DATA, "enums.json"))
    if app == "1":
        ms = read_src("app1/js/a1_missions.js")
        return {
            "W2": [str(i) for i in range(1, 6)],
            "W3": ["area", "terrain", "water", "climate", "pop", "industry", "transport"],
            "W5": re.findall(r"id:\s*\"(m_\w+)\"", ms),
            "W6": [str(i) for i in range(1, 7)],
            "W7": sorted({m["id"] for m in routes.get("markers", [])} | {"territorial_sea"}),
            "W8": sorted({c for c in enums.get("sidoCode", {}) if c != "24"}),
            "W9": [str(i) for i in range(1, 7)],
        }
    eng = engine_info()
    ev = re.findall(r"(?m)^\s+(ev_\w+)\s*:\s*\{", read_src("app2/js/engine/events.js"))
    out = {"W11": [str(i) for i in range(1, 9)], "W14": ev, "W18": [str(i) for i in range(1, 5)]}
    vic = read_src("app2/js/engine/victory.js")
    out["W19"] = [t for t in ("conquest", "science", "culture", "economy", "score") if f'"{t}"' in vic]  # defeat은 고정 경로로 검사
    if "_error" not in eng:
        out.update({"W12": eng["FACTION_ORDER"], "W13": eng["TECHS"], "W15": eng["POLICY"], "W16": eng["WONDER_ORDER"],
                    "W17.merchant": eng["MERCHANT_ORDER"], "W17.facility": eng["FAC_ORDER"]})
    return out


def tget(t, path):
    cur = t
    for p in path.split("."):
        if isinstance(cur, dict) and p in cur: cur = cur[p]
        elif isinstance(cur, list) and p.isdigit() and int(p) < len(cur): cur = cur[int(p)]
        else: return None, False
    return cur, True


@check("B", "B1 코드가 부르는 글 경로 ↔ 글 파일(W1~W21)")
def b_refs():
    bad, warns, det = [], [], []
    for app in ("1", "2"):
        t = app_text(app)
        exp = expected_ids(app)
        static, dyn, direct = set(), {}, set()
        for f in app_js(app):
            s = strip_js_comments(read_src(f))
            for m in re.finditer(r"\bt\(\s*[\"'](W\d+(?:\.[\w-]+)*)[\"']\s*[,)]", s): static.add((m.group(1), f))
            for m in re.finditer(r"[\"'](W\d+(?:\.\w+)*)\.[\"']\s*\+\s*[\w.\[\]()]+(?:\s*\+\s*[\"']\.([\w.]+)[\"'])?", s):
                dyn.setdefault(m.group(1), set()).add(m.group(2) or "")
            for m in re.finditer(r"\btext\.(W\d+)\b", s): direct.add((m.group(1), f))
            for m in re.finditer(r"\b(W\d+)\s*=\s*D\.text\.", s): pass
        for path, f in sorted(static):
            if not tget(t, path)[1]: bad.append(f"앱{app} {f}: 글에 없는 경로 '{path}'")
        for w, f in sorted(direct):
            if w not in t: bad.append(f"앱{app} {f}: text.{w}가 글에 없음")
        used_top = {p.split(".")[0] for p, _ in static} | {p.split(".")[0] for p in dyn} | {w for w, _ in direct}
        for pre, sufs in sorted(dyn.items()):
            node, ok = tget(t, pre)
            if not ok: bad.append(f"앱{app}: 동적 참조 접두 '{pre}'가 글에 없음"); continue
            ids = exp.get(pre)
            if ids is None:
                det.append(f"앱{app} {pre}.*: id 목록을 몰라 접두만 확인({len(node) if hasattr(node, '__len__') else '?'}개)")
                continue
            for i in ids:
                if i not in node: bad.append(f"앱{app} {pre}.{i}: 코드·엔진 id인데 글에 없음")
                else:
                    for sfx in sufs:
                        if not sfx: continue
                        sub, okf = tget(node[i], sfx.rstrip("."))
                        if not okf: bad.append(f"앱{app} {pre}.{i}.{sfx.rstrip('.')}: 코드가 읽는 필드가 없음"); continue
                        if sfx.endswith(".") and sfx.rstrip(".") == "lines":
                            miss = [x for x in W12_LINES if not isinstance(sub, dict) or x not in sub]
                            if miss: bad.append(f"앱{app} {pre}.{i}.lines: 대사 상황 {miss} 없음")
            static_ids = {p.split(".")[1] for p, _ in static if p.startswith(pre + ".") and p.count(".") >= 1}
            extra = [k for k in node if k not in ids and k not in static_ids]
            if extra: warns.append(f"앱{app} {pre}: 코드·엔진이 쓰지 않는 글 키 {extra}")
        for pre, ids in exp.items():
            if pre in dyn: continue
            node, ok = tget(t, pre)
            if not ok: bad.append(f"앱{app}: '{pre}' 글이 없음"); continue
            miss = [i for i in ids if i not in node]
            if miss: bad.append(f"앱{app} {pre}: 엔진·코드 id {miss}의 글이 없음")
        unused = sorted(set(t) - used_top - {p.split(".")[0] for p in exp})
        if unused: warns.append(f"앱{app}: 코드에서 부르는 곳을 못 찾은 글 묶음 {unused}")
        det.append(f"앱{app}: 글 묶음 {sorted(t, key=lambda x: int(x[1:]) if x[1:].isdigit() else 99)}, 고정 경로 {len(static)}개, 동적 접두 {sorted(dyn)}")
    # W16 keys ↔ 엔진은 A5에서
    st = ST_FAIL if bad else ST_WARN if warns else ST_PASS
    return st, f"없는 경로 {len(bad)}건, 경고 {len(warns)}건", bad + warns + det


def all_text_sources():
    src = []
    for fn in sorted(os.listdir(TEXT)):
        if fn.endswith(".json"): src.append((f"text/{fn}", rd(os.path.join(TEXT, fn))))
    for fn in ("cities.json", "concept_quiz.json", "goods.json", "routes.json"):
        src.append((f"data/{fn}", rd(os.path.join(DATA, fn))))
    return src


@check("B", "B2 자리표시자 짝·일관성")
def b_placeholders():
    bad, warns, det = [], [], []
    inv = {}
    for name, d in all_text_sources():
        for p, s in strings(d):
            o, c = s.count("{"), s.count("}")
            if o != c or re.search(r"\{[^{}]*\{|\}[^{}]*\}", s) and o != c:
                bad.append(f"{name} {p}: 중괄호 짝이 안 맞음 '{s[:60]}'")
            for ph in re.findall(r"\{(\w*)\}", s):
                if not ph: bad.append(f"{name} {p}: 빈 자리표시자 {{}}")
                inv.setdefault(ph, set()).add(name)
            for ph in re.findall(r"\$\{|%s|%d|\{\{", s): warns.append(f"{name} {p}: 다른 형식 자리표시자 '{ph}'")
    # 앱1·앱2 W21 같은 키 같은 자리표시자
    t1, t2 = app_text(1).get("W21", {}), app_text(2).get("W21", {})
    for k in sorted(set(t1) & set(t2)):
        a = sorted(re.findall(r"\{(\w+)\}", json.dumps(t1[k], ensure_ascii=False)))
        b = sorted(re.findall(r"\{(\w+)\}", json.dumps(t2[k], ensure_ascii=False)))
        if a != b: warns.append(f"W21.{k}: 앱1 자리표시자 {a} ≠ 앱2 {b}")
    # 코드가 자리표시자를 넘기는지(C.t(path, 대체, {…}))
    for app in ("1", "2"):
        t = app_text(app)
        for f in app_js(app):
            s = strip_js_comments(read_src(f))
            for m in re.finditer(r"\bt\(\s*[\"'](W\d+(?:\.[\w-]+)*)[\"']\s*,\s*(\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*'|null|\[\]|\{\})?\s*(,\s*\{)?", s):
                node, ok = tget(t, m.group(1))
                if ok and isinstance(node, str) and re.search(r"\{\w+\}", node) and not m.group(3):
                    warns.append(f"앱{app} {f}: '{m.group(1)}'에 자리표시자 {re.findall(r'{(\w+)}', node)}가 있는데 값 객체를 넘기지 않는 것 같음")
    det.append("자리표시자 목록: " + ", ".join(f"{{{k}}}({', '.join(sorted(v))})" for k, v in sorted(inv.items())))
    st = ST_FAIL if bad else ST_WARN if warns else ST_PASS
    return st, f"짝 오류 {len(bad)}, 경고 {len(warns)}, 자리표시자 종류 {len(inv)}", bad + warns + det


@check("B", "B3 이모지 0(글·데이터)")
def b_emoji():
    bad = []
    for name, d in all_text_sources():
        for p, s in strings(d):
            f = EMOJI_RE.findall(s)
            if f: bad.append(f"{name} {p}: {f} '{s[:40]}'")
    return (ST_FAIL if bad else ST_PASS), f"이모지 {len(bad)}건", bad


@check("B", "B4 느낌표 과다")
def b_bang():
    warns, det = [], []
    for name, d in all_text_sources():
        n_s = n_b = 0
        for p, s in strings(d):
            n_s += 1; k = s.count("!") + s.count("！")
            n_b += 1 if k else 0
            if k >= 2: warns.append(f"{name} {p}: 느낌표 {k}개 '{s[:50]}'")
        if n_b: det.append(f"{name}: 느낌표 있는 문자열 {n_b}/{n_s}")
        if n_s and n_b / n_s > 0.05: warns.append(f"{name}: 느낌표 있는 문자열 비율 {100 * n_b / n_s:.1f}% (5% 넘음)")
    tot = sum(int(re.search(r"(\d+)/", x).group(1)) for x in det) if det else 0
    return (ST_WARN if warns else ST_PASS), f"느낌표 있는 문자열 {tot}개, 과다 {len(warns)}건", warns + det


@check("B", "B5 실존 기업명 0(글·데이터·앱 코드 문자열)")
def b_company():
    bad = []
    for name, d in all_text_sources():
        for p, s in strings(d):
            for m in COMPANY_RE.finditer(s): bad.append(f"{name} {p}: '{m.group(0)}' — '{s[:50]}'")
    for f in sorted(set(app_js(1)) | set(app_js(2))):
        s = strip_js_comments(read_src(f))
        for lit in re.findall(r"\"((?:[^\"\\\n]|\\.)*)\"|'((?:[^'\\\n]|\\.)*)'", s):
            v = lit[0] or lit[1]
            if re.search(r"[가-힣]", v):
                for m in COMPANY_RE.finditer(v): bad.append(f"{f}: '{m.group(0)}' — '{v[:50]}'")
    return (ST_FAIL if bad else ST_PASS), f"기업명 {len(bad)}건", bad


# ================================================================ C 빌드
def build(tmp, label, args):
    out = os.path.join(tmp, label)
    if os.path.exists(out): shutil.rmtree(out)
    rc, log, secs = run([PY, os.path.join(B, "build.py"), *args, "--out", out], timeout=300)
    return out, rc, log, secs


@check("C", "C0 빌드 실행(cdnjs판 a1·a2, 재빌드, local-three판)")
def c_build(tmp, ctx):
    jobs = [("a1", ["--app", "1"]), ("a2", ["--app", "2"]), ("a1_again", ["--app", "1"]), ("a2_again", ["--app", "2"]),
            ("local_three", ["--app", "all", "--local-three"])]
    bad, warns, det = [], [], []
    ctx["builds"] = {}
    for label, args in jobs:
        out, rc, log, secs = build(tmp, label, args)
        ctx["builds"][label] = out
        det.append(f"{label}: 종료 코드 {rc}, {secs:.1f}s")
        if rc != 0: bad.append(f"{label} 빌드 실패: " + " / ".join(tail(log, 6)))
        for l in log.splitlines():
            if l.startswith("  ! "): warns.append(f"{label} 빌드 경고: {l[4:]}")
    st = ST_FAIL if bad else ST_WARN if warns else ST_PASS
    return st, f"빌드 {len(jobs) - len(bad)}/{len(jobs)} 성공, 빌드 경고 {len(warns)}", bad + warns + det


def split_script_chunks(html):
    """앱 <script> 본문에서 /* ==== path ==== */ 조각 → [(path, start, end)]."""
    ms = list(re.finditer(r"/\* ==== (\S+) ==== \*/", html))
    out = []
    for i, m in enumerate(ms):
        end = ms[i + 1].start() if i + 1 < len(ms) else html.find("</script>", m.end())
        out.append((m.group(1), m.end(), end))
    return out


def html_checks(path, app, cdn):
    bad, warns, det = [], [], []
    raw = open(path, "rb").read(); html = raw.decode("utf-8")
    det.append(f"{os.path.basename(path)} {len(raw) / 1048576:.2f}MB")
    if not html.lstrip("﻿").startswith("<!DOCTYPE html>"): bad.append("<!DOCTYPE html>로 시작하지 않음")
    tm = re.search(r"<title>([^<]*)</title>", html)
    if not tm or not tm.group(1).strip(): bad.append("<title> 없음")
    else: det.append(f"title '{tm.group(1).strip()}'")
    tags = re.findall(r"<script type=\"application/json\" id=\"(d-[\w-]+)\">(.*?)</script>", html, re.S)
    ids = [t[0] for t in tags]
    for tid, body in tags:
        try: json.loads(body)
        except Exception as e: bad.append(f"{tid} JSON 파싱 실패: {e}")
    need = ["d-map", "d-graph", "d-cities", "d-goods", "d-quiz", "d-routes", "d-text", "d-img"]
    miss = [t for t in need if t not in ids]
    if miss: bad.append(f"빠진 데이터 태그 {miss}")
    if len(ids) != len(set(ids)): bad.append(f"데이터 태그 중복 {ids}")
    det.append(f"데이터 태그 {ids}")
    if not cdn:
        return bad, warns, det
    # 앱 코드 부분(데이터 태그·data URI 제외)
    code = re.sub(r"<script type=\"application/json\" id=\"d-[\w-]+\">.*?</script>", "", html, flags=re.S)
    code = re.sub(r"data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+", "data:…", code)
    # 외부 URL
    load_ctx = re.compile(r"(?:src|href)\s*=\s*[\"'](https?:)?//([^/\"']+)|url\(\s*[\"']?(?:https?:)?//([^/\"')]+)|@import\s+[\"'](?:https?:)?//([^/\"']+)|fetch\(\s*[\"'`](?:https?:)?//([^/\"'`]+)", re.I)
    for m in load_ctx.finditer(code):
        host = next(g for g in m.groups()[1:] if g)
        if host not in ALLOWED_HOSTS: bad.append(f"외부에서 불러오는 주소 '{host}' (허용: cdnjs·Google Fonts)")
    others = set()
    for m in re.finditer(r"https?://[^\s\"'<>)`\\]+", code):
        u = m.group(0)
        host = re.match(r"https?://([^/:]+)", u).group(1)
        if host in ALLOWED_HOSTS or NS_URLS.match(u): continue
        others.add(u[:80])
    if others: warns.append(f"글·코드 속 다른 주소(불러오지는 않음) {sorted(others)[:8]}")
    hosts = sorted({re.match(r"https?://([^/:]+)", u).group(1) for u in re.findall(r"https?://[^\s\"'<>)`\\]+", code)})
    det.append(f"주소 호스트 {hosts}")
    # 기본 대화상자
    # 앱 JS 조각마다: 그 파일이 같은 이름 함수를 스스로 정의했으면(function confirm …) 맨이름 호출은 그 함수 → 제외.
    #   window./globalThis./self. 를 붙인 호출은 언제나 기본 대화상자.
    n_local = 0
    for (p, s0, e0) in split_script_chunks(html):
        js = strip_js_comments(html[s0:e0])
        local = set(re.findall(r"\bfunction\s+(alert|confirm|prompt)\s*\(", js)) | set(re.findall(r"\b(?:var|let|const)\s+(alert|confirm|prompt)\s*=", js))
        for m in re.finditer(r"(?<![\w.$])(window\s*\.\s*|globalThis\s*\.\s*|self\s*\.\s*)?(alert|confirm|prompt)\s*\(", js):
            pre = js[max(0, m.start() - 12):m.start()]
            if re.search(r"function\s*$", pre): continue
            if not m.group(1) and m.group(2) in local: n_local += 1; continue
            line = js[js.rfind("\n", 0, m.start()) + 1:js.find("\n", m.end())].strip()
            bad.append(f"{p}: 기본 대화상자 호출 '{line[:90]}'")
    det.append(f"alert/confirm/prompt: 기본 대화상자 호출 {sum(1 for x in bad if '기본 대화상자' in x)}곳 (파일 안 같은 이름 함수 호출 {n_local}곳은 제외)")
    # localStorage
    ls_ok = ls_try = 0
    for (p, s, e) in split_script_chunks(html):
        chunk = html[s:e]
        for m in re.finditer(r"\b(localStorage|sessionStorage)\b", chunk):
            if p.endswith("store.js"): ls_ok += 1; continue
            back = strip_js_comments(chunk[max(0, m.start() - 500):m.start()])
            line = chunk[chunk.rfind("\n", 0, m.start()) + 1:chunk.find("\n", m.end())].strip()
            if line.startswith("*") or line.startswith("//") or line.startswith("/*"): continue  # 주석 줄
            if re.search(r"\btry\s*\{", back) and back.count("{") > back.count("}") - 50:
                ls_try += 1; warns.append(f"{p}: {m.group(1)} 직접 접근(가까이 try 있음) '{line[:80]}'")
            else:
                bad.append(f"{p}: {m.group(1)} 직접 접근, try/catch 못 찾음 '{line[:80]}'")
    det.append(f"localStorage: store.js(safeStore) 안 {ls_ok}곳, 밖 try 안 {ls_try}곳")
    # 이모지(데이터 태그 제외한 코드·CSS·HTML)
    em = [(m.group(0), code[max(0, m.start() - 20):m.end() + 10].replace("\n", " ")) for m in EMOJI_RE.finditer(code)]
    for ch, ctx_ in em[:30]: bad.append(f"이모지·기호 U+{ord(ch[0]):04X} '{ch}' … {ctx_}")
    # 데이터 태그 쪽 이모지도(글은 B3에서 봤지만 합친 결과도)
    dtxt = "".join(b for _, b in tags if True)
    dem = EMOJI_RE.findall(re.sub(r"data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+", "", json.dumps(dtxt, ensure_ascii=False)))
    if dem: bad.append(f"데이터 태그 안 이모지 {sorted(set(dem))[:10]}")
    if len(raw) > SIZE_LIMIT: bad.append(f"크기 {len(raw) / 1048576:.2f}MB > 2.5MB")
    return bad, warns, det


@check("C", "C1 앱1 HTML(cdnjs판) 구조·URL·대화상자·저장·이모지·크기")
def c_html1(ctx):
    b, w, d = html_checks(os.path.join(ctx["builds"]["a1"], OUT_NAMES["1"]), "1", True)
    return (ST_FAIL if b else ST_WARN if w else ST_PASS), f"실패 {len(b)}, 경고 {len(w)} · {d[0]}", b + w + d


@check("C", "C2 앱2 HTML(cdnjs판) 구조·URL·대화상자·저장·이모지·크기")
def c_html2(ctx):
    b, w, d = html_checks(os.path.join(ctx["builds"]["a2"], OUT_NAMES["2"]), "2", True)
    return (ST_FAIL if b else ST_WARN if w else ST_PASS), f"실패 {len(b)}, 경고 {len(w)} · {d[0]}", b + w + d


@check("C", "C3 local-three판 구조·d-* JSON")
def c_html_lt(ctx):
    bad, det = [], []
    for app in ("1", "2"):
        p = os.path.join(ctx["builds"]["local_three"], OUT_NAMES[app])
        b, w, d = html_checks(p, app, False)
        bad += [f"앱{app}: {x}" for x in b]; det += [f"앱{app}: {x}" for x in d]
        if "three.js r128 (로컬 인라인" not in open(p, encoding="utf-8").read(): bad.append(f"앱{app}: three 인라인 표시 없음")
    return (ST_FAIL if bad else ST_PASS), f"실패 {len(bad)}", bad + det


@check("C", "C4 빌드 재현성(같은 소스 두 번 → 같은 바이트)")
def c_repro(ctx):
    bad, det = [], []
    for app in ("1", "2"):
        a = os.path.join(ctx["builds"][f"a{app}"], OUT_NAMES[app]); b = os.path.join(ctx["builds"][f"a{app}_again"], OUT_NAMES[app])
        ha, hb = sha(a), sha(b)
        det.append(f"앱{app}: {ha[:16]} / {hb[:16]}")
        if ha != hb: bad.append(f"앱{app}: 두 번 빌드 바이트가 달라요(빌드 사이에 소스가 바뀌었거나 빌드가 비결정적)")
    return (ST_FAIL if bad else ST_PASS), ("두 앱 모두 같음" if not bad else f"다름 {len(bad)}"), bad + det


@check("C", "C5 dist/ 현재본 ↔ 지금 소스 빌드")
def c_dist(ctx):
    warns, det = [], []
    pairs = [(os.path.join(DIST, OUT_NAMES[a]), os.path.join(ctx["builds"][f"a{a}"], OUT_NAMES[a]), f"cdnjs판 앱{a}") for a in ("1", "2")]
    pairs += [(os.path.join(DIST, "local_three", OUT_NAMES[a]), os.path.join(ctx["builds"]["local_three"], OUT_NAMES[a]), f"local-three판 앱{a}") for a in ("1", "2")]
    for d, t, label in pairs:
        if not os.path.exists(d): warns.append(f"{label}: dist에 없음 ({os.path.relpath(d, ROOT)})"); continue
        same = sha(d) == sha(t)
        age = time.strftime("%m-%d %H:%M", time.localtime(os.path.getmtime(d)))
        det.append(f"{label}: dist {age} {'같음' if same else '다름'}")
        if not same: warns.append(f"{label}: dist가 소스보다 오래됨(또는 다른 옵션으로 빌드됨) — dist {age}")
    return (ST_WARN if warns else ST_PASS), ("dist = 지금 소스" if not warns else f"다름·없음 {len(warns)}"), warns + det


# ================================================================ D 실행
def node_test(rel, args=(), timeout=900):
    return run([NODE, os.path.join(B, rel), *args], timeout=timeout, cwd=B)


@check("D", "D1 node tests/run_all.js (엔진 단위 시험)")
def d_run_all():
    rc, out, secs = node_test("tests/run_all.js", timeout=900)
    fails = [l for l in out.splitlines() if "  X" in l or "실패" in l or "Error" in l]
    summ = next((l for l in reversed(out.splitlines()) if "통과" in l or "실패한 파일" in l), "")
    heads = [l for l in out.splitlines() if l.startswith("[")]
    return (ST_PASS if rc == 0 else ST_FAIL), f"{summ or '종료 코드 ' + str(rc)} ({secs:.0f}s)", fails[:60] + heads[:30] + ([] if rc == 0 else tail(out, 30))


@check("D", "D2 node tests/a1_unit.js (앱1 규칙)")
def d_a1_unit():
    rc, out, secs = node_test("tests/a1_unit.js", timeout=600)
    fails = [l for l in out.splitlines() if "실패" in l]
    summ = next((l for l in reversed(out.splitlines()) if re.search(r"통과|pass|\d+\s*/\s*\d+", l)), f"종료 코드 {rc}")
    return (ST_PASS if rc == 0 and not [f for f in fails if f.strip().startswith("실패:")] else ST_FAIL), f"{summ.strip()[:120]} ({secs:.0f}s)", fails[:60] + tail(out, 10)


@check("D", "D3 node tests/net_sim.js (온라인 방·핫시트 모의)")
def d_net(quick):
    rc, out, secs = node_test("tests/net_sim.js", ["--quick"] if quick else [], timeout=900)
    fails = [l for l in out.splitlines() if re.search(r"실패|X |FAIL|Error", l)]
    summ = next((l for l in reversed(out.splitlines()) if re.search(r"통과|실패|결과", l)), f"종료 코드 {rc}")
    return (ST_PASS if rc == 0 else ST_FAIL), f"{summ.strip()[:120]} ({secs:.0f}s{', --quick' if quick else ''})", fails[:40] + tail(out, 20)


@check("D", "D4 node tests/sim.js (AI 4좌석 자동 대국)")
def d_sim(quick, ctx):
    args = ["--games", "3", "--mode", "quick"] if quick else ["--games", "10"]
    rc, out, secs = node_test("tests/sim.js", args, timeout=1800)
    m = re.search(r"^\{.*?^\}", out, re.S | re.M)
    res = json.loads(m.group(0)) if m else None
    ctx["sim"] = res
    if not res: return ST_FAIL, f"결과 JSON 없음(종료 코드 {rc}, {secs:.0f}s)", tail(out, 30)
    det = [f"판 {res['games']}·오류 {res['errors']}·승리 {res['wins']}·종류 {res['types']}",
           f"평균 {res['avgTurn']}턴(최소 {res['minTurn']}, 최대 {res['maxTurn']}) · AI 한 턴 평균 {res['aiMsAvg']}ms, p95 {res['aiMsP95']}ms, 최대 {res['aiMsMax']}ms",
           f"결정성 {res.get('det')}"]
    det += [l for l in out.splitlines() if l.startswith("  ") and "승" in l]
    bad = res["errors"] > 0 or rc != 0
    st = ST_FAIL if bad else ST_WARN if res["aiMsMax"] > 2000 else ST_PASS
    return st, f"{' '.join(args)}: {res['games']}판, 오류 {res['errors']}, 평균 {res['avgTurn']}턴 ({secs:.0f}s)", det + (tail(out, 20) if bad else [])


A1_WRAP = r"""
import importlib.util, sys, asyncio, os
spec = importlib.util.spec_from_file_location("a1_e2e", sys.argv[1]); m = importlib.util.module_from_spec(spec)
sys.argv = [sys.argv[1]] + sys.argv[3:]
spec.loader.exec_module(m)
m.SHOTS = os.environ["A1_SHOTS_OVERRIDE"]
asyncio.run(m.main())
"""


def e2e_report_files(shots):
    out = {}
    if os.path.isdir(shots):
        for f in os.listdir(shots):
            if f.startswith("e2e_report") and f.endswith(".json"):
                try: out[f] = rd(os.path.join(shots, f))
                except Exception: pass
    return out


@check("D", "D5 a1_e2e.py (앱1 끝까지, local-three판)")
def d_a1_e2e(tmp, ctx, quick, skip):
    if skip: return ST_SKIP, "--skip-e2e", []
    dist = os.path.join(ctx["builds"]["local_three"], OUT_NAMES["1"]); shots = os.path.join(tmp, "shots_a1")
    if os.path.exists(shots): shutil.rmtree(shots)
    os.makedirs(shots)
    args = ["--only", "1366"] if quick else []
    rc, out, secs = run([PY, "-c", A1_WRAP, os.path.join(B, "tests", "a1_e2e.py"), "--", *args],
                        env={"A1_DIST": dist, "A1_SHOTS_OVERRIDE": shots}, timeout=2400)
    det = [l for l in out.splitlines() if l.startswith("== ") or l.strip().startswith(("오류:", "글자 대비", "결과:", "첫 화면"))]
    reps = e2e_report_files(shots)
    for f, r in reps.items():
        for x in (r if isinstance(r, list) else [r]):
            det.append(f"{f} {x.get('viewport')}: 오류 {len(x.get('errors', []))}, 대화상자 {x.get('native_dialogs')}, 복원 {x.get('restored')}, "
                       f"외부 요청 {x.get('external_requests')}, 대비 미달 {len(x.get('contrast_fail', []))}")
    det.append(f"스크린샷: {shots}")
    return (ST_PASS if rc == 0 else ST_FAIL), f"종료 코드 {rc} ({secs:.0f}s{', 1366만' if quick else ''})", det + ([] if rc == 0 else tail(out, 25))


@check("D", "D6 a2_e2e.py (앱2 끝까지, local-three판)")
def d_a2_e2e(tmp, ctx, quick, skip):
    if skip: return ST_SKIP, "--skip-e2e", []
    dist = os.path.join(ctx["builds"]["local_three"], OUT_NAMES["2"]); shots = os.path.join(tmp, "shots_a2")
    if os.path.exists(shots): shutil.rmtree(shots)
    os.makedirs(shots)
    args = ["--only", "1366"] if quick else []
    rc, out, secs = run([PY, os.path.join(B, "tests", "a2_e2e.py"), *args], env={"A2_DIST": dist, "A2_SHOTS": shots}, timeout=3600)
    det = [l for l in out.splitlines() if l.startswith("== ") or l.strip().startswith(("!", "실패")) or re.match(r"\s+\[\w+\] 글자 대비", l)][:60]
    for f, r in e2e_report_files(shots).items():
        det.append(f"{f}: 오류 {len(r.get('errors', []))}, 대화상자 {len(r.get('dialogs', []))}, 대비 미달 {len(r.get('contrast_fail', []))}, "
                   f"AI 대기 최대 {max(r.get('ai_wait_ms') or [0])}ms")
    det.append(f"스크린샷: {shots}")
    return (ST_PASS if rc == 0 else ST_FAIL), f"종료 코드 {rc} ({secs:.0f}s{', 1366만' if quick else ''})", det + ([] if rc == 0 else tail(out, 25))


# ================================================================ E 결정성·저장
@check("E", "E1 앱2 결정성(같은 시드 두 번·행동 재생·저장/불러오기)")
def e_det(ctx):
    res = ctx.get("sim")
    if not res: return ST_SKIP, "sim.js 결과가 없어 판단 못 함", []
    det = res.get("det") or {}
    if det.get("error"): return ST_FAIL, f"결정성 검사 예외: {det['error']}", [json.dumps(det, ensure_ascii=False)]
    ok = det.get("sameSeed") and det.get("replay") and det.get("saveLoad")
    return (ST_PASS if ok else ST_FAIL), (f"같은 시드 {det.get('sameSeed')} · 행동 {det.get('actions')}개 재생 {det.get('replay')} · "
                                          f"저장/불러오기 {det.get('saveLoad')} (저장 {det.get('saveKB')}KB) — sim.js 시드 7 인용"), [json.dumps(det, ensure_ascii=False)]


@check("E", "E2 저장 형식 버전 필드")
def e_save():
    bad, det = [], []
    eng = engine_info()
    if "_error" in eng: bad.append("엔진을 불러오지 못함: " + " / ".join(eng["_error"]))
    else:
        sv = eng["save"]; det.append(f"앱2 E.save(): fmt={sv['fmt']} v={sv['v']} dataSig={'있음' if sv['dataSig'] else '없음'} 필드 {sv['keys']}")
        if sv["v"] is None or sv["v"] != eng["SAVE_VERSION"]: bad.append(f"앱2 저장 v {sv['v']} ≠ SAVE_VERSION {eng['SAVE_VERSION']}")
        if not sv["fmt"]: bad.append("앱2 저장 fmt 없음")
        st_src = read_src("app2/js/engine/state.js")
        if not re.search(r"obj\.v\s*!==\s*RU\.SAVE_VERSION", st_src): bad.append("앱2 load()가 버전을 확인하지 않는 것 같음")
        else: det.append("앱2 load(): v ≠ SAVE_VERSION이면 why:'version'으로 거절")
    a1 = read_src("app1/js/a1_state.js")
    mv = re.search(r"\bv:\s*(\d+)", a1); mc = re.search(r"S\.v\s*!==\s*(\d+)", a1)
    if not mv: bad.append("앱1 새 상태에 v 필드 없음")
    elif not mc: bad.append("앱1 불러오기에서 v 확인 없음")
    elif mv.group(1) != mc.group(1): bad.append(f"앱1 저장 v {mv.group(1)} ≠ 불러오기 확인 v {mc.group(1)}")
    else: det.append(f"앱1 a1_state: 새 상태 v:{mv.group(1)}, 불러오기에서 S.v !== {mc.group(1)}이면 버림")
    return (ST_FAIL if bad else ST_PASS), ("두 앱 모두 버전 필드·확인 있음" if not bad else f"문제 {len(bad)}"), bad + det


# ================================================================ 보고서
def write_reports(out_dir, meta):
    js = {"meta": meta, "counts": {s: R.count(s) for s in (ST_PASS, ST_WARN, ST_FAIL, ST_SKIP)}, "items": R.items}
    with open(os.path.join(out_dir, "05_integrity_report.json"), "w", encoding="utf-8") as f:
        json.dump(js, f, ensure_ascii=False, indent=1)
    c = js["counts"]
    L = ["# 05 무결성 검사 보고서", "",
         f"- 실행: {meta['started']} · 걸린 시간 {meta['seconds'] / 60:.1f}분 · 옵션 {meta['options']}",
         f"- 결과: 통과 {c[ST_PASS]} · 경고 {c[ST_WARN]} · 실패 {c[ST_FAIL]} · 건너뜀 {c[ST_SKIP]}",
         f"- 산출물: {meta['tmp']} (빌드·사본·스크린샷). 소스·dist는 고치지 않음.",
         "- 다시 돌리기: `python3 scripts/integrity_check.py [--quick] [--skip-e2e]`", "",
         "| 묶음 | 항목 | 결과 | 요약 | 초 |", "|---|---|---|---|---|"]
    for it in R.items:
        L.append(f"| {it['section']} | {it['name']} | **{it['status']}** | {it['summary'].replace('|', '/')} | {it['seconds'] or ''} |")
    for st in (ST_FAIL, ST_WARN):
        sel = [i for i in R.items if i["status"] == st]
        L += ["", f"## {st} 상세", ""]
        if not sel: L.append("없음")
        for it in sel:
            L += [f"### {it['section']} {it['name']}", f"{it['summary']}", ""]
            L += [f"- {d}".replace("\n", " ") for d in it["details"][:60]]
            if len(it["details"]) > 60: L.append(f"- … 외 {len(it['details']) - 60}줄(JSON 보고서에 있음)")
            L.append("")
    L += ["", "## 통과 항목 근거", ""]
    for it in R.items:
        if it["status"] == ST_PASS:
            L.append(f"- **{it['section']} {it['name']}**: " + " · ".join(it["details"][:6]).replace("\n", " "))
    with open(os.path.join(out_dir, "05_integrity_report.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")


def main(argv=None):
    ap = argparse.ArgumentParser(description="두 앱 무결성 검사")
    ap.add_argument("--skip-e2e", action="store_true", help="Playwright e2e 두 개를 건너뜀")
    ap.add_argument("--quick", action="store_true", help="짧게: sim 3판(빠른 판), net_sim --quick, e2e는 1366 한 크기")
    ap.add_argument("--tmp", default="/tmp/integrity", help="빌드·사본·스크린샷 폴더")
    ap.add_argument("--out-dir", default=ROOT, help="보고서(05_integrity_report.md/json) 폴더")
    a = ap.parse_args(argv)
    os.makedirs(a.tmp, exist_ok=True)
    t0 = time.time(); started = time.strftime("%Y-%m-%d %H:%M:%S")
    ctx = {}
    print(f"[integrity] 시작 {started} · tmp={a.tmp}", flush=True)
    print("== A 데이터"); a_validate(a.tmp); a_merge(a.tmp, ctx); a_derive(a.tmp, ctx); a_keys(ctx); a_refs(ctx); a_quiz(); a_images()
    print("== B 글"); b_refs(); b_placeholders(); b_emoji(); b_bang(); b_company()
    print("== C 빌드"); c_build(a.tmp, ctx)
    if ctx.get("builds"):
        c_html1(ctx); c_html2(ctx); c_html_lt(ctx); c_repro(ctx); c_dist(ctx)
    print("== D 실행"); d_run_all(); d_a1_unit(); d_net(a.quick); d_sim(a.quick, ctx)
    d_a1_e2e(a.tmp, ctx, a.quick, a.skip_e2e); d_a2_e2e(a.tmp, ctx, a.quick, a.skip_e2e)
    print("== E 결정성·저장"); e_det(ctx); e_save()
    secs = time.time() - t0
    opts = " ".join(x for x, on in (("--quick", a.quick), ("--skip-e2e", a.skip_e2e)) if on) or "(기본: 전부)"
    write_reports(a.out_dir, {"started": started, "seconds": round(secs, 1), "options": opts, "tmp": a.tmp})
    c = {s: R.count(s) for s in (ST_PASS, ST_WARN, ST_FAIL, ST_SKIP)}
    print(f"\n[integrity] 통과 {c[ST_PASS]} · 경고 {c[ST_WARN]} · 실패 {c[ST_FAIL]} · 건너뜀 {c[ST_SKIP]} · {secs:.0f}s")
    print(f"[integrity] 보고서 → {os.path.join(a.out_dir, '05_integrity_report.md')} (+ .json)")
    return 1 if c[ST_FAIL] else 0


if __name__ == "__main__":
    sys.exit(main())
