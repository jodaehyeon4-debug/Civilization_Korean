#!/usr/bin/env python3
"""validate_data.py — SCHEMA.md 10장 자동 검사.

검사 대상(있는 것만): bundles/{A..F}.json 또는 cities.json, goods.json, enums.json,
concept_quiz.json, routes.json, graph.json(sea·coast 대조, 균형 표).

사용:
  python3 scripts/validate_data.py                      # 기본: 02_build/data
  python3 scripts/validate_data.py --source cities      # cities.json을 검사(기본 auto: bundles가 있으면 bundles)
  python3 scripts/validate_data.py --data DIR --bundles DIR --check-out PATH
  python3 scripts/validate_data.py --quiet              # 경고는 개수만
종료 코드: 오류 0개면 0, 오류가 있으면 1.

merge_cities.py가 이 파일의 load_ctx / check_city / check_collection을 가져다 쓴다.
"""
import argparse, json, os, re, sys
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "02_build", "data")

BUNDLES = {"A": ["11", "23", "31"], "B": ["32"], "C": ["25", "29", "33", "34"],
           "D": ["24", "35", "36"], "E": ["22", "37"], "F": ["21", "26", "38", "39"]}
PREFIX2BUNDLE = {p: b for b, ps in BUNDLES.items() for p in ps}
METRO = {"21-부산", "22-대구", "23-인천", "25-대전", "26-울산"}
# 2026-07-01 광주광역시(24)·전라남도(36) → 전남광주통합특별시. key 앞자리는 옛 코드 그대로(두 앱이 key를 씀),
# 시·도 이름만 바뀐다. "24-광주"는 통합특별시의 옛 광주광역시 5개 구 지역이라 kind = 특별시.
TONGHAP = "전남광주통합특별시"
SIDO_BY_CODE = {"11": "서울특별시", "21": "부산광역시", "22": "대구광역시", "23": "인천광역시", "24": TONGHAP,
                "25": "대전광역시", "26": "울산광역시", "29": "세종특별자치시", "31": "경기도", "32": "강원특별자치도",
                "33": "충청북도", "34": "충청남도", "35": "전북특별자치도", "36": TONGHAP, "37": "경상북도",
                "38": "경상남도", "39": "제주특별자치도"}
SIDO_COUNT = 16

CITY_FIELDS = ["key", "name", "full", "sido", "kind", "nickname", "popClass", "landform", "rivers",
               "sea", "climateZone", "rainClass", "snowy", "industry", "goods", "goodsExtra",
               "sights", "heritage", "festival", "science", "transport", "story", "whyHere",
               "quiz", "adjust", "check", "checkNote"]
OPTIONAL = {"whyHere", "adjust"}
EXTRA_OK = {"id", "game"}
GAME_KEYS = ["food", "prod", "gold", "cult", "sci"]

# 이모지(오류) / 기호(경고) 범위
EMOJI_RE = re.compile("[\U0001F000-\U0001FAFF☀-➿️‍⃣\U000E0020-\U000E007F]")
SYMBOL_RE = re.compile("[←-⇿⌀-⏿■-◿⬀-⯿✀-➿①-⓿]")
COMPANY_WORDS = ["삼성", "현대", "LG", "SK", "포스코", "POSCO", "한화", "롯데", "기아", "대우", "두산",
                 "효성", "GS", "CJ", "카카오", "네이버", "셀트리온", "하이닉스", "KAI", "한국항공우주산업"]


class Rep:
    def __init__(self):
        self.errors, self.warns, self.infos = [], [], []

    def err(self, where, msg): self.errors.append(f"{where}: {msg}")
    def warn(self, where, msg): self.warns.append(f"{where}: {msg}")
    def info(self, where, msg): self.infos.append(f"{where}: {msg}")


def load_json(path, rep=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except json.JSONDecodeError as e:
        if rep: rep.err(os.path.basename(path), f"JSON 형식 오류 {e.lineno}행 {e.colno}열: {e.msg}")
        return None


def load_ctx(data_dir=DATA, rep=None):
    rep = rep or Rep()
    hexd = load_json(os.path.join(data_dir, "korea_hex.json"), rep)
    units = {u["key"]: u for u in hexd["units"]}
    ctx = {"data": data_dir, "units": units, "unit_list": hexd["units"]}
    p = os.path.join(data_dir, "enums.json")
    ctx["enums"] = load_json(p, rep) if os.path.exists(p) else None
    if ctx["enums"] is None: rep.err("enums.json", "없음 — 열거값 검사를 할 수 없어요")
    p = os.path.join(data_dir, "goods.json")
    ctx["goods"] = load_json(p, rep) if os.path.exists(p) else None
    if ctx["goods"] is None: rep.err("goods.json", "없음 — goods 참조 검사를 할 수 없어요")
    ctx["goods_by_id"] = {g["id"]: g for g in (ctx["goods"] or [])}
    for name in ("graph", "routes", "concept_quiz"):
        p = os.path.join(data_dir, name + ".json")
        ctx[name] = load_json(p, rep) if os.path.exists(p) else None
    return ctx


# ---------- 공통 도우미 ----------
def walk_strings(obj, path=""):
    if isinstance(obj, str):
        yield path, obj
    elif isinstance(obj, list):
        for i, v in enumerate(obj): yield from walk_strings(v, f"{path}[{i}]")
    elif isinstance(obj, dict):
        for k, v in obj.items(): yield from walk_strings(v, f"{path}.{k}" if path else k)


def check_glyphs(obj, where, rep, skip=("key",)):
    for p, s in walk_strings(obj):
        if p in skip: continue
        if EMOJI_RE.search(s): rep.err(where, f"{p} 이모지 금지: {EMOJI_RE.findall(s)}")
        if SYMBOL_RE.search(s): rep.warn(where, f"{p} 기호 문자 확인: {SYMBOL_RE.findall(s)}")
        if "!" in s or "！" in s: rep.err(where, f"{p} 느낌표 금지")
        if "…" in s or "..." in s: rep.err(where, f"{p} 말줄임표 금지")
        if '"' in s or "“" in s or "”" in s: rep.err(where, f"{p} 큰따옴표 금지(「」나 작은따옴표로)")
        for w in COMPANY_WORDS:
            if w in s: rep.warn(where, f"{p} 기업 이름처럼 보이는 낱말 '{w}'")


def is_int(v): return isinstance(v, int) and not isinstance(v, bool)


def str_len(v, lo, hi, where, field, rep, nullable=False):
    if v is None:
        if not nullable: rep.err(where, f"{field} 비어 있음(null 불가)")
        return
    if not isinstance(v, str): rep.err(where, f"{field} 문자열이어야 해요"); return
    n = len(v)
    if n < lo or n > hi: rep.err(where, f"{field} 글자 수 {n}자(허용 {lo}~{hi}): {v}")


def list_of(v, lo, hi, where, field, rep, allowed=None, kind=str):
    if not isinstance(v, list): rep.err(where, f"{field} 배열이어야 해요"); return []
    if not (lo <= len(v) <= hi): rep.err(where, f"{field} 개수 {len(v)}(허용 {lo}~{hi})")
    for x in v:
        if not isinstance(x, kind): rep.err(where, f"{field} 원소 형식 오류: {x!r}")
        elif allowed is not None and x not in allowed: rep.err(where, f"{field} 열거값 아님: {x}")
    dup = [x for x, c in Counter(map(json.dumps, v)).items() if c > 1]
    if dup: rep.err(where, f"{field} 중복: {dup}")
    return v


def name_stem(name):
    return re.sub(r"(특별자치시|특별시|광역시|시|군)$", "", name)


def expected_kind(key, name):
    if key == "11-서울": return "특별시"
    if key == "29-세종": return "특별자치시"
    if key == "24-광주": return "특별시"
    if key in METRO: return "광역시"
    if name.endswith("군"): return "군"
    if name.endswith("시"): return "시"
    return None


# ---------- 고을 레코드 ----------
def _fill_defaults(rec, u):
    nm = (u or {}).get("name", rec.get("name") or "")
    q = lambda t: {"type": t, "q": nm + " 문항", "choices": ["가", "나", "다"], "answer": 0, "explain": "기본값"}
    return {"name": nm, "sido": (u or {}).get("sido"), "kind": expected_kind(rec.get("key", ""), nm) or "시",
            "full": nm or "-", "nickname": "-", "popClass": 1, "landform": ["평야"], "rivers": [], "sea": None,
            "climateZone": "중부내륙", "rainClass": 2, "snowy": False, "industry": ["관광"], "goods": [],
            "goodsExtra": [], "sights": [{"name": "가", "kind": "산"}, {"name": "나", "kind": "산"}],
            "heritage": [], "festival": None, "science": [], "transport": [], "story": "가" * 100,
            "quiz": [q("goods"), q("place"), q("geo")], "check": False, "checkNote": ""}


def check_quiz(q, i, where, rep, name):
    w = f"{where} quiz[{i}]"
    if not isinstance(q, dict): rep.err(w, "객체가 아님"); return
    extra = set(q) - {"type", "q", "choices", "answer", "explain"}
    if extra: rep.warn(w, f"모르는 필드 {sorted(extra)}")
    if q.get("type") not in ("goods", "place", "geo"): rep.err(w, f"type 열거값 아님: {q.get('type')}")
    str_len(q.get("q"), 1, 40, w, "q", rep)
    str_len(q.get("explain"), 1, 50, w, "explain", rep)
    ch = q.get("choices")
    if not isinstance(ch, list) or len(ch) != 3: rep.err(w, "choices는 정확히 3개")
    else:
        for c in ch: str_len(c, 1, 14, w, "choice", rep)
        if len(set(map(str, ch))) != 3: rep.err(w, f"보기 중복: {ch}")
        for c in ch:
            if isinstance(c, str) and re.search(r"모두 (정답|맞)|정답 없음|정답이 없", c): rep.err(w, f"금지 보기: {c}")
    a = q.get("answer")
    if not is_int(a) or a not in (0, 1, 2): rep.err(w, f"answer는 0·1·2: {a!r}")
    if isinstance(q.get("q"), str) and name and name not in q["q"] and name_stem(name) not in q["q"]:
        rep.warn(w, f"질문에 고을 이름({name})이 없어요")
    if isinstance(q.get("explain"), str) and q["explain"].startswith("정답은"):
        rep.warn(w, "해설이 '정답은 ○○'로 시작해요 — 까닭을 쓰기")


def check_city(rec, ctx, rep, bundle=None):
    """레코드 하나 검사. 반환: key 또는 None."""
    if not isinstance(rec, dict): rep.err(f"[{bundle}]", f"레코드가 객체가 아님: {str(rec)[:40]}"); return None
    key = rec.get("key")
    where = f"[{bundle or '-'}] {key}"
    units, E = ctx["units"], ctx["enums"] or {}
    if key not in units:
        rep.err(where, "key가 korea_hex.json units에 없어요(한 글자도 다르면 안 됨)"); u = None
    else:
        u = units[key]
        if bundle and PREFIX2BUNDLE.get(key[:2]) != bundle:
            rep.err(where, f"이 key는 묶음 {PREFIX2BUNDLE.get(key[:2])} 소속이에요")
    miss = [f for f in CITY_FIELDS if f not in rec and f not in OPTIONAL]
    if miss: rep.err(where, f"필수 필드 없음: {', '.join(miss)}")
    if "key" not in rec: return None
    if miss: rec = {**_fill_defaults(rec, u), **rec}  # 빠진 필드로 오류가 되풀이되지 않게(이미 보고함)
    extra = set(rec) - set(CITY_FIELDS) - EXTRA_OK
    if extra: rep.warn(where, f"모르는 필드 {sorted(extra)}")
    if u:
        if rec.get("name") != u["name"]: rep.err(where, f"name '{rec.get('name')}' ≠ units '{u['name']}'")
        if rec.get("sido") != u["sido"]: rep.err(where, f"sido '{rec.get('sido')}' ≠ units '{u['sido']}'")
        ek = expected_kind(key, u["name"])
        if ek and rec.get("kind") != ek: rep.err(where, f"kind '{rec.get('kind')}' (예상 {ek})")
    if rec.get("kind") not in E.get("kind", []): rep.err(where, f"kind 열거값 아님: {rec.get('kind')}")
    str_len(rec.get("full"), 1, 30, where, "full", rep)
    str_len(rec.get("nickname"), 1, 16, where, "nickname", rep)
    pc = rec.get("popClass")
    if not is_int(pc) or not 1 <= pc <= 6: rep.err(where, f"popClass 1~6 정수: {pc!r}")
    list_of(rec.get("landform"), 1, 3, where, "landform", rep, E.get("landform"))
    rv = list_of(rec.get("rivers"), 0, 2, where, "rivers", rep)
    for r in rv:
        if isinstance(r, str) and r not in E.get("riversKnown", []): rep.warn(where, f"rivers 목록 밖 강 이름: {r}")
    if rec.get("sea") not in E.get("sea", ["서해", "남해", "동해", None]): rep.err(where, f"sea 열거값 아님: {rec.get('sea')!r}")
    if rec.get("climateZone") not in E.get("climateZone", []): rep.err(where, f"climateZone 열거값 아님: {rec.get('climateZone')}")
    rc = rec.get("rainClass")
    if not is_int(rc) or rc not in (1, 2, 3): rep.err(where, f"rainClass 1~3: {rc!r}")
    if not isinstance(rec.get("snowy"), bool): rep.err(where, "snowy는 true/false")
    list_of(rec.get("industry"), 1, 5, where, "industry", rep, E.get("industry"))
    list_of(rec.get("goods"), 0, 3, where, "goods", rep, set(ctx["goods_by_id"]) if ctx["goods"] else None)
    for x in list_of(rec.get("goodsExtra"), 0, 3, where, "goodsExtra", rep):
        if isinstance(x, str) and len(x) > 20: rep.warn(where, f"goodsExtra가 길어요({len(x)}자): {x}")
    sights = rec.get("sights")
    if not isinstance(sights, list) or not 2 <= len(sights) <= 3: rep.err(where, "sights 2~3개")
    for s in sights if isinstance(sights, list) else []:
        if not isinstance(s, dict): rep.err(where, f"sights 원소 객체 아님: {s!r}"); continue
        str_len(s.get("name"), 1, 14, where, "sights.name", rep)
        if s.get("kind") not in E.get("sightKind", []): rep.err(where, f"sights.kind 열거값 아님: {s.get('kind')}")
    if isinstance(sights, list):
        nm = [s.get("name") for s in sights if isinstance(s, dict)]
        if len(set(nm)) != len(nm): rep.err(where, f"sights 이름 중복 {nm}")
    her = rec.get("heritage")
    if not isinstance(her, list) or len(her) > 2: rep.err(where, "heritage 0~2개 배열")
    for h in her if isinstance(her, list) else []:
        if not isinstance(h, dict): rep.err(where, f"heritage 원소 객체 아님: {h!r}"); continue
        str_len(h.get("name"), 1, 20, where, "heritage.name", rep)
        if not isinstance(h.get("unesco"), bool): rep.err(where, "heritage.unesco는 true/false")
    str_len(rec.get("festival"), 1, 16, where, "festival", rep, nullable=True)
    list_of(rec.get("science"), 0, 2, where, "science", rep)
    tr = list_of(rec.get("transport"), 0, 4, where, "transport", rep, E.get("transport"))
    if "island" in tr and "bridge" in tr: rep.warn(where, "transport에 island와 bridge가 함께 있어요")
    str_len(rec.get("story"), 80, 160, where, "story", rep)
    if "whyHere" in rec: str_len(rec.get("whyHere"), 1, 60, where, "whyHere", rep, nullable=True)
    adj = rec.get("adjust")
    if adj is not None:
        if not isinstance(adj, dict): rep.err(where, "adjust는 객체 또는 null")
        else:
            if not isinstance(adj.get("reason"), str) or not adj.get("reason"): rep.err(where, "adjust.reason 필수")
            for k, v in adj.items():
                if k == "reason": continue
                if k not in GAME_KEYS: rep.err(where, f"adjust 모르는 항목 {k}")
                elif v not in (-1, 1) or not is_int(v): rep.err(where, f"adjust.{k}는 +1 또는 -1")
    qz = rec.get("quiz")
    if not isinstance(qz, list) or len(qz) != 3: rep.err(where, "quiz는 정확히 3개")
    else:
        for i, q in enumerate(qz): check_quiz(q, i, where, rep, rec.get("name"))
        types = [q.get("type") for q in qz if isinstance(q, dict)]
        if sorted(types) != ["geo", "goods", "place"]: rep.err(where, f"quiz type은 goods·place·geo 하나씩: {types}")
    if not isinstance(rec.get("check"), bool): rep.err(where, "check는 true/false")
    cn = rec.get("checkNote")
    if not isinstance(cn, str): rep.err(where, "checkNote는 문자열")
    elif rec.get("check") is True and not cn.strip(): rep.warn(where, "check가 참인데 checkNote가 비어 있어요")
    elif rec.get("check") is False and cn.strip(): rep.warn(where, "check가 거짓인데 checkNote가 있어요")
    if "game" in rec: check_game(rec["game"], where, rep)
    check_glyphs(rec, where, rep)
    return key


def check_game(g, where, rep):
    if not isinstance(g, dict): rep.err(where, "game 블록이 객체가 아님"); return
    for k in GAME_KEYS:
        v = g.get(k)
        if not is_int(v) or not 0 <= v <= 9: rep.err(where, f"game.{k}는 0~9 정수: {v!r}")
    why = g.get("why")
    if not isinstance(why, dict) or set(why) != set(GAME_KEYS): rep.err(where, "game.why는 food~sci 다섯 배열")


# ---------- 3.4 기후 규칙 ----------
YEONGDONG = {"32-고성군", "32-속초시", "32-양양군", "32-강릉시", "32-동해시", "32-삼척시"}
DONGHAE = {"37-울진군", "37-영덕군", "37-포항시", "37-경주시", "26-울산", "26-울주군", "37-울릉군"}
NAMBU_N = {"37-영주시", "37-봉화군", "37-문경시", "37-예천군", "37-안동시",
           "38-거창군", "38-함양군", "38-산청군", "38-합천군", "24-광주"}
YEONGNAM = {"22-대구", "22-군위군", "22-달성군", "37-구미시", "37-김천시", "37-칠곡군", "37-성주군",
            "37-고령군", "37-의성군", "37-영천시", "37-경산시", "37-청도군", "38-창녕군", "38-밀양시"}
RAIN3_EXTRA = {"32-강릉시", "31-가평군", "31-양평군", "32-춘천시", "32-홍천군", "32-화천군", "32-인제군", "32-철원군"}
SNOWY = YEONGDONG | {"37-울릉군", "32-평창군", "35-고창군", "35-부안군", "35-정읍시", "35-김제시",
                     "36-영광군", "36-장성군"}
ZONE_BY_PREFIX = {"11": {"중부내륙"}, "23": {"서해안"}, "31": {"중부내륙", "서해안"}, "32": {"중부내륙"},
                  "33": {"중부내륙"}, "34": {"서해안", "중부내륙", "남부내륙"}, "25": {"중부내륙", "남부내륙"},
                  "29": {"중부내륙", "남부내륙"}, "35": {"서해안", "남부내륙"}, "36": {"서해안", "남해안", "남부내륙"},
                  "24": {"남부내륙"}, "21": {"남해안"}, "22": {"영남내륙"}, "26": {"동해안"},
                  "37": {"남부내륙", "영남내륙"}, "38": {"남해안", "남부내륙", "영남내륙"}, "39": {"제주"}}


def expected_zone(key):
    if key in YEONGDONG: return {"영동"}
    if key in DONGHAE: return {"동해안"}
    if key in NAMBU_N: return {"남부내륙"}
    if key in YEONGNAM: return {"영남내륙"}
    if key == "37-상주시": return {"영남내륙", "남부내륙"}
    return ZONE_BY_PREFIX.get(key[:2], set())


def check_climate(rec, rep):
    k, z, where = rec.get("key"), rec.get("climateZone"), f"{rec.get('key')}"
    ez = expected_zone(k or "")
    if ez and z not in ez: rep.warn(where, f"climateZone '{z}' — 3.4 표 예상 {sorted(ez)}")
    zsea = {"서해안": "서해", "남해안": "남해", "영동": "동해", "동해안": "동해"}
    if z in zsea and rec.get("sea") not in (zsea[z], None) and k != "37-울릉군":
        rep.warn(where, f"climateZone '{z}'인데 sea '{rec.get('sea')}'")
    if z in ("서해안", "남해안", "영동", "동해안") and rec.get("sea") is None:
        rep.warn(where, f"climateZone '{z}'(해안 구역)인데 sea가 null")
    rc = rec.get("rainClass")
    if z == "영남내륙" and rc != 1: rep.warn(where, f"영남내륙은 rainClass 1 예상(지금 {rc})")
    elif (z in ("남해안", "제주") or k in RAIN3_EXTRA) and rc != 3: rep.warn(where, f"rainClass 3 예상(지금 {rc})")
    elif rc == 3 and not (z in ("남해안", "제주", "영동") or k in RAIN3_EXTRA):
        rep.warn(where, "rainClass 3 — 3.4 목록 밖(표의 '등'에 해당하면 괜찮음)")
    elif rc == 1 and z != "영남내륙": rep.warn(where, "rainClass 1 — 영남내륙이 아닌데 적은 편")
    sn = rec.get("snowy")
    if k in SNOWY and sn is not True: rep.warn(where, "snowy 참 예상(3.4)")
    if k not in SNOWY and sn is True: rep.warn(where, "snowy 참 — 3.4 목록 밖(표의 '등'에 해당하면 괜찮음)")


# ---------- graph 도우미 ----------
def graph_coast(graph, uid):
    """반환 (해안 여부, 접한 바다 집합 또는 None). graph.coast[i]=0/1, graph.seas[i]=['동','남'] 형식."""
    try:
        c = graph["coast"][uid]
    except (KeyError, IndexError, TypeError):
        return None, None
    seas = None
    try:
        seas = {x if x.endswith("해") else x + "해" for x in graph["seas"][uid]}
    except (KeyError, IndexError, TypeError):
        pass
    return bool(c), seas


def graph_neighbors(graph, n):
    nb = [set() for _ in range(n)]
    for i, l in enumerate(graph.get("land") or []):
        for j in l: nb[i].add(j); nb[j].add(i)
    for p in graph.get("strait") or []:
        a, b = (p[0], p[1]) if isinstance(p, (list, tuple)) else (p.get("a"), p.get("b"))
        nb[a].add(b); nb[b].add(a)
    return nb


# ---------- 합본 검사 ----------
def check_sido_units(ctx, rep):
    """시·도 목록·코드 대조: units[].sido = key 앞자리 코드의 시·도(SIDO_BY_CODE), enums.sido·sidoCode와 같음, 시·도 16개."""
    E = ctx.get("enums") or {}
    names = set()
    for u in ctx["unit_list"]:
        code = u["key"][:2]
        want = SIDO_BY_CODE.get(code)
        if want is None: rep.err(u["key"], f"모르는 시·도 코드 {code}")
        elif u.get("sido") != want: rep.err(u["key"], f"units sido '{u.get('sido')}' ≠ 코드 {code}의 시·도 '{want}'")
        names.add(u.get("sido"))
    if len(names) != SIDO_COUNT: rep.err("korea_hex.json", f"시·도 {len(names)}개(정확히 {SIDO_COUNT}개여야 함): {sorted(names)}")
    if E:
        if set(E.get("sido") or []) != set(SIDO_BY_CODE.values()): rep.err("enums.json", "sido 목록이 SIDO_BY_CODE와 달라요")
        if (E.get("sidoCode") or {}) != SIDO_BY_CODE: rep.err("enums.json", "sidoCode가 SIDO_BY_CODE와 달라요")
        for u in ctx["unit_list"]:
            if E.get("sido") and u.get("sido") not in E["sido"]: rep.err(u["key"], f"sido 열거값 아님: {u.get('sido')}")


def check_collection(recs, ctx, rep, expect_full=True, by_bundle=None):
    """recs: 레코드 목록. by_bundle: {bundle: [recs]} (없으면 key 앞자리로 나눔)."""
    units = ctx["units"]
    keys = [r.get("key") for r in recs if isinstance(r, dict)]
    for k, c in Counter(keys).items():
        if c > 1: rep.err(k, f"key 중복 {c}번")
    missing = [k for k in units if k not in keys]
    check_sido_units(ctx, rep)
    if expect_full:
        if len(recs) != len(units): rep.err("합본", f"레코드 {len(recs)}개(정확히 {len(units)}개여야 함)")
        if missing: rep.err("합본", f"빠진 key {len(missing)}개: {' '.join(missing[:20])}{' …' if len(missing) > 20 else ''}")
    good = [r for r in recs if isinstance(r, dict) and r.get("key") in units]
    rk = {r["key"]: r for r in good}

    # 정답 위치 분포(묶음별)
    groups = by_bundle or defaultdict(list)
    if not by_bundle:
        for r in good: groups[PREFIX2BUNDLE[r["key"][:2]]].append(r)
    for b in sorted(groups):
        ans = [q.get("answer") for r in groups[b] if isinstance(r, dict) for q in (r.get("quiz") or []) if isinstance(q, dict)]
        n = len(ans)
        if n < 9:
            rep.info(f"묶음 {b}", f"정답 위치 분포는 문항 9개 이상부터 검사(지금 {n})"); continue
        cnt = Counter(ans)
        pct = {p: cnt.get(p, 0) / n * 100 for p in (0, 1, 2)}
        s = " · ".join(f"{p}:{pct[p]:.0f}%" for p in (0, 1, 2))
        if any(not 25 <= v <= 40 for v in pct.values()): rep.err(f"묶음 {b}", f"정답 위치 비율이 25~40% 밖: {s}")
        else: rep.info(f"묶음 {b}", f"정답 위치 {s}")

    # goods 대표 산지
    if ctx["goods"]:
        src_of = defaultdict(list)
        for g in ctx["goods"]:
            for k in g["src"]: src_of[k].append(g["id"])
        for k, gids in src_of.items():
            r = rk.get(k)
            if not r: continue
            have = r.get("goods") or []
            miss = [g for g in gids if g not in have]
            if not miss: continue
            if len(gids) <= 3:
                rep.err(k, f"대표 산지인데 goods에 없음: {miss}")
            else:
                if len(have) < 3: rep.err(k, f"대표 산지 goods가 {len(gids)}개({gids}) — 3개를 채워야 해요(빠짐 {miss})")
                extra = " ".join(r.get("goodsExtra") or [])
                for g in miss:
                    nm = ctx["goods_by_id"][g]["name"]
                    if nm not in extra: rep.warn(k, f"goods 3개 초과로 뺀 '{nm}'({g})이 goodsExtra에도 없어요")
        per_good = defaultdict(list)
        for r in good:
            for g in r.get("goods") or []: per_good[g].append(r["key"])
        for g, ks in per_good.items():
            if g not in ctx["goods_by_id"]: continue
            if len(ks) > 8: rep.warn(g, f"산지가 {len(ks)}곳(최대 8곳)")
            src = set(ctx["goods_by_id"][g]["src"])
            for k in ks:
                if k not in src:
                    nm = ctx["goods_by_id"][g]["name"]
                    cn = rk[k].get("checkNote") or ""
                    if nm not in cn and g not in cn:
                        rep.warn(k, f"대표 산지 밖 goods '{nm}' 추가 — checkNote에 근거 필요")

    # 기후 규칙
    for r in good: check_climate(r, rep)

    # sea ↔ graph.coast
    if ctx["graph"] is not None:
        for r in good:
            uid = units[r["key"]]["id"]
            gc, gsea = graph_coast(ctx["graph"], uid)
            if gc is None: continue
            if (r.get("sea") is None) == gc:
                rep.warn(r["key"], f"sea={r.get('sea')!r}인데 graph.coast={gc}")
            elif gsea and r.get("sea") and r.get("sea") not in gsea:
                rep.warn(r["key"], f"sea '{r.get('sea')}' — graph.seas는 {sorted(gsea)}")
    else:
        rep.info("graph.json", "없음 — sea↔coast 대조 건너뜀")

    # transport ↔ routes
    rt = ctx["routes"]
    if isinstance(rt, dict):
        air = {a.get("key") for a in rt.get("airports", []) if isinstance(a, dict)}
        ktx = {k for l in rt.get("lines", []) if isinstance(l, dict) and l.get("kind") == "ktx" for k in l.get("stops", [])}
        portk = {a.get("key") for a in rt.get("ports", []) if isinstance(a, dict)}
        for r in good:
            t = r.get("transport") or []
            for tag, s in (("airport", air), ("ktx", ktx), ("port", portk)):
                if not s: continue
                if (tag in t) != (r["key"] in s):
                    rep.warn(r["key"], f"transport '{tag}' {'있음' if tag in t else '없음'} ↔ routes {'있음' if r['key'] in s else '없음'}")
    else:
        rep.info("routes.json", "없음 — transport↔routes 대조 건너뜀")

    # 같은 명소 이름
    sight_at = defaultdict(list)
    for r in good:
        for s in r.get("sights") or []:
            if isinstance(s, dict) and s.get("name"): sight_at[s["name"]].append(r["key"])
    for nm, ks in sight_at.items():
        if len(ks) > 1: rep.warn("명소", f"'{nm}'이 여러 고을에: {ks}")

    # 정답 보기가 다른 문항의 오답으로
    correct, wrong = defaultdict(list), defaultdict(list)
    for r in good:
        for i, q in enumerate(r.get("quiz") or []):
            if not isinstance(q, dict) or not isinstance(q.get("choices"), list): continue
            a = q.get("answer")
            for j, c in enumerate(q["choices"]):
                (correct if j == a else wrong)[c].append(f"{r['key']}#{i}")
    reuse = {c: (correct[c], wrong[c]) for c in correct if c in wrong}
    # 같은 고을 안에서 정답이 다른 문항의 오답이면 경고
    for c, (cs, ws) in reuse.items():
        same = {x.split("#")[0] for x in cs} & {x.split("#")[0] for x in ws}
        for k in same: rep.warn(k, f"이 고을 문항의 정답 '{c}'가 같은 고을 다른 문항의 오답에도 있어요")
    return {"reuse": reuse, "good": good}


# ---------- concept_quiz ----------
CQ_COUNTS = {"loc": 12, "land": 18, "climate": 16, "pop": 12, "ind": 14, "trans": 12}


def check_concept_quiz(cq, ctx, rep):
    if isinstance(cq, dict): cq = cq.get("items") or cq.get("quiz") or []
    if not isinstance(cq, list): rep.err("concept_quiz", "배열이어야 해요"); return []
    E, units = ctx["enums"] or {}, ctx["units"]
    ids = Counter(q.get("id") for q in cq if isinstance(q, dict))
    for i, c in ids.items():
        if c > 1: rep.err("concept_quiz", f"id 중복 {i}")
    fields = {"id", "domain", "sub", "level", "q", "choices", "answer", "explain", "layer", "keys", "check"}
    for q in cq:
        if not isinstance(q, dict): rep.err("concept_quiz", f"원소가 객체 아님: {q!r}"); continue
        w = f"CQ {q.get('id')}"
        miss = fields - set(q) - {"check"}
        if miss: rep.err(w, f"필수 필드 없음 {sorted(miss)}")
        if set(q) - fields - {"checkNote"}: rep.warn(w, f"모르는 필드 {sorted(set(q) - fields - {'checkNote'})}")
        d = q.get("domain")
        if d not in E.get("cqDomain", CQ_COUNTS): rep.err(w, f"domain 열거값 아님: {d}")
        if isinstance(q.get("id"), str) and not re.fullmatch(rf"CQ-{d}-\d\d", q["id"]): rep.warn(w, "id 형식 CQ-<domain>-NN")
        if not isinstance(q.get("sub"), str) or not q.get("sub"): rep.err(w, "sub 비어 있음")
        if q.get("level") not in (1, 2) or not is_int(q.get("level")): rep.err(w, f"level 1·2: {q.get('level')!r}")
        str_len(q.get("q"), 1, 50, w, "q", rep)
        str_len(q.get("explain"), 1, 70, w, "explain", rep)
        ch = q.get("choices")
        if not isinstance(ch, list) or len(ch) != 3: rep.err(w, "choices는 정확히 3개")
        else:
            for c in ch: str_len(c, 1, 20, w, "choice", rep)
            if len(set(map(str, ch))) != 3: rep.err(w, f"보기 중복: {ch}")
        if q.get("answer") not in (0, 1, 2) or not is_int(q.get("answer")): rep.err(w, f"answer 0·1·2: {q.get('answer')!r}")
        if q.get("layer") not in E.get("cqLayer", []): rep.err(w, f"layer 열거값 아님: {q.get('layer')}")
        ks = q.get("keys")
        if not isinstance(ks, list) or len(ks) > 3: rep.err(w, "keys는 0~3개 배열")
        else:
            for k in ks:
                if k not in units: rep.err(w, f"keys에 없는 key: {k}")
        if "check" in q and not isinstance(q["check"], bool): rep.err(w, "check는 true/false")
        check_glyphs(q, w, rep, skip=("id", "keys[0]", "keys[1]", "keys[2]"))
    dc = Counter(q.get("domain") for q in cq if isinstance(q, dict))
    if len(cq) != 84: rep.err("concept_quiz", f"문항 {len(cq)}개(84개여야 함)")
    for d, n in CQ_COUNTS.items():
        if dc.get(d, 0) != n: rep.err("concept_quiz", f"{d} {dc.get(d, 0)}문항(7.2 표 {n})")
    lv2 = sum(1 for q in cq if isinstance(q, dict) and q.get("level") == 2)
    if cq and lv2 / len(cq) < 0.4: rep.err("concept_quiz", f"level 2 비율 {lv2 / len(cq) * 100:.0f}%(40% 이상)")
    for d in CQ_COUNTS:
        a = Counter(q.get("answer") for q in cq if isinstance(q, dict) and q.get("domain") == d)
        n = sum(a.values())
        if n >= 9:
            pct = [a.get(p, 0) / n * 100 for p in (0, 1, 2)]
            s = " · ".join(f"{p}:{v:.0f}%" for p, v in enumerate(pct))
            (rep.warn if any(not 25 <= v <= 40 for v in pct) else rep.info)(f"CQ {d}", f"정답 위치 {s}")
    subs = Counter((q.get("domain"), q.get("sub")) for q in cq if isinstance(q, dict))
    rep.info("concept_quiz", "소주제 " + ", ".join(f"{d}/{s} {n}" for (d, s), n in sorted(subs.items(), key=str)))
    return cq


# ---------- routes ----------
MARKERS = {"dokdo": [131.87, 37.24], "marado": [126.27, 33.12], "baengnyeong": [124.68, 37.97], "ieodo": [125.18, 32.12]}


def check_routes(rt, ctx, rep):
    units = ctx["units"]
    if not isinstance(rt, dict): rep.err("routes", "객체여야 해요"); return
    for f in ("lines", "airports", "ports", "plains", "ranges", "markers"):
        if not isinstance(rt.get(f), list): rep.err("routes", f"{f} 배열 없음")
    ids = Counter(l.get("id") for l in rt.get("lines") or [] if isinstance(l, dict))
    for i, c in ids.items():
        if c > 1: rep.err("routes", f"line id 중복 {i}")
    for l in rt.get("lines") or []:
        w = f"routes line {l.get('id')}"
        if l.get("kind") not in ("ktx", "expressway", "rail"): rep.warn(w, f"kind '{l.get('kind')}'")
        st = l.get("stops")
        if not isinstance(st, list) or len(st) < 2: rep.err(w, "stops 2개 이상"); continue
        for k in st:
            if k not in units: rep.err(w, f"stops에 없는 key: {k}")
        dup = [k for k, c in Counter(st).items() if c > 1]
        if dup: rep.err(w, f"stops 중복 {dup}")
        if not isinstance(l.get("check", False), bool): rep.err(w, "check는 true/false")
    need = {"ktx_gyeongbu", "ktx_honam", "ktx_gangneung", "ex_gyeongbu"}
    if need - set(ids): rep.err("routes", f"필수 노선 없음 {sorted(need - set(ids))}")
    for f, req in (("airports", ("key", "name", "intl")), ("ports", ("key", "name")), ("plains", ("name", "key"))):
        seen = Counter()
        for a in rt.get(f) or []:
            w = f"routes {f} {a.get('name')}"
            for r in req:
                if r not in a: rep.err(w, f"{r} 없음")
            if a.get("key") not in units: rep.err(w, f"없는 key: {a.get('key')}")
            if f == "airports" and not isinstance(a.get("intl"), bool): rep.err(w, "intl은 true/false")
            seen[a.get("name")] += 1
        for nm, c in seen.items():
            if c > 1: rep.err(f"routes {f}", f"이름 중복 {nm}")
    na, npo, npl = len(rt.get("airports") or []), len(rt.get("ports") or []), len(rt.get("plains") or [])
    if not 10 <= npo <= 12: rep.warn("routes ports", f"{npo}곳(6장: 10~12곳)")
    if not 5 <= npl <= 7: rep.warn("routes plains", f"{npl}곳(6장: 5~7곳)")
    if na != 15: rep.warn("routes airports", f"{na}곳(6장 목록 15곳)")
    rn = {r.get("name") for r in rt.get("ranges") or []}
    for nm in ("태백산맥", "소백산맥", "차령산맥", "노령산맥"):
        if nm not in rn: rep.err("routes ranges", f"{nm} 없음")
    for r in rt.get("ranges") or []:
        pts = r.get("pts")
        if not isinstance(pts, list) or not 3 <= len(pts) <= 6: rep.err(f"routes range {r.get('name')}", "pts 3~6점")
        else:
            for p in pts:
                if not (isinstance(p, list) and len(p) == 2 and 124 <= p[0] <= 132 and 33 <= p[1] <= 39):
                    rep.err(f"routes range {r.get('name')}", f"좌표 범위 밖 {p}")
    mk = {m.get("id"): m for m in rt.get("markers") or []}
    if set(mk) != set(MARKERS): rep.err("routes markers", f"id는 {sorted(MARKERS)} 4개여야 해요: {sorted(mk, key=str)}")
    for i, ll in MARKERS.items():
        m = mk.get(i)
        if m and m.get("lonlat") != ll: rep.warn(f"routes marker {i}", f"lonlat {m.get('lonlat')} (SCHEMA {ll})")
        if m and m.get("unit") is not None and m.get("unit") not in units: rep.err(f"routes marker {i}", f"없는 unit {m.get('unit')}")
    check_glyphs({k: v for k, v in rt.items() if k != "markers"}, "routes", rep)
    for m in rt.get("markers") or []: check_glyphs({k: v for k, v in m.items() if k not in ("unit", "id", "kind")}, f"routes marker {m.get('id')}", rep)


def check_goods_file(ctx, rep):
    gs, E, units = ctx["goods"], ctx["enums"] or {}, ctx["units"]
    if not isinstance(gs, list): rep.err("goods.json", "배열이어야 해요"); return
    ids = Counter(g.get("id") for g in gs)
    for i, c in ids.items():
        if c > 1: rep.err("goods.json", f"id 중복 {i}")
    if len(gs) != 45: rep.err("goods.json", f"{len(gs)}종(45종이어야 함)")
    gr = Counter(g.get("grade") for g in gs)
    if (gr.get("일반"), gr.get("사치"), gr.get("전략")) != (20, 13, 12): rep.warn("goods.json", f"등급 분포 {dict(gr)}(5장: 일반 20·사치 13·전략 12)")
    for g in gs:
        w = f"goods {g.get('id')}"
        if g.get("cat") not in E.get("goodsCat", []): rep.err(w, f"cat 열거값 아님 {g.get('cat')}")
        if g.get("grade") not in E.get("goodsGrade", []): rep.err(w, f"grade 열거값 아님 {g.get('grade')}")
        src = g.get("src") or []
        if not src or len(src) > 8: rep.err(w, f"src 1~8곳({len(src)})")
        for k in src + list(g.get("srcCheck") or []) + list((g.get("srcMemo") or {}).keys()):
            if k not in units: rep.err(w, f"없는 key {k}")
        if len(g.get("note") or "") > 30: rep.err(w, f"note {len(g['note'])}자(≤30)")
        check_glyphs(g, w, rep, skip=("id",))


# ---------- 출력 ----------
def write_check_list(path, recs, ctx, cq):
    L = ["# check_list — 검수 단계 입력 (validate_data.py가 만듦)", ""]
    L += ["## 고을 레코드 (check: true)", "", "| key | checkNote |", "|---|---|"]
    n = 0
    for r in sorted(recs, key=lambda r: ctx["units"].get(r.get("key"), {}).get("id", 999)):
        if isinstance(r, dict) and r.get("check") is True:
            L.append(f"| {r.get('key')} | {(r.get('checkNote') or '').replace('|', '/')} |"); n += 1
    if not n: L.append("| (없음) | |")
    L += ["", "## goods 대표 산지 (확인)", ""]
    for g in ctx["goods"] or []:
        for k in g.get("srcCheck") or []:
            memo = (g.get("srcMemo") or {}).get(k, "")
            L.append(f"- {g['id']}({g['name']}): {k}{' — ' + memo if memo else ''}")
    rt = ctx["routes"]
    if isinstance(rt, dict):
        L += ["", "## routes (check: true)", ""]
        for sec in ("lines", "airports", "ports", "plains", "ranges", "markers"):
            for x in rt.get(sec) or []:
                if isinstance(x, dict) and x.get("check") is True:
                    L.append(f"- {sec}: {x.get('id') or x.get('name') or x.get('key')} {x.get('note', '')}")
    if cq:
        L += ["", "## concept_quiz (check: true)", ""]
        for q in cq:
            if isinstance(q, dict) and q.get("check") is True:
                L.append(f"- {q.get('id')}: {q.get('q')} {q.get('checkNote', '')}")
    with open(path, "w", encoding="utf-8") as f: f.write("\n".join(L) + "\n")
    return n


def game_report(recs, ctx):
    gs = [r for r in recs if isinstance(r, dict) and isinstance(r.get("game"), dict)]
    if not gs: return ["game 블록 없음(derive_yields.py 전) — 수치 분포 건너뜀"]
    out = [f"game 수치 분포({len(gs)}고을): 항목 평균 최대 0개수"]
    for k in GAME_KEYS:
        v = [r["game"].get(k, 0) for r in gs]
        out.append(f"  {k:5s} {sum(v) / len(v):4.2f} {max(v)} {v.count(0)}")
    g = ctx["graph"]
    if g is None: out.append("graph.json 없음 — 세력 배치 균형 건너뜀"); return out
    units = ctx["unit_list"]; nb = graph_neighbors(g, len(units))
    byname = {u["name"]: u["id"] for u in units}
    rk = {ctx["units"][r["key"]]["id"]: r for r in gs if r["key"] in ctx["units"]}
    presets = {"사방": ["서울", "강릉시", "광주", "부산"], "내륙": ["청주시", "안동시", "전주시", "진주시"]}
    for pn, names in presets.items():
        out.append(f"배치 {pn}: 도읍에서 그래프 거리 3 이내 합계(food prod gold cult sci)")
        for nm in names:
            s = byname.get(nm)
            if s is None: continue
            dist = {s: 0}; fr = [s]
            for d in range(3):
                nx = []
                for a in fr:
                    for b in nb[a]:
                        if b not in dist: dist[b] = d + 1; nx.append(b)
                fr = nx
            tot = [sum(rk[i]["game"].get(k, 0) for i in dist if i in rk) for k in GAME_KEYS]
            out.append(f"  {nm:6s} 고을 {len(dist):2d}  " + " ".join(f"{t:3d}" for t in tot) + f"  합 {sum(tot)}")
    return out


def gather_bundles(bdir, rep):
    by, recs, found = {}, [], []
    for b in BUNDLES:
        p = os.path.join(bdir, f"{b}.json")
        if not os.path.exists(p): continue
        found.append(b)
        d = load_json(p, rep)
        if d is None: by[b] = []; continue
        if isinstance(d, dict) and isinstance(d.get("cities"), list):
            rep.warn(f"{b}.json", "맨 위가 객체 — 배열이어야 해요(cities 배열을 꺼내 씀)"); d = d["cities"]
        if not isinstance(d, list): rep.err(f"{b}.json", "맨 위가 배열이 아니에요"); by[b] = []; continue
        by[b] = d; recs += d
    return by, recs, found


def main(argv=None):
    ap = argparse.ArgumentParser(description="SCHEMA 10장 자동 검사")
    ap.add_argument("--data", default=DATA)
    ap.add_argument("--bundles", default=None, help="기본: <data>/bundles")
    ap.add_argument("--source", choices=["auto", "bundles", "cities"], default="auto")
    ap.add_argument("--check-out", default=None, help="기본: <data>/check_list.md")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args(argv)
    rep = Rep()
    ctx = load_ctx(a.data, rep)
    bdir = a.bundles or os.path.join(a.data, "bundles")
    print(f"[validate] data={a.data}")

    if ctx["goods"] is not None: check_goods_file(ctx, rep)

    by, recs, found = ({}, [], [])
    if os.path.isdir(bdir): by, recs, found = gather_bundles(bdir, rep)
    src = a.source
    if src == "auto": src = "bundles" if found else "cities"
    cpath = os.path.join(a.data, "cities.json")
    if src == "bundles":
        print(f"[validate] cities 출처: 묶음 {''.join(found) or '(없음)'} ({bdir})")
        if not found: rep.err("bundles", "묶음 파일이 하나도 없어요")
        for b in BUNDLES:
            if b not in found: rep.err(f"{b}.json", "없음")
        for b, rs in by.items():
            for r in rs: check_city(r, ctx, rep, b)
        check_collection(recs, ctx, rep, expect_full=True, by_bundle={b: rs for b, rs in by.items()})
    elif os.path.exists(cpath):
        print(f"[validate] cities 출처: {cpath}")
        recs = load_json(cpath, rep) or []
        for r in recs: check_city(r, ctx, rep, PREFIX2BUNDLE.get(str(r.get("key", ""))[:2]) if isinstance(r, dict) else None)
        for r in recs:
            if isinstance(r, dict) and r.get("key") in ctx["units"] and r.get("id") != ctx["units"][r["key"]]["id"]:
                rep.err(r["key"], f"id {r.get('id')} ≠ units id {ctx['units'][r['key']]['id']}")
        check_collection(recs, ctx, rep, expect_full=True)
    else:
        rep.warn("cities", "bundles도 cities.json도 없어 건너뜀")

    cq = None
    if ctx["concept_quiz"] is not None: cq = check_concept_quiz(ctx["concept_quiz"], ctx, rep)
    else: rep.info("concept_quiz.json", "없음 — 건너뜀")
    if ctx["routes"] is not None: check_routes(ctx["routes"], ctx, rep)
    else: rep.info("routes.json", "없음 — 건너뜀(형식 검사)")

    out = a.check_out or os.path.join(a.data, "check_list.md")
    n = write_check_list(out, recs, ctx, cq)
    for line in game_report(recs, ctx): print(line)

    print(f"\n== 정보 {len(rep.infos)}")
    for m in rep.infos: print("  ·", m)
    print(f"== 경고 {len(rep.warns)}")
    if not a.quiet:
        for m in rep.warns: print("  ?", m)
    print(f"== 오류 {len(rep.errors)}")
    for m in rep.errors: print("  X", m)
    print(f"\ncheck:true 고을 {n}개 → {out}")
    return 1 if rep.errors else 0


if __name__ == "__main__":
    sys.exit(main())
