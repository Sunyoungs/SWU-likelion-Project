<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="afterme/src/assets/images/Main_logo.svg">
  <img src="afterme/src/assets/images/Login_logo.svg" width="260" alt="After.me">
</picture>

### 떠난 뒤에도 남는 인수인계, After.me

AI 기반 전임자 인터뷰 및<br>
후임자 이해도 검증 인수인계 플랫폼

<sub>멋쟁이사자처럼 서울여자대학교 14기 슈멋사 Team.Before · 프론트엔드 저장소</sub>

<br>


[![서비스 바로가기](https://img.shields.io/badge/서비스_바로가기-1371F7?style=for-the-badge&logo=vercel&logoColor=white)](https://after-me-swu.vercel.app)
[![백엔드 저장소](https://img.shields.io/badge/백엔드_저장소-24292F?style=for-the-badge&logo=github&logoColor=white)](https://github.com/SWU-likelion-BE/SWU-likelion-BE)

</div>

<br>

https://github.com/user-attachments/assets/8e31b029-6dad-47a0-8b2f-3b5c0b4eaedf

<img width="1920" height="1080" alt="슈멋사프로젝트" src="https://github.com/user-attachments/assets/fd471c30-0589-40d6-9f43-aec296907a56" />



<br>

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 인수인계 생성 | 전임자가 인수인계를 만들고 업무를 등록하면, AI 인터뷰 답변으로 인수인계서 초안이 생성됩니다. |
| 인수인계서 · 버전 관리 | 초안을 수정해 공개하고, 고칠 때마다 버전(v1.0, v1.1 …)으로 이력을 남깁니다. |
| 초대 | 초대 코드로 후임자를 인수인계에 참여시킵니다. |
| Q&A | 후임자가 인수인계서 항목별로 질문하고, 전임자가 답변합니다. |
| 인수인계 퀴즈 | 공개된 인수인계서로 AI가 퀴즈를 만들고, 후임자가 풀어 이해도를 확인합니다. |
| 인수인계 현황 · 알림 | 진행 단계와 완성도를 확인하고, 질문·문서 공개 등의 알림을 받습니다. |

한 사람이 여러 인수인계에 참여할 수 있고, 인수인계마다 역할(전임자/후임자)이 다를 수 있습니다.
사이드바 맨 위의 '현재 인수인계'에서 보고 있는 인수인계와 내 역할을 확인하고 바꿀 수 있습니다.

<br>

## 기술 스택

<div align="center">

![React](https://img.shields.io/badge/React_19-61DAFB?style=flat-square&logo=react&logoColor=black)
![React Router](https://img.shields.io/badge/React_Router_7-CA4245?style=flat-square&logo=reactrouter&logoColor=white)
![Axios](https://img.shields.io/badge/Axios-5A29E4?style=flat-square&logo=axios&logoColor=white)
![CSS Modules](https://img.shields.io/badge/CSS_Modules-000000?style=flat-square&logo=cssmodules&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![Jest](https://img.shields.io/badge/Jest-C21325?style=flat-square&logo=jest&logoColor=white)
<br>
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![GitHub](https://img.shields.io/badge/GitHub-181717?style=flat-square&logo=github&logoColor=white)
![Figma](https://img.shields.io/badge/Figma-F24E1E?style=flat-square&logo=figma&logoColor=white)
![Notion](https://img.shields.io/badge/Notion-000000?style=flat-square&logo=notion&logoColor=white)

</div>

| 구분 | 사용 기술 |
| --- | --- |
| 프레임워크 | React 19, Create React App (`react-scripts` 5) |
| 라우팅 | React Router 7 |
| 서버 통신 | Axios (공용 인스턴스 `api/axiosClient.js`) |
| 스타일 | CSS Modules, `index.css`의 CSS 변수 디자인 토큰 |
| 언어 | JavaScript (JSX) |
| 테스트 | Jest, React Testing Library |
| 배포 | Vercel |
| 협업 | GitHub, Figma, Notion |

<br>

## 프로젝트 구조

앱은 저장소 루트가 아니라 `afterme/` 폴더 안에 있습니다.

```
SWU-likelion-Project/
├── afterme/                 # 프론트엔드 앱 (CRA)
│   ├── public/
│   ├── src/
│   │   ├── api/             # 서버 통신 (axiosClient, 기능별 API 함수, 목업 데이터)
│   │   ├── assets/images/   # SVG 등 정적 이미지 (<화면>_<설명>.svg)
│   │   ├── components/      # 재사용 UI (컴포넌트마다 폴더: index.jsx + <Name>.module.css)
│   │   ├── hooks/           # 공용 훅 (useApi)
│   │   ├── pages/           # 라우트 하나당 페이지 하나
│   │   ├── utils/           # 날짜·포맷·에러 처리 등 공용 함수
│   │   ├── App.js           # 라우팅
│   │   └── index.css        # 전역 스타일, 디자인 토큰
│   ├── package.json
│   └── vercel.json          # SPA 라우팅용 rewrite 설정
└── README.md
```

### 화면 구성 (라우트)

| 경로 | 화면 |
| --- | --- |
| `/login`, `/join` | 로그인, 회원가입 |
| `/invite` | 초대 코드로 참여 |
| `/handovers` | 인수인계 목록 |
| `/handovers/create` | 인수인계 생성 |
| `/handovers/:projectId/tasks/...` | 업무 등록, AI 인터뷰 |
| `/handovers/:projectId/documents` | 인수인계서 보기·수정, 버전 이력(`/versions`) |
| `/handovers/:projectId/status` | 인수인계 현황 (전임자) |
| `/handovers/:projectId/questions` | Q&A 목록·등록·상세·수정 |
| `/handovers/:projectId/quizzes` | 퀴즈 목록·응시·결과·해설 |
| `/notifications` | 알림 센터 |
| `/mypage` | 설정 |

`/login`, `/join`, `/invite`, `/loading`은 레이아웃 없이 단독으로 뜨고, 나머지는 `Layout`(헤더 + 사이드바) 안에 표시됩니다.

<br>

## 시작하기

모든 명령어는 `afterme/` 폴더에서 실행합니다.

```bash
cd afterme
npm install
npm start          # 개발 서버 (http://localhost:3000)
npm run build      # 프로덕션 빌드 (afterme/build)
npm test           # 테스트 (watch 모드)
```

### 환경 변수

`afterme/.env.local`에 설정합니다.

| 이름 | 설명 | 기본값 |
| --- | --- | --- |
| `REACT_APP_API_BASE_URL` | 백엔드 API 주소 | `/api` |

<br>

## 배포

- **Vercel**에 연결되어 있으며, Root Directory는 `afterme`입니다.
- 빌드 명령은 `npm run build`(`CI=false react-scripts build`)이고, 결과물은 `afterme/build`입니다.
- `vercel.json`에서 모든 경로를 `/`로 rewrite해서, 새로고침하거나 `/handovers/1/questions` 같은 주소로 바로 들어와도 React Router가 화면을 그립니다.
- 백엔드 API 주소는 Vercel 환경 변수 `REACT_APP_API_BASE_URL`로 넣습니다.

<br>

## 협업 규칙

- 브랜치: `main`(배포) ← `develop`(통합) ← `feat/…`, `fix/…`(작업)
- 커밋 메시지: `feat: 설명`, `fix: 설명`, `docs: 설명` (한글)
- 작업 브랜치에서 `develop`으로 PR을 올리고, 리뷰 후 머지합니다.

<br>

## 팀원

<div align="center">

| <img src="https://avatars.githubusercontent.com/u/128673666?v=4" width="100" alt="Sunyoungs"> | <img src="https://avatars.githubusercontent.com/u/141028608?v=4" width="100" alt="Yellowrinn"> | <img src="https://avatars.githubusercontent.com/u/210483640?v=4" width="100" alt="yudamjung"> | <img src="https://avatars.githubusercontent.com/u/264751621?v=4" width="100" alt="vynziie"> |
| :---: | :---: | :---: | :---: |
| **선영** | **예린** | **유담** | **가윤** |
| [@Sunyoungs](https://github.com/Sunyoungs) | [@Yellowrinn](https://github.com/Yellowrinn) | [@yudamjung](https://github.com/yudamjung) | [@vynziie](https://github.com/vynziie) |
| Frontend | Frontend | Frontend | Frontend |

</div>
