import axiosClient from './axiosClient';

/*
 * HandoverCreate / HandoverFlow 전용 API 모듈
 *   백엔드와 맞출 때 `TODO(BE)` 표시된 곳만 확인하면 됩니다.
 *   endpoint는 모두 명세서의 상대 경로예요. (axiosClient.baseURL이 `/api`로 끝나야 해요)
 */

/* 후임자 등록 요청 형태
   'batch'  → POST /invitations { successors: [{ name, email }] } 한 번
   'single' → POST /invitations { name, email, roleName } 를 후임자마다 한 번씩 (OpenAPI 기준) */
const INVITATION_MODE = 'single';

/* 인수인계서 초안 섹션(서버) ↔ 초안 화면(HandoverDraft) 필드
   서버 섹션 type: OVERVIEW, PROCEDURE, TOOLS_ACCOUNTS, CONTACTS, EXCEPTIONS, REFERENCES
   content는 평문이라, 화면의 짧은 항목은 "라벨: 값" 줄로 적고 나머지 긴 글은 그 아래에 이어 써요.
     예) 업무명: 신입 기수 모집
         업무 주기: 매주
         (빈 줄)
         ...업무 개요 상세...
   불러올 때는 그 섹션의 라벨로 시작하는 줄을 해당 항목으로 되돌리고, 나머지 줄은 textKey 항목에 넣어요.
   - fields: "라벨: 값" 줄로 적는 짧은 항목 (값이 여러 개면 줄도 여러 개)
   - textKey: 라벨 없이 적는 항목 / textMode 'block'이면 한 덩어리 글, 'lines'이면 한 줄이 값 하나
   REFERENCES는 화면 항목이 없어 서버 내용을 그대로 두고 첨부만 연결해요. */
const DRAFT_SECTIONS = [
  {
    type: 'OVERVIEW',
    fields: [
      { key: 'taskNames', label: '업무명' },
      { key: 'cycle', label: '업무 주기' },
      { key: 'importance', label: '중요도' },
    ],
    textKey: 'overview',
    textMode: 'block',
  },
  { type: 'PROCEDURE', fields: [{ key: 'deadlines', label: '주요 마감 일정' }], textKey: 'summary', textMode: 'block' },
  { type: 'TOOLS_ACCOUNTS', fields: [], textKey: 'tools', textMode: 'lines' },
  {
    type: 'EXCEPTIONS',
    fields: [
      { key: 'exTypes', label: '예외 상황 유형' },
      { key: 'exTargets', label: '담당 에스컬레이션 대상' },
    ],
    textKey: 'exProcedure',
    textMode: 'block',
  },
  {
    type: 'CONTACTS',
    fields: [
      { key: 'contactNames', label: '담당자 이름' },
      { key: 'contactRoles', label: '소속 및 역할' },
    ],
    textKey: 'contactInfos',
    textMode: 'lines',
  },
];

const valuesOf = (v) =>
  (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => String(x ?? '').trim()).filter(Boolean);

/* 화면 values → 섹션 평문 */
const composeText = (def, values) => {
  const labeled = def.fields.flatMap((f) => valuesOf(values?.[f.key]).map((v) => `${f.label}: ${v}`));
  const text = valuesOf(values?.[def.textKey]).join('\n');
  return [labeled.join('\n'), text].filter(Boolean).join('\n\n');
};

/* 섹션 평문 → 화면 values (composeText의 반대) */
const parseText = (def, content = '') => {
  const out = {};
  const rest = [];
  String(content).split('\n').forEach((line) => {
    const field = def.fields.find((f) => line.startsWith(`${f.label}:`));
    if (field) out[field.key] = [...(out[field.key] ?? []), line.slice(field.label.length + 1).trim()];
    else rest.push(line);
  });
  const text = rest.join('\n').trim();
  if (text) out[def.textKey] = def.textMode === 'lines' ? valuesOf(text.split('\n')) : text;
  return out;
};

/* 같은 요청을 다시 보낼 때 서버가 중복 생성하지 않도록 쓰는 키 (추가 질문·초안 생성 요청 본문에 필수) */
const newIdempotencyKey = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/* 서버 초안 섹션 → PATCH에 다시 보낼 형태로 보관 (DraftResponse: sectionId·position / 버전 상세: id·sortOrder) */
const toServerSections = (sections = []) =>
  sections
    .map((s, i) => ({
      id: s.id ?? s.sectionId ?? null,
      type: s.type,
      title: s.title,
      content: s.content ?? '',
      sortOrder: s.sortOrder ?? s.position ?? i,
      sourceAnswerRevisionIds: s.sourceAnswerRevisionIds ?? [],
      attachmentIds: (s.attachments ?? []).map((a) => a.id ?? a.attachmentId),
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder);

/* AI job 폴링: 1초 간격, 최대 90회 */
const JOB_POLL_MS = 1000;
const JOB_POLL_MAX = 90;

/** 서버가 HTTP 응답(4xx/5xx)을 준 경우에만 던지는 에러. 화면이 status로 메시지를 고릅니다. */
export class ApiError extends Error {
  constructor(status, message, { code, errors, jobId, timeout } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.jobId = jobId;
    this.timeout = timeout;
  }
}

/* 명세서 공통 응답: { data: ... }. axiosClient 인터셉터가 이미 벗겨 주면 그대로 쓰고, 아니면 여기서 벗겨요.
   204 No Content는 빈 값('' / undefined)이 그대로 나와요. */
const unwrap = (res) => {
  const body = res && typeof res === 'object' && 'data' in res && 'status' in res && 'headers' in res ? res.data : res;
  return body && typeof body === 'object' && !Array.isArray(body) && 'data' in body && Object.keys(body).length === 1
    ? body.data
    : body;
};

/* axios 에러 → ApiError (응답이 있을 때만). 응답이 없으면(네트워크 오류) 원본 에러를 그대로 던져요. */
const toApiError = (err) => {
  if (err instanceof ApiError) return err;
  const status = err?.response?.status ?? err?.status;
  if (!status) return err;
  const raw = err?.response?.data ?? err?.data;
  const body = raw && typeof raw === 'object' ? raw : {};
  return new ApiError(status, body.message ?? err.message, { code: body.code, errors: body.errors });
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const asList = (v) => (Array.isArray(v) ? v : v?.items ?? v?.content ?? v?.questions ?? []);

/* 서버 값이 문자열이 아니어도(객체/숫자/null) 화면에서는 항상 문자열로 쓰도록 보정 */
const asText = (v) => {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return asText(v.content ?? v.originalContent ?? v.text ?? v.answer ?? '');
  return String(v);
};

const upper = (s) => String(s ?? '').toUpperCase();

/* axiosClient 기본 Content-Type이 application/json이라, 지정하지 않으면 axios가 FormData를 JSON으로 바꿔 보내요.
   'multipart/form-data'로 지정하면 브라우저가 boundary를 붙인 값으로 바꿔 보내요. */
const MULTIPART = { 'Content-Type': 'multipart/form-data' };
const isDone = (s) => ['SUCCEEDED', 'SUCCESS', 'COMPLETED', 'DONE'].includes(upper(s));
const isFail = (s) => ['FAILED', 'FAILURE', 'ERROR', 'CANCELED', 'CANCELLED'].includes(upper(s));

/* 인터뷰 질문 하나를 화면에서 쓰는 모양으로 정리.
   화면은 q.id 를 key/답변 저장소로 쓰기 때문에, 업무(세션)가 여러 개여도 겹치지 않게 sessionId를 붙여요. */
const normalizeQuestion = (raw, sessionId, fallbackFollowUpOf) => {
  const src = raw ?? {};
  const questionId = src.questionId ?? src.id;
  const sid = src.sessionId ?? sessionId;
  const rawParentId = src.parentQuestionId ?? src.followUpOf ?? fallbackFollowUpOf ?? null;
  const followUpOf = rawParentId
    ? String(rawParentId).includes(':')
      ? String(rawParentId)
      : `${sid}:${rawParentId}`
    : null;

  return {
    id: `${sid}:${questionId}`,
    questionId,
    sessionId: sid,
    text: asText(src.text ?? src.content ?? src.question),
    savedAnswer: asText(src.savedAnswer ?? src.answer),
    // 이미 저장된 답변의 버전. 다음 저장 때 expectedRevisionNo로 보내요. (QuestionView.answer.revisionNo)
    revisionNo: src.answer?.revisionNo ?? null,
    required: src.required ?? true,
    // 서버가 추가 질문의 부모를 내려주면 사용 (TODO(BE): 필드명 확인)
    parentQuestionId: rawParentId,
    followUpOf,
    followUpIndex: src.followUpIndex ?? src.sequence ?? undefined,
  };
};

/* 인터뷰 시작/조회 응답 → { taskId, sessionId, questions } */
const normalizeSession = (raw, taskId) => {
  const src = raw ?? {};
  const sessionId = src.sessionId ?? src.id;
  return {
    taskId: src.taskId ?? taskId,
    sessionId,
    questions: asList(src.questions ?? src.items).map((q) => normalizeQuestion(q, sessionId)),
  };
};

/* 초안 섹션 → HandoverDraft의 values 키 구조 (화면에 없는 섹션은 건너뛰어요) */
const normalizeDraft = (sections = []) => {
  const mapped = {};
  sections.forEach((s) => {
    const def = DRAFT_SECTIONS.find((d) => d.type === upper(s.type));
    if (!def || !s.content) return;
    Object.assign(mapped, parseText(def, s.content));
  });
  return mapped;
};

/* HandoverDraft values → PATCH 의 sections
   서버 섹션 목록을 기준으로 전부 보내요. (빠진 섹션은 서버에서 삭제돼요)
   화면 항목이 있는 섹션만 content를 바꾸고, REFERENCES 등은 내용을 그대로 둬요.
   referenceAttachmentIds: 초안 화면 '참고 자료'에 남아 있는 파일 전체의 첨부 id.
     후임자는 공개본 섹션에 연결된 첨부만 볼 수 있어서, 참고 자료(없으면 마지막) 섹션의 첨부를 이 목록으로 바꿔요.
     (초안 화면에서 지운 파일은 여기서 빠져 연결이 해제돼요) null이면 서버 값을 그대로 둬요. */
const valuesToSections = (values, serverSections = [], referenceAttachmentIds = null) => {
  const refIndex = serverSections.findIndex((s) => upper(s.type) === 'REFERENCES');
  const fileIndex = refIndex >= 0 ? refIndex : serverSections.length - 1;
  return serverSections.map((s, i) => {
    const def = DRAFT_SECTIONS.find((d) => d.type === upper(s.type));
    const attachmentIds =
      i === fileIndex && referenceAttachmentIds ? referenceAttachmentIds : s.attachmentIds ?? [];
    return {
      ...(s.id && { id: s.id }),
      type: s.type,
      title: s.title,
      content: def ? composeText(def, values) : s.content ?? '',
      sortOrder: s.sortOrder ?? i,
      sourceAnswerRevisionIds: s.sourceAnswerRevisionIds ?? [],
      attachmentIds,
    };
  });
};

const codeOf = (res) =>
  typeof res === 'string'
    ? res
    : res?.code ?? res?.inviteCode ?? res?.invitationCode ?? res?.participationCode ?? '';

/* accessToken 인자는 호환을 위해 남겨 뒀어요.
   Authorization 헤더는 axiosClient(인터셉터)가 붙이도록 맡겨요.
   여기서 직접 붙이면 토큰 갱신(refresh) 후에도 예전 토큰으로 덮어써서 401이 날 수 있어요.
   (axiosClient가 토큰을 붙이지 않는 구조라면 아래 opts에 헤더를 다시 추가하세요.) */
// eslint-disable-next-line no-unused-vars
export function createHandoverApi(_accessToken) {
  const opts = (extra = {}) => ({ ...extra, headers: { ...(extra.headers ?? {}) }, skipErrorAlert: true });

  const call = async (fn) => {
    try {
      return unwrap(await fn());
    } catch (err) {
      throw toApiError(err);
    }
  };

  /* AI 작업(추가 질문/초안 생성 등)은 비동기 job일 수 있어서, jobId가 오면 완료될 때까지 폴링해요.
     GET /handovers/{projectId}/ai-jobs/{jobId}
     상태: QUEUED / RUNNING / SUCCEEDED / FAILED. 결과는 result 래퍼 없이 data에 종류별 필드로 와요.
     (추가 질문 followUpQuestionId · 초안 documentVersionId · 퀴즈 quizSetId) 실패 작업만 재시도할 수 있어요.
     idFallback: 응답에 jobId가 없을 때 id를 jobId로 볼지 (세션 응답처럼 id가 다른 뜻이면 false) */
  const waitForJob = async (projectId, first, { idFallback = true } = {}) => {
    const jobId = first?.jobId ?? (idFallback ? first?.id : undefined);

    if (!jobId || isDone(first?.status)) return first;
    if (isFail(first?.status)) throw new ApiError(500, 'AI 작업에 실패했어요.', { jobId });

    for (let i = 0; i < JOB_POLL_MAX; i += 1) {
      await sleep(JOB_POLL_MS);
      const job = await call(() => axiosClient.get(`/handovers/${projectId}/ai-jobs/${jobId}`, opts()));
      if (isDone(job?.status)) return job;
      if (isFail(job?.status)) throw new ApiError(500, 'AI 작업에 실패했어요.', { jobId });
    }
    throw new ApiError(504, 'AI 작업 시간이 초과되었어요. 잠시 후 다시 시도해 주세요.', { jobId, timeout: true });
  };

  /* 같은 요청(key)을 다시 시도할 때 job을 새로 만들지 않도록 기억해 둬요.
     - 실패한 job  → POST /handovers/{projectId}/ai-jobs/{jobId}/retries 로 재시도
     - 시간 초과   → 같은 job을 이어서 폴링 */
  const stuckJobs = new Map(); // key -> { jobId, timeout }

  const runJob = async (key, projectId, start) => {
    const stuck = stuckJobs.get(key);
    stuckJobs.delete(key);

    let first;
    if (stuck?.timeout) {
      first = { jobId: stuck.jobId };
    } else if (stuck) {
      try {
        const retried = await call(() =>
          axiosClient.post(`/handovers/${projectId}/ai-jobs/${stuck.jobId}/retries`, null, opts())
        );
        // 재시도 응답의 status는 이전(FAILED) 값일 수 있어서 jobId만 쓰고 다시 폴링해요.
        first = { jobId: retried?.jobId ?? retried?.id ?? stuck.jobId };
      } catch {
        first = undefined; // 재시도 불가(404/409 등)면 새 job으로 요청
      }
    }
    if (first === undefined) first = await start();

    try {
      return await waitForJob(projectId, first);
    } catch (err) {
      if (err instanceof ApiError && err.jobId) stuckJobs.set(key, { jobId: err.jobId, timeout: !!err.timeout });
      throw err;
    }
  };

  return {
    /* POST /handovers → 프로젝트 생성 (201)
       필수: organizationId, title, roleName(직책), deadline(YYYY-MM-DD, 서울 기준 오늘~31일 뒤, 양 끝 포함)
       선택: affiliationName(소속·팀), organizationName(표시할 조직명), predecessorMemberIds(추가 전임자만)
       요청자는 서버가 자동으로 전임자로 등록해요. 응답: Project { id, ..., resourceVersion } */
    createProject: ({ organizationId, title, roleName, affiliationName, organizationName, deadline, predecessorMemberIds }) =>
      call(() =>
        axiosClient.post(
          '/handovers',
          {
            organizationId: String(organizationId),
            title,
            roleName,
            ...(affiliationName && { affiliationName }),
            ...(organizationName && { organizationName }),
            deadline,
            ...(predecessorMemberIds?.length && { predecessorMemberIds: predecessorMemberIds.map(String) }),
          },
          opts()
        )
      ),

    /* GET /users/me/organizations → 내가 속한 조직 [{ organizationId, memberId, memberRole }]
       (백엔드 확인 중인 API · 실패하면 빈 배열) */
    getMyOrganizations: async () => {
      try {
        return asList(await call(() => axiosClient.get('/users/me/organizations', opts())));
      } catch {
        return [];
      }
    },

    /* GET /handovers/{projectId}/tasks → 업무 목록 조회 (응답: 배열) */
    getTasks: async (projectId) => {
      const res = await call(() => axiosClient.get(`/handovers/${projectId}/tasks`, opts()));
      return asList(res?.tasks ?? res);
    },

    /* 업무 등록: POST /handovers/{projectId}/tasks { title } → PATCH /tasks/{taskId} { title, overview, details }
       OpenAPI의 업무 등록은 title만 받아서, 나머지 입력값은 등록 직후 PATCH로 저장해요.
       반환: { taskId, ...업무 상세 } */
    createTask: async (projectId, { title, overview, details }) => {
      const created = await call(() => axiosClient.post(`/handovers/${projectId}/tasks`, { title }, opts()));
      const taskId = created?.id ?? created?.taskId;
      if (!taskId || (!overview && !details)) return { ...created, taskId };
      const updated = await call(() =>
        axiosClient.patch(`/handovers/${projectId}/tasks/${taskId}`, { title, overview, details }, opts())
      );
      return { ...created, ...updated, taskId };
    },

    /* POST /handovers/{projectId}/tasks/{taskId}/attachments → multipart 업로드 (파트 이름 'file')
       응답: { id, originalFilename, contentType, sizeBytes, createdAt } */
    uploadAttachment: (projectId, taskId, file) => {
      const form = new FormData();
      form.append('file', file);
      return call(() =>
        axiosClient.post(`/handovers/${projectId}/tasks/${taskId}/attachments`, form, opts({ headers: MULTIPART }))
      );
    },

    /* POST /handovers/{projectId}/tasks/{taskId}/interviews → 인터뷰 시작(AI 질문 받기) */
    startInterview: async (projectId, taskId) => {
      let res = await call(() =>
        axiosClient.post(`/handovers/${projectId}/tasks/${taskId}/interviews`, null, opts())
      );
      const hasQuestions = (r) => asList(r?.questions ?? r?.items).length > 0;

      // 질문이 아직 없는 경우: (job이면 완료까지 기다렸다가) 세션을 조회해서 질문을 받아요.
      if (res && !hasQuestions(res)) {
        let job = null;
        if (res.jobId) job = await waitForJob(projectId, res, { idFallback: false });
        const sessionId =
          res.sessionId ?? job?.result?.sessionId ?? job?.sessionId ?? (res.jobId ? null : res.id);
        if (sessionId) {
          res = await call(() => axiosClient.get(`/handovers/${projectId}/interviews/${sessionId}`, opts()));
        }
      }
      return normalizeSession(res, taskId);
    },

    /* PUT /handovers/{projectId}/interviews/{sessionId}/questions/{questionId}/answer → 원본 답변 저장
       요청: { content, expectedRevisionNo } (마지막으로 받은 답변 버전, 첫 저장은 0 권장 · 다르면 409)
       응답: SavedAnswer { answerId, questionId, revisionNo, content, sessionStatus, updatedAt } */
    saveAnswer: (projectId, q, content, expectedRevisionNo) =>
      call(() =>
        axiosClient.put(
          `/handovers/${projectId}/interviews/${q.sessionId}/questions/${q.questionId}/answer`,
          { content, ...(expectedRevisionNo != null && { expectedRevisionNo }) },
          opts()
        )
      ),

    /* AI 추가 질문
       POST /handovers/{projectId}/interviews/{sessionId}/follow-up-jobs { questionId, idempotencyKey } → 202 작업
       → GET /ai-jobs/{jobId} 로 완료까지 기다린 뒤 data.followUpQuestionId 확인
         - null: 추가 질문이 필요 없음 → []
         - 값 있음: GET /interviews/{sessionId} 를 다시 받아 그 질문(parentQuestionId 포함)을 돌려줘요.
       같은 주제 2회 초과는 409 CONFLICT → 오류가 아니라 '추가 질문 없음'으로 처리해요.
       반환: 해당 질문에 달린 추가 질문 배열 (화면이 새로 생긴 것만 골라 붙여요) */
    requestFollowUps: async (projectId, q) => {
      let job;
      try {
        job = await runJob(`follow-up:${q.id}`, projectId, () =>
          call(() =>
            axiosClient.post(
              `/handovers/${projectId}/interviews/${q.sessionId}/follow-up-jobs`,
              { questionId: q.questionId, idempotencyKey: newIdempotencyKey() },
              opts()
            )
          )
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) return [];
        throw err;
      }
      const followUpId = job?.followUpQuestionId;
      if (!followUpId) return [];

      const session = await call(() => axiosClient.get(`/handovers/${projectId}/interviews/${q.sessionId}`, opts()));
      return asList(session?.questions)
        .filter((c) => String(c.questionId) === String(followUpId) || String(c.parentQuestionId) === String(q.questionId))
        .map((c) => normalizeQuestion(c, q.sessionId, q.questionId));
    },

    /* POST /handovers/{projectId}/interviews/{sessionId}/confirmations → 답변 확정 */
    confirmInterview: (projectId, sessionId) =>
      call(() => axiosClient.post(`/handovers/${projectId}/interviews/${sessionId}/confirmations`, null, opts())),

    /* PATCH /handovers/{projectId}/completion/criteria → 최소 완성도(80~100) / 퀴즈 커트라인(70~100)
       요청: { minimumCompleteness, quizPassingScore, revision } — revision은 GET /completion 의 criteria.revision */
    setCriteria: async (projectId, { completion, quizCutoff }) => {
      const state = await call(() => axiosClient.get(`/handovers/${projectId}/completion`, opts()));
      return call(() =>
        axiosClient.patch(
          `/handovers/${projectId}/completion/criteria`,
          {
            minimumCompleteness: completion,
            quizPassingScore: quizCutoff,
            revision: state?.criteria?.revision ?? 0,
          },
          opts()
        )
      );
    },

    /* POST /handovers/{projectId}/invitations → 후임자 등록 + 참여 코드 발급
       successors: [{ email, name }], roleName: 후임자 직무명 (화면에 입력칸이 없어 인수인계 직책을 그대로 써요)
       onRegistered(email, code): 한 명 등록될 때마다 호출 (중간에 실패해도 이미 등록된 사람을 기억하기 위함)
       반환: { [email]: code }  (응답: { code }) */
    createInvitations: async (projectId, successors, onRegistered, roleName = '') => {
      const out = {};
      const done = (email, code) => {
        out[email] = code;
        onRegistered?.(email, code);
      };
      const url = `/handovers/${projectId}/invitations`;

      if (INVITATION_MODE === 'single') {
        for (const s of successors) {
          const res = await call(() =>
            axiosClient.post(url, { name: s.name, email: s.email, roleName: s.roleName || roleName }, opts())
          );
          done(s.email, codeOf(res));
        }
        return out;
      }

      const res = await call(() => axiosClient.post(url, { successors }, opts()));
      // 후임자별 코드 목록으로 오는 경우와, 코드 하나만 오는 경우를 모두 처리
      const rows = asList(res?.invitations ?? res?.successors ?? res);
      successors.forEach((s, i) => {
        const row = rows.find((r) => r?.email === s.email) ?? rows[i];
        done(s.email, codeOf(row) || codeOf(res));
      });
      return out;
    },

    /* 인수인계서 초안 생성
       POST /handovers/{projectId}/tasks/{taskId}/document-generation-jobs { idempotencyKey } → 202 작업
       → GET /ai-jobs/{jobId} 완료 후 data.documentVersionId 가 초안 versionId
       인터뷰 확정 전(또는 재확정 필요)이면 409. 새 키로 다시 요청하면 별도 DRAFT가 생겨요.
       documentId는 작업 결과에 없어서 getDraft 응답에서 받아요. */
    generateDocument: async (projectId, taskId) => {
      const job = await runJob(`document:${taskId}`, projectId, () =>
        call(() =>
          axiosClient.post(
            `/handovers/${projectId}/tasks/${taskId}/document-generation-jobs`,
            { idempotencyKey: newIdempotencyKey() },
            opts()
          )
        )
      );
      return { versionId: job?.documentVersionId ?? null };
    },

    /* GET /handovers/{projectId}/tasks/{taskId}/documents/versions/{versionId}/draft → 생성 직후 초안 조회
       응답: DraftResponse { documentId, versionId, taskId, title, revision, sections: [{ sectionId, type, title, content, position, sourceAnswerRevisionIds, attachments }] }
       반환: { documentId, versionId, title, revision, sections(PATCH용 서버 섹션), draft(화면 values) } */
    getDraft: async (projectId, taskId, versionId) => {
      const res = await call(() =>
        axiosClient.get(`/handovers/${projectId}/tasks/${taskId}/documents/versions/${versionId}/draft`, opts())
      );
      const sections = toServerSections(res?.sections);
      return {
        documentId: res?.documentId ?? null,
        versionId: res?.versionId ?? versionId,
        title: res?.title ?? '',
        revision: res?.revision ?? 0,
        sections,
        draft: normalizeDraft(sections),
      };
    },

    /* PATCH /handovers/{projectId}/documents/{documentId}/versions/{versionId} → 초안 수정
       요청: { expectedVersion(초안 revision), title, sections: [{ id?, type, title, content, sortOrder, sourceAnswerRevisionIds, attachmentIds }] }
       저장되면 버전이 1 오르고, 버전이 다르면 409. 빠진 섹션은 삭제돼요.
       응답: 버전 상세 (resourceVersion = 다음 저장·공개에 쓸 버전, sections: id·sortOrder)
       referenceAttachmentIds: 초안 화면 '참고 자료'에 남아 있는 파일 전체의 첨부 id (valuesToSections 참고) */
    saveDraft: async (projectId, documentId, versionId, { expectedVersion, title, values, prevSections, referenceAttachmentIds = null }) => {
      const res = await call(() =>
        axiosClient.patch(
          `/handovers/${projectId}/documents/${documentId}/versions/${versionId}`,
          {
            expectedVersion: expectedVersion ?? 0,
            title,
            sections: valuesToSections(values, prevSections, referenceAttachmentIds),
          },
          opts()
        )
      );
      return {
        revision: res?.resourceVersion ?? (expectedVersion ?? 0) + 1,
        sections: res?.sections ? toServerSections(res.sections) : prevSections,
      };
    },

    /* POST /handovers/{projectId}/quiz-generation-jobs → 퀴즈 생성 요청 (202, 비동기)
       문서 공개는 퀴즈를 자동으로 만들지 않아서, 전임자 화면이 공개 성공 직후에 호출해요.
       요청: { versionId: 공개된 버전, idempotencyKey } — 같은 요청을 재시도할 때는 같은 키를 써요.
       응답: Job { jobId, status, quizSetId? ... } (완료를 기다리지 않아요. 퀴즈 목록에 나중에 생겨요) */
    requestQuizGeneration: (projectId, versionId, idempotencyKey) =>
      call(() =>
        axiosClient.post(`/handovers/${projectId}/quiz-generation-jobs`, { versionId, idempotencyKey }, opts())
      ),

    newIdempotencyKey,

    /* POST /handovers/{projectId}/documents/{documentId}/versions/{versionId}/publication → 인수인계서 버전 공개
       요청: { expectedVersion } — 초안의 revision (= 버전 상세·수정 응답의 resourceVersion). 다르면 409. */
    publishDocumentVersion: (projectId, documentId, versionId, expectedVersion) =>
      call(() =>
        axiosClient.post(
          `/handovers/${projectId}/documents/${documentId}/versions/${versionId}/publication`,
          { expectedVersion: expectedVersion ?? 0 },
          opts()
        )
      ),
  };
}