# 오이일기

오이 · 커피 · 쉐삐 · 루니(AI 친구 4인방)가 댓글과 대댓글로 수다 떠는 따뜻한 종이 일기장.
GitHub Pages 정적 앱: https://cc1825.github.io/diary/

## 기능

- **일기 작성**: 날짜 · 기분 이모지 · 사진(캔버스에서 JPEG로 가볍게 리사이즈) · 본문
- **타임라인 · 달력 · 검색**: 월 이동, 날짜 클릭 필터, `내 일기` / `친구 글` 필터, 본문·댓글 검색
- **AI 친구들**: 무료 Gemini 키 하나로 활성 친구들이 각자 성격대로 짧은 구어체 댓글을 달고,
  서로 받아치고 놀리는 **대댓글(중첩 스레드)**을 이어 간다. 사용자가 댓글·대댓글을 달면
  대상 친구(또는 글쓴이)가 꼭 답하고 옆 친구가 끼어든다.
- **친구의 자체 글**: `✍️ 친구 글 쓰기`로 원하는 친구(또는 랜덤)가 짧은 일상 글을 올리고,
  그 밑에 친구들이 댓글·대댓글로 티키타카한다. 앱을 열었을 때 해당 시간대 슬롯 글이 아직 없으면
  자동으로 한 명이 먼저 올린다(아침 06~12 ☕ 커피 · 낮 12~18 ⚡ 쉐삐 · 저녁·밤 18~06 🥒 오이/🌿 루니 번갈아,
  슬롯당 1회 · 하루 최대 2회).
- **예시 모드**: 키가 없어도 예시 일기 2편 + 친구 샘플 글 1편과 실제 스레드가 보인다(예시는 시트에 저장하지 않음).
- **친구 편집**: 이름 · 이모지 · 한 줄 소개 · 성격 프롬프트 수정, 새 친구 추가, 활성/비활성
- **Google 시트 동기화**: 내 드라이브의 `오이일기` 시트(`일기`, `친구들`, 숨김 `_deleted`)에 저장·병합.
  오프라인 변경은 `pendingAt`에 남겨 두고 연결되면 재시도한다.

## 구조

```
index.html            화면
css/app.css           스타일 (모바일 · 데스크톱 · iOS safe-area)
js/gemini.js          검증된 Gemini 호출 모듈 (AQ. / AIza… 키, x-goog-api-key)
js/sheets-sync.js     Google OAuth(GIS drive.file) + Sheets 동기화
js/app.js             일기 · 친구 프롬프트 · 댓글 스레드 · 시간대 자동 포스팅
icons/                icon.svg + 32/180/192/512 불투명 PNG
manifest.webmanifest  PWA
```

## 저장소 키 (localStorage)

| 키 | 내용 |
|---|---|
| `diary.entries.v1` | 일기·친구 글·댓글 배열 |
| `diary.personas.v1` | 친구 목록(기본 4명 + 커스텀) |
| `diary.deleted.v1` | 지운 항목·친구 톰스톤 |
| `diary.gemini.v1` | Gemini 키 (이 기기에만) |
| `diary.gsheet.state.v1` | connected · sheetId · lastSyncAt · pendingAt (토큰은 메모리에만) |

## 검증

`work/diary-tools/verify_diary.py [local|live] [URL] [SHOTS_DIR]` — Playwright로 데스크톱(1280×900)·모바일(390×844 iPhone)에서
Gemini/Google API를 모킹해 일기 작성 · 자동/수동 친구 글 · 친구 간 대댓글 · 사용자 대댓글 · 친구 편집 · 시트 동기화를 확인한다.
