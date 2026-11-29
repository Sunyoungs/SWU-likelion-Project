import axiosClient from './axiosClient';

/*
 * HandoverCreate / HandoverFlow 전용 API 모듈
 *   백엔드와 맞출 때 `TODO(BE)` 표시된 곳만 확인하면 됩니다.
 *   endpoint는 모두 명세서의 상대 경로예요. (axiosClient.baseURL이 `/api`로 끝나야 해요)
 */

/* AI 추가 질문(follow-up-jobs)은 백엔드에서 아직 호출할 수 없어요.
   API가 열리면 true로 바꾸세요. */
export const FOLLOW_UP_ENABLED = false;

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
  const apiErr = new ApiError(status, body.message ?? err.message, { code: body.code, errors: body.errors });
  apiErr.url = err?.config?.url;
  return apiErr;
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
const isDone = (s) => ['SUCCEEDED', 'SUCCESS', 'COMPLETED', 'DONE'].includes(upper(s));
const isFail = (s) => ['FAILED', 'FAILURE', 'ERROR', 'CANCELED', 'CANCELLED'].includes(upper(s));

/* 인터뷰 질문 하나를 화면에서 쓰는 모양으로 정리.
   화면은 q.id 를 key/답변 저장소로 쓰기 때문에, 업무(세션)가 여러 개여도 겹치지 않게 sessionId를 붙여요.
   서버 질문 필드: questionId, type, topic, content, parentQuestionId, sequence, required,
                  answer(null | { answerId, revisionNo, content, updatedAt }) */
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
    text: asText(src.content ?? src.text ?? src.question),
    savedAnswer: asText(src.answer ?? src.savedAnswer),
    revisionNo: src.answer?.revisionNo ?? null,
    topic: src.topic ?? '',
    required: src.required ?? true,
    parentQuestionId: rawParentId,
    followUpOf,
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



const codeOf = (res) =>
  typeof res === 'string'
    ? res
    : res?.code ?? res?.inviteCode ?? res?.invitationCode ?? res?.participationCode ?? '';

/* accessToken 인자는 호환을 위해 남겨 뒀어요.
   Authorization 헤더는 axiosClient(인터셉터)가 붙이도록 맡겨요.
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
     idFallback: 응답에 jobId가 없을 때 id를 jobId로 볼지 */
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
    /* POST /handovers → 프로젝트 생성 */
    createProject: ({ organizationId, title, roleName, deadline, predecessorMemberIds }) =>
      call(() =>
        axiosClient.post('/handovers', { organizationId, title, roleName, deadline, predecessorMemberIds }, opts())
      ),

    /* GET /handovers/{projectId} → 프로젝트 상세 (resourceVersion 확인용) */
    getProject: (projectId) => call(() => axiosClient.get(`/handovers/${projectId}`, opts())),

    /* GET /handovers/{projectId}/tasks → 업무 목록 조회 */
    getTasks: async (projectId) => {
      const res = await call(() => axiosClient.get(`/handovers/${projectId}/tasks`, opts()));
      return asList(res?.tasks ?? res);
    },

    /* POST /handovers/{projectId}/tasks → 업무 등록 (title 필수, importance/frequency는 명세서 기준) */
    createTask: (projectId, body) =>
      call(() => axiosClient.post(`/handovers/${projectId}/tasks`, body, opts())),

    /* PATCH /handovers/{projectId}/tasks/{taskId} → overview, details (문자열) */
    updateTask: (projectId, taskId, { overview, details }) =>
      call(() =>
        axiosClient.patch(`/handovers/${projectId}/tasks/${taskId}`, { overview, details }, opts())
      ),

    /* POST /handovers/{projectId}/tasks/{taskId}/attachments → multipart 업로드 (file 파트, 한 파일씩)
       Content-Type은 직접 지정하지 않아요. (브라우저가 boundary를 포함해 자동으로 붙여야 해요) */
    uploadAttachment: (projectId, taskId, file) => {
      const form = new FormData();
      form.append('file', file);
      return call(() =>
        axiosClient.post(`/handovers/${projectId}/tasks/${taskId}/attachments`, form, opts())
      );
    },

    /* POST /handovers/{projectId}/tasks/{taskId}/interviews → 인터뷰 시작
       본문 없이 호출, 질문을 동기로 반환 (신규 201 / 기존 세션 200) */
    startInterview: async (projectId, taskId) => {
      const res = await call(() =>
        axiosClient.post(`/handovers/${projectId}/tasks/${taskId}/interviews`, null, opts())
      );
      return normalizeSession(res, taskId);
    },

    /* PUT /handovers/{projectId}/interviews/{sessionId}/questions/{questionId}/answer
       본문: { content } (최대 10,000자). expectedRevisionNo는 선택이라 보내지 않아요. */
    saveAnswer: (projectId, q, content) =>
      call(() =>
        axiosClient.put(
          `/handovers/${projectId}/interviews/${q.sessionId}/questions/${q.questionId}/answer`,
          { content },
          opts()
        )
      ),

    /* POST /handovers/{projectId}/interviews/{sessionId}/follow-up-jobs → AI 추가 질문
       TODO(BE): 아직 호출 불가. 요청 본문/결과 구조가 확정되면 맞춰 주세요.
       반환: 해당 질문에 달린 추가 질문 배열 */
    requestFollowUps: async (projectId, q) => {
      const job = await runJob(`follow-up:${q.id}`, projectId, () =>
        call(() =>
          axiosClient.post(
            `/handovers/${projectId}/interviews/${q.sessionId}/follow-up-jobs`,
            { questionId: q.questionId },
            opts()
          )
        )
      );
      const list = asList(job?.result?.questions ?? job?.questions ?? job?.result ?? []);
      return list.map((c) => normalizeQuestion(c, q.sessionId, q.questionId));
    },

    /* POST /handovers/{projectId}/interviews/{sessionId}/confirmations → 답변 확정 */
    confirmInterview: (projectId, sessionId) =>
      call(() => axiosClient.post(`/handovers/${projectId}/interviews/${sessionId}/confirmations`, null, opts())),

    /* PATCH /handovers/{projectId}/deadline → 마감일 "연장" (기존보다 뒤 날짜만 가능)
       본문: { deadline, reason(필수), expectedVersion(프로젝트 resourceVersion) }
       버전이 어긋나면 409라서 최신 버전을 다시 받아 한 번만 재시도해요. */
    updateDeadline: async (projectId, deadline, reason = '인수인계 마감일 설정') => {
      const attempt = async () => {
        const project = await call(() => axiosClient.get(`/handovers/${projectId}`, opts()));
        return call(() =>
          axiosClient.patch(
            `/handovers/${projectId}/deadline`,
            { deadline, reason, expectedVersion: project?.resourceVersion ?? 0 },
            opts()
          )
        );
      };
      try {
        return await attempt();
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) return attempt();
        throw err;
      }
    },

    /* PATCH /handovers/{projectId}/completion/criteria
       revision은 GET /completion 의 data.criteria.revision (프로젝트 resourceVersion과 별개) */
    setCriteria: async (projectId, { completion, quizCutoff }) => {
      const info = await call(() => axiosClient.get(`/handovers/${projectId}/completion`, opts()));
      return call(() =>
        axiosClient.patch(
          `/handovers/${projectId}/completion/criteria`,
          {
            minimumCompleteness: completion, // 80~100
            quizPassingScore: quizCutoff, // 70~100
            revision: info?.criteria?.revision ?? 0,
          },
          opts()
        )
      );
    },

    /* POST /handovers/{projectId}/invitations → { name, email, roleName } 한 명씩
       응답: 201 { data: { code } }
       onRegistered(email, code): 한 명 등록될 때마다 호출 (중간에 실패해도 이미 등록된 사람을 기억하기 위함)
       반환: { [email]: code } */
    createInvitations: async (projectId, successors, onRegistered) => {
      const out = {};
      for (const s of successors) {
        const res = await call(() =>
          axiosClient.post(
            `/handovers/${projectId}/invitations`,
            { name: s.name, email: s.email, roleName: s.roleName },
            opts()
          )
        );
        const code = codeOf(res);
        out[s.email] = code;
        onRegistered?.(s.email, code);
      }
      return out;
    },

    /* ---- 아래는 서버에 아직 없거나 경로/구조가 달라요. HandoverFlow(초안 화면)를 고칠 때 같이 맞춰야 해요. ---- */

    /* TODO(BE): document-generation-jobs 는 아직 미구현 */
/* ===== handoverCreateApi.js 수정 =====
 * 1) 파일 중간의 normalizeDraft 함수 전체를 삭제하세요. (초안 변환은 draftMapper.js가 맡아요)
 * 2) createHandoverApi 안의 "아래는 서버에 아직 없거나..." 주석부터 return 객체 끝(`};`) 직전까지를
 *    아래 내용으로 통째로 교체하세요.
 */

    /* TODO(BE): document-generation-jobs 는 아직 미구현 (404/405/501 → HandoverFlow가 초안 없이 진행)
       API가 열리면 응답 형식에 맞춰 documentId / versionId 위치만 확인하세요. */
    generateDocument: async (projectId, taskId) => {
      const job = await runJob(`document:${taskId}`, projectId, () =>
        call(() =>
          axiosClient.post(`/handovers/${projectId}/tasks/${taskId}/document-generation-jobs`, null, opts())
        )
      );
      const result = job?.result ?? job ?? {};
      return {
        documentId: result.documentId ?? result.document?.id ?? null,
        versionId: result.versionId ?? result.version?.id ?? null,
      };
    },

    /* GET .../tasks/{taskId}/documents/versions/{versionId}/draft
       → { documentId, versionId, taskId, confirmationId, title, revision, updatedAt, sections[] } */
    getDraft: (projectId, taskId, versionId) =>
      call(() =>
        axiosClient.get(`/handovers/${projectId}/tasks/${taskId}/documents/versions/${versionId}/draft`, opts())
      ),

    /* PUT 같은 경로. 전체 섹션 배열을 보내요(빠진 섹션은 삭제). revision은 마지막 조회/저장 응답 값.
       오래된 revision이거나 이미 공개된 버전이면 409. → 갱신된 초안(새 revision 포함) */
    updateDraft: (projectId, taskId, versionId, { revision, title, sections }) =>
      call(() =>
        axiosClient.put(
          `/handovers/${projectId}/tasks/${taskId}/documents/versions/${versionId}/draft`,
          { revision, title, sections },
          opts()
        )
      ),

    /* POST /handovers/{projectId}/documents/{documentId}/versions/{versionId}/publication
       본문 { expectedVersion } = 초안의 revision. → { documentId, publishedVersionId, publishedAt, resourceVersion } */
    publishDocumentVersion: (projectId, documentId, versionId, expectedVersion) =>
      call(() =>
        axiosClient.post(
          `/handovers/${projectId}/documents/${documentId}/versions/${versionId}/publication`,
          { expectedVersion },
          opts()
        )
      ),
  };
}
