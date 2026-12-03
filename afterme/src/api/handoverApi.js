import axiosClient from './axiosClient';
import { mockApi } from './handoverMock';
import { buildServerSections, isTypedSections, toViewSections, viewSectionsToValues } from '../utils/handoverSections';

// 목업 데이터로 화면만 확인하고 싶으면 .env에 REACT_APP_USE_MOCK=true
export const USE_MOCK = process.env.REACT_APP_USE_MOCK === 'true';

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

const withRoleOnPredecessor = (raw) => {
  const predecessor = findParticipant(raw, 'PREDECESSOR');
  const successor = findParticipant(raw, 'SUCCESSOR');
  // 후임자는 여러 명일 수 있어요 (초대한 순서대로). successor는 첫 번째 후임자
  const successors = (raw.participants ?? [])
    .filter((x) => x.role === 'SUCCESSOR')
    .map((x) => ({ memberId: x.memberId, name: x.name, assignedRole: '' }));
  return {
    predecessor: { ...predecessor, assignedRole: predecessor.assignedRole || successor.assignedRole || raw.roleName || '' },
    successor: { ...successor, assignedRole: '' },
    successors: successors.length > 0 ? successors : [{ ...successor, assignedRole: '' }],
  };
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
  // 서버 상태는 DRAFT | COMPLETED. 화면(필터·뱃지)은 진행 중을 IN_PROGRESS로 다룬다.
  status: !raw.status || raw.status === 'DRAFT' ? 'IN_PROGRESS' : raw.status,
  startDate: raw.startDate ?? raw.createdAt,
  deadline: raw.deadline,
  createdAt: raw.createdAt,
  completedAt: raw.completedAt,
  dDay: raw.dDay,
  overdue: Boolean(raw.overdue),
  // 직책(roleName)은 넘겨주는 자리라 전임자 옆에 보여 줘요.
  // 서버는 초대할 때 받은 roleName을 후임자 참여자에 저장해서, 후임자 쪽 값은 전임자로 옮기고 후임자는 이름만 보여 줘요.
  ...withRoleOnPredecessor(raw),
  completenessScore: toScore(raw.completeness ?? raw.completenessScore),
  // 완성도 산정 여부: 전임자 카드는 /completeness의 evaluated로 다시 채워요 (false면 '산정 대기')
  completenessEvaluated: raw.completenessEvaluated ?? true,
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

// 버전 목록·상세 공통
// 상세: DocumentVersionResponse { documentId, versionId, versionNo, status, title, sections, resourceVersion, publishedAt, createdBy, taskId }
// 이력: DocumentVersionHistoryItem { versionId, versionNo, status, authorName, description(null), createdAt, publishedAt }
const normalizeVersionMeta = (raw = {}) => {
  const versionNo = raw.versionNo ?? raw.versionNumber ?? null;
  return {
    versionId: raw.versionId ?? raw.id,
    versionNo,
    // 서버 versionNo(1, 2, 3…) → 화면 버전명 v1.0, v1.1, v1.2… (공개 후 수정할 때마다 1.n으로 이어가요)
    // versionNo가 있으면 항상 이 값으로 계산해요 (서버가 다른 형식의 이름을 줘도 화면은 1.n으로 통일)
    versionLabel: versionNo != null ? `v1.${Math.max(0, versionNo - 1)}` : raw.versionLabel ?? 'v1.0',
    status: raw.status ?? 'PUBLISHED', // 'DRAFT' | 'PUBLISHED'
    createdAt: raw.publishedAt ?? raw.createdAt,
    // 초안 수정·공개 때 expectedVersion으로 보내는 버전 번호 (= 초안 revision)
    resourceVersion: raw.resourceVersion ?? raw.revision ?? null,
    taskId: raw.taskId ?? null,
    title: raw.title ?? '',
  };
};

// 서버 섹션: { id, type, title, content(평문), sortOrder, sourceAnswerRevisionIds, attachments }
// 화면(열람·버전 비교·검색)은 fields[]를 읽으므로, 평문 content를 여러 줄 입력칸 하나로 감싼다.
// key는 섹션 id → Q&A 상세의 '원문 보기'(topicId = sectionId)가 해당 섹션으로 스크롤된다.
// id·sortOrder·sourceAnswerRevisionIds는 초안 수정(PATCH) 때 그대로 다시 보내야 해서 보관한다.
const normalizeSection = (s, i) => {
  const key = String(s.id ?? s.sectionId ?? s.key ?? s.sectionKey ?? `section-${i + 1}`);
  const fields = Array.isArray(s.fields)
    ? s.fields.map((f, j) => ({
        key: f.key ?? `field-${i}-${j}`,
        label: f.label ?? '',
        multiline: Boolean(f.multiline),
        values: Array.isArray(f.values) ? f.values : [f.value ?? ''],
      }))
    : [{ key: `${key}-content`, label: '', multiline: true, values: [s.content ?? ''] }];
  return {
    key,
    sectionId: s.id ?? s.sectionId ?? null,
    type: s.type ?? '',
    title: s.title ?? '',
    sortOrder: s.sortOrder ?? s.position ?? i,
    sourceAnswerRevisionIds: s.sourceAnswerRevisionIds ?? [],
    basis: s.basis ?? s.evidence ?? '',
    warning: s.warning ?? null,
    fields,
    attachments: (s.attachments ?? []).map(normalizeAttachment),
  };
};

// 서버 섹션(type별 평문)은 디자인대로 5개 영역(업무 개요 · 정기 업무 절차 · 예외 상황 대응 · 주요 연락처 · 참고 자료)과
// 라벨별 항목으로 풀어서 보여 준다. 규칙은 생성 초안 화면과 같다 (utils/handoverSections.js)
// 목업처럼 fields가 따로 있는 데이터는 기존 방식대로 보여 준다.
export const normalizeVersion = (raw = {}) => ({
  ...normalizeVersionMeta(raw),
  authorName: raw.authorName ?? raw.author?.name ?? '', // 상세 응답에는 없어 이력의 값으로 채운다
  description: raw.description ?? raw.changeSummary ?? '',
  acknowledged: Boolean(raw.acknowledged ?? raw.acknowledgedAt),
  sections: isTypedSections(raw.sections)
    ? toViewSections(raw.sections, normalizeAttachment)
    : (raw.sections ?? []).map(normalizeSection).sort((a, b) => a.sortOrder - b.sortOrder),
});

// 화면 섹션 → PATCH 요청의 sections
// baseSections: 수정할 초안의 서버 섹션. 공개본을 고칠 때는 새로 만든 초안의 섹션(id가 다르다)을 넘긴다.
// 요청 목록에서 빠진 섹션은 서버에서 삭제되므로 항상 전체를 보낸다.
// newAttachmentIds: 이번에 올린 파일 → 참고 자료(REFERENCES) 섹션에, 없으면 마지막 섹션에 연결한다.
const toPatchSections = (sections, baseSections = sections, newAttachmentIds = []) => {
  // 5개 영역 화면(서버 type 기반) → 서버 섹션 6개로 되돌려 보낸다. 첨부는 모두 참고 자료 섹션에 연결
  if (sections.some((s) => s.viewId)) {
    const baseServer = baseSections.flatMap((s) => s.serverSections ?? []);
    const refIds = [
      ...new Set([...sections.flatMap((s) => s.attachments.map((a) => a.attachmentId)), ...newAttachmentIds]),
    ];
    return buildServerSections(viewSectionsToValues(sections), baseServer, refIds);
  }

  const refIndex = sections.findIndex((s) => s.type === 'REFERENCES');
  const fileIndex = refIndex >= 0 ? refIndex : sections.length - 1;
  return sections.map((s, i) => {
    const base =
      baseSections.find((b) => b.type === s.type && b.sortOrder === s.sortOrder) ??
      baseSections.find((b) => b.type === s.type) ??
      baseSections[i];
    const attachmentIds = [
      ...s.attachments.map((a) => a.attachmentId),
      ...(i === fileIndex ? newAttachmentIds : []),
    ];
    return {
      ...(base?.sectionId && { id: base.sectionId }),
      type: s.type || base?.type || 'REFERENCES',
      title: s.title,
      content: s.fields
        .map((f) => f.values.map((v) => String(v ?? '').trim()).filter(Boolean).join('\n'))
        .filter(Boolean)
        .join('\n'),
      sortOrder: s.sortOrder ?? i,
      sourceAnswerRevisionIds: base?.sourceAnswerRevisionIds ?? s.sourceAnswerRevisionIds ?? [],
      attachmentIds,
    };
  });
};

// 인수인계 목록이 바뀌었을 때(삭제·참여 등) 사이드바에 알리는 이벤트 이름
export const HANDOVERS_CHANGED = 'afterme:handovers-changed';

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

// 후임자 퀴즈 결과 → 'NOT_TAKEN' | 'PASSED' | 'FAILED'
// quizzes: 완성도 근거(evidence.quizzes) [{ userId, versionId, bestScore, passed }] — 응시 기록이 있는 사람만 와요
const quizStatusOf = (quizzes = []) => {
  if (quizzes.length === 0) return 'NOT_TAKEN';
  return quizzes.some((q) => q.passed) ? 'PASSED' : 'FAILED';
};

// 진행 중 카드는 GET /completeness로 완성도를 다시 채워요. (전임자·후임자 모두 — 목록 응답에는 완성도가 없어
// 그대로 두면 후임자 카드만 '0점'으로 보여서 같은 인수인계인데 역할마다 점수가 달라져요)
// - 완성도: evaluated가 true면 score를 그대로 표시 (0점도 유효한 점수), false면 '산정 대기'
// - 퀴즈(전임자 카드만): 목록 응답의 quizStatus는 '로그인한 사람의 응시 기록' 기준이라 전임자 카드는 늘 '미응시'로 와서,
//         evidence.quizzes(후임자 응시 결과)로 다시 정해요. 후임자 카드는 목록 값(본인 응시 기록)이 맞아요.
// 실패하면 목록 응답 값을 그대로 둬요.
export const withSuccessorQuizStatus = async (handovers) => {
  if (USE_MOCK) return handovers;
  return Promise.all(
    handovers.map(async (h) => {
      if (h.status === 'COMPLETED') return h;
      try {
        const res = await axiosClient.get(`/handovers/${h.projectId}/completeness`, { skipErrorAlert: true });
        const next = { ...h };
        if (res?.evaluated === false) {
          next.completenessEvaluated = false;
        } else if (res) {
          next.completenessEvaluated = true;
          next.completenessScore = toScore(res.score ?? 0);
        }
        if (res?.minimumCompleteness != null) next.minCompletenessScore = res.minimumCompleteness;
        const quizzes = res?.evidence?.quizzes;
        if (h.myRole === 'PREDECESSOR' && Array.isArray(quizzes) && h.quizStatus !== 'PASSED') {
          next.quizStatus = quizStatusOf(quizzes);
        }
        return next;
      } catch {
        return h;
      }
    })
  );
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

// 후임자 초대·재전송: POST /handovers/{projectId}/invitations  body: { name?, email, roleName } → 201 { code, emailSent, expiresAt, reused }
// - 같은 이메일에 유효한 미사용 초대가 있으면 기존 코드·만료 시각으로 메일만 다시 보내요 (reused: true, name·roleName 덮어쓰지 않음)
// - 만료됐으면 새 코드 발급. 목록 모달은 이메일만 받아서 name은 보내지 않아요 (생략 가능)
// - emailSent: false여도 코드는 발급돼요 → 같은 요청으로 다시 보내면 돼요
// - 409 ALREADY_JOINED(이미 참여) · 409 HANDOVER_COMPLETED(완료) · 400 PREDECESSOR_CANNOT_BE_INVITED(전임자 이메일)
export const inviteSuccessor = async (projectId, { email, name, roleName }) => {
  const body = { email, roleName: roleName?.trim() || '후임자' };
  if (name?.trim()) body.name = name.trim();
  const res = USE_MOCK
    ? {
        code: `LNK-${String(projectId).padStart(2, '0')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        emailSent: true,
        expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      }
    : await axiosClient.post(`/handovers/${projectId}/invitations`, body, { skipErrorAlert: true });
  return {
    code: res?.code ?? res?.inviteCode ?? '',
    emailSent: res?.emailSent !== false,
    expiresAt: res?.expiresAt ?? null,
    reused: Boolean(res?.reused),
  };
};

// POST /handovers-invitations/join  body: { code }  응답: { projectId }
export const joinInvitation = (code) =>
  USE_MOCK
    ? mockApi.joinInvitation(code)
    : axiosClient.post('/handovers-invitations/join', { code }, { skipErrorAlert: true });

// 문서 열람: GET /documents (목록) → GET /documents/{documentId}/versions (이력) → GET .../versions/{versionId} (상세)
// 목록 항목은 { id, taskId, publishedVersionId, title }뿐이라,
// 공개본이 없는 전임자(초안만 있음)는 이력에서 가장 최근 버전을 연다. 후임자는 공개 문서만 목록에 온다.
// 상세에는 작성자가 없어 이력의 authorName·description을 붙인다.
// preferLatest: 전임자 — 공개본보다 최근 초안이 있으면 그 초안을 연다 (저장만 하고 공개 안 된 수정 내용이 보이도록)
export const fetchDocumentView = async (projectId, versionId, { preferLatest = false } = {}) => {
  if (USE_MOCK) {
    const res = await mockApi.getDocument(projectId, versionId);
    return { documentId: res.documentId, taskId: res.taskId, version: normalizeVersion(res.version) };
  }

  const docs = toList(
    await axiosClient.get(`/handovers/${projectId}/documents`, {
      params: { page: 0, size: 100 },
      skipErrorAlert: true,
    })
  );
  const doc = docs[0]; // 지금은 인수인계 하나에 문서(업무) 하나를 기준으로 연다
  if (!doc) return null;

  const documentId = doc.id ?? doc.documentId;
  const history = await axiosClient
    .get(`/handovers/${projectId}/documents/${documentId}/versions`, { skipErrorAlert: true })
    .then(toList)
    .catch(() => []);

  const latestVersionId = [...history].sort((a, b) => (b.versionNo ?? 0) - (a.versionNo ?? 0))[0]?.versionId;
  const targetVersionId =
    versionId ?? (preferLatest ? latestVersionId : null) ?? doc.publishedVersionId ?? latestVersionId;
  if (!targetVersionId) return null;

  const raw = await axiosClient.get(
    `/handovers/${projectId}/documents/${documentId}/versions/${targetVersionId}`,
    { skipErrorAlert: true }
  );
  const meta = history.find((h) => String(h.versionId) === String(targetVersionId)) ?? {};
  return {
    documentId,
    taskId: doc.taskId ?? raw?.taskId ?? null,
    version: normalizeVersion({ ...raw, authorName: meta.authorName, description: meta.description }),
    versions: history.map(normalizeVersionMeta), // 버전 태그(최신 · 공개 승인) 계산용
  };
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

// POST .../documents/{documentId}/versions — 공개본 기반 수정 초안 생성 (전임자)
// 요청: { baseVersionId: 공개본 versionId } · 응답 201: 새 초안의 버전 상세 (versionId, resourceVersion, sections)
// 호출할 때마다 새 DRAFT가 생긴다. 기준 버전이 공개 상태가 아니면 409.
export const createRevisionDraft = async (projectId, documentId, baseVersionId) => {
  if (USE_MOCK) return normalizeVersion(await mockApi.createRevision());
  const res = await axiosClient.post(
    `/handovers/${projectId}/documents/${documentId}/versions`,
    { baseVersionId },
    { skipErrorAlert: true }
  );
  return normalizeVersion(res);
};

// PATCH .../versions/{versionId} — 초안 수정
// 요청: { expectedVersion(초안 resourceVersion), title, sections: [{ id?, type, title, content, sortOrder, sourceAnswerRevisionIds, attachmentIds }] }
// 성공하면 버전이 1 오르고, 버전이 다르면 409. 빠진 섹션은 삭제된다.
// sections: 화면에서 고친 섹션 / baseSections: 수정할 초안의 서버 섹션 / newAttachmentIds: 이번에 올린 첨부
export const updateDocumentDraft = async (
  projectId,
  documentId,
  versionId,
  { expectedVersion, title, sections, baseSections, newAttachmentIds = [] }
) => {
  if (USE_MOCK) return mockApi.updateDraft(versionId, { sections });
  const res = await axiosClient.patch(
    `/handovers/${projectId}/documents/${documentId}/versions/${versionId}`,
    { expectedVersion: expectedVersion ?? 0, title, sections: toPatchSections(sections, baseSections, newAttachmentIds) },
    { skipErrorAlert: true }
  );
  return normalizeVersion(res);
};

// POST .../versions/{versionId}/publication — 초안 공개 (전임자)
// 요청: { expectedVersion: 초안 resourceVersion } · 응답: { documentId, publishedVersionId, publishedAt, resourceVersion }
// 공개해야 문서 목록의 publishedVersionId가 이 버전으로 바뀌어 다시 열거나 후임자가 열 때 수정본이 보인다.
export const publishDocumentVersion = async (projectId, documentId, versionId, expectedVersion) => {
  if (USE_MOCK) return { publishedVersionId: versionId };
  return axiosClient.post(
    `/handovers/${projectId}/documents/${documentId}/versions/${versionId}/publication`,
    { expectedVersion: expectedVersion ?? 0 },
    { skipErrorAlert: true }
  );
};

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

// 완성도 미충족 항목(unmet[].code) → 화면 표시 (백엔드 코드표 기준)
// target: 이동할 화면 (HandoverStatus의 TARGET_PATH). null이면 현황 화면 자체 정보라 이동하지 않는다.
// 항목별 배점은 없다. (열람률·체크리스트·퀴즈·질문 해결률이 각각 최대 25점)
const UNMET_META = {
  SUCCESSOR_REQUIRED: { target: null, categoryLabel: '초대', title: '후임자 초대 필요' }, // 프로젝트별 초대 화면이 없어 이동하지 않음
  UNANSWERED_QUESTIONS: { target: 'QNA', categoryLabel: 'Q&A', title: '미답변 질문 있음' },
  QUESTION_REQUIRED: { target: 'QNA', categoryLabel: 'Q&A', title: '질문 등록 필요' },
  DOCUMENT_DATA_UNAVAILABLE: { target: null, categoryLabel: '현황', title: '문서 집계 준비 중' },
  REQUIRED_TASKS_MISSING: { target: 'TASK', categoryLabel: '업무', title: '필수 업무 보완 필요' },
  REQUIRED_ANSWERS_MISSING: { target: 'TASK', categoryLabel: '인터뷰', title: '필수 인터뷰 답변 필요' },
  PUBLISHED_DOCUMENT_REQUIRED: { target: 'DOCUMENT', categoryLabel: '문서', title: '공개 문서 필요' },
  PAGE_VIEW_DATA_UNAVAILABLE: { target: null, categoryLabel: '현황', title: '열람 집계 준비 중' },
  ALL_PAGES_NOT_VIEWED: { target: 'DOCUMENT', categoryLabel: '문서', title: '미열람 문서 있음' },
  DOCUMENT_ACKNOWLEDGEMENT_REQUIRED: { target: 'DOCUMENT', categoryLabel: '문서', title: '문서 숙지 확인 필요' },
  QUIZ_NOT_PASSED: { target: 'QUIZ', categoryLabel: '퀴즈', title: '퀴즈 통과 필요' },
  REQUIRED_CHECKLIST_INCOMPLETE: { target: 'DOCUMENT', categoryLabel: '체크리스트', title: '미완료 체크리스트 있음' },
  DOCUMENT_EVIDENCE_INVALID: { target: null, categoryLabel: '현황', title: '문서 집계 확인 필요' },
  COMPLETENESS_SCORE_UNAVAILABLE: { target: null, categoryLabel: '현황', title: '완성도 산정 대기' },
  MINIMUM_COMPLETENESS_NOT_MET: { target: null, categoryLabel: '현황', title: '목표 완성도 미달' },
};

// 같은 코드가 사람별(userId)로 여러 번 올 수 있어 코드 하나당 한 줄로 합친다.
const normalizeUnmetList = (unmet = []) => {
  const byCode = new Map();
  unmet.forEach((u) => byCode.set(u.code, (byCode.get(u.code) ?? 0) + 1));
  return [...byCode.entries()].map(([code, count]) => {
    const meta = UNMET_META[code] ?? { target: null, categoryLabel: '기타', title: code };
    return {
      id: code,
      target: meta.target,
      categoryLabel: meta.categoryLabel,
      title: meta.title,
      description: count > 1 ? `대상 ${count}건` : '',
      points: 0,
      actionLabel: meta.target ? '작성하러 가기' : '확인 중',
    };
  });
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
  const quizStatus = quizStatusOf(quizzes);
  const label = {
    PASSED: '후임자 퀴즈 통과',
    FAILED: '후임자 퀴즈 미통과',
    NOT_TAKEN: '후임자 퀴즈 진행 전',
  }[quizStatus];
  return { label, done: quizStatus === 'PASSED' };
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
    // 문서·인터뷰 근거 연동 전에는 evaluated: false, score: null → 화면에서 '산정 대기'로 보여 준다
    score: completeness?.evaluated === false ? null : completeness?.score ?? null,
    targetScore:
      completeness?.minimumCompleteness ?? completion?.criteria?.minimumCompleteness ?? 80,
    missingItems: normalizeUnmetList(completeness?.unmet),
    milestones: completion?.milestones ?? buildMilestones(completion, project),
    currentStage: buildCurrentStage(completion, completeness),
  };
};

// PATCH /handovers/{projectId}/deadline
// 요청: { deadline: 'YYYY-MM-DD', reason, expectedVersion } (expectedVersion = 프로젝트 resourceVersion)
// 목록 응답에는 resourceVersion이 없어서, 주지 않으면 상세를 먼저 조회해 최신 버전을 쓴다.
// 권한: 해당 프로젝트의 전임자(조직 관리자 권한만으로는 불가)
// 실패: 403 전임자 아님 / 409 완료 상태·버전 충돌 / 400 기존보다 앞 날짜·오늘+31일 초과 등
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

// DELETE /handovers/{projectId} → 204 (본문 없음)
// 활성 전임자만 · 완료된 인수인계는 409 · 이미 삭제됐으면 404
// 삭제되면 모든 참여자의 목록·상세에서 빠지고 기존 초대 코드도 쓸 수 없다 (데이터는 서버에 보관)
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