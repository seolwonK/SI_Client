# @si/widget — 라이브 사이트 수정요청 위젯

자사/관리 클라이언트 사이트의 **실제 페이지**에 `<script>` 한 줄로 임베드하는 first-party 위젯.
방문자가 라이브 페이지를 평소처럼 탐색하다가 우하단 **수정요청** 버튼으로 요소/영역을 지정하면,
스크린샷 + 위치 + 요소 메타데이터가 포털의 **수정요청(request)** 으로 접수된다.

> 정적 서버 스크린샷(`/import` 의 Playwright 캡처)과 달리, 실제 페이지에서 동작하므로
> 사이트 내부 탭 이동·반응형 비율 문제가 발생하지 않는다. (deep-research wf_a69c920e-ba4 결론)

## 빌드 / 서빙

```bash
corepack pnpm --filter @si/widget build   # → apps/widget/dist/widget.js (esbuild IIFE, html-to-image 포함)
```

포털이 `/widget.js` 로 서빙하도록 산출물을 포털 public 에 복사한다(현재 MVP 방식):

```bash
cp apps/widget/dist/widget.js apps/portal/public/widget.js   # 반드시 포털 빌드 전에 복사
corepack pnpm --filter @si/portal build                      # Next 는 build 시점의 public/ 만 서빙
# 이후 https://<portal>/widget.js 로 접근 가능
```

> 주의: Next.js `next start` 는 **빌드 시점**에 존재한 `public/` 파일만 서빙한다. 위젯을 다시 빌드하면
> `dist/widget.js` 를 portal public 으로 다시 복사한 뒤 포털도 다시 빌드해야 한다.
> (후속: 포털 build 에 copy 스텝 추가 또는 CDN 배포)

## 임베드 (예: harumeet.com)

1. **사이트 등록**: `site` 테이블에 대상 도메인을 한 행으로 등록한다.
   - `domain = harumeet.com`, `widget_key`(공개 임베드 키) 발급, `organization_id`/`tenant_id` 연결.
   - `widget_key` 는 `widget_resolve()`(SECURITY DEFINER)로 테넌트·사이트를 해석하는 데 쓰인다.
2. **스니펫 삽입**: 대상 사이트의 `</body>` 직전(또는 `</head>` 앞)에 추가.

   ```html
   <script
     src="https://<portal>/widget.js"
     data-widget-key="<발급받은 widget_key>"
     data-portal="https://<portal>"
   ></script>
   ```

   - `data-portal` 생략 시 스크립트 `src` 의 origin 을 포털로 사용한다.
   - `window.SI_WIDGET = { key, portal }` 전역으로도 설정 가능.
3. **사용**: 페이지 우하단 **수정요청** → `요소 선택`(클릭) 또는 `영역 선택`(드래그) → 제목/내용 입력 후 보내기.

## 보안 / 동작

- **Origin 화이트리스트**: `/api/widget/captures` 는 `widget_resolve(widgetKey)` 로 사이트 `domain` 을 얻어
  요청 `Origin` 호스트가 그 도메인(또는 서브도메인)일 때만 수락(개발 편의로 localhost 허용). 그 외 403.
- **인증 없이 접수**: 위젯 캡처는 로그인 없이 들어오므로 `request.author_user_id = NULL` 로 저장된다.
- **멀티테넌트**: 해석 후 모든 쓰기는 `withTenant(tenant_id)`(RLS) 내부에서 수행.
- **스크린샷**: 클라이언트측 `html-to-image`(JPEG dataURL, `pixelRatio<=2`, `quality 0.85`)로 캡처해
  `attachment`(요소=`ELEMENT_SHOT` / 영역=`ANNOTATED_IMG`)로 저장하고 `element_capture.screenshot_attachment_id` 로 연결.
  캡처 실패 시 스크린샷 없이도 제출은 정상 동작(graceful degrade).
  - ⚠️ cross-origin 이미지는 캔버스 taint 로 캡처가 누락/실패할 수 있다. 자사 사이트의 동일출처 자산 전제.
  - ⚠️ 스크린샷에 사용자 PII 가 담길 수 있다(입력값 등). 마스킹/동의 정책은 후속 과제.

## 앵커링 (DOM 변경 내성)

요소 선택은 **트리플 앵커**(`@medv/finder` CSS 셀렉터 + XPath + 텍스트 스니펫) + **퍼센트 좌표 박스**를 저장한다.
반응형/레이아웃 변경 후 재하이라이트 시 셀렉터→XPath→텍스트 순 폴백이 가능하다(SitePing/Hypothesis 모델).
