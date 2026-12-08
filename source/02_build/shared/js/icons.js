/* icons.js — 직접 그린 SVG 스프라이트 한 벌 (DESIGN.md 6장)
 * 24 격자 · 안전 여백 2 · 선 2 · 끝 모양 round · 모서리 반경 1 · 색은 currentColor 하나
 * 채움은 아이콘당 최대 한 곳(작은 점·인장 면)
 * 사용: K.require("icons").icon("food", 24, "식량")  ->  <svg><use href="#i-food"/></svg> 문자열
 */
K.define("icons", (K) => {
  "use strict";

  /* ---- 그림 데이터: 이름 -> <symbol> 안쪽 마크업 ----
   * 채움 조각은 fill="currentColor" stroke="none" (fill: currentColor, stroke: none) 로 표시한다. */
  const D = {
    /* 자원 · 앱2 */
    food:      '<path d="M7 3.5C8.5 8 9 10.5 9.3 12.7 7 14.5 5 17.5 5 21H19C19 17.5 17 14.5 14.7 12.7 15 10.5 15.5 8 17 3.5"/><path d="M12 3V21"/><path d="M9.3 12.7H14.7"/>',
    prod:      '<path d="M3 12.5H20C20 15 18 16 15.5 16V18H18V21H7V18H9.5V16C6 16 3 14.8 3 12.5Z"/><path d="M8 3.5 13.5 9"/><rect x="10.5" y="2" width="8" height="4.5" rx="1" transform="rotate(45 14.5 4.25)"/>',
    gold:      '<circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
    culture:   '<path d="M20.5 3.5 13.6 10.4"/><path d="M11.6 8.4 15.6 12.4"/><path d="M13.6 10.4C15.2 12 14.6 14.6 12.6 16.6 10.3 18.9 7 20.3 3.5 20.5 3.7 17 5.1 13.7 7.4 11.4 9.4 9.4 12 8.8 13.6 10.4Z"/>',
    science:   '<path d="M9 3H15"/><path d="M10 3V9.5L4.7 18.7A1.5 1.5 0 0 0 6 21H18A1.5 1.5 0 0 0 19.3 18.7L14 9.5V3"/><path d="M7.4 15.5H16.6"/>',
    morale:    '<circle cx="12" cy="7.5" r="3"/><path d="M6.5 21V18A5.5 5.5 0 0 1 17.5 18V21"/><circle cx="4.5" cy="10.5" r="1.9"/><path d="M2.5 19V17.3A3 3 0 0 1 5.4 14.5"/><circle cx="19.5" cy="10.5" r="1.9"/><path d="M21.5 19V17.3A3 3 0 0 0 18.6 14.5"/>',

    /* 자원 · 앱1 */
    step:      '<path d="M13 3C16.5 3.2 17.5 6.5 16.6 10 16 12.5 16.8 15 16.4 18 16 20.4 14.2 21.5 12 21.5 9.6 21.5 8.2 20 8.4 17.6 8.7 14.8 7.4 12.4 7.6 9 7.8 5.5 9.4 2.8 13 3Z"/><path d="M10 8H14.2M9.8 11.5H14.4"/><path d="M7.6 15.5C4.6 15.5 4.6 12.5 7.8 12.5M16.5 15.5C19.5 15.5 19.5 12.5 16.3 12.5"/>',
    knowledge: '<path d="M12 6V20"/><path d="M12 6C10 4.2 6 4 3 5V18C6 17 10 17.2 12 20 14 17.2 18 17 21 18V5C18 4 14 4.2 12 6Z"/>',
    seal:      '<path d="M9.5 3H14.5V10H9.5Z"/><rect x="6" y="10" width="12" height="5" rx="1"/><rect x="5" y="17.5" width="14" height="3.5" rx="1" fill="currentColor" stroke="none"/>',
    day:       '<path d="M4 10.5A8 8 0 0 0 20 10.5Z"/><path d="M12 18V21"/><path d="M8.5 21H15.5"/><path d="M12 15.5 15 3.5"/>',

    /* 계절 */
    spring:    '<path d="M3 21C7 17.5 9.5 14.5 12.8 11.5"/><path d="M8.5 15.4 5.5 14M11 12.9 10.5 9.5"/><path d="M16.6 4.3A2.5 2.5 0 0 1 19.74 6.58A2.5 2.5 0 0 1 18.54 10.27A2.5 2.5 0 0 1 14.66 10.27A2.5 2.5 0 0 1 13.46 6.58A2.5 2.5 0 0 1 16.6 4.3Z"/><circle cx="16.6" cy="7.6" r="1" fill="currentColor" stroke="none"/><circle cx="8.6" cy="7.6" r="1.7"/>',
    summer:    '<path d="M7.5 11.5A3.6 3.6 0 0 1 7.6 4.4 5 5 0 0 1 17 5.6 3.2 3.2 0 0 1 16.5 11.5Z"/><path d="M8 14.5 6.5 20M12.5 14.5 11 20M17 14.5 15.5 20"/>',
    autumn:    '<path d="M6 21C6 10 9 4.5 17.5 4"/><ellipse cx="9.5" cy="9.6" rx="1.1" ry="2.2" transform="rotate(25 9.5 9.6)"/><ellipse cx="14" cy="8.6" rx="1.1" ry="2.2" transform="rotate(8 14 8.6)"/><ellipse cx="18.2" cy="8.2" rx="1.1" ry="2.2" transform="rotate(-8 18.2 8.2)"/><path d="M6.2 15.5C9 15 10.8 16.6 11.4 19.4 8.6 20 6.8 18.6 6.2 15.5Z"/>',
    winter:    '<path d="M12 12 12 2M12 6.4 9.9 4.3M12 6.4 14.1 4.3M12 12 20.66 7M16.85 9.2 17.62 6.33M16.85 9.2 19.72 9.97M12 12 20.66 17M16.85 14.8 19.72 14.03M16.85 14.8 17.62 17.67M12 12 12 22M12 17.6 14.1 19.7M12 17.6 9.9 19.7M12 12 3.34 17M7.15 14.8 6.38 17.67M7.15 14.8 4.28 14.03M12 12 3.34 7M7.15 9.2 4.28 9.97M7.15 9.2 6.38 6.33"/>',

    /* 레이어 · 앱1 */
    "layer-region":    '<path d="M5 14C5.5 10.5 8 9 9.8 10.4 10.8 7.4 13.8 6.6 15.8 8.6 17.2 10 17.8 12 19 14Z"/><path d="M3 17.5Q5.25 15.5 7.5 17.5T12 17.5 16.5 17.5 21 17.5"/><path d="M3 21Q5.25 19 7.5 21T12 21 16.5 21 21 21"/>',
    "layer-terrain":   '<path d="M2.5 20 9 6.5 14 16.5 17 11.5 21.5 20Z"/><path d="M7.2 10.3 9 12.5 10.8 10.3"/>',
    "layer-river":     '<path d="M6.5 3C18 5 4 9.5 12 12.5 20 15.5 7.5 18.5 17 21"/><path d="M18 7.5C16.5 8.3 15 9.5 14.2 11"/>',
    "layer-climate":   '<path d="M6 19H11.5A3.7 3.7 0 0 0 11.8 11.7 4.6 4.6 0 0 0 3.6 13.3 2.9 2.9 0 0 0 6 19Z"/><path d="M16.5 14.2V5A2 2 0 0 1 20.5 5V14.2A3.2 3.2 0 1 1 16.5 14.2Z"/>',
    "layer-pop":       '<path d="M8 11V6L12 3 16 6V11Z"/><path d="M2.5 21V16L6.5 13 10.5 16V21Z"/><path d="M13.5 21V16L17.5 13 21.5 16V21Z"/>',
    "layer-industry":  '<path d="M3 21V11L8 8V11L13 8V11H21V21Z"/><path d="M16 11V4H19.5V11"/><path d="M7 16H8M12 16H13M17 16H18"/>',
    "layer-transport": '<path d="M9.6 3 5.2 21M14.4 3 18.8 21"/><path d="M8 7.5H16M6.6 12.5H17.4M5.2 17.5H18.8"/>',

    /* 부대 · 앱2 */
    "u-infantry":  '<path d="M4 20 15.2 8.8"/><path d="M13.64 7.24 20.2 3.8 16.76 10.36Z"/><path d="M12.4 12 8.6 8.2"/>',
    "u-cavalry":   '<path d="M12 21C12 18.5 11.4 16.8 9.5 16.1L6 17.3C4.2 17.8 2.8 16.3 3.4 14.6L7.5 8.6C8.8 6 10.8 4.4 13 3L14 6C17 6.6 19 9.2 19 13 19 16 18.2 18.8 17.5 21"/><circle cx="10.6" cy="10.6" r="1" fill="currentColor" stroke="none"/><path d="M16 9.2 13.6 12"/>',
    "u-artillery": '<circle cx="9" cy="16" r="5"/><path d="M9 11V21M4 16H14"/><path d="M8 11.5 17.5 5.5 20 9.5 11 15"/>',
    "u-navy":      '<path d="M12 3V15.5"/><path d="M12 4.5 19 13.5H12"/><path d="M10 7.5 5 13.5H10"/><path d="M3 15.5H21L18.2 20.5H5.8Z"/>',
    "u-merchant":  '<path d="M5.5 10C5 5.5 8.5 3 13 3 17.5 3 21 5.5 20.5 10Z"/><path d="M13 3V10"/><path d="M9.5 10 8 21M16.5 10 15 21"/><path d="M8.7 15.5H15.7"/><path d="M8.6 12C3.8 12.4 3.4 18.6 8 19.6"/>',

    /* 시설 · 앱2 */
    "f-market":    '<path d="M4.5 4H19.5L21 9H3Z"/><path d="M3 9A3 3 0 0 0 9 9 3 3 0 0 0 15 9 3 3 0 0 0 21 9"/><path d="M5 13V21H19V13"/><path d="M9.5 21V16.5H14.5V21"/>',
    "f-paddy":     '<path d="M7 5H17L21 19H3Z"/><path d="M4.9 12H19.1"/><path d="M10.3 5 9 19M13.7 5 15 19"/>',
    "f-mine":      '<g transform="rotate(35 12 12)"><path d="M3.5 10.5C5 5.5 8.8 3.5 12 3.5 15.2 3.5 19 5.5 20.5 10.5"/><path d="M12 3.5V21.5"/></g>',
    "f-port":      '<circle cx="12" cy="5" r="2"/><path d="M12 7V21"/><path d="M8 10.5H16"/><path d="M4 14C4 18 7.5 21 12 21 16.5 21 20 18 20 14"/><path d="M2.5 16 4 14 5.8 15.6M18.2 15.6 20 14 21.5 16"/>',
    "f-complex":   '<path d="M3 21H21"/><path d="M5 21 6 8H10L11 21"/><path d="M13 21 14 4H18L19 21"/><path d="M5.8 12.5H10.2M13.8 9H18.2"/>',
    "f-school":    '<path d="M4 6H12V17H4Z"/><path d="M4 9.5H7M4 13.5H7"/><rect x="2" y="17" width="12" height="4" rx="1"/><path d="M18 3 19 6 22 6.5 19.6 8.4 20.4 11.5 18 9.8 15.6 11.5 16.4 8.4 14 6.5 17 6Z"/>',
    "f-castle":    '<path d="M3 21V5.5H7V9H10V5.5H14V9H17V5.5H21V21Z"/><path d="M10 21V16A2 2 0 0 1 14 16V21"/>',
    "f-festival":  '<path d="M5 22V3"/><path d="M5 4C7.5 2.5 9.5 5.5 12 4V10C9.5 11.5 7.5 8.5 5 10"/><path d="M14 22V9"/><path d="M14 10C16.5 8.5 18.5 11.5 21 10V16C18.5 17.5 16.5 14.5 14 16"/>',

    /* 외교 · 승리 */
    peace:         '<path d="M3.5 21V3.5"/><path d="M3.5 4.5C5.5 3 7.5 6 9.5 4.5V11C7.5 12.5 5.5 9.5 3.5 11"/><path d="M20.5 21V3.5"/><path d="M20.5 4.5C18.5 3 16.5 6 14.5 4.5V11C16.5 12.5 18.5 9.5 20.5 11"/>',
    war:           '<path d="M3.5 3.5 15 15M12.5 17.5 17.5 12.5M15 15 19.5 19.5"/><path d="M20.5 3.5 9 15M11.5 17.5 6.5 12.5M9 15 4.5 19.5"/>',
    truce:         '<g transform="rotate(45 12 12)"><path d="M12 2.5 15.2 9H8.8Z"/><path d="M12 9V11.2L13.6 12.4"/><path d="M10.4 14.2 12 15.2V21.5"/></g>',
    alliance:      '<path d="M13.42 14.45A5.5 5.5 0 1 0 9.97 17.3"/><path d="M14.03 6.7A5.5 5.5 0 1 1 10.58 9.55"/>',
    conquest:      '<path d="M2.5 10.5C5 10 6 8.5 6.5 6H17.5C18 8.5 19 10 21.5 10.5Z"/><path d="M7.5 10.5V14M16.5 10.5V14"/><path d="M3 21V14H21V21Z"/><path d="M9.5 21V18A2.5 2.5 0 0 1 14.5 18V21"/>',
    "win-science": '<path d="M12 2C15.5 5 16.3 10 15 16H9C7.7 10 8.5 5 12 2Z"/><circle cx="12" cy="9" r="1.6"/><path d="M9 13 5.5 16.5V19.5L9 17.5M15 13 18.5 16.5V19.5L15 17.5"/><path d="M12 18.5V21.5"/>',
    "win-culture": '<path d="M12 2V4.2"/><path d="M8 8.5H16L14.5 5H9.5Z"/><path d="M10 8.5V11.5M14 8.5V11.5"/><path d="M5.5 15H18.5L16.5 11.5H7.5Z"/><path d="M8.5 15V18M15.5 15V18"/><path d="M3.5 21H20.5V18H3.5Z"/>',
    "win-economy": '<path d="M4 6.5H20"/><path d="M12 3.5V20"/><path d="M8 20H16"/><path d="M6 6.5 3 14M6 6.5 9 14M3 14A3 3 0 0 0 9 14Z"/><path d="M18 6.5 15 14M18 6.5 21 14M15 14A3 3 0 0 0 21 14Z"/>',
    score:         '<rect x="2.8" y="5" width="3.2" height="14" rx="1.6"/><rect x="18" y="5" width="3.2" height="14" rx="1.6"/><path d="M6 7.5H18M6 16.5H18"/><path d="M9.5 11H14.5M9.5 13.8H13"/>',

    /* 화면 */
    menu:       '<path d="M4 6H20M4 12H20M4 18H20"/>',
    close:      '<path d="M5.5 5.5 18.5 18.5M18.5 5.5 5.5 18.5"/>',
    back:       '<path d="M20 12H4M10 6 4 12 10 18"/>',
    "zoom-in":  '<circle cx="10.5" cy="10.5" r="7"/><path d="M15.7 15.7 21 21"/><path d="M10.5 7.5V13.5M7.5 10.5H13.5"/>',
    "zoom-out": '<circle cx="10.5" cy="10.5" r="7"/><path d="M15.7 15.7 21 21"/><path d="M7.5 10.5H13.5"/>',
    tilt:       '<path d="M3 16 12 11 21 16 12 21Z"/><path d="M6.5 8.5A8 8 0 0 1 17.5 8.5"/><path d="M17.5 8.5V4.5M17.5 8.5H13.5"/>',
    locate:     '<rect x="6" y="6" width="12" height="12" rx="1"/><rect fill="currentColor" stroke="none" x="10" y="10" width="4" height="4" rx="0.5"/><path d="M12 2V5M12 19V22M2 12H5M19 12H22"/>',
    search:     '<circle cx="10.5" cy="10.5" r="7"/><path d="M15.7 15.7 21 21"/>',
    settings:   '<path d="M10.21 4.82 10.61 2.1H13.39L13.79 4.82 15.81 5.66 18.02 4.01 19.99 5.98 18.34 8.19 19.18 10.21 21.9 10.61V13.39L19.18 13.79 18.34 15.81 19.99 18.02 18.02 19.99 15.81 18.34 13.79 19.18 13.39 21.9H10.61L10.21 19.18 8.19 18.34 5.98 19.99 4.01 18.02 5.66 15.81 4.82 13.79 2.1 13.39V10.61L4.82 10.21 5.66 8.19 4.01 5.98 5.98 4.01 8.19 5.66Z"/><circle cx="12" cy="12" r="3"/>',
    "sound-on": '<path d="M4 9.5H8L13 5.5V18.5L8 14.5H4Z"/><path d="M16.5 9A4.2 4.2 0 0 1 16.5 15"/><path d="M19 6.5A8 8 0 0 1 19 17.5"/>',
    "sound-off":'<path d="M4 9.5H8L13 5.5V18.5L8 14.5H4Z"/><path d="M17 9.5 21.5 14.5M21.5 9.5 17 14.5"/>',
    help:       '<path d="M7 3H19V17A3 3 0 0 0 22 20H9A3 3 0 0 1 6 17V6A3 3 0 0 0 3 3Z"/><path d="M10 8H16M10 12H16"/>',
    notebook:   '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 3V21"/><path d="M12.5 8H16M12.5 12H16"/>',
    mission:    '<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M9.5 8H14.5"/><path d="M9.5 12H14.5"/><path d="M9.5 16.5 11 18 14.5 14.8"/>',
    lock:       '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V8A4 4 0 0 1 16 8V11"/><circle fill="currentColor" stroke="none" cx="12" cy="16" r="1.3"/>',
    check:      '<path d="M4 12.5 9.5 18 20 6.5"/>',
    warn:       '<path d="M12 3 21.5 20H2.5Z"/><path d="M12 9.5V14"/><circle fill="currentColor" stroke="none" cx="12" cy="17" r="1.1"/>',
    next:       '<path d="M4 12H20M14 6 20 12 14 18"/>',
    "chevron-up":   '<path d="M5 15 12 8 19 15"/>',
    "chevron-down": '<path d="M5 9 12 16 19 9"/>',
    /* 앱1 추가(2026-12-08 검수): 날(달력)·하루 마치기(해넘이)·전국 보기(화면 맞춤)·지우기(휴지통) */
    calendar:   '<rect x="3.5" y="5" width="17" height="15.5" rx="1"/><path d="M3.5 9.5H20.5"/><path d="M8 3V7M16 3V7"/><path d="M7.5 13.5H9.5M11 13.5H13M14.5 13.5H16.5M7.5 17H9.5M11 17H13"/>',
    sunset:     '<path d="M2.5 17H21.5"/><path d="M6.5 17A5.5 5.5 0 0 1 17.5 17"/><path d="M12 2.5V9M9.2 6.5 12 9.3 14.8 6.5"/><path d="M7 21H17"/>',
    fit:        '<path d="M3 8V4A1 1 0 0 1 4 3H8M16 3H20A1 1 0 0 1 21 4V8M21 16V20A1 1 0 0 1 20 21H16M8 21H4A1 1 0 0 1 3 20V16"/><path d="M12 7.5 16 9.8V14.2L12 16.5 8 14.2V9.8Z"/>',
    trash:      '<path d="M3.5 6.5H20.5"/><path d="M9.5 6.5V3.5H14.5V6.5"/><path d="M6 6.5 7 20.5H17L18 6.5"/><path d="M10 10.5V16.5M14 10.5V16.5"/>',

    /* 특산물 묶음(시트 특산물 줄용) */
    "goods-fruit": '<path d="M12 8C8 6 4.5 9 4.8 14 5.1 18.5 8.5 21.5 12 20 15.5 21.5 18.9 18.5 19.2 14 19.5 9 16 6 12 8Z"/><path d="M12 8V4.5"/><path d="M12 5.5C13 3.5 15 3 17 3.5 16.5 5.5 14.5 6.3 12 5.5Z"/>',
    "goods-fish":  '<path d="M3 12C6 7 12 6 16 9L21 6V18L16 15C12 18 6 17 3 12Z"/><circle fill="currentColor" stroke="none" cx="8.5" cy="11.2" r="1"/>',
    "goods-ore":   '<path d="M7 4H17L21.5 10 12 21 2.5 10Z"/><path d="M2.5 10H21.5"/><path d="M9.2 10 12 4 14.8 10 12 21Z"/>',
    "goods-craft": '<path d="M7 4.5H17"/><path d="M9.5 4.5V7.4C5.4 8.8 3 11.6 3 15 3 18.6 6.8 21 12 21 17.2 21 21 18.6 21 15 21 11.6 18.6 8.8 14.5 7.4V4.5"/>',
    "goods-tech":  '<rect x="6" y="6" width="12" height="12" rx="1"/><rect x="9.5" y="9.5" width="5" height="5" rx="0.5"/><path d="M9 3V6M15 3V6M9 18V21M15 18V21M3 9H6M3 15H6M18 9H21M18 15H21"/>',

    /* 기술 카드 아이콘 · 앱2 (09 검수 #22): 봉수·국제공항·KTX·고속도로·컨테이너 항만·연안 여객선 */
    beacon:      '<path d="M5 21 7 14H17L19 21Z"/><path d="M12 3C14.8 5.6 15.6 7.8 15.1 9.5 14.7 11 13.5 11.8 12 11.8 10.5 11.8 9.3 11 8.9 9.5 8.5 8 9.3 6.6 10.4 5.6 10.6 7 11.3 7.6 12 7.4 12.9 7 13.1 5.4 12 3Z"/>',
    plane:       '<path d="M12 2.5C13 2.5 13.5 3.6 13.5 5V9.5L21 14V16L13.5 13.7V18.2L16 20V21.5L12 20.5 8 21.5V20L10.5 18.2V13.7L3 16V14L10.5 9.5V5C10.5 3.6 11 2.5 12 2.5Z"/>',
    train:       '<path d="M6 17V8.5A5.5 5.5 0 0 1 11.5 3H12.5A5.5 5.5 0 0 1 18 8.5V17Z"/><path d="M6 10.5H18"/><path d="M9 14H9.01M15 14H15.01"/><path d="M8.5 17 6.5 21M15.5 17 17.5 21"/>',
    road:        '<path d="M9 3 4 21M15 3 20 21"/><path d="M12 4V6.5M12 10.5V13.5M12 17.5V20.5"/>',
    container:   '<path d="M3 21H21"/><rect x="4" y="13" width="7.5" height="6" rx="1"/><rect x="12.5" y="13" width="7.5" height="6" rx="1"/><rect x="8.2" y="6" width="7.5" height="6" rx="1"/><path d="M12 3V6"/>',
    ferry:       '<path d="M3 14.5H21L18.6 19H5.4Z"/><path d="M6 14.5V10.5H17V14.5"/><path d="M9 10.5V7H13.5V10.5"/><path d="M2.5 21.5H21.5"/>'
  };

  const NAMES = Object.keys(D);
  const SIZES = [20, 24, 32];           // 아이콘은 이 세 크기만 쓴다(DESIGN 6장)
  const NS = "http://www.w3.org/2000/svg";

  function snap(size) {
    if (size == null) return 24;
    return size <= 22 ? 20 : size <= 28 ? 24 : 32;
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* 스프라이트 문자열(한 번만 문서에 넣는다) */
  function sprite() {
    let s = '<svg xmlns="' + NS + '" id="k-sprite" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>';
    for (const n of NAMES) s += '<symbol id="i-' + n + '" viewBox="0 0 24 24">' + D[n] + "</symbol>";
    return s + "</defs></svg>";
  }

  let installed = false;
  function install() {
    if (installed || typeof document === "undefined") return;
    if (document.getElementById("k-sprite")) { installed = true; return; }
    const put = () => {
      if (document.getElementById("k-sprite")) { installed = true; return; }
      const host = document.createElement("div");
      host.innerHTML = sprite();
      document.body.insertBefore(host.firstChild, document.body.firstChild);
      installed = true;
    };
    if (document.body) put();
    else document.addEventListener("DOMContentLoaded", put, { once: true });
  }

  /* icon(name, size, label?) -> 문자열. label이 있으면 role=img + aria-label, 없으면 장식(aria-hidden) */
  function icon(name, size, label) {
    if (!(name in D)) { if (typeof console !== "undefined") console.warn("[icons] 없는 아이콘: " + name); name = "warn"; }
    install();
    const px = snap(size);
    const a = label
      ? 'role="img" aria-label="' + esc(label) + '"'
      : 'aria-hidden="true" focusable="false"';
    return '<svg class="k-ic" width="' + px + '" height="' + px + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' + a + '><use href="#i-' + name + '"/></svg>';
  }

  function node(name, size, label) {
    const t = document.createElement("template");
    t.innerHTML = icon(name, size, label);
    return t.content.firstChild;
  }

  return { icon, node, sprite, install, names: () => NAMES.slice(), has: (n) => n in D, sizes: SIZES, snap };
});
