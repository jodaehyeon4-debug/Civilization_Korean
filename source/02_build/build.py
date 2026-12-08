#!/usr/bin/env python3
"""build.py — 소스 여러 파일 → 앱별 단일 HTML (01_plan C3).

  python3 02_build/build.py                 # 두 앱 모두
  python3 02_build/build.py --app 1         # 앱1만 (1 | 2 | all)
  python3 02_build/build.py --local-three   # three.min.js를 cdnjs 대신 인라인(헤드리스 시험용)
  python3 02_build/build.py --no-strip-comments  # 주석 제거 끔(기본은 켜짐: 줄 전체 // 와 /* */ 만 지움)
  python3 02_build/build.py --strict        # 빠진 입력이 있으면 실패(종료 코드 1)
  python3 02_build/build.py --out DIR       # 기본: korea-civ/dist

결과: dist/app1_답사첩.html, dist/app2_문명한국.html + 항목별 크기 보고.

템플릿(appN/index.tpl.html)의 자리표시(주석). 없으면 </head> 앞·</body> 앞에 넣는다.
  <!--BUILD:STYLE-->   <style> base.css + components.css + appN.css (+ 앱2: ux_base/ux_map/ux_hud/ux_panels.css 차례로)
  <!--BUILD:DATA-->    <script type="application/json" id="d-…"> 데이터들
  <!--BUILD:THREE-->   three r128(cdnjs, onerror → window.__noThree=true) 또는 로컬 인라인
  <!--BUILD:SCRIPT-->  shared/js/* → appN/js/* 이어 붙인 코드 하나
  STYLE은 </head> 앞, DATA·THREE·SCRIPT는 </body> 앞(이 순서)이 기본 위치.

데이터 태그 id:
  d-map    data/map.pack.json         d-graph  data/graph.json       d-cities data/cities.json
  d-goods  data/goods.json            d-quiz   data/concept_quiz.json d-routes data/routes.json
  d-text   text/appN_text*.json 을 합친 것(맨 위 키 병합, '_'로 시작하는 키는 뺌)
  d-img    images/images.json 중 이름이 aN_ 로 시작하는 것만
  JSON은 다시 직렬화(공백 없음)하고 '<'를 \\u003c로 바꾼다(</script> 끊김 방지).

JS 순서: appN/order.txt가 있으면 그 순서(한 줄에 02_build 기준 경로, #은 주석).
  없으면 C1 순서: shared/js(core hexmath mapdata store rng icons render3d render2d mapview labels camera
  quiz citysheet ui audio) → appN/js(C1 목록 순서, *_main.js는 맨 끝). 목록에 없는 .js는 main 앞에 붙이고 경고.
"""
import argparse, glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))           # 02_build
ROOT = os.path.dirname(HERE)                                 # korea-civ
THREE_CDN = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"
THREE_LOCAL = "/home/claude/ref/three/three.js/build/three.min.js"
OUT_NAMES = {"1": "app1_답사첩.html", "2": "app2_문명한국.html"}
IMG_LIMIT, TOTAL_LIMIT = 1.5 * 1024 * 1024, 2.5 * 1024 * 1024

SHARED_JS = ["core", "hexmath", "mapdata", "store", "rng", "icons", "render3d", "render2d", "mapview",
             "labels", "camera", "quiz", "citysheet", "ui", "audio"]
APP_JS = {
    "1": ["a1_state", "a1_explore", "a1_layers", "a1_inquiry", "a1_missions", "a1_notebook",
          "a1_transport", "a1_teacher", "a1_tutorial", "a1_main"],
    "2": ["engine/" + x for x in ["rules", "state", "yields", "combat", "trade", "tech", "culture", "diplomacy",
                                  "events", "victory", "apply", "ai"]]
         + ["net/room", "net/hotseat"]
         + ["ui/" + x for x in ["hud", "sheets", "queue", "techtree", "trade_ui", "diplo_ui", "log", "setup",
                                "lobby", "result", "tutorial"]]
         + ["a2_main"],
}
DATA_TAGS = [("d-map", "data/map.pack.json"), ("d-graph", "data/graph.json"), ("d-cities", "data/cities.json"),
             ("d-goods", "data/goods.json"), ("d-quiz", "data/concept_quiz.json"), ("d-routes", "data/routes.json"),
             ("d-rivers", "data/rivers.json")]  # 앱1 하천 레이어 리본(A1 작업에서 추가, 약 2KB)

FALLBACK_TPL = """<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<!--BUILD:STYLE-->
</head><body>
<div id="app"></div>
<!--BUILD:DATA-->
<!--BUILD:THREE-->
<!--BUILD:SCRIPT-->
</body></html>
"""
TITLES = {"1": "국토 답사첩", "2": "문명: 한국"}
# appN.css 뒤에 이어 붙이는 CSS(07_ux_plan Z0: 앱2 UX 개편 — 토큰 → 지도 → 상단·하단 판 → 카드·판). 앱1은 없음
APP_CSS_EXTRA = {"1": [], "2": ["app2/ux_base.css", "app2/ux_map.css", "app2/ux_hud.css", "app2/ux_panels.css"]}


# ---------- 주석 제거 (--strip-comments) ----------
_RE_KW = {"return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"}
_WORD = re.compile(r"[A-Za-z0-9_$]")


def strip_js_comments(src):
    """JS에서 줄 전체 `//` 주석과 블록 주석(JSDoc 포함, `/*!` 제외)만 지운다.
    문자열·템플릿 리터럴(${} 중첩 포함)·정규식 리터럴 안은 그대로 둔다. 줄 끝에 붙은 `// …`은 남긴다."""
    out, i, n = [], 0, len(src)
    prev = ""            # 마지막 의미 있는 글자
    prev_word = ""       # prev가 단어 끝이면 그 단어
    tpl = []             # 템플릿 ${ 중괄호 깊이 스택
    brace = 0
    line_blank = True    # 지금 줄에 아직 코드가 없나(공백뿐)
    def emit(t):
        out.append(t)
    while i < n:
        c = src[i]
        if c == "\n":
            emit(c); i += 1; line_blank = True; continue
        if c in " \t\r":
            emit(c); i += 1; continue
        d = src[i + 1] if i + 1 < n else ""
        if c == "/" and d == "/":
            j = src.find("\n", i); j = n if j < 0 else j
            if line_blank:   # 줄 전체 주석: 앞 공백도 같이 지움
                k = len(out)
                while k > 0 and out[k - 1] in (" ", "\t", "\r"): k -= 1
                del out[k:]
                i = j + 1 if j < n else j       # 줄바꿈까지 삼킴
                continue
            emit(src[i:j]); i = j; continue
        if c == "/" and d == "*":
            j = src.find("*/", i + 2)
            if j < 0: raise ValueError("닫히지 않은 블록 주석")
            body = src[i:j + 2]
            if body.startswith("/*!"): emit(body); line_blank = False
            else:
                if line_blank:
                    k = len(out)
                    while k > 0 and out[k - 1] in (" ", "\t", "\r"): k -= 1
                    del out[k:]
                    # 뒤에 같은 줄 코드가 이어지지 않고 줄바꿈이면 줄바꿈까지 삼킴
                    m = j + 2
                    while m < n and src[m] in " \t\r": m += 1
                    if m < n and src[m] == "\n": i = m + 1; continue
                elif "\n" in body: emit("\n"); line_blank = True
                else: emit(" ")
            i = j + 2; continue
        if c in "'\"":
            j = i + 1
            while j < n and src[j] != c:
                j += 2 if src[j] == "\\" else 1
            emit(src[i:j + 1]); i = j + 1; prev, prev_word, line_blank = c, "", False; continue
        if c == "`" or (c == "}" and brace == 0 and tpl):
            if c == "}": brace = tpl.pop()       # ${ … } 끝 → 템플릿 글 부분으로 복귀
            j = i + 1
            while j < n and src[j] != "`" and not (src[j] == "$" and src[j + 1:j + 2] == "{"):
                j += 2 if src[j] == "\\" else 1
            if j >= n: raise ValueError("닫히지 않은 템플릿")
            if src[j] == "`":
                emit(src[i:j + 1]); i = j + 1; prev, prev_word = "`", ""
            else:
                emit(src[i:j + 2]); i = j + 2; tpl.append(brace); brace = 0; prev, prev_word = "{", ""
            line_blank = False; continue
        if c == "{":
            brace += 1
        elif c == "}":
            brace -= 1
        if c == "/":
            regex_ok = (prev == "" or prev in "(,=:[!&|?{};+-*%<>~^" or prev_word in _RE_KW)
            if regex_ok:
                j, incls = i + 1, False
                while j < n:
                    ch = src[j]
                    if ch == "\\": j += 2; continue
                    if ch == "\n": raise ValueError(f"정규식이 줄바꿈으로 끝남 @{i}")
                    if ch == "[": incls = True
                    elif ch == "]": incls = False
                    elif ch == "/" and not incls: break
                    j += 1
                j += 1
                while j < n and _WORD.match(src[j]): j += 1
                emit(src[i:j]); i = j; prev, prev_word, line_blank = ")", "", False   # 정규식 뒤의 / 는 나눗셈
                continue
        emit(c); i += 1; line_blank = False
        if _WORD.match(c):
            k = i - 1
            while k > 0 and _WORD.match(src[k - 1]): k -= 1
            prev, prev_word = c, src[k:i]
        else:
            prev, prev_word = c, ""
    return "".join(out)


def strip_css_comments(src):
    """CSS의 `/* … */`만 지운다(문자열·url() 안은 둠, `/*!`는 남김)."""
    out, i, n = [], 0, len(src)
    while i < n:
        c = src[i]
        if c in "'\"":
            j = i + 1
            while j < n and src[j] != c: j += 2 if src[j] == "\\" else 1
            out.append(src[i:j + 1]); i = j + 1; continue
        if c == "/" and src[i + 1:i + 2] == "*":
            j = src.find("*/", i + 2)
            if j < 0: raise ValueError("닫히지 않은 CSS 주석")
            if src.startswith("/*!", i): out.append(src[i:j + 2])
            i = j + 2; continue
        out.append(c); i += 1
    t = "".join(out)
    return re.sub(r"\n[ \t]*(?=\n)", "", t)   # 주석만 있던 빈 줄 정리


class Log:
    def __init__(self): self.warns, self.missing = [], []
    def warn(self, m): self.warns.append(m); print("  ! " + m)
    def miss(self, m): self.missing.append(m); self.warn("없음: " + m)


def rel(p): return os.path.relpath(p, HERE)


def read(p):
    with open(p, encoding="utf-8") as f: return f.read()


def json_tag(tid, obj):
    s = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    s = s.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    return f'<script type="application/json" id="{tid}">{s}</script>'


def js_order(app, log):
    order_file = os.path.join(HERE, f"app{app}", "order.txt")
    if os.path.exists(order_file):
        names = [l.split("#")[0].strip() for l in read(order_file).splitlines()]
        files = [os.path.join(HERE, n) for n in names if n]
        listed = set(map(os.path.normpath, files))
        print(f"  JS 순서: {rel(order_file)} ({len(files)}개)")
        for p in sorted(glob.glob(os.path.join(HERE, "shared/js/**/*.js"), recursive=True)
                        + glob.glob(os.path.join(HERE, f"app{app}/js/**/*.js"), recursive=True)):
            if os.path.normpath(p) not in listed: log.warn(f"order.txt에 없는 JS(안 넣음): {rel(p)}")
        return files
    files = [os.path.join(HERE, "shared/js", n + ".js") for n in SHARED_JS]
    app_files = [os.path.join(HERE, f"app{app}/js", n + ".js") for n in APP_JS[app]]
    main = app_files.pop()  # *_main.js
    known = set(map(os.path.normpath, files + app_files + [main]))
    extra_shared = [p for p in sorted(glob.glob(os.path.join(HERE, "shared/js/**/*.js"), recursive=True))
                    if os.path.normpath(p) not in known]
    extra_app = [p for p in sorted(glob.glob(os.path.join(HERE, f"app{app}/js/**/*.js"), recursive=True))
                 if os.path.normpath(p) not in known]
    for p in extra_shared + extra_app: log.warn(f"C1 목록에 없는 JS — main 앞에 붙임: {rel(p)}")
    print("  JS 순서: C1 기본 순서(order.txt 없음)")
    return files + extra_shared + app_files + extra_app + [main]


def build(app, a, log):
    print(f"\n[build] 앱{app} 「{TITLES[app]}」")
    sizes = []  # (항목, 바이트)

    # 템플릿
    tpl_path = os.path.join(HERE, f"app{app}", "index.tpl.html")
    if os.path.exists(tpl_path): tpl = read(tpl_path)
    else:
        log.miss(rel(tpl_path) + " — 임시 템플릿으로 만듦"); tpl = FALLBACK_TPL.format(title=TITLES[app])

    # CSS
    css_parts = []
    for p in ["shared/css/base.css", "shared/css/components.css", f"app{app}/app{app}.css"] + APP_CSS_EXTRA.get(app, []):
        fp = os.path.join(HERE, p)
        if os.path.exists(fp):
            c = read(fp)
            if a.strip_comments: c = strip_css_comments(c)
            if re.search(r"</style", c, re.I): log.warn(f"{p}에 </style 문자열 — 이스케이프함"); c = re.sub(r"</style", r"<\\/style", c, flags=re.I)
            css_parts.append(f"/* {p} */\n{c}"); sizes.append((f"css {p}", len(c.encode())))
        else: log.miss(p)
    style = "<style>\n" + "\n".join(css_parts) + "\n</style>" if css_parts else ""

    # 데이터
    tags = []
    for tid, p in DATA_TAGS:
        fp = os.path.join(HERE, p)
        if not os.path.exists(fp): log.miss(f"{p} ({tid})"); continue
        try: obj = json.loads(read(fp))
        except json.JSONDecodeError as e: log.miss(f"{p} JSON 오류 {e.lineno}:{e.colno} {e.msg} ({tid})"); continue
        if tid == "d-cities" and isinstance(obj, list) and obj and "game" not in obj[0]:
            log.warn("cities.json에 game 블록이 없어요(derive_yields.py 전)")
        t = json_tag(tid, obj); tags.append(t); sizes.append((f"data {tid}", len(t.encode())))
    texts = sorted(glob.glob(os.path.join(HERE, "text", f"app{app}_text*.json")))
    if texts:
        merged, src = {}, {}
        for fp in texts:
            try: d = json.loads(read(fp))
            except json.JSONDecodeError as e: log.warn(f"{rel(fp)} JSON 오류 {e.lineno}:{e.colno} — 건너뜀"); continue
            if not isinstance(d, dict): log.warn(f"{rel(fp)} 맨 위가 객체가 아님 — 건너뜀"); continue
            for k, v in d.items():
                if k.startswith("_"): continue
                if k in merged: log.warn(f"글 키 '{k}'가 {src[k]}와 {os.path.basename(fp)}에 함께 있음 — 뒤 파일 것을 씀")
                merged[k] = v; src[k] = os.path.basename(fp)
        t = json_tag("d-text", merged); tags.append(t)
        sizes.append((f"data d-text ({', '.join(os.path.basename(f) for f in texts)})", len(t.encode())))
    else: log.miss(f"text/app{app}_text*.json (d-text)")
    img_bytes = 0
    ip = os.path.join(HERE, "images", "images.json")
    if os.path.exists(ip):
        imgs = {k: v for k, v in json.loads(read(ip)).items() if k.startswith(f"a{app}_")}
        if not imgs: log.warn(f"images.json에 a{app}_ 그림이 없어요")
        t = json_tag("d-img", imgs); tags.append(t); img_bytes = len(t.encode())
        sizes.append((f"data d-img ({len(imgs)}장)", img_bytes))
        for k, v in sorted(imgs.items()): sizes.append((f"    img {k}", len(v)))
    else: log.miss("images/images.json (d-img) — scripts/make_images.py 실행")
    data_html = "\n".join(tags)

    # three
    if a.local_three:
        tj = read(a.three)
        if "</script" in tj.lower(): tj = re.sub(r"</script", r"<\\/script", tj, flags=re.I)
        three = f"<script>/* three.js r128 (로컬 인라인, 시험용) */\n{tj}\n</script>"
        sizes.append(("three r128 (인라인)", len(three.encode())))
    else:
        three = f'<script src="{THREE_CDN}" crossorigin="anonymous" referrerpolicy="no-referrer" onerror="window.__noThree=true"></script>'
        sizes.append(("three r128 (cdnjs 태그)", len(three.encode())))

    # JS
    chunks, js_missing = [], []
    for fp in js_order(app, log):
        if not os.path.exists(fp): js_missing.append(rel(fp)); continue
        c = read(fp)
        if a.strip_comments:
            try: c = strip_js_comments(c)
            except ValueError as e: log.warn(f"{rel(fp)} 주석 제거 실패({e}) — 원본 그대로 넣음")
        if re.search(r"</script", c, re.I):
            log.warn(f"{rel(fp)}에 </script 문자열 — <\\/script로 바꿈"); c = re.sub(r"</script", r"<\\/script", c, flags=re.I)
        if re.search(r"<!--", c): log.warn(f"{rel(fp)}에 '<!--' — 스크립트 안에서 문제될 수 있어요")
        chunks.append(f"/* ==== {rel(fp)} ==== */\n{c}\n"); sizes.append((f"js {rel(fp)}", len(c.encode())))
    if js_missing: log.miss(f"JS {len(js_missing)}개: " + " ".join(js_missing))
    script = ("<script>\n" + "\n".join(chunks) + "</script>") if chunks else ""
    if not chunks: log.warn("넣을 JS가 하나도 없어요")

    # 조립
    html = tpl
    def put(marker, content, fallback_before):
        nonlocal html
        m = f"<!--BUILD:{marker}-->"
        if m in html: html = html.replace(m, content, 1)
        else:
            i = html.lower().rfind(fallback_before)
            if i < 0: log.warn(f"템플릿에 {m}도 {fallback_before}도 없음 — 맨 끝에 붙임"); html += content
            else: html = html[:i] + content + "\n" + html[i:]
    put("STYLE", style, "</head>")
    put("DATA", data_html, "</body>")
    put("THREE", three, "</body>")
    put("SCRIPT", script, "</body>")
    if "BUILD:" in html and re.search(r"<!--BUILD:\w+-->", html): log.warn("남은 BUILD 자리표시: " + ", ".join(re.findall(r"<!--BUILD:\w+-->", html)))

    os.makedirs(a.out, exist_ok=True)
    out = os.path.join(a.out, OUT_NAMES[app])
    with open(out, "w", encoding="utf-8") as f: f.write(html)
    total = len(html.encode())

    print("  크기(KB):")
    for name, b in sizes: print(f"    {b / 1024:9.1f}  {name}")
    js_tot = sum(b for n, b in sizes if n.startswith("js "))
    css_tot = sum(b for n, b in sizes if n.startswith("css "))
    print(f"    {'-' * 9}\n    {css_tot / 1024:9.1f}  CSS 합\n    {js_tot / 1024:9.1f}  JS 합\n    {total / 1024:9.1f}  전체 → {os.path.relpath(out, ROOT)}")
    if img_bytes > IMG_LIMIT: log.warn(f"이미지 {img_bytes / 1048576:.2f}MB — 1.5MB 상한 넘음")
    three_b = sum(b for n, b in sizes if n.startswith("three"))
    if total - (three_b if a.local_three else 0) > TOTAL_LIMIT:
        log.warn(f"전체 {(total - (three_b if a.local_three else 0)) / 1048576:.2f}MB(three 인라인 제외) — 2.5MB 넘음")
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", choices=["1", "2", "all"], default="all")
    ap.add_argument("--local-three", action="store_true")
    ap.add_argument("--three", default=THREE_LOCAL, help="--local-three 때 쓸 three.min.js 경로")
    ap.add_argument("--out", default=os.path.join(ROOT, "dist"))
    ap.add_argument("--strip-comments", action=argparse.BooleanOptionalAction, default=True,
                    help="JS·CSS의 줄 전체 // 주석·블록 주석 제거(문자열·정규식·템플릿 안은 그대로). 기본 켜짐, 끄기: --no-strip-comments")
    ap.add_argument("--strict", action="store_true")
    a = ap.parse_args(argv)
    if a.local_three and not os.path.exists(a.three): print(f"three.min.js 없음: {a.three}"); return 1
    log = Log()
    for app in (["1", "2"] if a.app == "all" else [a.app]): build(app, a, log)
    print(f"\n[build] 경고 {len(log.warns)}개 (빠진 입력 {len(log.missing)}개)")
    return 1 if (a.strict and log.missing) else 0


if __name__ == "__main__":
    sys.exit(main())
