import axiosClient from './axiosClient';
import { mockApi } from './handoverMock';

// 목업 데이터로 화면만 확인하고 싶으면 .env에 REACT_APP_USE_MOCK=true
export const USE_MOCK = process.env.REACT_APP_USE_MOCK === 'true';

// 인수인계 삭제 API(DELETE /handovers/{projectId})가 아직 백엔드에 없다. 생기면 true로 바꾼다.
export const DELETE_SUPPORTED = USE_MOCK;

const toList = (res) => (Array.isArray(res) ? res : res?.items ?? res?.content ?? []);

const ROLE_PRIORITY = ['PREDECESSOR', 'SUCCESSOR'];
const pickMyRole = (raw) => {
  const roles = raw.myRoles ?? (raw.myRole ? [raw.myRole] : []);
  return ROLE_PRIORITY.find((r) => roles.includes(r)) ?? roles[0];
};

const findParticipant = (raw, role) => {
  const p = (raw.participants ?? []).find((x) => x.role === role);
  if (p) return { name: p.name, assignedRole: p.roleName ?? '' };
  const legacy = role === 'PREDECESSOR' ? raw.predecessor : raw.successor; // 목업용
  return legacy ?? { name: '-', assignedRole: '' };
};

const toScore = (v) => (typeof v === 'number' ? v : v?.score ?? v?.total ?? 0);

export const normalizeHandover = (raw = {}) => ({
  projectId: raw.id ?? raw.projectId,
  organizationId: raw.organizationId,
  title: raw.title ?? raw.projectName ?? '',
  roleName: raw.roleName ?? '',
  affiliationName: raw.affiliationName ?? '', // 소속(팀) 이름
  organizationName: raw.organizationName ?? '',
  myRole: pickMyRole(raw), // 'PREDECESSOR' | 'SUCCESSOR'
  myRoles: raw.myRoles ?? (raw.myRole ? [raw.myRole] : []),
  status: raw.status ?? 'IN_PROGRESS', // 'IN_PROGRESS' | 'COMPLETED' (백엔드 enum 확인 필요)
  startDate: raw.startDate ?? raw.createdAt,
  deadline: raw.deadline,
  createdAt: raw.createdAt,
  completedAt: raw.completedAt,
  dDay: raw.dDay,
  overdue: Boolean(raw.overdue),
  predecessor: findParticipant(raw, 'PREDECESSOR'),
  successor: findParticipant(raw, 'SUCCESSOR'),
  completenessScore: toScore(raw.completeness ?? raw.completenessScore),
  // ↓ 아래 3개는 현재 명세서 응답에 없음 (백엔드 요청 2-3) → 추가 전까지 기본값
  minCompletenessScore: raw.minimumCompleteness ?? raw.minCompletenessScore ?? 80,
  quizStatus: raw.quizStatus ?? 'NOT_TAKEN', // 'NOT_TAKEN' | 'PASSED' | 'FAILED'
  quizCutline: raw.quizPassingScore ?? raw.quizCutline ?? 70,
  resourceVersion: raw.resourceVersion,
});

// 업무 첨부: OpenAPI 응답 { id, originalFilename, contentType, sizeBytes, createdAt }
const normalizeAttachment = (a = {}) => ({
  attachmentId: a.attachmentId ?? a.id,
  fileName: a.originalFilename ?? a.fileName ?? a.name ?? '',
  size: a.sizeBytes ?? a.size ?? a.fileSize ?? 0,
  contentType: a.contentType ?? '',
  taskId: a.taskId ?? null,
});

const normalizeVersionMeta = (raw = {}) => ({
  versionId: raw.versionId ?? raw.id,
  versionLabel: raw.versionLabel ?? (raw.versionNumber ? `v${raw.versionNumber}` : 'v1.0'),
  status: raw.status ?? 'PUBLISHED', // 'DRAFT' | 'PUBLISHED'
  createdAt: raw.publishedAt ?? raw.createdAt,
});

export const normalizeVersion = (raw = {}) => ({
  ...normalizeVersionMeta(raw),
  authorName: raw.authorName ?? raw.author?.name ?? '',
  description: raw.description ?? raw.changeSummary ?? '',
  acknowledged: Boolean(raw.acknowledged ?? raw.acknowledgedAt),
  sections: (raw.sections ?? []).map((s, i) => ({
    key: s.key ?? s.sectionKey ?? `section-${i + 1}`,
    title: s.title ?? '',
    basis: s.basis ?? s.evidence ?? '',
    warning: s.warning ?? null,
    fields: (s.fields ?? []).map((f, j) => ({
      key: f.key ?? `field-${i}-${j}`,
      label: f.label ?? '',
      multiline: Boolean(f.multiline),
      values: Array.isArray(f.values) ? f.values : [f.value ?? ''],
    })),
    attachments: (s.attachments ?? []).map(normalizeAttachment),
  })),
});

// GET /handovers?page=0&size=100 (organizationId?, status? 선택)
export const fetchHandovers = async ({ organizationId, status } = {}) => {
  const res = USE_MOCK
    ? await mockApi.getHandovers()
    : await axiosClient.get('/handovers', {
        params: {
          page: 0,
          size: 100,
          ...(organizationId && { organizationId }),
          ...(status && { status }),
        },
      });
  return toList(res).map(normalizeHandover);
};

// GET /handovers/{projectId}
export const fetchHandoverDetail = async (projectId) => {
  const res = USE_MOCK
    ? await mockApi.getHandover(projectId)
    : await axiosClient.get(`/handovers/${projectId}`);
  return normalizeHandover(res);
};

// POST /handovers/{projectId}/completion
export const completeHandover = (projectId) =>
  USE_MOCK
    ? mockApi.completeHandover(projectId)
    : axiosClient.post(`/handovers/${projectId}/completion`, null, { skipErrorAlert: true });


// POST /handovers-invitations/verify  body: { code }
export const verifyInvitationCode = async (code) => {
  const res = USE_MOCK
    ? await mockApi.verifyInvitation(code)
    : await axiosClient.post('/handovers-invitations/verify', { code }, { skipErrorAlert: true });
  // OpenAPI 응답: { organizationId, projectId, projectTitle, roleName } / 노션 명세: { organizationId, organizationName }
  return {
    organizationId: res?.organizationId,
    projectId: res?.projectId,
    organizationName: res?.organizationName || res?.projectTitle || '',
    role: res?.role ?? 'SUCCESSOR',
    teamName: res?.roleName ?? res?.teamName ?? '', // 없으면 '역할 : 후임자'만 표시
  };
};

// POST /handovers-invitations/join  body: { code }  응답: { projectId }
export const joinInvitation = (code) =>
  USE_MOCK
    ? mockApi.joinInvitation(code)
    : axiosClient.post('/handovers-invitations/join', { code }, { skipErrorAlert: true });

// GET /handovers/{projectId}/documents → GET .../documents/{documentId}/versions/{versionId}
export const fetchDocumentView = async (projectId, versionId) => {
  if (USE_MOCK) {
    const res = await mockApi.getDocument(projectId, versionId);
    return { documentId: res.documentId, taskId: res.taskId, version: normalizeVersion(res.version) };
  }

  const docs = toList(
    await axiosClient.get(`/handovers/${projectId}/documents`, { skipErrorAlert: true })
  );
  const doc = docs[0];
  if (!doc) return null;

  const documentId = doc.documentId ?? doc.id;
  const targetVersionId =
    versionId ?? doc.publishedVersionId ?? doc.latestVersionId ?? doc.currentVersionId;
  if (!targetVersionId) return null;

  const version = await axiosClient.get(
    `/handovers/${projectId}/documents/${documentId}/versions/${targetVersionId}`,
    { skipErrorAlert: true }
  );
  return { documentId, taskId: doc.taskId ?? null, version: normalizeVersion(version) };
};

// GET /handovers/{projectId}/documents/{documentId}/versions
export const fetchDocumentVersions = async (projectId, documentId) => {
  const res = USE_MOCK
    ? await mockApi.getVersions()
    : await axiosClient.get(`/handovers/${projectId}/documents/${documentId}/versions`);
  return toList(res).map(normalizeVersionMeta);
};

// PUT .../versions/{versionId}/read — 열람 일시 자동 기록
export const recordDocumentRead = (projectId, documentId, versionId) =>
  USE_MOCK
    ? Promise.resolve()
    : axiosClient.put(
        `/handovers/${projectId}/documents/${documentId}/versions/${versionId}/read`,
        null,
        { skipErrorAlert: true }
      );

// PUT .../versions/{versionId}/acknowledgement — 후임자 문서 숙지 확인
export const acknowledgeDocument = (projectId, documentId, versionId) =>
  USE_MOCK
    ? mockApi.acknowledge(versionId)
    : axiosClient.put(
        `/handovers/${projectId}/documents/${documentId}/versions/${versionId}/acknowledgement`
      );

// POST .../documents/{documentId}/versions — 공개본 기반 수정 초안 생성
export const createRevisionDraft = (projectId, documentId) =>
  USE_MOCK
    ? mockApi.createRevision()
    : axiosClient.post(`/handovers/${projectId}/documents/${documentId}/versions`);

// PATCH .../versions/{versionId} — 초안 수정
export const updateDocumentDraft = (projectId, documentId, versionId, body) =>
  USE_MOCK
    ? mockApi.updateDraft(versionId, body)
    : axiosClient.patch(
        `/handovers/${projectId}/documents/${documentId}/versions/${versionId}`,
        body
      );

// 업무 첨부 열기
// GET /handovers/{projectId}/tasks/{taskId}/attachments/{attachmentId} → 파일 바이트
// 토큰이 있어야 받을 수 있어서, 파일을 받아 브라우저 임시 주소로 새 탭에 연다.
// 팝업 차단을 피하려고 클릭하는 순간 새 탭을 먼저 연 뒤, 파일이 오면 그 탭에 띄운다.
// (노션의 download-url 발급 API는 OpenAPI에 없어 직접 다운로드 방식을 쓴다)
export const openTaskAttachment = async (projectId, taskId, attachment) => {
  if (USE_MOCK) {
    alert('목업 모드에서는 파일을 내려받을 수 없어요.');
    return;
  }
  const tab = window.open('', '_blank');
  try {
    const blob = await axiosClient.get(
      `/handovers/${projectId}/tasks/${taskId}/attachments/${attachment.attachmentId}`,
      { responseType: 'blob', skipErrorAlert: true }
    );
    const url = URL.createObjectURL(new Blob([blob], { type: attachment.contentType || blob.type }));
    if (tab) tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
  } catch (err) {
    tab?.close();
    throw err;
  }
};

// GET /handovers/{projectId}/tasks/{taskId}/attachments → 업무에 올린 첨부 목록
export const fetchTaskAttachments = async (projectId, taskId) => {
  if (USE_MOCK) return [];
  const res = await axiosClient.get(`/handovers/${projectId}/tasks/${taskId}/attachments`, {
    skipErrorAlert: true,
  });
  return toList(res).map((a) => ({ ...normalizeAttachment(a), taskId }));
};

// GET .../documents/{documentId}/versions — 버전 카드용 (작성자 · 설명 포함)
export const fetchVersionHistory = async (projectId, documentId) => {
  const res = USE_MOCK
    ? await mockApi.getVersions()
    : await axiosClient.get(`/handovers/${projectId}/documents/${documentId}/versions`);
  return toList(res).map(normalizeVersion);
};

// GET .../documents/{documentId}/versions/{versionId} — 변경 사항 비교용 상세
export const fetchVersionDetail = async (projectId, documentId, versionId) => {
  if (USE_MOCK) {
    const res = await mockApi.getDocument(projectId, versionId);
    return normalizeVersion(res.version);
  }
  const res = await axiosClient.get(
    `/handovers/${projectId}/documents/${documentId}/versions/${versionId}`
  );
  return normalizeVersion(res);
};

export const normalizeQuestion = (raw = {}) => ({
  threadId: raw.threadId ?? raw.id,
  title: raw.title ?? '',
  content: raw.content ?? raw.body ?? '',
  answer: raw.answer?.content ?? raw.answer ?? raw.replies?.[0]?.content ?? '',
  status: raw.status,
});

// GET /handovers/{projectId}/questions
export const fetchQuestions = async (projectId) => {
  const res = USE_MOCK
    ? await mockApi.getQuestions()
    : await axiosClient.get(`/handovers/${projectId}/questions`);
  return toList(res).map(normalizeQuestion);
};

// (검색 API 명세가 확정되면 GET /handovers/{projectId}/document-sections/search 로 교체)
export const searchDocument = async ({ projectId, keyword, sections = [] }) => {
  const q = keyword.toLowerCase();
  const results = [];

  sections.forEach((section, index) => {
    const location = `${index + 1}. ${section.title}`;
    section.fields.forEach((field) =>
      field.values.forEach((value) =>
        String(value)
          .split('\n')
          .forEach((line) => {
            if (line.toLowerCase().includes(q)) {
              results.push({ id: `b-${results.length}`, type: 'BODY', sectionKey: section.key, location, text: line });
            }
          })
      )
    );
    section.attachments.forEach((file) => {
      if (file.fileName.toLowerCase().includes(q)) {
        results.push({
          id: `f-${results.length}`,
          type: 'FILE',
          sectionKey: section.key,
          location: `${location} · ${file.fileName}`,
          text: file.fileName,
        });
      }
    });
  });

  let questionList = [];
  try {
    questionList = await fetchQuestions(projectId);
  } catch {
    questionList = [];
  }
  questionList.forEach((qa) => {
    const text = [qa.title, qa.content, qa.answer].find((t) => t && t.toLowerCase().includes(q));
    if (text) {
      results.push({
        id: `q-${qa.threadId}`,
        type: 'QNA',
        sectionKey: null,
        location: `Q&A · ${qa.title}`,
        text,
        threadId: qa.threadId,
      });
    }
  });
  return results;
};

// 완성도 미충족 항목(unmet[].code) → 화면 표시.
// TODO(BE 요청 2-11): 코드 목록·문구·배점을 받으면 UNMET_META를 채운다. 모르는 코드는 코드에 든 단어로 분류한다.
const UNMET_META = {
  // 예) MISSING_REQUIRED_TASK: { target: 'TASK', categoryLabel: '업무', title: '필수 업무 미등록', description: '', points: 0 },
};

const guessTarget = (code) => {
  const c = String(code ?? '').toUpperCase();
  if (c.includes('QUESTION') || c.includes('QNA')) return 'QNA';
  if (c.includes('QUIZ')) return 'QUIZ';
  if (c.includes('TASK') || c.includes('INTERVIEW') || c.includes('ANSWER')) return 'TASK';
  return 'DOCUMENT';
};
const TARGET_LABEL = { QNA: 'Q&A', QUIZ: '퀴즈', TASK: '업무', DOCUMENT: '인수인계서' };

const normalizeUnmet = (u, i) => {
  const meta = UNMET_META[u.code] ?? {};
  const target = meta.target ?? guessTarget(u.code);
  return {
    id: `${u.code}-${u.targetId ?? u.userId ?? i}`,
    target,
    categoryLabel: meta.categoryLabel ?? TARGET_LABEL[target],
    title: meta.title ?? u.code ?? '',
    description: meta.description ?? '',
    points: meta.points ?? 0,
    actionLabel: '작성하러 가기',
  };
};

// GET /completion 응답과 프로젝트 정보로 타임라인을 만든다.
// TODO(BE 요청 2-12): 서버가 milestones를 내려주면 그 값을 쓴다.
const buildMilestones = (completion, project) =>
  [
    { key: 'start', label: '시작', date: project?.createdAt ?? project?.startDate },
    { key: 'requested', label: '완료 요청', date: completion?.approval?.requestedAt },
    { key: 'approved', label: '승인', date: completion?.approval?.approvedAt ?? completion?.completedAt },
    { key: 'deadline', label: '마감', date: project?.deadline },
  ].filter((m) => m.date);

const buildCurrentStage = (completion, completeness) => {
  if (!completion) return null;
  if (String(completion.projectStatus).toUpperCase() === 'COMPLETED' || completion.completedAt) {
    return { label: '인수인계 완료', done: true };
  }
  const quizzes = completeness?.evidence?.quizzes ?? completion.readiness?.evidence?.quizzes ?? [];
  const passed = quizzes.some((q) => q.passed);
  return { label: passed ? '후임자 퀴즈 통과' : '후임자 퀴즈 진행 전', done: passed };
};

// GET /handovers/{projectId}/completeness (Evaluation) + GET /handovers/{projectId}/completion (Details)
// project: fetchHandoverDetail 결과 (타임라인의 시작일·마감일에 사용)
export const fetchHandoverStatus = async (projectId, project) => {
  const [completeness, completion] = USE_MOCK
    ? await Promise.all([mockApi.getCompleteness(projectId), mockApi.getCompletion(projectId)])
    : await Promise.all([
        axiosClient.get(`/handovers/${projectId}/completeness`),
        axiosClient.get(`/handovers/${projectId}/completion`),
      ]);

  // 목업은 화면용 모양(missingItems, milestones)을 그대로 준다
  if (USE_MOCK) {
    return {
      score: completeness?.score ?? 0,
      targetScore: completeness?.targetScore ?? 80,
      missingItems: completeness?.missingItems ?? [],
      milestones: completion?.milestones ?? [],
      currentStage: completion?.currentStage ?? null,
    };
  }

  return {
    score: completeness?.score ?? 0,
    targetScore:
      completeness?.minimumCompleteness ?? completion?.criteria?.minimumCompleteness ?? 80,
    missingItems: (completeness?.unmet ?? []).map(normalizeUnmet),
    milestones: completion?.milestones ?? buildMilestones(completion, project),
    currentStage: buildCurrentStage(completion, completeness),
  };
};

// PATCH /handovers/{projectId}/deadline
// 요청: { deadline: 'YYYY-MM-DD', reason, expectedVersion } (expectedVersion = 프로젝트 resourceVersion)
// 목록 응답에는 resourceVersion이 없어서, 주지 않으면 상세를 먼저 조회해 최신 버전을 쓴다.
// 실패: 403 관리자 아님 / 409 완료 상태·버전 충돌 / 400 기존보다 앞 날짜 등
export const extendDeadline = async (projectId, { deadline, reason, expectedVersion }) => {
  if (USE_MOCK) return mockApi.extendDeadline(projectId, deadline);
  const version =
    expectedVersion ??
    (await axiosClient.get(`/handovers/${projectId}`, { skipErrorAlert: true }))?.resourceVersion;
  return axiosClient.patch(
    `/handovers/${projectId}/deadline`,
    { deadline, reason, expectedVersion: version },
    { skipErrorAlert: true }
  );
};

// DELETE /handovers/{projectId}
export const deleteHandover = (projectId) =>
  USE_MOCK
    ? mockApi.deleteHandover(projectId)
    : axiosClient.delete(`/handovers/${projectId}`, { skipErrorAlert: true });

// POST /handovers/{projectId}/tasks/{taskId}/attachments  (multipart/form-data, 파트 이름 'file')
// 응답: { id, originalFilename, contentType, sizeBytes, createdAt }
// axiosClient 기본 Content-Type이 application/json이라, 지정하지 않으면 axios가 FormData를 JSON으로 바꿔 보낸다.
// 'multipart/form-data'로 지정하면 브라우저가 boundary를 붙인 값으로 바꿔 보낸다.
export const uploadTaskAttachment = async (projectId, taskId, file) => {
  if (USE_MOCK) return mockApi.uploadAttachment(file);
  const form = new FormData();
  form.append('file', file);
  const res = await axiosClient.post(`/handovers/${projectId}/tasks/${taskId}/attachments`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    skipErrorAlert: true,
  });
  const a = normalizeAttachment(res);
  return {
    ...a,
    taskId,
    fileName: a.fileName || file.name,
    size: a.size || file.size,
  };
};