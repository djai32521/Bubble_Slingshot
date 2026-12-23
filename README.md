# 🫧 버블 슬링샷 (Bubble Slingshot)

> **Google AI Studio · Gemini API**로 만든 무료 바닷속 버블 슈터 웹 게임
> 산호 새총을 당겨 같은 색 버블 3개를 터뜨리세요. 마우스·터치·키보드, 그리고 선택 기능인 **웹캠 손 추적**(엄지·검지 오므리기)으로 조준합니다. 문어 선장 옥토(Gemini)가 **다음 샷을 조언**하고, 테마만 적으면 **버블로 그린 스테이지**를 만들어 줍니다.

**🔗 바로 플레이:** https://djai32521.github.io/Bubble_Slingshot/
**🧪 데모 모드(API 키 없이 모든 기능):** https://djai32521.github.io/Bubble_Slingshot/?demo

![버블 슬링샷 게임 화면](docs/advice_ko.png)

## 주요 기능

| 기능 | 설명 |
|---|---|
| 🎯 새총 조준 | 새총을 뒤로 끌었다 놓기(드래그), 화면 클릭/탭으로 바로 발사, 키보드 ← → + Space |
| ✋ 손 추적(선택) | MediaPipe Hand Landmarker — 엄지·검지를 오므려 잡고, 당겼다 놓으면 발사. 카메라 영상은 브라우저 안에서만 처리 |
| 🫧 버블 슈터 규칙 | 육각 격자, 벽 튕기기, 같은 색 3개 이상 팡, 천장과 끊긴 버블 낙하 보너스, 6번 실패 시 천장 하강 |
| 🤖 AI 샷 어드바이저 | 게임이 각도 110여 개를 시뮬레이션해 후보 7개(착지 칸·터지는 수·낙하 수·벽 튕김)를 만들고, Gemini가 다음 버블과 천장 압박까지 고려해 하나를 골라 **이유와 팁을 JSON**으로 설명 → 금색 점선으로 표시 |
| ✨ AI 스테이지 | "수박", "무지개" 같은 테마를 적으면 Gemini가 육각 격자 문자열(R O Y G B P)로 그림 스테이지를 디자인 |
| 🪸 기본 스테이지 5개 | 산호초 입구 · 해초 숲 · 하트 바위 · 진주 동굴 · 심해 왕국 |
| 🔊 효과음 | WebAudio 합성(음소거 버튼) |
| 📱 모바일 · 🌐 한/영 | 터치 조작, 반응형, `?lang=en` |
| 🔒 개인정보 | 서버 없음. API 키·최고 점수는 localStorage에만 저장 |

## 사용 방법

1. **▶ 플레이**(또는 **✋ 손 추적으로 플레이**)를 누릅니다. 키 없이도 모든 게임 기능을 쓸 수 있어요.
2. 새총 근처를 잡고 아래로 끌었다 놓거나, 원하는 곳을 클릭/탭하면 발사. 흰 점선이 예상 궤적입니다.
3. AI 기능을 쓰려면 [Google AI Studio](https://aistudio.google.com/apikey)에서 **Get API key**로 무료 키를 발급하고, 오른쪽 위 **API 키**에 붙여넣습니다.
4. 모델은 기본 `gemini-4-neon`(빠름), 필요하면 `gemini-4-carbon`(최고 성능) / `gemini-helium`(가벼움) / 직접 입력.
5. **🤖 AI 샷 조언 (H)** — 키가 없으면 같은 후보 목록으로 로컬 힌트를 보여 줍니다.

## 핵심 코드 — 기하 계산은 게임이, 전략 판단은 Gemini가

```js
// 1) 게임이 모든 각도를 시뮬레이션해 후보를 만든다(LLM에게 물리를 맡기지 않는다)
const list = candidates();  // [{ id, angle, cell:[r,c], pops, drops, same, bounces, depth }, ...] 상위 7개
// 2) Gemini는 후보 중 하나를 고르고 이유를 설명한다
const ADVICE_SCHEMA = {
  type: "OBJECT",
  properties: {
    choice: { type: "INTEGER" },                       // 후보 id
    reason: { type: "STRING" },                        // 숫자를 인용한 1~2문장
    tip:    { type: "STRING" },                        // 다음 몇 수 전략
    mood:   { type: "STRING", enum: ["calm", "excited", "worried"] }
  },
  required: ["choice", "reason", "tip", "mood"]
};
const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
  body: JSON.stringify({
    contents: [{ role: "user", parts: [{ text: `보드:\n${boardText()}\n후보:${JSON.stringify(list)}` }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: ADVICE_SCHEMA }
  })
});
```

## 로컬 실행

```bash
git clone https://github.com/djai32521/Bubble_Slingshot.git
cd Bubble_Slingshot
npx serve .        # 손 추적(카메라)은 https 또는 localhost에서만 동작
```

## 파일 구조

```
index.html   화면 구조 + SEO 메타태그 + JSON-LD
app.js       육각 격자·궤적 시뮬레이션·팡/낙하 판정, 새총 입력, 손 추적(MediaPipe 동적 로드), Gemini 호출(샷 조언·스테이지 생성), 효과음
i18n.js      한국어/영어 문구
styles.css   스타일 (반응형)
```

## 시리즈: Google AI Studio 게임 31선

22번째 게임입니다. 전체 목록과 다른 게임은 블로그와 [GitHub 프로필](https://github.com/djai32521)에서 확인하세요.

## 라이선스

MIT

---

### English

**Bubble Slingshot** — a free undersea bubble shooter built with Google AI Studio (Gemini API). Pull a coral slingshot to pop groups of three or more same-colored bubbles; aim with mouse, touch, keyboard, or optional webcam hand tracking (pinch thumb and index to grab, pull and release to fire — frames never leave your browser). The game simulates every angle to build a shortlist of candidate shots, and Captain Octo (Gemini) picks one with a reason and a strategy tip as structured JSON, drawn on the board as a golden dotted line. Type a theme and Gemini designs a picture stage on the hex grid. Playable without an API key (`?demo` shows every AI feature). Default model `gemini-4-neon`. Korean by default, English via the top-right toggle.
