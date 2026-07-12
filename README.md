# BOWED KEYS

> 📚 본 프로젝트는 패스트캠퍼스(FastCampus) 강의 자료입니다.

키보드로 음을 연주하고, **맥북 뚜껑 각도의 변화를 바이올린 활처럼** 써서 그 음의
세기·질감·흐름을 만드는 웹 기반 악기. Apple Silicon(M4 계열)의 lid angle sensor를 직접 읽습니다.

- **키보드 = 건반**: `A S D F G H J K L ;` + `W E T Y U O P` (GarageBand식 배치)
- **뚜껑 움직임 = 활**: 뚜껑을 움직이는 속도가 소리를 살려냄. 멈추면 잦아들고, 움직이면 부풀며 밝아짐.

> 이 M4 Pro에서 검증됨: 키 입력이 정확한 음으로, 뚜껑 각속도가 bow(세기/필터)로 실시간 반영됨.

---

## 빠른 시작

```bash
./run.sh              # 또는: python3 server.py
# → http://localhost:8787 접속 → "소리 켜기" 클릭 → 뚜껑을 천천히/빠르게 움직여 보기
```

- 첫 실행 시 `reader/lidangle.swift`를 `swiftc`로 자동 빌드합니다 (Xcode CLT 필요).
- 센서/`swiftc`가 없으면 자동으로 **시뮬레이터 모드**(각도 스윕)로 떨어져서 UI를 그대로 테스트할 수 있습니다.
- 하드웨어 없이 로직만 보려면: `python3 server.py --sim`

---

## 이게 왜 되는가 (기술 배경)

맥북에는 뚜껑 여닫힘을 아는 **lid angle sensor**가 들어 있고, HID 장치로 노출되지만
공개 API는 없습니다. 커뮤니티 리버스 엔지니어링으로 밝혀진 스펙:

| 항목 | 값 |
|---|---|
| Vendor ID | `0x05AC` (Apple) |
| Product ID | `0x8104` (Sensor Hub) |
| Usage Page | `0x20` (Sensor) |
| Usage | `0x8A` (Orientation) |
| HID 장치 이름 | `las` (lid angle sensor) |
| 읽기 방식 | **Feature Report**, Report ID `1`, **정확히 3바이트** |
| 파싱 | `angle = byte[1] | (byte[2] << 8)` → 도(°), 약 0(닫힘)~180(최대) |

이 프로젝트가 구현하며 겪은 두 함정 (`reader/lidangle.swift` 주석 참고):
1. **3바이트만 요청해야 함.** 8바이트 등 더 길게 요청하면 `IOHIDDeviceGetReport`가 실패합니다.
2. **IOHIDManager를 프로세스 수명 동안 살려둬야 함.** 매니저를 로컬 변수로 두면
   함수 리턴 시 해제되며 열어둔 장치가 닫혀 읽기가 실패합니다.

> 참고: lid angle 센서는 M4 계열에서 확인되며 M1/M2/M3에서는 이 방식으로 안 잡히는 경우가 보고됩니다.

---

## 구조

```
angle/
├─ reader/lidangle.swift   # 의존성 0. IOHIDManager로 각도를 stdout에 60Hz로 출력
├─ server.py               # 표준 라이브러리만. reader 실행 → SSE(/stream) + 정적 파일 서빙
├─ web/index.html          # 게이지 + 컨트롤 UI
├─ web/app.js              # 각도 → 음정/활세기 매핑 + Web Audio 현악기 신디사이저
└─ run.sh
```

데이터 흐름: `lidangle`(Swift) → `server.py`(SSE) → `app.js`(Web Audio).
각 층이 분리되어 있어, 소리 대신 다른 실험(그래프, MIDI, OSC, 게임 등)을 붙이기 쉽습니다.

### 리더만 따로 쓰기

```bash
swiftc -O reader/lidangle.swift -o reader/lidangle
./reader/lidangle           # 60Hz 스트림:  105.00\n105.00 ...
./reader/lidangle --once    # 한 번만 읽고 종료
```

---

## 연주법

- **음정**: 키를 눌러 연주. `Z`/`X`로 옥타브 이동.
- **활(bow)**: 뚜껑을 움직이면 각속도(≈80°/s에서 최대)가 눌린 모든 음의 음량과
  필터 밝기를 끌어올림. 멈추면 잦아들고, 계속 움직이면 지속됨.
- **서스테인**: `Space`를 누르면 움직이지 않아도 활이 유지됨.

핵심: 키보드(왼손, 음정)와 뚜껑(오른손, 활)을 나눠 쓰는 두 손 현악기.
`web/app.js`의 `KEYMAP`(건반 배치)과 `loop()`의 `bow` 계산만 바꾸면 매핑을 재설계할 수 있습니다.

---

## 오픈소스 / 사례 (조사 결과)

각도 센서를 예술·악기와 접목한 사례와, 센서를 읽는 오픈소스 구현들:

**악기/사운드 접목 사례**
- **samhenrigold/LidAngleSensor** — 뚜껑 각도로 *삐걱대는 나무문* + *테레민* 소리를 내는 macOS 앱.
  이 분야의 시초 격이며 본 프로젝트의 직접적 레퍼런스. (Tom's Hardware·MusicRadar·CDM 등 소개)
- **ronreiter/crack** — "make your lid loud" 소리 실험.

**센서 읽기 오픈소스 (언어별)**
- **tcsenpai/pybooklid**, **maclidsensor** (PyPI) — Python + hidapi
- **wangfu91/lid-angle-rs**, `lid-angle` crate — Rust CLI
- **ufoym/mac-angle** — C++ 라이브러리
- **deepakness/LidAngle** — 메뉴바에 각도 표시하는 Swift 앱
- **taigrr / olvvier — apple-silicon-accelerometer** — 같은 IOKit HID 경로로 가속도계·자이로·조도까지

### 출처
- [samhenrigold/LidAngleSensor](https://github.com/samhenrigold/LidAngleSensor)
- [Tom's Hardware — hidden LidAngleSensor API](https://www.tomshardware.com/software/developer-tools/engineer-taps-into-apples-hidden-lidanglesensor-api-to-create-a-creaky-door-simulator)
- [CDM — creaking door / theremin](https://cdm.link/code-turns-macbook-hinge-into-a-creaking-door-theremin/)
- [MusicRadar — theremin / creaking door](https://www.musicradar.com/music-tech/i-figured-out-a-way-to-make-it-sound-like-an-old-wooden-door-transform-your-macbook-into-a-theremin-or-a-creaking-door)
- [tcsenpai/pybooklid](https://github.com/tcsenpai/pybooklid)
- [maclidsensor (PyPI)](https://pypi.org/project/maclidsensor/)
- [wangfu91/lid-angle-rs](https://github.com/wangfu91/lid-angle-rs)
- [ufoym/mac-angle](https://github.com/ufoym/mac-angle)
- [deepakness/LidAngle](https://github.com/deepakness/LidAngle)
- [taigrr/apple-silicon-accelerometer](https://github.com/taigrr/apple-silicon-accelerometer)
