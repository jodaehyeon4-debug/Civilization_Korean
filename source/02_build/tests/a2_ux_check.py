#!/usr/bin/env python3
"""tests/a2_ux_check.py — 「문명: 한국」 UX 개편 완료 기준(07_ux_plan 6장) 자동 시험 (Playwright + WebGL swiftshader)

  python3 02_build/build.py --app 2 --local-three --out /tmp/E1
  A2_DIST=/tmp/E1/app2_문명한국.html python3 02_build/tests/a2_ux_check.py            # 전부
  A2_DIST=... python3 02_build/tests/a2_ux_check.py --only C-2,C-20 --screens 1366   # 일부
  python3 02_build/tests/a2_ux_check.py --list                                        # 항목 목록
  node 02_build/tests/make_ux_fixtures.js                                             # 상태 고정본 다시 만들기(엔진이 바뀐 뒤)

환경: A2_DIST=빌드한 app2_문명한국.html(없으면 dist/local_three → dist) · A2_SHOTS=스크린샷 폴더(기본 /tmp/a2_ux_shots; 저장소는 안 건드림)
옵션: --only ID,ID  --screens 1920,1366,390,768  --quick(1366·390만, 일부만)  --json 파일  --shots(스크린샷 저장)
출력: 항목 × 화면 표(통과/실패/측정값) + 실패 사례 + 측정 요약. 하나라도 실패면 종료 코드 1.
상태 주입: tests/fixtures/ux_*.json 을 localStorage "ngf1.save.solo" 에 넣고 새로고침 → [이어 하기](a2_e2e.py와 같은 길).
셀렉터: 07_ux_plan 7.2 약속 + 자원 칸 [data-res], 쪽지는 .a2-note(고정 위치) 또는 .k-toast. 없는 셀렉터는 실패로 보고(시험이 멈추지 않음).
"""
import asyncio, json, os, sys, time, re, io, math, argparse, traceback
from playwright.async_api import async_playwright
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
_LT = os.path.join(ROOT, "dist", "local_three", "app2_문명한국.html")
DIST = os.environ.get("A2_DIST") or (_LT if os.path.exists(_LT) else os.path.join(ROOT, "dist", "app2_문명한국.html"))
SHOTS = os.environ.get("A2_SHOTS") or "/tmp/a2_ux_shots"
FIXDIR = os.path.join(HERE, "fixtures")
URL = "file://" + DIST
SCREENS = {"1920": (1920, 1080), "1366": (1366, 768), "390": (390, 844), "768": (768, 1024)}
FAC = ["hyeonmu", "cheongryong", "baekho", "jujak"]
FNAME = {"hyeonmu": "현무", "cheongryong": "청룡", "baekho": "백호", "jujak": "주작"}
SHAPE = {"hyeonmu": "hex", "cheongryong": "circle", "baekho": "square", "jujak": "diamond"}

ITEMS = {
    "S-1": "정적 셀렉터 약속(7.2)이 DOM에 있다",
    "C-1": "청룡 고을 가리키기(배너·문장 모양·대비·겹침·흑백·Z0)",
    "C-2": "이번 턴 할 일 찾기(인장 판 라벨·가림·크기·엔진 일치)",
    "C-3": "개척 뒤 남을 엽전(미리보기 숫자 = 실제 결과)",
    "C-5": "빈 턴 인장 1번 = 턴 종료, 대화상자 0",
    "C-6": "개척 남음 + 필수 없음: 다음 계절로 · 개척 N번",
    "C-7": "필수 남음: 할 일 남기고 턴 마치기 · Shift+E · 길게 누르기",
    "C-8": "대비(글자 4.5:1, 큰 글자 3:1, +N 4.5:1, 배너 테두리 3:1)",
    "C-9": "글자 크기(13px 미만 0, 본문·버튼·자원·배너, 칠판 모드)",
    "C-10": "터치 크기(48px, 칠판 56px)",
    "C-11": "자원 +N 상시 · 탭 툴팁 3줄 합 = 순수입",
    "C-12": "괄호 조사·null·NaN·undefined 글자 0",
    "C-13": "지도 보이는 면적(안 골랐을 때 · 카드 열림)",
    "C-14": "쪽지가 인장 판·탭 판·고른 배너·카드 머리를 안 덮음",
    "C-15": "덮개: 기술표 열마다 4장·공사 3줄·잠김 접힘·무역 4줄·카메라 복원",
    "C-16": "공사 칸 문구 '지은 N + 대기 M = K/K칸', 모순 0",
    "C-20": "클릭 수 합격선(빈 턴1·연구3·개척2/3·상인2·공사2·Neon≤9)",
    "C-21": "같은 턴 되돌리기: 해시 복원 · 끊는 행동 · 온라인 없음",
    "C-22": "부대 순환 . / , 순서",
    "C-41": "2D 모드에서 배너·렌즈·근거 핀 같은 표시",
    "C-42": "reduced-motion: 불투명도 120ms, 무한 반복 0",
    "C-43": "키보드만으로 3턴(E · . · 2 · Ctrl+Z · Esc)",
    "U-1": "되돌리기 버튼에 보이는 글자(아이콘만이면 실패) [M3]",
    "U-2": "수업 판 승리 현황: 과학 막대가 안 보이거나 비활성 [M5]",
    "U-3": "고을 배너(도읍 포함) 누르면 고을 카드(부대 카드 아님) [Fable 보통1]",
    "U-4": "온라인 방 만들기 화면에 난이도(쉬움 기본)·수업 목표 선택 [S1·M6]",
}

ap = argparse.ArgumentParser()
ap.add_argument("--only"); ap.add_argument("--screens"); ap.add_argument("--quick", action="store_true")
ap.add_argument("--json"); ap.add_argument("--list", action="store_true"); ap.add_argument("--shots", action="store_true")
ARGS = ap.parse_args()
if ARGS.list:
    for k, v in ITEMS.items(): print(f"{k:5} {v}")
    sys.exit(0)
ONLY = set(x.strip() for x in ARGS.only.split(",")) if ARGS.only else None
SCR = [s for s in (ARGS.screens.split(",") if ARGS.screens else (["1366", "390"] if ARGS.quick else ["1920", "1366", "390", "768"])) if s in SCREENS]
def want(*ids): return ONLY is None or any(i in ONLY for i in ids)

# ------------------------------------------------------------------ 결과 기록
class Rec:
    def __init__(self): self.cases = []; self.metrics = {}; self.notes = []
    def case(self, item, screen, name, ok, measure=""):
        self.cases.append({"item": item, "screen": screen, "name": name, "ok": bool(ok), "measure": str(measure)})
    def metric(self, item, screen, key, val): self.metrics.setdefault((item, screen), {})[key] = val
    def note(self, s): self.notes.append(s)
REC = Rec()
def fx_meta(name): return load_fix(name).get("ux", {})
_FIX = {}
def load_fix(name):
    if name not in _FIX:
        with open(os.path.join(FIXDIR, name + ".json"), encoding="utf8") as f: _FIX[name] = json.load(f)
    return _FIX[name]
def ratio(a, b):
    def L(c):
        f = lambda v: (v / 255 / 12.92) if v / 255 <= 0.03928 else ((v / 255 + 0.055) / 1.055) ** 2.4
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
    l1, l2 = L(a), L(b)
    return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)

# ------------------------------------------------------------------ 쪽에 심는 도우미(window.__ux)
UXLIB = r"""
(() => {
const EXCL = 'script, style, .k-vh, [hidden], [inert], .is-leaving, .is-closing';
let cv = null, g = null;
function ctx2() { if (!g) { cv = document.createElement('canvas'); cv.width = cv.height = 1; g = cv.getContext('2d', { willReadFrequently: true }); } return g; }
function rgba(c) { const x = ctx2(); x.clearRect(0,0,1,1); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0,0,1,1); const d = x.getImageData(0,0,1,1).data; return [d[0], d[1], d[2], d[3] / 255]; }
function lum(c) { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
function over(a, b) { const k = a[3]; return [a[0]*k + b[0]*(1-k), a[1]*k + b[1]*(1-k), a[2]*k + b[2]*(1-k), 1]; }
function ratio(a, b) { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
function bgOf(e) { let bg = null, p = e, op = 1; while (p) { const s = getComputedStyle(p); op *= parseFloat(s.opacity); const b = rgba(s.backgroundColor); if (b[3] > 0.02) { bg = bg ? over(bg, b) : b; if (bg[3] >= 0.98) break; } p = p.parentElement; }
  if (!bg || bg[3] < 0.98) bg = over(bg || [0,0,0,0], rgba(getComputedStyle(document.body).backgroundColor)); return { bg, op }; }
function textRatio(e) { const cs = getComputedStyle(e); const { bg, op } = bgOf(e); let fg = rgba(cs.color); fg = over([fg[0], fg[1], fg[2], fg[3] * op], bg);
  const px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 600; return { ratio: ratio(fg, bg), px, bold, big: px >= 24 || (px >= 18.66 && bold), fg, bg }; }
function inVp(r) { return r.width >= 2 && r.height >= 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }
function shown(e) { const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none'; }
function cls(e) { return (e.tagName.toLowerCase() + '.' + String(e.className && e.className.baseVal != null ? e.className.baseVal : e.className).split(' ').filter(Boolean).slice(0, 2).join('.')).slice(0, 60); }
function texts() { const out = []; const root = document.getElementById('a2') || document.body; const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
  while ((n = tw.nextNode())) { const t = n.nodeValue.trim(); if (!t) continue; const e = n.parentElement; if (!e || e.closest(EXCL)) continue; if (e.closest('#a2-boot')) continue;
    const r = e.getBoundingClientRect(); if (!inVp(r) || !shown(e)) continue;
    let op = 1, p = e; while (p) { op *= parseFloat(getComputedStyle(p).opacity); p = p.parentElement; } if (op < 0.05) continue;
    const lab = !!e.closest('.kmap-labels');
    if (!lab) { const cx = Math.min(innerWidth - 1, Math.max(0, r.left + Math.min(r.width / 2, 12))), cy = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)); const top = document.elementFromPoint(cx, cy); if (!top || !(top === e || e.contains(top) || top.contains(e))) continue; }
    out.push({ e, t, r, lab }); }
  return out; }
function opaqueRects(skipNotes) { const map = document.getElementById('a2-map'); const out = []; const root = document.getElementById('a2');
  root.querySelectorAll('*').forEach(e => { if (map && (map.contains(e) || e.contains(map))) return; if (e.closest(EXCL + ', #a2-boot')) return; if (skipNotes && e.closest('.k-toast, .a2-note')) return;
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return; const b = rgba(cs.backgroundColor); if (b[3] < 0.9) return;
    let op = 1, p = e; while (p && p !== root) { op *= parseFloat(getComputedStyle(p).opacity); p = p.parentElement; } if (op < 0.9) return;
    const r = e.getBoundingClientRect(); if (r.width * r.height < 16) return; out.push([Math.max(0, r.left), Math.max(0, r.top), Math.min(innerWidth, r.right), Math.min(innerHeight, r.bottom), cls(e)]); });
  return out; }
function mapVis(skipNotes) { const m = document.getElementById('a2-map').getBoundingClientRect(); const W = Math.ceil(m.width / 4), H = Math.ceil(m.height / 4); const a = new Uint8Array(W * H); const rs = opaqueRects(skipNotes);
  rs.forEach(r => { const x0 = Math.max(0, Math.floor((r[0] - m.left) / 4)), x1 = Math.min(W, Math.ceil((r[2] - m.left) / 4)), y0 = Math.max(0, Math.floor((r[1] - m.top) / 4)), y1 = Math.min(H, Math.ceil((r[3] - m.top) / 4));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * W + x] = 1; });
  let c = 0; for (let i = 0; i < a.length; i++) c += a[i]; return { visible: 1 - c / a.length, covered: c / a.length }; }
function tokenPx(name) { const d = document.createElement('span'); d.style.cssText = 'position:absolute;visibility:hidden;font-size:var(' + name + ')'; document.getElementById('a2').appendChild(d); const v = parseFloat(getComputedStyle(d).fontSize); d.remove(); return v; }
function audit() {
  const T = texts(); const res = { n: T.length, contrast: [], small: [], btnSmall: [], tabSmall: [], minPx: 999, minEl: '' };
  const seen = {};
  T.forEach(({ e, t, r, lab }) => { const cs = getComputedStyle(e); const px = parseFloat(cs.fontSize);
    if (px < res.minPx) { res.minPx = px; res.minEl = cls(e) + ' "' + t.slice(0, 12) + '"'; }
    if (px < 13 - 0.01 && !e.closest('.a2-dmg')) { const k = cls(e) + px; if (!seen[k]) { seen[k] = 1; res.small.push({ el: cls(e), t: t.slice(0, 14), px }); } }
    const btn = e.closest('button, [role=button], [role=tab]');
    if (btn && !lab) { const tab = !!btn.closest('#a2-tabs') || btn.getAttribute('role') === 'tab'; const o = { el: cls(btn), t: t.slice(0, 14), px }; if (tab) res.tabSmall.push(o); else if (px < 16 - 0.01) res.btnSmall.push(o); }
    if (lab && !e.closest('.kmap-bn')) return; if (e.closest('.a2-dmg')) return;
    const q = textRatio(e); const need = q.big ? 3 : 4.5; const dis = !!e.closest('[aria-disabled="true"], [disabled], .is-dim, .is-gone');
    if (q.ratio < need) { const k = 'c' + cls(e) + q.fg.join(',') + dis; if (!seen[k]) { seen[k] = 1; res.contrast.push({ el: cls(e), t: t.slice(0, 16), ratio: +q.ratio.toFixed(2), need, px: q.px, disabled: dis }); } } });
  res.tok = { cap: tokenPx('--fs-cap'), body: tokenPx('--fs-body'), ui: tokenPx('--fs-ui'), num: tokenPx('--fs-num'), banner: tokenPx('--fs-banner'), next: tokenPx('--fs-next') };
  res.chalk = document.documentElement.classList.contains('a2--chalk') || !!document.querySelector('.a2--chalk');
  return res; }
function touch(chalk) { const need = chalk ? 56 : 48; const sel = 'button, [role=button], [role=tab], [role=menuitem], [role=option], [role=switch], a[href], input:not([type=hidden]), select, textarea, summary';
  const root = document.getElementById('a2'); const set = new Set(); root.querySelectorAll(sel).forEach(e => set.add(e));
  root.querySelectorAll('*').forEach(e => { if (!set.has(e) && getComputedStyle(e).cursor === 'pointer' && !e.closest('.kmap-labels') && ![...set].some(s => s.contains(e))) set.add(e); });
  const bad = []; let n = 0;
  set.forEach(e => { if (e.closest(EXCL + ', #a2-map, .kmap-labels, #a2-boot')) return; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const r = e.getBoundingClientRect(); if (!inVp(r)) return; if (e.closest('[hidden]')) return; n++;
    if (r.width < need - 0.6 || r.height < need - 0.6) bad.push({ el: cls(e), t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 12), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }); });
  return { n, need, bad }; }
const JOSA = /(이\(가\)|을\(를\)|은\(는\)|와\(과\)|\(으\)로|\(이\)[나라]|이\/가|을\/를|은\/는)/g, BADW = /\b(null|NaN|undefined)\b/g;
function strings() { const root = document.getElementById('a2'); const bad = []; const chk = (s, src) => { let m; JOSA.lastIndex = 0; BADW.lastIndex = 0; if ((m = JOSA.exec(s))) bad.push(src + ':' + s.slice(Math.max(0, m.index - 8), m.index + 12)); if ((m = BADW.exec(s))) bad.push(src + ':' + s.slice(Math.max(0, m.index - 8), m.index + 12)); };
  root.querySelectorAll('script, style').forEach(x => x.remove && 0); chk(root.textContent || '', 'text');
  root.querySelectorAll('[aria-label], [title], [placeholder]').forEach(e => ['aria-label', 'title', 'placeholder'].forEach(a => { const v = e.getAttribute(a); if (v) chk(v, a); }));
  return bad.slice(0, 6); }
function nextInfo() { const e = document.getElementById('a2-next'); if (!e) return { exists: false };
  const r = e.getBoundingClientRect(); const lab = e.querySelector('.a2-next__label'), sub = e.querySelector('.a2-next__sub'); const cs = getComputedStyle(e);
  const pts = [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2], [r.left + r.width / 2, r.top + r.height / 2]];
  const hit = pts.map(p => { if (p[0] < 0 || p[1] < 0 || p[0] >= innerWidth || p[1] >= innerHeight) return 'out'; const t = document.elementFromPoint(p[0], p[1]); return t && (t === e || e.contains(t)) ? 'ok' : (t ? cls(t) : 'none'); });
  return { exists: true, hidden: cs.display === 'none' || cs.visibility === 'hidden' || e.hidden || r.width < 2, rect: [r.left, r.top, r.right, r.bottom], inside: r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
    hit, label: lab ? lab.textContent.replace(/\s+/g, ' ').trim() : null, sub: sub ? sub.textContent.replace(/\s+/g, ' ').trim() : null, labPx: lab ? parseFloat(getComputedStyle(lab).fontSize) : 0, h: r.height, w: r.width }; }
function banners() { const out = []; document.querySelectorAll('.kmap-bn').forEach(b => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
    const crest = b.querySelector('.kmap-bn__crest'); const cr = crest ? crest.getBoundingClientRect() : null;
    let nm = b.querySelector('.kmap-bn__name') || b.querySelector('.kmap-bn__nm'); if (!nm) { const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) { if (n.nodeValue.trim().length >= 2 && !(crest && crest.contains(n))) { nm = n.parentElement; break; } } }
    const q = nm ? textRatio(nm) : null; const bc = rgba(cs.borderTopColor);
    out.push({ city: b.dataset.city || '', f: b.dataset.f || '', band: b.dataset.band || '', text: b.textContent.replace(/\s+/g, ' ').trim().slice(0, 30), cls: String(b.className),
      rect: [r.left, r.top, r.right, r.bottom], vis: inVp(r) && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && shown(b) && parseFloat(cs.opacity) > 0.05,
      shape: crest ? crest.getAttribute('data-shape') : null, crect: cr ? [cr.left, cr.top, cr.right, cr.bottom] : null, nameRatio: q ? +q.ratio.toFixed(2) : null, namePx: q ? q.px : null, nameFg: q ? q.fg.slice(0, 3) : null,
      border: bc[3] > 0.5 ? bc.slice(0, 3) : null, borderW: parseFloat(cs.borderTopWidth) || 0 }); }); return out; }
function oldLabels() { let n = 0; document.querySelectorAll('.kmap-lb:not(.kmap-bn)').forEach(l => { const r = l.getBoundingClientRect(); if (inVp(r) && l.querySelector('svg') && shown(l)) n++; }); return n; }
function resCells() { const o = {}; document.querySelectorAll('[data-res]').forEach(e => { if (e.closest('#a2-hud') || e.closest('header')) o[e.dataset.res] = e; }); return o; }
function resInfo() { const o = {}; const c = resCells(); Object.keys(c).forEach(k => { const e = c[k]; const r = e.getBoundingClientRect(); const nodes = []; const tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) { const t = n.nodeValue.trim(); if (t) nodes.push({ t, px: parseFloat(getComputedStyle(n.parentElement).fontSize), q: textRatio(n.parentElement).ratio }); }
    o[k] = { text: e.textContent.replace(/\s+/g, ' ').trim(), nodes, rect: [r.left, r.top, r.right, r.bottom] }; }); return o; }
function notes() { const o = []; document.querySelectorAll('.a2-note, .k-toast').forEach(e => { const cs = getComputedStyle(e); let fixed = false, p = e; while (p) { const pp = getComputedStyle(p).position; if (pp === 'fixed' || pp === 'absolute') { fixed = true; break; } p = p.parentElement; }
    if (!fixed && !e.classList.contains('k-toast')) return; const r = e.getBoundingClientRect(); if (r.width < 4 || cs.display === 'none' || e.closest('[hidden]')) return; o.push({ el: cls(e), rect: [r.left, r.top, r.right, r.bottom], text: e.textContent.trim().slice(0, 30) }); }); return o; }
function clips() { const out = []; const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden' && !e.closest('[hidden]'); };
  const test = (what, sel, scope) => { document.querySelectorAll(sel).forEach((e) => { if (scope && !e.closest(scope)) return; if (!vis(e)) return; const cs = getComputedStyle(e); let w = e.scrollWidth - e.clientWidth, h = e.scrollHeight - e.clientHeight; let why = [];
      if (e.clientWidth === 0 || cs.display === 'inline') { const host = e.closest('button, .a2-note, .a2-tab') || e.parentElement; const a = e.getBoundingClientRect(), b = host.getBoundingClientRect(); if (a.right > b.right + 1.5 || a.left < b.left - 1.5) why.push('칸 밖으로 ' + Math.round(Math.max(a.right - b.right, b.left - a.left)) + 'px'); }
      else { if (w > 1.5) why.push('scrollWidth ' + e.scrollWidth + ' > clientWidth ' + e.clientWidth); if (h > 1.5 && cs.overflowY !== 'visible') why.push('scrollHeight ' + e.scrollHeight + ' > clientHeight ' + e.clientHeight); }
      if (cs.textOverflow === 'ellipsis' && w > 0.5 && !why.length) why.push('text-overflow 생략');
      if (why.length) out.push({ what, text: e.textContent.replace(/\s+/g, ' ').trim().slice(0, 24), why: why.join(' / ') }); }); };
  test('인장 라벨', '#a2-next .a2-next__label'); test('인장 둘째 줄', '#a2-next .a2-next__sub'); test('남은 일 칸', '#a2-next .a2-next__n');
  test('탭 이름', '#a2-tabs .a2-tab__name > span:not(.a2-tab__dot)'); test('탭 둘째 줄', '#a2-tabs .a2-tab__sub'); document.querySelectorAll('.a2-note, .k-toast').forEach((n) => { if (!vis(n)) return; const r = n.getBoundingClientRect(); const t = n.querySelector('.a2-note__t, .k-toast__t') || n; const tr = t.getBoundingClientRect();
    // 총괄 결정: 쪽지 첫 줄은 한 줄 생략(text-overflow) 허용. 쪽지가 화면 밖으로 넘치거나 글이 사실상 안 보이면 실패
    if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5) out.push({ what: '쪽지 칸 밖', text: n.textContent.replace(/\\s+/g, ' ').trim().slice(0, 24), why: '화면 밖으로 넘침' });
    else if (n.textContent.trim() && (tr.width < 24 || getComputedStyle(t).visibility === 'hidden')) out.push({ what: '쪽지 글 안 보임', text: n.textContent.replace(/\\s+/g, ' ').trim().slice(0, 24), why: '글 칸 폭 ' + Math.round(tr.width) + 'px' }); });
  return out; }
window.__ux = { clips, rgba, ratio, texts, audit, touch, mapVis, strings, nextInfo, banners, oldLabels, resInfo, notes, opaqueRects, cls, inVp };
})();
"""

# ------------------------------------------------------------------ 세션(한 번에 한 화면·한 고정본)
LAUNCH = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
CTXJS = "const C=K.require('a2ctx'); const E=C.E; const st=C.st;"

class Sess:
    def __init__(self, browser, w, h, fixture=None, touch=False, reduced=False, mode2d=False, chalk=False, tag=""):
        self.browser, self.w, self.h, self.fixture = browser, w, h, fixture
        self.touch, self.reduced, self.mode2d, self.chalk, self.tag = touch, reduced, mode2d, chalk, tag
        self.clicks = 0; self.errors = []; self.dialogs = []; self.pg = None; self.ctx = None; self.n = 0

    async def open(self):
        kw = dict(viewport={"width": self.w, "height": self.h}, device_scale_factor=1)
        if self.touch: kw.update(has_touch=True)
        if self.reduced: kw.update(reduced_motion="reduce")
        self.ctx = await self.browser.new_context(**kw)
        sets = {"speed": "fast", "lite": True, "tutSeen": True, "mode2d": self.mode2d, "chalk": self.chalk}
        init = UXLIB
        if self.fixture:
            init += "\n(()=>{try{localStorage.setItem('ngf1.save.solo',%s);localStorage.setItem('ngf1.settings',%s);}catch(e){}})();" % (json.dumps(json.dumps(load_fix(self.fixture))), json.dumps(json.dumps(sets)))
        await self.ctx.add_init_script(init)
        self.pg = await self.ctx.new_page()
        self.pg.set_default_timeout(7000)
        self.pg.on("console", lambda m: self.errors.append(m.text[:160]) if m.type == "error" else None)
        self.pg.on("pageerror", lambda e: self.errors.append("pageerror: " + str(e)[:160]))
        self.pg.on("dialog", lambda d: (self.dialogs.append(d.type + ": " + d.message), asyncio.ensure_future(d.dismiss())))
        await self.pg.goto(URL)
        await self.pg.wait_for_selector(".a2-title__h", timeout=25000)
        if self.fixture:
            await self.pg.locator(".a2-title__b", has_text="이어 하기").first.click()
            await self.pg.wait_for_function("() => K.require('a2ctx').screen === 'game'", timeout=15000)
            await self.pg.wait_for_timeout(700)
            if self.chalk: await self.apply_chalk()
            await self.pg.wait_for_timeout(500)
        return self

    async def apply_chalk(self):
        r = await self.js("""() => { const C=K.require('a2ctx'); C.settings.chalk = true; try { C.applySettings && C.applySettings(); } catch(e) {}
          const on = document.documentElement.classList.contains('a2--chalk') || !!document.querySelector('.a2--chalk');
          if (!on) { document.documentElement.classList.add('a2--chalk'); try { C.ui.setTextScale(1, 1); } catch(e) {} return 'fallback-class'; } return 'app'; }""")
        REC.metric("C-9", str(self.w), "chalk-route", r)
        await self.pg.wait_for_timeout(300)

    async def close(self):
        try: await self.ctx.close()
        except Exception: pass

    async def js(self, code, arg=None): return await self.pg.evaluate(code, arg)

    async def click(self, sel, nth=0, text=None, timeout=4000):
        loc = self.pg.locator(sel, has_text=text) if text else self.pg.locator(sel)
        await loc.nth(nth).click(timeout=timeout)
        self.clicks += 1
        await self.pg.wait_for_timeout(250)

    async def click_xy(self, x, y):
        await self.pg.mouse.click(x, y); self.clicks += 1
        await self.pg.wait_for_timeout(300)

    async def exists(self, sel): return await self.js("(s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; }", sel)

    async def state(self):
        return await self.js("""() => { const C=K.require('a2ctx'); const E=C.E, st=C.st; if(!st) return null; const f=C.viewer, F=st.factions[f];
          let na=null; try { na = E.nextActions(st, f, {skip: Object.keys(C.skip||{}).filter(k => (C.skip||{})[k] === st.turn).map(Number)}); } catch(e) {}
          return {turn: st.turn, cur: st.cur, phase: st.phase, screen: C.screen, over: C.over, gold: F.gold, food: F.food, research: F.research, queue: F.queue.length,
            hash: E.hash(st), must: na ? na.must.map(m => ({kind: m.kind, n: m.n, items: m.items})) : null, soft: na ? na.soft.map(m => ({kind: m.kind, n: m.n})) : null,
            scrim: !!document.querySelector('.k-scrim'), selCity: C.sel.city, selUnit: C.sel.unit, myTurn: C.myTurn(), busy: C.busy}; }""")

    async def shot(self, label):
        if not ARGS.shots: return
        os.makedirs(SHOTS, exist_ok=True); self.n += 1
        await self.pg.screenshot(path=os.path.join(SHOTS, f"{self.tag or self.fixture}_{self.w}_{self.n:02d}_{label}.png"))

    async def png(self):
        return Image.open(io.BytesIO(await self.pg.screenshot())).convert("RGB")

    async def dismiss_notes(self):
        await self.js("() => document.querySelectorAll('.k-toast, .a2-note').forEach(e => { if (getComputedStyle(e).position !== 'static') e.setAttribute('data-ux-hidden', '1'); })")

    async def click_city(self, city):
        """지도에서 고을을 실제로 누른다(화면 좌표). 안 되면 C.pick"""
        for attempt in range(3):
            pos = await self.js("""(u) => { const C=K.require('a2ctx'); const MV=C.MV; const p=MV.screenOfUnit(u); const r=MV.root.getBoundingClientRect(); if(!p||!p.visible) return null;
              const x=r.left+p.x, y=r.top+p.y; if (x<2||y<2||x>innerWidth-2||y>innerHeight-2) return null; const hit=document.elementFromPoint(x,y); if(!hit||!document.getElementById('a2-map').contains(hit)) return null; return [x,y]; }""", city)
            if pos:
                await self.click_xy(pos[0], pos[1]); await self.pg.wait_for_timeout(250)
                if (await self.js("() => K.require('a2ctx').sel.city")) == city: return True
                self.clicks -= 0
            await self.js("(u) => { const C=K.require('a2ctx'); C.MV.focus(u,{zoom:0.7,ms:0}); }", city)
            await self.pg.wait_for_timeout(600)
        REC.note(f"지도 누르기 실패 → C.pick({city}) [{self.fixture} {self.w}]")
        await self.js("(u) => K.require('a2ctx').pick(u)", city); await self.pg.wait_for_timeout(300)
        return False

    async def open_tab(self, name):
        sel = f'#a2-tabs .a2-tab[data-tab={name}]'
        if await self.exists(sel):
            try:
                await self.click(sel, timeout=2500); await self.pg.wait_for_timeout(350); return "tab"
            except Exception as e:
                REC.note(f"탭 {name} 누르기 실패(가려짐 등) → C.openOver 대신 사용: {str(e)[:60]}")
        await self.js("(n) => K.require('a2ctx').openOver(n)", name); await self.pg.wait_for_timeout(450)
        REC.note(f"탭 셀렉터 없음 → C.openOver({name}) 대신 사용")
        return "js"

    async def close_panels(self):
        await self.js("() => { const C=K.require('a2ctx'); try { C.closeOver(); } catch(e){} try { C.sheets.close(); } catch(e){} }")
        await self.pg.wait_for_timeout(200)

async def with_sess(browser, fixture, screen, fn, **kw):
    w, h = SCREENS[screen]
    s = Sess(browser, w, h, fixture, **kw)
    try:
        await s.open(); return await fn(s)
    except Exception as e:
        REC.case("ERR", screen, f"{fixture}: {type(e).__name__}", False, str(e)[:200].replace("\n", " "))
        return None
    finally:
        await s.close()

# ------------------------------------------------------------------ 공통 판정
def band_of(screen): w = SCREENS[screen][0]; return "N" if w < 600 else "M" if w < 1100 else "W"
def exp_label(must):
    if not must: return r"^다음 계절로$"
    m = must[0]; k, n = m["kind"], m["n"]
    return {"choice": r"^사건 고르기$", "proposal": r"^제안 답하기$", "research": r"^연구 고르기$", "queue": r"^공사 넣기$",
            "merchant": rf"^상인 보내기 [1-9]\d*/{n}$", "unit": rf"^부대 움직이기 [1-9]\d*/{n}$"}[k]
def kind_of_label(t):
    for k, w in (("choice", "사건 고르기"), ("proposal", "제안 답하기"), ("research", "연구 고르기"), ("queue", "공사 넣기"), ("merchant", "상인 보내기"), ("unit", "부대 움직이기"), ("end", "다음 계절로")):
        if t and t.startswith(w): return k
    return None
SCENES = {s: [] for s in SCREENS}

async def scene(s, screen, tag, chalk=False, do_touch=True):
    """한 장면의 대비·글자 크기·터치·글자 검사(C-8·9·10·12)를 모아 둠"""
    try:
        a = await s.js("() => __ux.audit()")
        t = await s.js("(c) => __ux.touch(c)", chalk) if do_touch else None
        z = await s.js("() => __ux.strings()")
        SCENES[screen].append({"tag": tag, "audit": a, "touch": t, "strings": z, "chalk": chalk})
    except Exception as e:
        REC.case("ERR", screen, f"scene {tag}", False, str(e)[:150])

async def make_notes(s, n=2):
    await s.js("(n) => { const C=K.require('a2ctx'); for (let i=0;i<n;i++) C.news('시험 쪽지 ' + (i+1) + ' — 길게 떠 있어요', {kind:'warn', ms: 60000}); }", n)
    await s.pg.wait_for_timeout(400)

async def c2_check(s, screen, fixture, variant):
    ux = fx_meta(fixture)
    st = await s.state(); info = await s.js("() => __ux.nextInfo()")
    name = f"{fixture}/{variant}"
    if not info.get("exists"):
        REC.case("C-2", screen, name + " #a2-next 없음", False, "셀렉터 없음"); return
    must = st["must"] or []
    lab = info["label"]; rx = exp_label(must)
    REC.case("C-2", screen, name + " (a)라벨", bool(lab and re.search(rx, lab)), f'"{lab}" 기대 {rx}')
    scrim = st["scrim"] and fixture == "ux_choice"
    ok_hit = info["inside"] and all(h == "ok" for h in info["hit"])
    if scrim: REC.case("C-2", screen, name + " (b)가림", True, "사건 선택 대화상자가 정당하게 덮음(건너뜀)")
    else: REC.case("C-2", screen, name + " (b)가림", ok_hit and not info["hidden"], f"inside={info['inside']} hit={info['hit']}")
    b = band_of(screen); need = {"W": 18, "M": 17, "N": 15}[b]
    REC.case("C-2", screen, name + " (c)크기", info["labPx"] >= need - 0.01 and info["h"] >= 47.5, f"label {info['labPx']:.1f}px(≥{need}) 높이 {info['h']:.0f}(≥48)")
    k = kind_of_label(lab); ek = must[0]["kind"] if must else "end"
    REC.case("C-2", screen, name + " (d)엔진일치", k == ek, f"라벨 {k} 엔진 {ek}")
    if ux.get("nextKind") and ux["nextKind"] != ek:
        REC.note(f"고정본 {fixture}가 낡음: 메타 {ux['nextKind']} ≠ 엔진 {ek} → node make_ux_fixtures.js")

async def clip_check(s, screen, fixture, variant, chalk=False):
    """M1·M7: 글이 잘리면 실패(인장 라벨·둘째 줄·탭 둘째 줄·쪽지 첫 줄). scrollWidth > clientWidth 또는 text-overflow 생략."""
    c = await s.js("() => __ux.clips()")
    tag = f"{fixture}/{variant}" + ("/칠판" if chalk else "")
    REC.case("C-2", screen, tag + " (e)잘림 0 [M1·M7]", not c, "잘린 곳 0" if not c else "; ".join(f"{x['what']} \"{x['text']}\" {x['why']}" for x in c[:3]))

# ------------------------------------------------------------------ 한 고정본 훑기 (C-2 · C-13 · C-14 + 장면 모으기)
C2_SET = ["ux_choice", "ux_proposal", "ux_research", "ux_queue_empty", "ux_merchant", "ux_empty"]
CLIP_SET = C2_SET + ["ux_war", "ux_mid14", "ux_neon"]   # 잘림(M1)만 따로 보는 고정본 포함
ALL_FIX = ["ux_empty", "ux_research", "ux_queue_empty", "ux_merchant", "ux_war", "ux_choice", "ux_proposal", "ux_settle", "ux_mid14", "ux_neon", "ux_queue_full", "ux_lesson_last"]
SWEEP = {"1920": ALL_FIX, "1366": ALL_FIX, "390": ALL_FIX, "768": ["ux_empty", "ux_research", "ux_merchant", "ux_proposal", "ux_mid14"]}
QUICK_FIX = ["ux_empty", "ux_research", "ux_queue_empty", "ux_merchant", "ux_choice", "ux_proposal", "ux_mid14", "ux_war"]

async def sweep_fixture(browser, screen, fixture):
    w, h = SCREENS[screen]
    s = Sess(browser, w, h, fixture, touch=screen in ("390", "768"))
    try:
        await s.open()
        await scene(s, screen, fixture + "/base")
        if want("C-2") and fixture in C2_SET:
            await c2_check(s, screen, fixture, "none")
        if want("C-2") and fixture in CLIP_SET and fixture != "ux_choice": await clip_check(s, screen, fixture, "none")
        if want("C-13") and fixture != "ux_choice":
            await s.dismiss_notes()
            mv = await s.js("() => __ux.mapVis(true)")
            thr = {"W": 0.85, "M": 0.85, "N": 0.82}[band_of(screen)]
            REC.case("C-13", screen, f"{fixture} 안 골랐을 때", mv["visible"] >= thr, f"{mv['visible']*100:.1f}% (≥{thr*100:.0f}%)")
        if fixture == "ux_choice":
            await s.shot("choice")
            return
        # 선택 카드 열림 + 쪽지 2장
        cap = fx_meta(fixture).get("capital", 0)
        await s.js("(c) => K.require('a2ctx').MV.focus(c, {zoom: 0.7, ms: 0})", cap); await s.pg.wait_for_timeout(500)
        await s.click_city(cap); await s.pg.wait_for_timeout(500)
        await s.dismiss_notes()
        card = await s.exists(".a2-card") or await s.exists(".k-sheet")
        if want("C-13"):
            mv = await s.js("() => __ux.mapVis(true)")
            thr = {"W": 0.65, "M": 0.65, "N": 0.45}[band_of(screen)]
            REC.case("C-13", screen, f"{fixture} 카드 열림", card and mv["visible"] >= thr, f"{mv['visible']*100:.1f}% (≥{thr*100:.0f}%) 카드={card}")
        await scene(s, screen, fixture + "/card")
        await s.js("() => document.querySelectorAll('[data-ux-hidden]').forEach(e => e.removeAttribute('data-ux-hidden'))")
        await make_notes(s, 2)
        if want("C-2") and fixture in C2_SET: await c2_check(s, screen, fixture, "card+notes")
        if want("C-2") and fixture in CLIP_SET: await clip_check(s, screen, fixture, "card+notes")
        if want("C-14") and fixture == "ux_mid14": await c14_check(s, screen, fixture)
        await s.dismiss_notes()
        await s.close_panels()
        # 덮개 화면 열림
        if want("C-2") and fixture in C2_SET:
            await s.open_tab("tech"); await make_notes(s, 2)
            await c2_check(s, screen, fixture, "over+notes")
            await scene(s, screen, fixture + "/over-tech")
            await s.close_panels()
        await s.shot("done")
    except Exception as e:
        REC.case("ERR", screen, f"sweep {fixture}: {type(e).__name__}", False, (str(e)[:200] + " | " + traceback.format_exc().splitlines()[-3:][0][:100]).replace("\n", " "))
    finally:
        await s.close()

async def c14_check(s, screen, fixture):
    """쪽지 2장 + 카드 열림: 쪽지가 인장 판·탭 판·고른 고을 배너·카드 머리를 덮는 경우 0"""
    r = await s.js("""() => { const C=K.require('a2ctx'); const notes=__ux.notes(); const R=(e)=>{ if(!e) return null; const r=e.getBoundingClientRect(); return (r.width>1&&r.height>1)?[r.left,r.top,r.right,r.bottom]:null; };
      const q=(s)=>document.querySelector(s); const sel=C.sel.city;
      const bn = sel!=null ? q('.kmap-bn[data-city="'+sel+'"]') : null; const card=q('.a2-card')||q('.k-sheet'); let head=null; if(card){ const r=card.getBoundingClientRect(); head=[r.left,r.top,r.right,Math.min(r.bottom,r.top+96)]; }
      return {notes, targets: {next: R(q('#a2-next')), tabs: R(q('#a2-tabs')), banner: R(bn), cardhead: head}}; }""")
    notes = r["notes"]
    if band_of(screen) == "N":   # 총괄 결정(4.5.2·4.5.5): 휴대폰 폭은 쪽지 1장만(2장을 만들어도 새 것 1장)
        REC.case("C-14", screen, "쪽지 1장만 떠 있음(N 화면, 2장 만듦)", len(notes) == 1, f"쪽지 {len(notes)}장")
    else:
        REC.case("C-14", screen, "쪽지 2장이 떠 있음", len(notes) >= 2, f"쪽지 {len(notes)}장")
    for nm, tr in r["targets"].items():
        if tr is None:
            REC.case("C-14", screen, f"대상 {nm} 없음", False, "요소를 못 찾음(셀렉터 약속)")
            continue
        ov = 0
        for n in notes:
            a = n["rect"]; ix = max(0, min(a[2], tr[2]) - max(a[0], tr[0])); iy = max(0, min(a[3], tr[3]) - max(a[1], tr[1])); ov += ix * iy
        REC.case("C-14", screen, f"쪽지가 {nm}을 덮음", ov < 4, f"겹침 {ov:.0f}px²")

# ------------------------------------------------------------------ C-1 청룡 고을 가리키기
def norm_f(v):
    v = str(v)
    if v.isdigit() and int(v) < 4: return FAC[int(v)]
    return v
def norm_band(v):
    m = re.search(r"\d", str(v)); return int(m.group()) if m else -1
def crest_mask(img, rect, n=14):
    l, t, r, b = [int(round(x)) for x in rect]
    if r - l < 4 or b - t < 4: return None
    c = img.crop((l, t, r, b)).convert("L").resize((n, n))
    px = list(c.getdata()); hist = {}
    for v in px: hist[v // 16] = hist.get(v // 16, 0) + 1
    bgv = max(hist, key=hist.get) * 16 + 8
    far = max(abs(v - bgv) for v in px)
    if far < 20: return None
    return [1 if abs(v - bgv) > far * 0.45 else 0 for v in px]
def crest_colors(img, rect):
    l, t, r, b = [int(round(x)) for x in rect]
    c = img.crop((l, t, r, b)); cols = {}
    for p in c.getdata(): k = (p[0] // 24, p[1] // 24, p[2] // 24); cols[k] = cols.get(k, 0) + 1
    top = sorted(cols.items(), key=lambda kv: -kv[1])[:2]
    if len(top) < 2: return None
    real = lambda k: tuple(min(255, v * 24 + 12) for v in k)
    return real(top[0][0]), real(top[1][0])
def iou(a, b):
    i = sum(1 for x, y in zip(a, b) if x and y); u = sum(1 for x, y in zip(a, b) if x or y)
    return i / u if u else 0

async def c1_check(browser, screen, mode):
    w, h = SCREENS[screen]; tag = f"{screen}-{mode}"
    s = Sess(browser, w, h, "ux_mid14", touch=screen in ("390", "768"), mode2d=(mode == "2d"))
    try:
        await s.open(); meta = fx_meta("ux_mid14"); center = meta.get("rivalCenterCity", meta.get("capital", 0)); alive = meta.get("aliveFactions", 4)
        await s.dismiss_notes()
        for zname, zoom in (("Z1", 0.45), ("Z2", 0.65), ("Z0", 0.2)):
            await s.js("(a) => K.require('a2ctx').MV.focus(a[0], {zoom: a[1], ms: 0})", [center, zoom]); await s.pg.wait_for_timeout(900)
            await s.dismiss_notes()
            real = await s.js("() => K.require('a2ctx').MV.getView().zoom")
            bn = await s.js("() => __ux.banners()"); oldn = await s.js("() => __ux.oldLabels()")
            img = await s.png(); sc = f"{screen}/{mode}"
            owned = [b for b in bn if b["f"] and b["f"] not in ("none", "-1", "neutral")]
            ui_rects = await s.js("() => __ux.opaqueRects(true)")
            def covered(b):
                cx, cy = (b["rect"][0] + b["rect"][2]) / 2, (b["rect"][1] + b["rect"][3]) / 2
                return any(r[0] <= cx <= r[2] and r[1] <= cy <= r[3] for r in ui_rects)
            vis = [b for b in bn if b["vis"] and not covered(b)]
            if zname == "Z0":
                flags = [b for b in vis if norm_band(b["band"]) == 0]
                REC.case("C-1", sc, f"(f) {zname} 세력 깃발 배너 수", len(flags) == alive, f"깃발 {len(flags)}개(기대 {alive}) zoom {real:.2f}")
                bad = []
                if flags:
                    cnt = await s.js("() => { const C=K.require('a2ctx'); const o={}; C.st.owner.forEach(x => { if (x>=0) o[x]=(o[x]||0)+1; }); return o; }")
                    for b in flags:
                        m = re.search(r"(\d+)\s*곳", b["text"]); f = norm_f(b["f"]); idx = FAC.index(f) if f in FAC else -1
                        if not m or idx < 0 or int(m.group(1)) != cnt.get(str(idx), 0): bad.append(f"{b['text']}≠{cnt.get(str(idx))}")
                REC.case("C-1", sc, "(f) Z0 '곳' 숫자 = 실제 고을 수", bool(flags) and not bad, "; ".join(bad[:3]) or f"{len(flags)}개 일치")
                continue
            band_ok = [b for b in vis if norm_band(b["band"]) >= 1]
            REC.case("C-1", sc, f"(a) {zname} 주인 있는 이름표는 모두 배너", oldn == 0 and len(band_ok) > 0, f"옛 이름표(문장 달린) {oldn}개 · 배너 {len(band_ok)}개 · zoom {real:.2f}")
            owned_b = [b for b in band_ok if norm_f(b["f"]) in FAC]
            noshape = [b for b in owned_b if b["shape"] not in ("hex", "circle", "square", "diamond")]
            REC.case("C-1", sc, f"(a) {zname} 문장 칸 data-shape", len(owned_b) > 0 and not noshape, f"모양 없는 주인 있는 배너 {len(noshape)}/{len(owned_b)}")
            if zname == "Z1":
                riv = [b for b in owned_b if norm_f(b["f"]) == "cheongryong"]
                REC.case("C-1", sc, "(b) Z1에서 청룡 배너 ≥ 5", len(riv) >= 5, f"{len(riv)}개")
            lowt = [(b["text"][:8], b["nameRatio"]) for b in band_ok if b["nameRatio"] is not None and b["nameRatio"] < 4.5]
            REC.case("C-1", sc, f"(c) {zname} 지명 글자 대비 ≥ 4.5", band_ok and not lowt and all(b["nameRatio"] is not None for b in band_ok), f"최소 {min([b['nameRatio'] for b in band_ok if b['nameRatio']] or [0])} 미달 {lowt[:2]}")
            lows = []
            for b in band_ok:
                if b["crect"]:
                    cc = crest_colors(img, b["crect"])
                    if cc and ratio(cc[0], cc[1]) < 3: lows.append((b["text"][:6], round(ratio(cc[0], cc[1]), 2)))
            REC.case("C-1", sc, f"(c) {zname} 문장 모양 대비 ≥ 3", band_ok and not lows and any(b["crect"] for b in band_ok), f"미달 {len(lows)}/{len(band_ok)} {lows[:2]}")
            ov = 0
            for i in range(len(band_ok)):
                for j in range(i + 1, len(band_ok)):
                    a, c = band_ok[i]["rect"], band_ok[j]["rect"]
                    if min(a[2], c[2]) - max(a[0], c[0]) > 1 and min(a[3], c[3]) - max(a[1], c[1]) > 1: ov += 1
            REC.case("C-1", sc, f"(d) {zname} 배너끼리 겹침 0", len(band_ok) > 0 and ov == 0, f"겹침 {ov}쌍 / 배너 {len(band_ok)}")
            # (e) 흑백 모양
            masks = {}
            for b in band_ok:
                if b["crect"] and norm_f(b["f"]) in FAC:
                    m = crest_mask(img, b["crect"])
                    if m: masks.setdefault(norm_f(b["f"]), []).append(m)
            if len(masks) >= 2:
                temp = {f: [sum(col) / len(col) for col in zip(*ms)] for f, ms in masks.items()}
                wrong = 0; tot = 0
                for f, ms in masks.items():
                    for m in ms:
                        tot += 1
                        d = {g: sum(abs(x - y) for x, y in zip(m, t)) for g, t in temp.items()}
                        if min(d, key=d.get) != f: wrong += 1
                shp = {norm_f(b["f"]): b["shape"] for b in band_ok}
                uniq = len(set(shp.values())) == len(shp)
                REC.case("C-1", sc, f"(e) {zname} 흑백 모양 구분", wrong == 0 and uniq, f"세력 {len(masks)}종 {tot}개 중 오분류 {wrong} · 모양 {shp}")
            else:
                REC.case("C-1", sc, f"(e) {zname} 흑백 모양 구분", False, f"문장 모양 픽셀을 읽은 세력 {len(masks)}종(<2)")
            await s.shot(f"c1-{mode}-{zname}")
    finally:
        await s.close()

# ------------------------------------------------------------------ 클릭 흐름 도우미
async def quiz_do(s, how):
    """개척 퀴즈 대화상자: how = skip | right"""
    try: await s.pg.wait_for_selector(".k-scrim .k-quiz", timeout=3500)
    except Exception: return False
    if how == "skip":
        b = s.pg.locator(".k-scrim .k-btn", has_text="퀴즈 안 풀고")
        if await b.count(): await b.first.click(); await s.pg.wait_for_timeout(300); return True
        await s.pg.keyboard.press("Escape"); return False
    q = await s.js("() => document.querySelector('.k-scrim .k-quiz__q').textContent")
    ans = await s.js("""(q) => { const C=K.require('a2ctx'); for (const c of C.D.cities) for (const x of (c.quiz||[])) if (x.q===q) return x.choices[x.answer];
      for (const x of C.D.concept) if (x.q===q) return x.choices[x.answer]; return null; }""", q)
    opts = s.pg.locator(".k-scrim .k-opt"); n = await opts.count(); idx = 0
    for i in range(n):
        if (await opts.nth(i).locator(".k-opt__t").text_content()).strip() == ans: idx = i; break
    await opts.nth(idx).click()
    await s.pg.locator(".k-scrim .k-quiz .k-btn--primary", has_text="답 확인").click(); await s.pg.wait_for_timeout(250)
    await s.pg.locator(".k-scrim .k-quiz .k-action .k-btn--primary").last.click(); await s.pg.wait_for_timeout(350)
    return True

async def wait_turn_change(s, t0, cur0, ms=25000):
    try:
        await s.pg.wait_for_function("(a) => { const C=K.require('a2ctx'); const st=C.st; return st && (st.turn > a[0] || st.cur !== a[1] || st.phase === 'over'); }", arg=[t0, cur0], timeout=ms)
        return True
    except Exception: return False

async def press_next(s):
    await s.click("#a2-next")

async def click_btn_in(s, scope, rx, nth=0):
    """scope 안에서 글자가 rx인 보이는 버튼 하나 누름(클릭 수에 셈). 못 찾으면 False.
    scope가 여럿이고 서로 겹치면(예: ".a2-card__acts, .a2-card") 같은 버튼이 두 번 잡히므로 Set으로 한 번만 담는다(E2 고침)."""
    idx = await s.js("""(a) => { const re=new RegExp(a[1]); const seen=new Set(); const out=[]; document.querySelectorAll(a[0]).forEach(sc => sc.querySelectorAll('button, [role=button]').forEach(b => { if (seen.has(b)) return; const r=b.getBoundingClientRect(); if (r.width>1 && r.height>1 && re.test(b.textContent.replace(/\\s+/g,' ').trim()) && getComputedStyle(b).visibility!=='hidden') { seen.add(b); out.push(b); } }));
      out.forEach((b,i)=>b.setAttribute('data-ux-pick', String(i))); return out.length; }""", [scope, rx])
    if not idx or idx <= nth: return False
    try: await s.click(f'[data-ux-pick="{nth}"]', timeout=2500)
    except Exception: await s.js("() => document.querySelectorAll('[data-ux-pick]').forEach(b => b.removeAttribute('data-ux-pick'))"); return False
    await s.js("() => document.querySelectorAll('[data-ux-pick]').forEach(b => b.removeAttribute('data-ux-pick'))")
    return True

# ------------------------------------------------------------------ C-3 · C-6 개척
async def c3_check(browser, screen, how):
    w, h = SCREENS[screen]; meta = fx_meta("ux_settle"); se = meta["settle"]; tag = f"{screen}"
    s = Sess(browser, w, h, "ux_settle", touch=screen in ("390", "768"))
    try:
        await s.open(); await s.dismiss_notes()
        await s.js("(c) => K.require('a2ctx').MV.focus(c, {zoom: 0.7, ms: 0})", se["city"]); await s.pg.wait_for_timeout(500)
        await s.pg.mouse.move(1, 1)
        await s.click_city(se["city"]); await s.pg.wait_for_timeout(500)
        info = await s.js("""(city) => { const C=K.require('a2ctx'); const sc = document.querySelector('.a2-card') || document.querySelector('.k-sheet'); const res = document.querySelector('.a2-card__result');
          const L = C.E.legal(C.st, C.viewer).settle.find(x => x.city === city); const F = C.st.factions[C.viewer];
          const txt = (res ? res : sc ? sc : document.body).textContent.replace(/\\s+/g,' ');
          let first = null; if (res && sc) { const r=res.getBoundingClientRect(), c=sc.getBoundingClientRect(); first = r.bottom <= Math.min(c.bottom, innerHeight)+1 && r.top >= c.top-1 && r.bottom <= innerHeight+1 && (sc.scrollTop||0) === 0; }
          return {txt, hasRes: !!res, hasCard: !!sc, first, gold: F.gold, food: F.food, cost: L ? {gold: L.gold, food: L.food, goldQuiz: L.goldQuiz} : null}; }""", se["city"])
        sc = screen
        REC.case("C-3", sc, "카드 .a2-card__result 있음", info["hasRes"], "셀렉터 없음" if not info["hasRes"] else "")
        REC.case("C-3", sc, "(a) 첫 화면(스크롤 0)에 결과 줄", bool(info["first"]), f"first={info['first']}")
        g = [tuple(map(int, m)) for m in re.findall(r"엽전\s*(\d+)\s*→\s*(\d+)", info["txt"])]
        f = [tuple(map(int, m)) for m in re.findall(r"식량\s*(\d+)\s*→\s*(\d+)", info["txt"])]
        c = info["cost"]
        REC.case("C-3", sc, "(a) 엽전 a → b = 보유 → 보유−비용", bool(g and c) and g[0] == (info["gold"], info["gold"] - c["gold"]), f"글 {g[:2]} 기대 {(info['gold'], info['gold'] - c['gold']) if c else '?'}")
        REC.case("C-3", sc, "(b) 식량 a → b", bool(f and c) and f[0] == (info["food"], info["food"] - c["food"]), f"글 {f[:2]} 기대 {(info['food'], info['food'] - c['food']) if c else '?'}")
        REC.case("C-3", sc, "(c) 퀴즈 할인 줄 = goldQuiz 기준", bool(len(g) >= 2 and c) and g[1] == (info["gold"], info["gold"] - c["goldQuiz"]), f"글 {g[1:2]} 기대 {(info['gold'], info['gold'] - c['goldQuiz']) if c else '?'}")
        REC.case("C-3", sc, "(d) 마우스 올림 없이 DOM에 보임", bool(g), "hover 없이 측정(마우스 구석)")
        # 실제 실행과 비교
        before = (info["gold"], info["food"]); ok = False
        for scope in (".a2-card__acts", ".a2-card", ".k-sheet", ".a2-panel", "aside, [class*=panel], [class*=sheet]"):
            if await click_btn_in(s, scope, r"^\s*개척(하기|\s*[·])"): ok = True; break
        REC.case("C-3", sc, f"[개척] 버튼({how})", ok, f"클릭 {s.clicks}")
        if ok:
            await quiz_do(s, how); await s.pg.wait_for_timeout(500)
            after = await s.js("() => { const F=K.require('a2ctx').st.factions[K.require('a2ctx').viewer]; return [F.gold, F.food]; }")
            exp = (info["gold"] - (c["gold"] if how == "skip" else c["goldQuiz"]), info["food"] - c["food"]) if c else None
            REC.case("C-3", sc, f"실행 결과 = 미리보기 ({how})", exp is not None and tuple(after) == exp, f"실제 {tuple(after)} 기대 {exp}")
    finally:
        await s.close()

async def flow_end_empty(browser, screen):
    """C-5 빈 턴 1클릭"""
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_empty", touch=screen in ("390", "768"))
    try:
        await s.open(); st0 = await s.state()
        if not await s.exists("#a2-next"): REC.case("C-5", screen, "#a2-next 없음", False, "셀렉터 없음"); return
        await press_next(s); await s.pg.wait_for_timeout(450)
        scrim = await s.js("() => !!document.querySelector('.k-scrim')")
        REC.case("C-5", screen, "대화상자 0", not scrim, f"scrim={scrim}")
        moved = await wait_turn_change(s, st0["turn"], st0["cur"])
        REC.case("C-5", screen, "st.cur가 다음 좌석 또는 라운드 진행", moved, f"클릭 {s.clicks}")
        REC.case("C-20", screen, "빈 턴 종료 = 1클릭", s.clicks == 1 and moved, f"{s.clicks}클릭")
    finally:
        await s.close()

async def flow_c6(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_settle", touch=screen in ("390", "768"))
    try:
        await s.open(); info = await s.js("() => __ux.nextInfo()"); st0 = await s.state(); n = dict((x["kind"], x["n"]) for x in st0["soft"] or []).get("settle", 0)
        if not info.get("exists"): REC.case("C-6", screen, "#a2-next 없음", False, "셀렉터 없음"); return
        REC.case("C-6", screen, "라벨 '다음 계절로'", info["label"] == "다음 계절로", info["label"])
        REC.case("C-6", screen, f"둘째 줄에 '개척 {n}번'", bool(info["sub"] and re.search(rf"개척\s*{n}번", info["sub"])), f'"{info["sub"]}"')
        await press_next(s); moved = await wait_turn_change(s, st0["turn"], st0["cur"])
        REC.case("C-6", screen, "1클릭 종료(확인창 0)", moved and s.clicks == 1, f"{s.clicks}클릭")
    finally:
        await s.close()

async def flow_c7(browser, screen):
    w, h = SCREENS[screen]; band = band_of(screen)
    # (a) 서랍 + [할 일 남기고 턴 마치기]
    s = Sess(browser, w, h, "ux_research", touch=screen in ("390", "768"))
    try:
        await s.open(); st0 = await s.state()
        if not await s.exists("#a2-next .a2-next__sub"): REC.case("C-7", screen, ".a2-next__sub 없음", False, "셀렉터 없음")
        else:
            await s.click("#a2-next .a2-next__sub"); await s.pg.wait_for_timeout(400)
            dr = await s.exists("#a2-todo-drawer")
            REC.case("C-7", screen, "할 일 서랍(#a2-todo-drawer) 열림", dr, "")
            ok = dr and await click_btn_in(s, "#a2-todo-drawer", r"할 일 남기고 턴 마치기")
            moved = ok and await wait_turn_change(s, st0["turn"], st0["cur"])
            REC.case("C-7", screen, "[할 일 남기고 턴 마치기] → 턴 종료", bool(moved), f"버튼={ok}")
    finally: await s.close()
    s = Sess(browser, w, h, "ux_research", touch=screen in ("390", "768"))
    try:
        await s.open(); st0 = await s.state(); await s.pg.mouse.move(w // 2, h // 2)
        await s.pg.keyboard.press("Shift+E"); moved = await wait_turn_change(s, st0["turn"], st0["cur"], 20000)
        REC.case("C-7", screen, "Shift+E = 바로 턴 마치기", moved, "")
    finally: await s.close()
    s = Sess(browser, w, h, "ux_research", touch=screen in ("390", "768"))
    try:
        await s.open(); st0 = await s.state()
        box = await s.js("() => { const e=document.getElementById('a2-next'); if(!e) return null; const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]; }")
        if box:
            await s.pg.mouse.move(box[0], box[1]); await s.pg.mouse.down(); await s.pg.wait_for_timeout(800); await s.pg.mouse.up()
            moved = await wait_turn_change(s, st0["turn"], st0["cur"], 20000)
            REC.case("C-7", screen, "인장 0.6초 길게 누르기 = 바로 턴 마치기", moved, "")
        else: REC.case("C-7", screen, "#a2-next 없음(길게 누르기)", False, "셀렉터 없음")
    finally: await s.close()

# ------------------------------------------------------------------ C-20 클릭 수
async def research_step(s):
    """인장 → 추천 연구 [연구 시작]. 클릭 2"""
    tech = await s.js("() => { const C=K.require('a2ctx'); const na=C.E.nextActions(C.st,C.viewer); const m=na.must.find(x=>x.kind==='research'); return m && m.items[0] ? m.items[0].tech : null; }")
    await press_next(s); await s.pg.wait_for_timeout(500)
    ok = await click_btn_in(s, f'[data-tech="{tech}"], .a2-rec, .a2-panel', r"연구 시작") if tech is not None else False
    if not ok and tech is not None and await s.exists(f'[data-tech="{tech}"]'): await s.click(f'[data-tech="{tech}"]'); ok = True
    await s.pg.wait_for_timeout(400)
    got = await s.js("() => K.require('a2ctx').st.factions[K.require('a2ctx').viewer].research")
    return got == tech and tech is not None, f"추천 {tech} 연구 {got}"

async def queue_step(s, strict=True):
    sug = await s.js("() => { const C=K.require('a2ctx'); const na=C.E.nextActions(C.st,C.viewer); const m=na.must.find(x=>x.kind==='queue'); return m && m.items[0] ? m.items[0] : null; }")
    await press_next(s); await s.pg.wait_for_timeout(500)
    ok = await click_btn_in(s, ".a2-panel, #a2-over", r"^\s*넣기")
    await s.pg.wait_for_timeout(400)
    q = await s.js("() => K.require('a2ctx').st.factions[K.require('a2ctx').viewer].queue.map(x => ({id:x.id, city:x.city}))")
    hit = bool(sug) and any(x["id"] == sug.get("id") and x["city"] == sug.get("city") for x in q)
    return ok and len(q) >= 1 and (hit or not strict), f"넣기={ok} 대기열 {q[:2]} 추천 {sug}" + ("" if hit else " (추천 항목과 다름 → 실패 [M2·M7])")

async def merchant_step(s):
    await press_next(s); await s.pg.wait_for_timeout(600)
    ok = await click_btn_in(s, ".a2-card, .k-sheet", r"보내기")
    await s.pg.wait_for_timeout(500)
    g = await s.js("() => { const C=K.require('a2ctx'); return C.st.units.filter(u => u.f===C.viewer && u.t==='merchant').map(u => u.goal); }")
    return ok and (not g or all(x is not None for x in g)), f"보내기={ok} 상인 목적지 {g}"

async def settle_step(s, meta):
    c = meta["settle"]["city"]
    await s.js("(c) => K.require('a2ctx').MV.focus(c, {zoom: 0.7, ms: 0})", c); await s.pg.wait_for_timeout(450)
    await s.click_city(c); await s.pg.wait_for_timeout(400)
    ok = await click_btn_in(s, ".a2-card__acts, .a2-card, .k-sheet", r"^\s*개척")
    if ok: await quiz_do(s, "skip"); await s.pg.wait_for_timeout(500)
    owned = await s.js("(c) => K.require('a2ctx').st.owner[c] === K.require('a2ctx').viewer", c)
    await s.js("() => { try { K.require('a2ctx').sheets.close(); } catch(e) {} }")
    return ok and owned, f"[개척]={ok} 소유={owned}"

async def flow_clicks(browser, screen):
    w, h = SCREENS[screen]; T = screen in ("390", "768")
    async def one(fix, fn, item_name, limit, exact=True, end=True):
        s = Sess(browser, w, h, fix, touch=T)
        try:
            await s.open(); st0 = await s.state()
            if not await s.exists("#a2-next"): REC.case("C-20", screen, item_name + " #a2-next 없음", False, "셀렉터 없음"); return
            ok, msg = await fn(s)
            n_act = s.clicks
            if end:
                if await s.exists("#a2-next"): await press_next(s)
                moved = await wait_turn_change(s, st0["turn"], st0["cur"])
            else: moved = True
            good = ok and moved and (s.clicks == limit if exact else s.clicks <= limit)
            REC.case("C-20", screen, item_name, good, f"행동 {n_act}클릭 / 종료 포함 {s.clicks} (합격 {'=' if exact else '≤'}{limit}) · {msg} · 종료={moved}")
        finally: await s.close()
    await one("ux_research", research_step, "연구 빔 → 추천 연구 → 종료 = 3", 3)
    await one("ux_queue_empty", queue_step, "공사 빔 → 추천 [넣기] (행동만) = 2", 2, end=False)
    await one("ux_merchant", merchant_step, "쉬는 상인 → 추천 목적지 [보내기] (행동만) = 2", 2, end=False)
    meta = fx_meta("ux_settle")
    await one("ux_settle", lambda s: settle_step(s, meta), "개척: 후보 누름 → [개척] → 종료 = 3", 3)
    async def neon(s):
        meta = fx_meta("ux_neon"); msgs = []; oks = True
        for step in (research_step, lambda x: queue_step(x, strict=False), merchant_step):   # Neon 한 턴의 목적은 클릭 수. 추천 일치는 공사 항목이 따로 봄
            ok, m = await step(s); oks &= ok; msgs.append(m[:40])
            await s.js("() => { try { K.require('a2ctx').closeOver(); } catch(e) {} }")
        ok, m = await settle_step(s, meta); oks &= ok; msgs.append(m)
        return oks, " | ".join(msgs)
    await one("ux_neon", neon, "Neon 한 턴(연구·공사·상인·개척·종료) ≤ 9", 9, exact=False)

# ------------------------------------------------------------------ S-1 정적 셀렉터 · C-11 자원 툴팁
STATIC_SEL = ["#a2-next", "#a2-next .a2-next__label", "#a2-next .a2-next__sub", "#a2-undo", "#a2-tabs", "#a2-news-btn", "#a2-lens-btn",
              "#a2-tabs .a2-tab[data-tab=tech]", "#a2-tabs .a2-tab[data-tab=trade]", "#a2-tabs .a2-tab[data-tab=diplo]", "#a2-tabs .a2-tab[data-tab=queue]", "#a2-tabs .a2-tab[data-tab=culture]"]
DOM_ONLY_SEL = ["#a2-newsbox", "#a2-drawer-log", "#a2-todo-drawer"]  # 닫혀 있어도 DOM에는 있어야 함

async def s1_check(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_mid14", touch=screen in ("390", "768"))
    try:
        await s.open()
        for sel in STATIC_SEL:
            ex = await s.js("(q) => !!document.querySelector(q)", sel); REC.case("S-1", screen, sel, ex, "" if ex else "없음")
        for sel in DOM_ONLY_SEL:
            ex = await s.js("(q) => !!document.querySelector(q)", sel); REC.case("S-1", screen, sel + " (DOM)", ex, "" if ex else "없음")
        r = await s.js("() => Object.keys(__ux.resInfo())")
        REC.case("S-1", screen, "자원 칸 [data-res] 5개 이상", len(r) >= 5, f"{r}")
    finally: await s.close()

async def c11_check(browser, screen):
    w, h = SCREENS[screen]; touch = screen in ("390", "768"); s = Sess(browser, w, h, "ux_mid14", touch=touch)
    try:
        await s.open(); await s.dismiss_notes()
        info = await s.js("() => __ux.resInfo()"); net = await s.js("() => { const C=K.require('a2ctx'); return C.E.income(C.st, C.viewer).net; }")
        keys = ["food", "prod", "gold", "cult", "sci"]
        if not info:
            REC.case("C-11", screen, "자원 칸([data-res]) 없음", False, "셀렉터 없음"); return
        for k in keys:
            if k not in info: REC.case("C-11", screen, f"{k} 칸", False, "없음"); continue
            txt = info[k]["text"]; n = net.get(k, 0)
            mark = ("+" if n >= 0 else "−") + str(abs(round(n)))
            ok = mark in txt or (k in ("prod", "sci") and (str(round(n)) in txt))
            REC.case("C-11", screen, f"{k} +N 상시 표시", ok, f'칸 글 "{txt}" 기대 {mark}')
        # 탭(터치)으로 툴팁 3줄
        for k in ("food", "gold"):
            if k not in info: continue
            await s.js("() => { const t=document.getElementById('a2-restip'); if (t) t.hidden = true; }")
            r = info[k]["rect"]; cx, cy = (r[0] + r[2]) / 2, (r[1] + r[3]) / 2
            if touch: await s.pg.touchscreen.tap(cx, cy)
            else: await s.pg.mouse.click(cx, cy)
            await s.pg.wait_for_timeout(400)
            tip = await s.js("""() => { const e = document.getElementById('a2-restip') || document.querySelector('.a2-tip, [role=tooltip]'); if (!e) return null; const r=e.getBoundingClientRect(); if (e.hidden || r.width<2) return null; return e.innerText; }""")
            if not tip: REC.case("C-11", screen, f"{k} 툴팁(탭)", False, "툴팁 없음"); continue
            lines = [x.strip() for x in tip.split("\n") if x.strip() and "내역 전체" not in x]
            head = re.search(r"([+−-]\d+)\s*/\s*턴", lines[0] if lines else "")
            total = int(head.group(1).replace("−", "-")) if head else None
            parts = 0
            for ln in lines[1:]:
                for m in re.findall(r"[+−-]\d+", ln): parts += int(m.replace("−", "-"))
            exp = round(net.get(k, 0))
            REC.case("C-11", screen, f"{k} 툴팁 3줄 (탭)", len(lines) >= 2 and total == exp and parts == total, f"줄 {len(lines)} 합계줄 {total} 묶음 합 {parts} 순수입 {exp}")
            await s.pg.keyboard.press("Escape")
    finally: await s.close()

# ------------------------------------------------------------------ C-15 덮개 · C-16 공사 칸
async def c15_check(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_mid14", touch=screen in ("390", "768"))
    try:
        await s.open(); await s.dismiss_notes()
        v0 = await s.js("() => JSON.stringify(K.require('a2ctx').MV.getView())")
        await s.open_tab("tech"); await s.pg.wait_for_timeout(500); await scene(s, screen, "mid14/over-tech")
        cols = await s.js("""() => { const cs=[...document.querySelectorAll('.a2-tt-era')]; return cs.map(c => { const cards=[...c.querySelectorAll('.a2-tech, [data-tech]')]; let full=0;
          cards.forEach(k => { const r=k.getBoundingClientRect(); if (r.width<2 || r.top<0 || r.bottom>innerHeight || r.left<0 || r.right>innerWidth) return; const pts=[[r.left+3,r.top+3],[r.right-3,r.top+3],[r.left+3,r.bottom-3],[r.right-3,r.bottom-3],[r.left+r.width/2,r.top+r.height/2]];
            if (pts.every(p => { const t=document.elementFromPoint(p[0],p[1]); return t && (t===k||k.contains(t)); })) full++; }); return {n: cards.length, full}; }); }""")
        if screen == "1366":
            REC.case("C-15", screen, "기술표 열마다 카드 ≥ 4장 완전히 보임", len(cols) >= 4 and all(c["full"] >= min(4, c["n"]) for c in cols), f"열 {len(cols)} 완전히 보이는 카드 {[c['full'] for c in cols]}")
        await s.close_panels()
        await s.open_tab("queue"); await s.pg.wait_for_timeout(500); await scene(s, screen, "mid14/over-queue")
        q = await s.js("""() => { const sc=document.querySelector('.a2-panel, #a2-over'); if(!sc) return null; let put=0; sc.querySelectorAll('button').forEach(b => { const r=b.getBoundingClientRect(); const t=b.textContent.replace(/\\s+/g,' ');
            if (r.width>1 && r.bottom<=innerHeight && r.top>=0 && (/넣기/.test(t) || (b.classList.contains('a2-opt') && !b.classList.contains('is-locked') && b.getAttribute('aria-disabled')!=='true'))) put++; });
          const sum=[...sc.querySelectorAll('summary, button')].find(x => /잠긴\\s*(것\\s*)?\\d+/.test(x.textContent)); const det = sum && sum.closest('details'); const lockedVisible=[...sc.querySelectorAll('.is-locked')].filter(x => { const r=x.getBoundingClientRect(); return r.width>1 && r.height>1; }).length;
          return {put, hasSum: !!sum, folded: !!sum && (det ? !det.open : sum.getAttribute('aria-expanded') === 'false'), lockedVisible}; }""")
        if screen == "1366":
            REC.case("C-15", screen, "공사 판 첫 화면 '지금 넣을 수 있음' 줄 ≥ 3", bool(q) and q["put"] >= 3, f"{q}")
            REC.case("C-15", screen, "공사 판 잠김 줄은 접힘('잠긴 N ▾')", bool(q) and q["hasSum"] and q["folded"] and q["lockedVisible"] == 0, f"{q}")
        await s.close_panels()
        await s.open_tab("trade"); await s.pg.wait_for_timeout(500); await scene(s, screen, "mid14/over-trade")
        t = await s.js("""() => { const sc=document.querySelector('.a2-panel, #a2-over'); if(!sc) return 0; const rows=[...sc.querySelectorAll('*')].filter(e => { const t=e.textContent.replace(/\\s+/g,' '); if (!/\\S+\\s*→\\s*\\S+/.test(t) || !/\\+\\d+/.test(t)) return false; const r=e.getBoundingClientRect(); if (r.height<40||r.height>140||r.top<0||r.bottom>innerHeight) return false;
            return ![...e.children].some(c => { const ct=c.textContent.replace(/\\s+/g,' '); const cr=c.getBoundingClientRect(); return /\\S+\\s*→\\s*\\S+/.test(ct) && /\\+\\d+/.test(ct) && cr.height>=40; }); }); return rows.length; }""")
        if screen == "1366": REC.case("C-15", screen, "무역 판 추천 줄 ≥ 4 (스크롤 없이)", t >= 4, f"{t}줄")
        await s.close_panels()
        for nm in ("diplo", "culture"):
            await s.open_tab(nm); await s.pg.wait_for_timeout(400); await scene(s, screen, "mid14/over-" + nm); await s.close_panels()
        v1 = await s.js("() => JSON.stringify(K.require('a2ctx').MV.getView())")
        a, b = json.loads(v0), json.loads(v1)
        diff = max(abs(a[k] - b[k]) for k in a if isinstance(a[k], (int, float)) and k in b) if a else 0
        REC.case("C-15", screen, "덮개를 닫으면 카메라 view 차이 0", diff < 1e-6, f"최대 차이 {diff:.2e}")
    finally: await s.close()

async def c16_check(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_queue_full", touch=screen in ("390", "768")); m = fx_meta("ux_queue_full")
    try:
        await s.open(); await s.dismiss_notes()
        await s.js("(c) => { const C=K.require('a2ctx'); C.sel.city=c; }", m["city"])
        await s.open_tab("queue"); await s.pg.wait_for_timeout(500)
        # 고을 고르기: select → 순환 → 카드에서
        got = False
        if await s.exists("select.a2-citysel"):
            await s.pg.select_option("select.a2-citysel", str(m["city"])); await s.pg.wait_for_timeout(400); got = True
        txt = await s.js("() => (document.querySelector('.a2-panel, #a2-over') || document.body).textContent.replace(/\\s+/g,' ')")
        mm = re.search(r"지은\s*(\d+)\s*\+\s*대기\s*(\d+)\s*=\s*(\d+)\s*/\s*(\d+)\s*칸", txt)
        for _ in range(8):
            if mm: break
            if await s.exists(".a2-cycle__next"):
                await s.click(".a2-cycle__next"); txt = await s.js("() => (document.querySelector('.a2-panel, #a2-over') || document.body).textContent.replace(/\\s+/g,' ')")
                mm = re.search(r"지은\s*(\d+)\s*\+\s*대기\s*(\d+)\s*=\s*(\d+)\s*/\s*(\d+)\s*칸", txt)
            else: break
        REC.case("C-16", screen, "'지은 N + 대기 M = K/K칸' 형식", bool(mm), "없음" if not mm else mm.group(0))
        if mm:
            n_, m_, k1, k2 = map(int, mm.groups())
            REC.case("C-16", screen, "숫자 = 엔진(지은 + 대기 = 칸 수 = K/K)", n_ + m_ == k1 == k2 == m["slots"] and n_ == m["builtN"] and m_ == m["queuedM"], f"글 {n_}+{m_}={k1}/{k2} 기대 {m['builtN']}+{m['queuedM']}={m['slots']}")
        bad = ("자리가 없" in txt) and bool(re.search(r"칸\s*2\s*개", txt))
        REC.case("C-16", screen, "'자리가 없어요'와 '칸 2개' 모순 0", not bad, "모순 있음" if bad else "없음")
        t = await s.js("() => (document.querySelector('.a2-panel, #a2-over') || document.body).textContent.replace(/\\s+/g,' ')")
        await s.close_panels(); await s.open_tab("trade"); await s.pg.wait_for_timeout(400)
        tt = await s.js("() => (document.querySelector('.a2-panel, #a2-over') || document.body).textContent.replace(/\\s+/g,' ')")
        # 문장 담당(10_agy_fix_app2_text #64)이 "무역로가 꽉 찼어요(1/1). 장터나 포구를 지으면…"으로 바꿈 → "한도" 또는 "꽉 찼" 둘 다 인정
        REC.case("C-15", screen, "무역 한도 꽉 참 안내(한도·장터·무역항 문구)", bool(re.search(r"한도|꽉\s*찼", tt)) and bool(re.search(r"장터|무역항|포구", tt)), "문구 " + ("있음" if re.search(r"한도|꽉\s*찼", tt) else "없음"))
    finally: await s.close()

# ------------------------------------------------------------------ C-21 되돌리기
RANDSEQ = r"""(seed) => { const C=K.require('a2ctx'), E=C.E; let x = (seed * 2654435761) >>> 0; const rnd = () => { x = (x + 0x6D2B79F5) >>> 0; let t = x; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = a => a[Math.floor(rnd() * a.length)]; const f = C.viewer; const hashes = [E.hash(C.st)], acts = [];
  for (let tries = 0; tries < 80 && acts.length < 20; tries++) { const st = C.st, F = st.factions[f], L = E.legal(st, f); let a = null; const r = rnd();
    try {
      if (r < 0.2) { const cs = C.myCities(); const c = pick(cs); const o = E.buildOptions(st, f, c).filter(o => o.ok && o.kind === 'bld' && o.id !== 'wall'); if (o.length && F.queue.length < 4) a = { type: 'queueAdd', item: { kind: 'bld', id: pick(o).id, city: c } }; }
      else if (r < 0.3 && F.queue.length) a = { type: 'queueRemove', idx: Math.floor(rnd() * F.queue.length) };
      else if (r < 0.4 && F.queue.length > 1) a = { type: 'queueMove', idx: 0, dir: 1 };
      else if (r < 0.5 && L.research.length) { const q = pick(L.research); a = { type: 'research', tech: q.id != null ? q.id : q }; }
      else if (r < 0.62) { const us = L.units.filter(u => u.t !== 'merchant' && Object.keys(u.moves).length); if (us.length) { const u = pick(us); const to = pick(Object.keys(u.moves).map(Number).filter(c => c !== u.at)); if (to != null) a = { type: 'move', unit: u.id, to }; } }
      else if (r < 0.72) { const us = st.units.filter(u => u.f === f); if (us.length) { const u = pick(us); a = { type: 'unitHold', unit: u.id, hold: !u.hold }; } }
      else if (r < 0.8 && L.cultureSettle && L.cultureSettle.targets && L.cultureSettle.targets.length && L.cultureSettle.have >= L.cultureSettle.cost) { const t = L.cultureSettle.targets[0]; a = { type: 'cultureSettle', city: t.city != null ? t.city : t }; }
      else if (r < 0.9) { const p = L.policies.filter(p => p.ok); if (p.length && F.policies.length < L.policySlots) a = { type: 'policy', id: pick(p).id }; }
      else { const tl = Object.keys(E.rules.TECHS).map(Number).filter(t => !F.techs[t]); if (tl.length) a = { type: 'researchGoal', tech: pick(tl) }; }
    } catch (e) {}
    if (!a) continue; const res = C.act(a, { quiet: true }); if (res && res.ok) { acts.push(a.type); hashes.push(E.hash(C.st)); } }
  return { hashes, acts }; }"""

async def c21_check(browser, screen, nseeds):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_mid14", touch=screen in ("390", "768"))
    try:
        await s.open(); await s.dismiss_notes()
        if not await s.exists("#a2-undo"):
            REC.case("C-21", screen, "#a2-undo 없음", False, "셀렉터 없음 — 되돌리기 시험 못 함"); return
        bad = 0; total = 0; seqs = 0; worst = ""
        for seed in range(1, nseeds + 1):
            r = await s.js(RANDSEQ, seed); hs, ac = r["hashes"], r["acts"]; seqs += 1; fail = False
            for k in range(len(ac), 0, -1):
                if await s.js("() => { const b=document.getElementById('a2-undo'); return !b || b.disabled || b.getAttribute('aria-disabled')==='true'; }"): fail = True; worst = f"seed {seed}: {k}번째 되돌리기 버튼 비활성"; break
                await s.click("#a2-undo", timeout=3000); await s.pg.wait_for_timeout(60)
                hh = await s.js("() => K.require('a2ctx').E.hash(K.require('a2ctx').st)"); total += 1
                if hh != hs[k - 1]: fail = True; worst = f"seed {seed}: {ac[k-1]} 되돌린 뒤 해시 불일치"; break
            if fail:
                bad += 1
                await s.js("(h) => { const C=K.require('a2ctx'); }", 0)
                if bad >= 3: break
        REC.case("C-21", screen, f"무작위 {seqs}열 · 되돌리기 {total}번 모두 해시 복원", bad == 0 and total > 0, f"실패 열 {bad} {worst}")
        # 끊는 행동
        await s.js("() => { const C=K.require('a2ctx'); const qid=C.E.pickQuiz(C.st, C.viewer, 'daily'); const q=C.E.W().quiz.byId[qid]; C.act({type:'quizAnswer', kind:'daily', qid, choice:q.answer, reward:'sci'}, {quiet:true}); }")
        await s.pg.wait_for_timeout(300)
        d = await s.js("() => { const b=document.getElementById('a2-undo'); if(!b) return null; const reason=(b.getAttribute('title')||'')+(b.getAttribute('aria-label')||'')+(b.parentElement?b.parentElement.textContent:''); return {dis: b.disabled || b.getAttribute('aria-disabled')==='true', reason: reason.replace(/\\s+/g,' ').slice(0,80)}; }")
        REC.case("C-21", screen, "끊는 행동(문제 풀이) 뒤 비활성 + 이유", bool(d and d["dis"] and re.search(r"되돌릴 수 없|없어요|없습니다", d["reason"])), f"{d}")
        # 온라인 방 모의
        await s.js("""() => { const C=K.require('a2ctx'); C.kind='online'; C.ses = {role:'host', canAct: () => true, mySeat: 0, viewSeat: 0, on: () => () => {}, send: () => Promise.resolve({ok:true}), leave(){}}; try { C.hud.render(); C.refresh(); } catch(e) {} }""")
        await s.pg.wait_for_timeout(300)
        vis = await s.exists("#a2-undo")
        REC.case("C-21", screen, "온라인 방(모의)에서 되돌리기 버튼 없음", not vis, f"보임={vis}")
    finally: await s.close()

# ------------------------------------------------------------------ C-22 순환
async def c22_check(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_war", touch=screen in ("390", "768")); m = fx_meta("ux_war")
    try:
        await s.open(); await s.dismiss_notes()
        idle = m["idleUnits"]; hold, skip = idle[0], idle[1]
        info = await s.js("""(a) => { const C=K.require('a2ctx'), E=C.E; C.act({type:'unitHold', unit:a[0], hold:true}, {quiet:true}); C.skip = C.skip || {}; C.skip[a[1]] = C.st.turn;
          const na = E.nextActions(C.st, C.viewer, {skip: [a[1]]}); const need = (na.must.find(x => x.kind==='unit') || {items: []}).items.map(i => i.unit);
          const movers = C.st.units.filter(u => u.f===C.viewer && u.t!=='merchant' && u.mv>0 && !u.moved && !u.acted && !u.hold && !(C.skip[u.id]===C.st.turn)).map(u => u.id);
          const mer = C.st.units.filter(u => u.f===C.viewer && u.t==='merchant' && u.goal!=null).map(u => u.id);
          C.clearSel && C.clearSel(); return {need, movers, mer}; }""", [hold, skip])
        seq = []
        for i in range(max(8, len(info["movers"]) + 2)):
            await s.pg.keyboard.press("."); await s.pg.wait_for_timeout(250)
            seq.append(await s.js("() => K.require('a2ctx').sel.unit"))
        need, movers = set(info["need"]), set(info["movers"])
        seen_first = []
        for u in seq:
            if u not in seen_first and u is not None: seen_first.append(u)
        excl = [u for u in seq if u in (hold, skip) or u in info["mer"]]
        REC.case("C-22", screen, "대기·지키기·이동 중 상인 제외", not excl, f"순환 {seq[:8]} 제외 대상 등장 {excl}")
        head = seen_first[:len(need)]
        REC.case("C-22", screen, "필요 묶음이 먼저", len(need) > 0 and set(head) == need, f"필요 {sorted(need)} 먼저 {head}")
        REC.case("C-22", screen, "필요 아닌 이동 가능 부대도 뒤에 돈다", movers - need <= set(seen_first), f"나머지 {sorted(movers - need)} 순환에 {seen_first}")
        await s.pg.keyboard.press(","); await s.pg.wait_for_timeout(250)
        back = await s.js("() => K.require('a2ctx').sel.unit")
        REC.case("C-22", screen, "',' = 이전 대상", back is not None and back != seq[-1], f"마지막 {seq[-1]} → {back}")
    finally: await s.close()

# ------------------------------------------------------------------ C-41 2D 같은 표시
async def c41_check(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_mid14", touch=screen in ("390", "768")); m = fx_meta("ux_mid14")
    try:
        await s.open(); await s.dismiss_notes()
        async def snap():
            await s.js("(c) => K.require('a2ctx').MV.focus(c, {zoom: 0.65, ms: 0})", m["rivalCenterCity"]); await s.pg.wait_for_timeout(900)
            bn = await s.js("() => __ux.banners()"); lens = await s.js("() => ({btn: !!document.getElementById('a2-lens-btn'), pins: document.querySelectorAll('.a2-pin, .kmap-lb--note, [data-pin]').length})")
            return {b["city"]: (b["text"], b["shape"], norm_f(b["f"]), re.sub(r"\s+", " ", b["cls"])) for b in bn if b["city"] != ""}, lens
        # 3D·2D 모두 같은 렌즈 상태(개척 렌즈 켠 뒤)에서 찍어 비교(E2 고침: 예전엔 3D만 렌즈 켜기 전이라 개척 후보 배너가 달랐음)
        await s.pg.keyboard.press("2"); await s.pg.wait_for_timeout(500)
        b3, l3 = await snap()
        lens3 = await s.js("() => ({on: !!document.querySelector('.a2-lens-opt[data-lens=settle][aria-checked=true], .a2-lens-opt[data-lens=settle][aria-pressed=true], .a2-lens-opt[data-lens=settle].is-on'), bar: /(렌즈|지도 보기):\\s*개척/.test(document.body.innerText)})")
        await s.js("() => { const C=K.require('a2ctx'); C.MV.setMode('2d'); C.syncMap(true); }"); await s.pg.wait_for_timeout(900)
        mode = await s.js("() => K.require('a2ctx').MV.mode")
        b2, l2 = await snap()
        lens2 = await s.js("() => ({on: !!document.querySelector('.a2-lens-opt[data-lens=settle][aria-checked=true], .a2-lens-opt[data-lens=settle][aria-pressed=true], .a2-lens-opt[data-lens=settle].is-on'), bar: /(렌즈|지도 보기):\\s*개척/.test(document.body.innerText)})")
        common = set(b3) & set(b2)
        REC.case("C-41", screen, "2D로 바뀜", mode == "2d", f"mode={mode}")
        REC.case("C-41", screen, "2D에도 배너가 있다", len(b2) > 0, f"3D {len(b3)}개 / 2D {len(b2)}개")
        diff = [c for c in common if b3[c] != b2[c]]
        REC.case("C-41", screen, "같은 고을은 같은 배너(글·모양·세력·상태 class)", len(common) >= 3 and not diff, f"공통 {len(common)}개 중 다름 {len(diff)} {diff[:2]}")
        REC.case("C-41", screen, "렌즈 상태가 2D에서도 유지", (lens3["on"] or lens3["bar"]) and (lens2["on"] or lens2["bar"]), f"3D {lens3} 2D {lens2}")
        REC.case("C-41", screen, "렌즈 버튼 #a2-lens-btn 3D·2D 모두", l3["btn"] and l2["btn"], f"{l3['btn']}/{l2['btn']}")
        # M7: 핀이 0개인 채로 0 = 0 비교하면 통과였음 → 렌즈 4(지형·산출) + 내 고을 고른 뒤 핀 ≥ 1을 만들어 비교
        async def pins_now(mode_label):
            cap = m.get("capital", 0)
            await s.js("(c) => { const C=K.require('a2ctx'); K.require('a2lens').set('terrain'); C.clearSel(); C.selectCity(c); }", cap); await s.pg.wait_for_timeout(1100)
            return await s.js("() => { const o = []; document.querySelectorAll('.a2-pin').forEach(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); if (r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05) o.push(e.textContent.replace(/\\s+/g, ' ').trim().slice(0, 20)); }); return o; }")
        p2 = await pins_now("2d")
        await s.js("() => { const C=K.require('a2ctx'); C.MV.setMode('3d'); C.syncMap(true); }"); await s.pg.wait_for_timeout(1000)
        p3 = await pins_now("3d")
        REC.case("C-41", screen, "근거 핀: 렌즈 4 + 고을 고른 뒤 3D에 핀 ≥ 1개 (0이면 실패) [M7]", len(p3) >= 1, f"3D 핀 {len(p3)}개 {p3[:3]}")
        REC.case("C-41", screen, "근거 핀: 2D에도 핀 ≥ 1개 [M7]", len(p2) >= 1, f"2D 핀 {len(p2)}개 {p2[:3]}")
        REC.case("C-41", screen, "근거 핀 개수·글 3D = 2D (둘 다 1개 이상일 때만 통과) [M7]", len(p3) >= 1 and sorted(p3) == sorted(p2), f"3D {len(p3)}개 {p3[:3]} / 2D {len(p2)}개 {p2[:3]}")
    finally: await s.close()


# ------------------------------------------------------------------ U-1 되돌리기 글자 (M3)
async def u1_check(browser, screen):
    w, h = SCREENS[screen]
    for fx in ("ux_research", "ux_war"):
        s = Sess(browser, w, h, fx, touch=screen in ("390", "768"))
        try:
            await s.open(); await s.dismiss_notes()
            r = await s.js("""() => { const b = document.getElementById('a2-undo'); if (!b) return {exists: false}; const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
              let t = ''; const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) { const p = n.parentElement; if (p.closest('[aria-hidden=true]')) continue; const pc = getComputedStyle(p); if (pc.display === 'none' || pc.visibility === 'hidden' || parseFloat(pc.fontSize) < 1) continue; t += n.nodeValue; }
              // 버튼 바로 위·옆 글(되돌리기 줄)도 "보이는 글자"로 인정: #a2-next 안의 .a2-next__undo-label 류
              const near = document.querySelector('#a2-next .a2-next__undo-label, #a2-next .a2-next__ulabel, #a2-next [class*=undo][class*=label], #a2-next [class*=undo-tx], #a2-next [class*=undo__t]');
              return {exists: true, hidden: b.hidden || cs.display === 'none' || r.width < 2, text: t.replace(/\\s+/g, ' ').trim(), near: near ? near.textContent.trim() : '', w: r.width, h: r.height}; }""")
            if not r["exists"]: REC.case("U-1", screen, f"{fx} #a2-undo 없음", False, "셀렉터 없음"); continue
            vis = (r["text"] + " " + r["near"]).strip()
            if r["hidden"] and band_of(screen) == "N":
                # 총괄 결정: 390 인장 판의 되돌리기 숨김은 의도. 메뉴의 [되돌리기] 줄에 보이는 글자가 있어야 통과
                await s.click(".a2-hud__menu", timeout=3000); await s.pg.wait_for_timeout(500)
                mt = await s.js("() => { const b = document.querySelector('.a2-menu__undo'); if (!b) return null; const r = b.getBoundingClientRect(); return {t: b.textContent.replace(/\\s+/g, ' ').trim(), vis: r.width > 8 && r.height > 8}; }")
                REC.case("U-1", screen, f"{fx} N 폭: 메뉴 [되돌리기] 줄에 보이는 글자 [M3]", bool(mt and mt["vis"] and re.search(r"[가-힣]{2,}", mt["t"])), f"메뉴 줄 {mt}")
                await s.js("() => { try { document.querySelector('.k-scrim .k-dialog__actions .k-btn, .k-dialog__close').click(); } catch (e) {} }")
                continue
            REC.case("U-1", screen, f"{fx} 되돌리기 버튼에 보이는 글자 [M3]", not r["hidden"] and bool(re.search(r"[가-힣]{2,}", vis)), f"보이는 글 \"{vis}\" 버튼 {r['w']:.0f}x{r['h']:.0f} (아이콘만이면 실패)")
        except Exception as e: REC.case("ERR", screen, f"U-1 {fx}: {type(e).__name__}", False, str(e)[:150])
        finally: await s.close()

# ------------------------------------------------------------------ U-2 수업 판 과학 막대 (M5)
async def u2_check(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_lesson_last", touch=screen in ("390", "768"))
    try:
        await s.open(); await s.dismiss_notes()
        mode = await s.js("() => K.require('a2ctx').st.mode")
        REC.case("U-2", screen, "시험 전제: 수업 판(lesson)", mode == "lesson", f"mode={mode}")
        await s.js("() => K.require('a2ctx').openOver('victory')"); await s.pg.wait_for_timeout(700)
        r = await s.js("""() => { const rows = Array.from(document.querySelectorAll('.a2-vic__row')); const row = rows.find(x => /과학 승리/.test((x.querySelector('.a2-vic__h') || x).textContent)); if (!row) return {row: false};
          const rv = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05 && !e.closest('[hidden]') && !e.closest('details:not([open]) > :not(summary)'); };
          const bars = Array.from(row.querySelectorAll('.a2-vic__b')); const shown = bars.filter(rv);
          const dis = (e) => { for (let p = e; p && p !== document.body; p = p.parentElement) { const c = String(p.className); if (p.getAttribute('aria-disabled') === 'true' || p.hasAttribute('disabled') || /(^|[ _-])(disabled|dim|locked|na|off|muted-row|closed|collapsed)([ _-]|$)/.test(c) || parseFloat(getComputedStyle(p).opacity) <= 0.6) return true; if (p === row) break; } return false; };
          const active = shown.filter(b => !dis(b));
          return {row: true, rowVisible: rv(row), bars: bars.length, shown: shown.length, active: active.length, rowDis: dis(row), text: row.textContent.replace(/\\s+/g, ' ').trim().slice(0, 60)}; }""")
        if not r["row"]: REC.case("U-2", screen, "과학 줄이 아예 없음(숨김 처리) [M5]", True, "줄 없음")
        else:
            ok = (not r["rowVisible"]) or r["shown"] == 0 or r["active"] == 0 or r["rowDis"]
            REC.case("U-2", screen, "수업 판에서 과학 막대가 안 보이거나 비활성 [M5]", ok, f"줄 보임={r['rowVisible']} 막대 {r['bars']}개 중 보임 {r['shown']} 활성 {r['active']} 줄 비활성={r['rowDis']} · \"{r['text']}\"")
        await s.shot("u2")
    except Exception as e: REC.case("ERR", screen, f"U-2: {type(e).__name__}", False, str(e)[:150])
    finally: await s.close()

# ------------------------------------------------------------------ U-3 배너 누르면 고을 카드 (Fable 보통1)
async def u3_check(browser, screen):
    w, h = SCREENS[screen]
    for fx in ("ux_empty", "ux_war", "ux_mid14"):
        s = Sess(browser, w, h, fx, touch=screen in ("390", "768"))
        try:
            await s.open(); await s.dismiss_notes()
            info = await s.js("""() => { const C=K.require('a2ctx'), st=C.st, f=C.viewer; const cap = st.factions[f].capital; const mine = []; st.owner.forEach((o, i) => { if (o === f) mine.push(i); });
              const withUnit = mine.filter(i => i !== cap && st.units.some(u => u.f === f && u.at === i && u.mv > 0));
              const unitCap = st.units.some(u => u.f === f && u.at === cap && u.mv > 0);
              return {cap, other: withUnit.length ? withUnit[0] : (mine.find(i => i !== cap) ?? null), unitCap, otherUnit: withUnit.length > 0}; }""")
            targets = [("도읍", info["cap"], info["unitCap"])]
            if info["other"] is not None: targets.append(("내 고을", info["other"], info["otherUnit"]))
            for label, city, hasUnit in targets:
                await s.js("() => { const C=K.require('a2ctx'); try { C.clearSel(); C.sheets.close(); } catch (e) {} }")
                await s.js("(c) => K.require('a2ctx').MV.focus(c, {zoom: 0.7, ms: 0})", city); await s.pg.wait_for_timeout(900); await s.dismiss_notes()
                pos = await s.js("""(c) => { const b = document.querySelector('.kmap-bn[data-city="' + c + '"]'); if (!b) return null; const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
                  if (x < 2 || y < 2 || x > innerWidth - 2 || y > innerHeight - 2) return {off: true}; const hit = document.elementFromPoint(x, y); return {x, y, hit: !!hit && (hit === b || b.contains(hit))}; }""", city)
                name = f"{fx} {label}(고을 {city}{', 내 부대 있음' if hasUnit else ''}) 배너 누르기 [Fable 보통1]"
                if not pos or pos.get("off") or not pos.get("hit"): REC.case("U-3", screen, name, False, f"배너를 누를 수 없음 {pos}"); continue
                await s.click_xy(pos["x"], pos["y"]); await s.pg.wait_for_timeout(700)
                r = await s.js("""(c) => { const C=K.require('a2ctx'); const card = document.querySelector('.a2-card:not([hidden])'); const wh = card ? (card.querySelector('.a2-card__what') || card).textContent.replace(/\\s+/g, ' ').trim().slice(0, 40) : '';
                  return {selCity: C.sel.city, selUnit: C.sel.unit, card: !!card, what: wh, name: C.cname(c)}; }""", city)
                ok = r["selCity"] == city and r["selUnit"] is None and r["card"] and r["name"] in r["what"]
                REC.case("U-3", screen, name, ok, f"고른 고을 {r['selCity']} 고른 부대 {r['selUnit']} 카드 {r['card']} 머리 \"{r['what']}\" (기대: {r['name']} 고을 카드)")
        except Exception as e: REC.case("ERR", screen, f"U-3 {fx}: {type(e).__name__}", False, str(e)[:150])
        finally: await s.close()

# ------------------------------------------------------------------ U-4 온라인 방 만들기 화면 (S1·M6)
async def u4_check(browser, screen):
    w, h = SCREENS[screen]
    ctx = await browser.new_context(viewport={"width": w, "height": h}, has_touch=screen in ("390", "768"))
    pg = await ctx.new_page(); pg.set_default_timeout(7000); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:120]))
    try:
        await pg.goto(URL); await pg.wait_for_selector(".a2-title__h", timeout=25000)
        # 실제 연결 없이 방 만들기 화면만 연다(a2lobby.show는 호스트·손님 입력 화면)
        await pg.evaluate("() => K.require('a2lobby').show()"); await pg.wait_for_timeout(500)
        r = await pg.evaluate("""() => { const root = document.querySelector('.a2-lobby'); if (!root) return {screen: false};
          const col = Array.from(root.querySelectorAll('section.a2-col')).find(x => /방 만들기/.test(x.textContent)) || root;
          const sets = Array.from(col.querySelectorAll('fieldset')).map(f => { const lg = f.querySelector('legend'); const chk = f.querySelector('input:checked'); return {legend: lg ? lg.textContent.trim() : '', opts: Array.from(f.querySelectorAll('label')).map(l => l.textContent.replace(/\\s+/g, ' ').trim().slice(0, 14)), checked: chk ? (chk.closest('label') || {textContent: chk.value}).textContent.replace(/\\s+/g, ' ').trim().slice(0, 14) : null, vis: f.getBoundingClientRect().height > 4}; });
          return {screen: true, sets}; }""")
        if not r["screen"]: REC.case("U-4", screen, "온라인 방 만들기 화면이 열림", False, f"열리지 않음 {errs}"); return
        REC.case("U-4", screen, "온라인 방 만들기 화면이 열림(연결 없이)", True, "")
        diff = next((x for x in r["sets"] if re.search(r"난이도", x["legend"])), None)
        goal = next((x for x in r["sets"] if re.search(r"수업 (초점 )?목표|초점 목표", x["legend"])), None)
        REC.case("U-4", screen, "방 만들기에 AI 난이도 고르기가 있음 [S1]", bool(diff and diff["vis"] and len(diff["opts"]) >= 2), f"칸 {[x['legend'] for x in r['sets']]}")
        REC.case("U-4", screen, "난이도 기본값 = 쉬움 [S1]", bool(diff and diff["checked"] and "쉬움" in diff["checked"]), f"기본 {diff['checked'] if diff else None}")
        REC.case("U-4", screen, "방 만들기에 수업 초점 목표 고르기가 있음 [M6]", bool(goal and goal["vis"]), f"칸 {[x['legend'] for x in r['sets']]}")
    except Exception as e: REC.case("ERR", screen, f"U-4: {type(e).__name__}", False, str(e)[:150])
    finally: await ctx.close()

# ------------------------------------------------------------------ C-42 움직임 줄이기
async def c42_check(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_mid14", reduced=True, touch=screen in ("390", "768"))
    try:
        await s.open(); await s.dismiss_notes()
        REC.case("C-42", screen, "reduced-motion 켜짐", await s.js("() => K.reducedMotion ? K.reducedMotion() : matchMedia('(prefers-reduced-motion: reduce)').matches"), "")
        MOVE = ["transform", "left", "top", "right", "bottom", "width", "height", "translate", "scale", "margin", "inset"]
        async def probe(name, sel, trigger):
            await trigger(); await s.pg.wait_for_timeout(30)
            r = await s.js("""(sel) => { const e=document.querySelector(sel); if(!e) return null; const cs=getComputedStyle(e); const as=document.getAnimations().filter(a => a.effect && a.effect.target && (a.effect.target===e || e.contains(a.effect.target)));
              const props=[]; as.forEach(a => { try { a.effect.getKeyframes().forEach(k => Object.keys(k).forEach(p => { if (!['offset','easing','composite','computedOffset'].includes(p)) props.push(p); })); } catch(x) {} });
              return {td: cs.transitionDuration, tp: cs.transitionProperty, an: cs.animationName, ad: cs.animationDuration, props: [...new Set(props)]}; }""", sel)
            if r is None: REC.case("C-42", screen, f"{name} 요소({sel}) 없음", False, "셀렉터 없음"); return
            mx = max([float(x.replace("s", "")) if x.endswith("s") and not x.endswith("ms") else float(x.replace("ms", "")) / 1000 for x in r["td"].split(",")] or [0])
            bad = [p for p in r["props"] if p in MOVE]
            tp_bad = [p for p in r["tp"].split(",") if p.strip() in MOVE or p.strip() == "all"] if mx > 0 else []
            REC.case("C-42", screen, f"{name}: 불투명도 ≤120ms, 움직임 속성 0", mx <= 0.13 and not bad and not tp_bad, f"전환 {r['td']} / {r['tp']} 애니메이션 속성 {r['props']} 이름 {r['an']}")
        async def t_drawer(): await s.pg.keyboard.press("l")
        async def t_panel(): await s.open_tab("trade")
        async def t_note(): await make_notes(s, 1)
        await probe("일지 서랍", "#a2-drawer-log", t_drawer)
        await s.close_panels(); await s.pg.keyboard.press("Escape")
        await probe("오른쪽 판", ".a2-panel", t_panel)
        await s.close_panels()
        await probe("쪽지", ".a2-note", t_note)
        await s.pg.wait_for_timeout(300)
        inf = await s.js("() => document.getAnimations().filter(a => a.effect && a.effect.getTiming().iterations === Infinity).length")
        REC.case("C-42", screen, "무한 반복 애니메이션 0", inf == 0, f"{inf}개")
    finally: await s.close()

# ------------------------------------------------------------------ C-43 키보드만으로 3턴
async def c43_check(browser, screen):
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_neon", touch=False)
    try:
        await s.open(); await s.dismiss_notes(); await s.pg.mouse.move(w // 2, h // 2)
        kp = s.pg.keyboard.press
        # 개별 키
        h0 = (await s.state())["hash"]
        await kp("e"); await s.pg.wait_for_timeout(500)
        opened = await s.js("() => !!K.require('a2ctx').over || !!document.querySelector('.a2-panel') && document.querySelector('.a2-panel').getBoundingClientRect().width > 2")
        await kp("Escape"); await s.pg.wait_for_timeout(350)
        closed = await s.js("() => !K.require('a2ctx').over && !(document.querySelector('.a2-panel') && document.querySelector('.a2-panel').getBoundingClientRect().width > 2)")
        REC.case("C-43", screen, "E = 다음 행동(판 열림) / Esc = 닫기", opened and closed, f"열림 {opened} 닫힘 {closed}")
        await kp("2"); await s.pg.wait_for_timeout(500)
        lens = await s.js("() => /(렌즈|지도 보기):\\s*개척/.test(document.body.innerText) || !!document.querySelector('.a2-lens-opt[data-lens=settle][aria-checked=true], .a2-lens-opt[data-lens=settle][aria-pressed=true], .a2-lens-opt[data-lens=settle].is-on')")
        REC.case("C-43", screen, "2 = 개척 렌즈", lens, "")
        await kp("0"); await s.pg.wait_for_timeout(200)
        await kp("."); await s.pg.wait_for_timeout(300)
        sel = await s.js("() => { const C=K.require('a2ctx'); return C.sel.unit != null || C.sel.city != null; }")
        REC.case("C-43", screen, ". = 다음 대상 고름", sel, "")
        # 한 턴(연구·공사·상인)을 키보드로: E → Enter 반복, Ctrl+Z 시험
        async def must_n(): return (await s.state())["must"] or []
        before_q = None; did_undo = None
        for i in range(10):
            ms = await must_n()
            if not ms: break
            kind = ms[0]["kind"]
            if kind == "queue": before_q = (await s.state())["hash"]
            await kp("e"); await s.pg.wait_for_timeout(450); await kp("Enter"); await s.pg.wait_for_timeout(450)
            if kind == "queue" and before_q:
                after = (await s.state())["hash"]
                if after != before_q:
                    await kp("Control+z"); await s.pg.wait_for_timeout(300)
                    did_undo = (await s.state())["hash"] == before_q
                    # 다시 하기
                    await kp("e"); await s.pg.wait_for_timeout(450); await kp("Enter"); await s.pg.wait_for_timeout(450)
            await s.js("() => { const C=K.require('a2ctx'); try { if (document.querySelector('.k-scrim')) {} } catch(e) {} }")
        left = await must_n()
        REC.case("C-43", screen, "Ctrl+Z = 되돌리기(공사 넣기 되돌림)", did_undo is True, f"{did_undo}")
        turns_ok = 0
        for t in range(3):
            st0 = await s.state()
            for i in range(14):
                ms = await must_n()
                if not ms: break
                await kp("Escape"); await kp("e"); await s.pg.wait_for_timeout(400); await kp("Enter"); await s.pg.wait_for_timeout(400)
            ms = await must_n()
            if ms: break
            await kp("e"); moved = await wait_turn_change(s, st0["turn"], st0["cur"], 25000)
            if not moved: break
            turns_ok += 1; await s.pg.wait_for_timeout(600)
            for _ in range(3):
                if await s.js("() => !!document.querySelector('.k-scrim')"): await kp("Escape"); await s.pg.wait_for_timeout(300)
        REC.case("C-43", screen, "키보드(E·Enter)만으로 3턴 진행", turns_ok == 3 and s.clicks == 0, f"턴 {turns_ok}/3 마우스 클릭 {s.clicks} 남은 필수 {[m['kind'] for m in left]}")
    finally: await s.close()

# ------------------------------------------------------------------ 장면 모음 평가 (C-8·9·10·12)
def eval_scenes():
    for screen, sc in SCENES.items():
        if not sc: continue
        band = band_of(screen); n = len(sc)
        # C-8
        if want("C-8"):
            fails = [(x["tag"], c) for x in sc for c in x["audit"]["contrast"] if not c["disabled"]]
            REC.case("C-8", screen, f"보이는 글자 대비 미달 0 · 장면 {n}장", not fails and n > 0, f"미달 {len(fails)}곳 " + "; ".join(f"{t}:{c['el']} {c['ratio']}<{c['need']}" for t, c in fails[:3]))
            REC.case("C-8", screen, "장면 15장 이상", n >= 15 or screen == "768", f"{n}장")
        if want("C-9"):
            small = [(x["tag"], c) for x in sc for c in x["audit"]["small"]]
            REC.case("C-9", screen, "13px 미만 글자 0", not small and n > 0, f"{len(small)}곳 " + "; ".join(f"{t}:{c['el']} {c['px']}px" for t, c in small[:3]))
            tok = sc[0]["audit"]["tok"]; need_b = 15 if band == "N" else 16
            REC.case("C-9", screen, f"본문 토큰 ≥ {need_b}px", tok["body"] >= need_b - 0.01, f"--fs-body {tok['body']:.1f}px")
            btn = [(x["tag"], c) for x in sc for c in x["audit"]["btnSmall"]]
            REC.case("C-9", screen, "버튼 글자 ≥ 16px", not btn and n > 0, f"{len(btn)}곳 고유 " + str(sorted(set((c['el'], c['t'], c['px']) for t, c in btn))))
            tabs = [c for x in sc for c in x["audit"]["tabSmall"]]
            tneed = 13 if band == "N" else 16
            tbad = [c for c in tabs if c["px"] < tneed - 0.01]
            REC.case("C-9", screen, f"탭 이름 ≥ {tneed}px" + ("(N은 4.5.2 표기 13px)" if band == "N" else ""), bool(tabs) and not tbad, f"탭 글자 {len(tabs)}개 중 미달 {len(tbad)} {tbad[:2]}")
            numn = {"W": 18, "M": 17, "N": 16}[band]
            REC.case("C-9", screen, f"상단 자원 숫자 토큰 ≥ {numn}px", tok["num"] >= numn - 0.01, f"--fs-num {tok['num']:.1f}px")
            bnn = {"W": 16, "M": 15, "N": 14}[band]
            REC.case("C-9", screen, f"배너 지명 토큰 ≥ {bnn}px", tok["banner"] >= bnn - 0.01, f"--fs-banner {tok['banner']:.1f}px")
        if want("C-10"):
            bad = [(x["tag"], c) for x in sc if x["touch"] for c in x["touch"]["bad"]]
            REC.case("C-10", screen, "버튼·탭·목록 줄 ≥ 48×48 (지도 제외)", not bad and n > 0, f"작은 것 {len(bad)}곳 " + "; ".join(f"{c['el']}'{c['t']}' {c['w']}×{c['h']}" for t, c in bad[:3]))
        if want("C-12"):
            bad = [(x["tag"], z) for x in sc for z in x["strings"]]
            REC.case("C-12", screen, "괄호 조사·null·NaN·undefined 0", not bad and n > 0, f"{len(bad)}곳 " + "; ".join(f"{t}:{z}" for t, z in bad[:2]))

async def chalk_check(browser):
    """칠판 모드(1920): 본문 ≥ 24px, 최소 글자 ≥ 20px, 터치 56px"""
    w, h = SCREENS["1920"]; s = Sess(browser, w, h, "ux_mid14", chalk=True)
    try:
        await s.open(); await s.dismiss_notes()
        a = await s.js("() => __ux.audit()"); t = await s.js("() => __ux.touch(true)")
        REC.case("C-9", "1920-칠판", "본문 토큰 ≥ 24px", a["tok"]["body"] >= 23.99, f"--fs-body {a['tok']['body']:.1f}px (칠판 클래스 {a['chalk']})")
        small = [c for c in a["small"]]
        REC.case("C-9", "1920-칠판", "글자 최소 ≥ 20px(칠판 cap)", a["minPx"] >= 19.99, f"최소 {a['minPx']}px {a['minEl']}")
        REC.case("C-10", "1920-칠판", "터치 ≥ 56px", not t["bad"], f"작은 것 {len(t['bad'])}곳 {t['bad'][:2]}")
        mv = await s.js("() => __ux.mapVis(true)")
        REC.case("C-13", "1920-칠판", "칠판 모드 지도 보이는 면적 ≥ 80%", mv["visible"] >= 0.80, f"{mv['visible']*100:.1f}%")
        if want("C-2"):
            await make_notes(s, 2); await clip_check(s, "1920-칠판", "ux_mid14", "notes", chalk=True)
    finally: await s.close()
    if want("C-2"):
        for fx in ("ux_war", "ux_research", "ux_queue_empty"):
            s = Sess(browser, w, h, fx, chalk=True)
            try:
                await s.open(); await s.dismiss_notes(); await clip_check(s, "1920-칠판", fx, "base", chalk=True)
            except Exception as e: REC.case("ERR", "1920-칠판", f"clip {fx}: {type(e).__name__}", False, str(e)[:150])
            finally: await s.close()

async def c8_banner_border(browser, screen):
    """C-8 배너 테두리 ↔ 바깥 지도 인접 대비 ≥ 3:1, 자원 +N 글자 대비 ≥ 4.5"""
    w, h = SCREENS[screen]; s = Sess(browser, w, h, "ux_mid14", touch=screen in ("390", "768")); m = fx_meta("ux_mid14")
    try:
        await s.open(); await s.dismiss_notes()
        await s.js("(c) => K.require('a2ctx').MV.focus(c, {zoom: 0.65, ms: 0})", m["rivalCenterCity"]); await s.pg.wait_for_timeout(900); await s.dismiss_notes()
        bn = [b for b in await s.js("() => __ux.banners()") if b["vis"] and b["border"] and b["f"]]; img = await s.png(); low = []; mn = 99
        for b in bn[:40]:
            x0, y0, x1, y1 = b["rect"]; ox, oy = int((x0 + x1) / 2), int(y0 - 3)
            if oy < 0: continue
            r = ratio(b["border"], img.getpixel((ox, oy))); mn = min(mn, r)
            if r < 3: low.append((b["text"][:6], round(r, 2)))
        REC.case("C-8", screen, "배너 테두리 ↔ 바깥 지도 ≥ 3:1", len(bn) > 0 and not low, f"{len(bn)}개 중 미달 {len(low)} 최소 {mn:.2f} {low[:2]}" if bn else "배너 없음")
        info = await s.js("() => __ux.resInfo()"); bad = []
        for k, v in info.items():
            for nd in v["nodes"]:
                if re.match(r"^[+−-]\d+", nd["t"]) and nd["q"] < 4.5: bad.append((k, nd["t"], round(nd["q"], 2)))
        REC.case("C-8", screen, "자원 +N 글자 ≥ 4.5:1", bool(info) and not bad, f"미달 {bad}" if info else "자원 칸 없음")
    finally: await s.close()

# ------------------------------------------------------------------ 요약 출력
def summarize():
    rows = {}
    for c in REC.cases: rows.setdefault((c["item"], c["screen"]), []).append(c)
    def key(k): return (k[0] if k[0] != "ERR" else "Z", [list(SCREENS).index(k[1].split("/")[0].split("-")[0]) if k[1].split("/")[0].split("-")[0] in SCREENS else 9][0], k[1])
    out = []; any_fail = False
    print("\n" + "=" * 118)
    print(f"{'항목':5} {'화면':10} {'결과':4} {'통과':7}  측정·비고")
    print("-" * 118)
    for k in sorted(rows, key=key):
        cs = rows[k]; ok = sum(1 for c in cs if c["ok"]); bad = [c for c in cs if not c["ok"]]
        st = "통과" if not bad else "실패"; any_fail |= bool(bad)
        meas = "; ".join((c["name"].split(" ")[-1] if False else "") + c["measure"] for c in (bad or cs)[:1])[:78]
        title = ITEMS.get(k[0], "시험 오류")[:30]
        print(f"{k[0]:5} {k[1]:10} {st:4} {ok:>3}/{len(cs):<3}  {title} | {meas}")
        out.append({"item": k[0], "screen": k[1], "pass": ok, "total": len(cs), "status": st})
    print("=" * 118)
    fails = [c for c in REC.cases if not c["ok"]]
    if fails:
        print(f"\n실패 사례 {len(fails)}건(항목별 앞 8건):")
        cnt = {}
        for c in fails:
            cnt[c["item"]] = cnt.get(c["item"], 0) + 1
            if cnt[c["item"]] <= 8: print(f"  X {c['item']:5} [{c['screen']}] {c['name']} — {c['measure'][:150]}")
    # 측정 요약
    print("\n측정 요약(통과·실패와 별개로 읽을 값):")
    for scr in SCREENS:
        sc = SCENES.get(scr)
        if not sc: continue
        a0 = sc[0]["audit"]; mp = min(x["audit"]["minPx"] for x in sc)
        t = [x["touch"] for x in sc if x["touch"]]; tb = sum(len(x["bad"]) for x in t); cm = sum(len(x["audit"]["contrast"]) for x in sc)
        print(f"  {scr:5} 장면 {len(sc)}장 · 최소 글자 {mp:.1f}px · 대비 미달 {cm}곳 · 터치 48px 미달 {tb}곳 · 토큰 본문 {a0['tok']['body']:.0f}/UI {a0['tok']['ui']:.0f}/숫자 {a0['tok']['num']:.0f}/배너 {a0['tok']['banner']:.0f}px")
    for (item, scr), d in sorted(REC.metrics.items()): print(f"  {item} {scr}: {d}")
    for n in sorted(set(REC.notes))[:20]: print("  · " + n)
    nf = len(fails); npass = len(REC.cases) - nf
    print(f"\n[a2_ux_check] 사례 {len(REC.cases)}건: 통과 {npass} · 실패 {nf} · 항목×화면 {len(rows)}행 중 실패 {sum(1 for r in out if r['status']=='실패')}행")
    if ARGS.json:
        with open(ARGS.json, "w", encoding="utf8") as f: json.dump({"rows": out, "cases": REC.cases, "notes": REC.notes}, f, ensure_ascii=False, indent=1)
    return any_fail

# ------------------------------------------------------------------ 실행
async def main():
    if not os.path.exists(DIST): print("빌드가 없어요: " + DIST); return 2
    for n in ALL_FIX:
        if not os.path.exists(os.path.join(FIXDIR, n + ".json")): print(f"고정본이 없어요: {n} → node 02_build/tests/make_ux_fixtures.js"); return 2
    t0 = time.time(); q = ARGS.quick
    async with async_playwright() as p:
        b = await p.chromium.launch(args=LAUNCH)
        async def step(name, coro):
            t = time.time()
            try: await coro
            except Exception as e: REC.case("ERR", "-", f"{name}: {type(e).__name__}", False, str(e)[:160].replace("\n", " "))
            print(f"  [{time.strftime('%H:%M:%S')}] {name} {time.time()-t:.0f}s", flush=True)
        print(f"A2_DIST={DIST}\n화면 {SCR} · 항목 {sorted(ONLY) if ONLY else '전부'}", flush=True)
        if want("C-2", "C-8", "C-9", "C-10", "C-12", "C-13", "C-14"):
            for scr in SCR:
                fx = (QUICK_FIX if q else SWEEP[scr])
                for f in fx: await step(f"sweep {scr} {f}", sweep_fixture(b, scr, f))
            eval_scenes()
        if want("S-1"):
            for scr in SCR: await step(f"S-1 {scr}", s1_check(b, scr))
        if want("C-1"):
            for scr in SCR:
                for mode in (["3d"] if q else ["3d", "2d"]): await step(f"C-1 {scr} {mode}", c1_check(b, scr, mode))
        if want("C-3"):
            for scr in SCR:
                await step(f"C-3 {scr} skip", c3_check(b, scr, "skip"))
                if not q: await step(f"C-3 {scr} right", c3_check(b, scr, "right"))
        if want("C-5", "C-20"):
            for scr in SCR: await step(f"C-5 {scr}", flow_end_empty(b, scr))
        if want("C-6"):
            for scr in SCR: await step(f"C-6 {scr}", flow_c6(b, scr))
        if want("C-7"):
            for scr in SCR[:2]: await step(f"C-7 {scr}", flow_c7(b, scr))
        if want("C-8"):
            for scr in SCR: await step(f"C-8 {scr}", c8_banner_border(b, scr))
        if want("C-11"):
            for scr in SCR: await step(f"C-11 {scr}", c11_check(b, scr))
        if want("C-15"):
            for scr in SCR: await step(f"C-15 {scr}", c15_check(b, scr))
        if want("C-16"):
            for scr in SCR: await step(f"C-16 {scr}", c16_check(b, scr))
        if want("C-20"):
            for scr in SCR: await step(f"C-20 {scr}", flow_clicks(b, scr))
        if want("C-21"): await step("C-21", c21_check(b, "1366" if "1366" in SCR else SCR[0], 6 if q else 30))
        if want("C-22"): await step("C-22", c22_check(b, "1366" if "1366" in SCR else SCR[0]))
        if want("C-41"): await step("C-41", c41_check(b, "1366" if "1366" in SCR else SCR[0]))
        if want("U-1"):
            for scr in SCR: await step(f"U-1 {scr}", u1_check(b, scr))
        if want("U-2"): await step("U-2", u2_check(b, "1366" if "1366" in SCR else SCR[0]))
        if want("U-3"):
            for scr in SCR[:2]: await step(f"U-3 {scr}", u3_check(b, scr))
        if want("U-4"):
            for scr in SCR[:2]: await step(f"U-4 {scr}", u4_check(b, scr))
        if want("C-42"): await step("C-42", c42_check(b, "1366" if "1366" in SCR else SCR[0]))
        if want("C-43"): await step("C-43", c43_check(b, "1366" if "1366" in SCR else SCR[0]))
        if want("C-2", "C-9", "C-10", "C-13") and "1920" in SCR and not q: await step("칠판 모드", chalk_check(b))
        await b.close()
    print(f"\n걸린 시간 {time.time()-t0:.0f}초")
    return 1 if summarize() else 0

if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
