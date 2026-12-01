/*
 * 인수인계서 섹션 공통 규칙 (생성 초안 화면 · 열람 화면 · 저장이 모두 같은 규칙을 써요)
 *
 * 서버 섹션: { id, type, title, content(평문), sortOrder, sourceAnswerRevisionIds, attachments }
 *   type: OVERVIEW, PROCEDURE, TOOLS_ACCOUNTS, CONTACTS, EXCEPTIONS, REFERENCES
 * content는 평문이라, 짧은 항목은 "라벨: 값" 줄로 적고 나머지 긴 글은 그 아래에 이어 써요.
 *   예) 업무명: 신입 기수 모집
 *       업무 주기: 매주
 *       (빈 줄)
 *       ...업무 개요 상세...
 *
 * 화면(초안 · 열람)은 디자인대로 5개 영역으로 보여 줘요.
 *   1. 업무 개요      ← OVERVIEW
 *   2. 정기 업무 절차  ← PROCEDURE + TOOLS_ACCOUNTS(관련 시스템 도구)
 *   3. 예외 상황 대응  ← EXCEPTIONS
 *   4. 주요 연락처    ← CONTACTS
 *   5. 참고 자료      ← REFERENCES (모든 섹션의 첨부를 여기에 모아 보여 주고, 저장할 때도 여기에 연결)
 */

/* 서버 섹션 type별 "라벨: 값" 항목과 본문 항목
   - fields: "라벨: 값" 줄로 적는 짧은 항목 (값이 여러 개면 줄도 여러 개)
   - textKey: 라벨 없이 적는 항목 / textMode 'block'이면 한 덩어리 글, 'lines'이면 한 줄이 값 하나 */
export const DRAFT_SECTIONS = [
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

/* 서버에 저장하는 섹션 순서와 기본 제목 (초안에 없는 섹션은 이 제목으로 새로 만들어요) */
export const SERVER_SECTION_ORDER = ['OVERVIEW', 'PROCEDURE', 'TOOLS_ACCOUNTS', 'EXCEPTIONS', 'CONTACTS', 'REFERENCES'];
export const SERVER_SECTION_TITLE = {
  OVERVIEW: '업무 개요',
  PROCEDURE: '정기 업무 절차',
  TOOLS_ACCOUNTS: '관련 시스템 도구',
  EXCEPTIONS: '예외 상황 대응',
  CONTACTS: '주요 연락처',
  REFERENCES: '참고 자료',
};

/* 화면 5개 영역 (초안 화면 HandoverDraft의 항목과 같은 라벨·순서) */
export const VIEW_SECTIONS = [
  {
    id: 'overview',
    title: '업무 개요',
    types: ['OVERVIEW'],
    fields: [
      { key: 'taskNames', label: '업무명' },
      { key: 'cycle', label: '업무 주기' },
      { key: 'importance', label: '중요도' },
      { key: 'overview', label: '업무 개요 상세', multiline: true },
    ],
  },
  {
    id: 'procedure',
    title: '정기 업무 절차',
    types: ['PROCEDURE', 'TOOLS_ACCOUNTS'],
    fields: [
      { key: 'summary', label: '절차 요약', multiline: true },
      { key: 'deadlines', label: '주요 마감 일정' },
      { key: 'tools', label: '관련 시스템 도구' },
    ],
  },
  {
    id: 'exceptions',
    title: '예외 상황 대응',
    types: ['EXCEPTIONS'],
    weakBasis: 'AI 인터뷰 답변 불충분, 추가 작성이 필요합니다.',
    warn: '대응 절차와 에스컬레이션 대상이 비어 있어요.',
    warnWhen: ['exProcedure', 'exTargets'],
    fields: [
      { key: 'exTypes', label: '예외 상황 유형' },
      { key: 'exProcedure', label: '대응 절차 및 조치 방법', multiline: true },
      { key: 'exTargets', label: '담당 에스컬레이션 대상' },
    ],
  },
  {
    id: 'contacts',
    title: '주요 연락처',
    types: ['CONTACTS'],
    weakBasis: '연락처 정보 누락, 직접 입력이 필요합니다.',
    warn: '담당자 연락처가 비어 있어요.',
    warnWhen: ['contactInfos'],
    fields: [
      { key: 'contactNames', label: '담당자 이름' },
      { key: 'contactRoles', label: '소속 및 역할' },
      { key: 'contactInfos', label: '연락처' },
    ],
  },
  { id: 'references', title: '참고 자료', types: ['REFERENCES'], fields: [] },
];

const upper = (s) => String(s ?? '').toUpperCase();

export const valuesOf = (v) =>
  (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => String(x ?? '').trim()).filter(Boolean);

/* 화면 values → 섹션 평문 */
export const composeText = (def, values) => {
  const labeled = def.fields.flatMap((f) => valuesOf(values?.[f.key]).map((v) => `${f.label}: ${v}`));
  const text = valuesOf(values?.[def.textKey]).join('\n');
  return [labeled.join('\n'), text].filter(Boolean).join('\n\n');
};

/* 섹션 평문 → 화면 values (composeText의 반대) */
export const parseText = (def, content = '') => {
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

/* 서버 섹션 목록 → 화면 values (type별로 풀어서 합쳐요) */
export const sectionsToValues = (sections = []) => {
  const mapped = {};
  sections.forEach((s) => {
    const def = DRAFT_SECTIONS.find((d) => d.type === upper(s.type));
    if (!def || !s.content) return;
    Object.assign(mapped, parseText(def, s.content));
  });
  return mapped;
};

/* 화면 values → 서버 섹션 6개 (PATCH 요청의 sections)
   - serverSections: 지금 서버에 있는 섹션 [{ id, type, title, sortOrder, sourceAnswerRevisionIds, attachmentIds }]
     같은 type이 있으면 id를 그대로 보내 수정하고, 없으면 id 없이 새로 만들어요. (빠진 섹션은 서버에서 삭제돼요)
   - referenceAttachmentIds: 참고 자료 섹션에 연결할 첨부 id 전체 (null이면 서버의 기존 연결을 참고 자료로 모아요)
     후임자는 공개본 섹션에 연결된 첨부만 볼 수 있어서, 첨부는 모두 참고 자료 섹션에 연결해요.
   - 위 6개 type이 아닌 서버 섹션은 내용 그대로 뒤에 붙여 둬요. */
export const buildServerSections = (values, serverSections = [], referenceAttachmentIds = null) => {
  const byType = new Map();
  serverSections.forEach((s) => {
    if (!byType.has(upper(s.type))) byType.set(upper(s.type), s);
  });
  const existingIds = [...new Set(serverSections.flatMap((s) => s.attachmentIds ?? []))];
  const refIds = referenceAttachmentIds ?? existingIds;

  const known = SERVER_SECTION_ORDER.map((type, i) => {
    const s = byType.get(type);
    const def = DRAFT_SECTIONS.find((d) => d.type === type);
    return {
      ...(s?.id != null && { id: s.id }),
      type,
      title: s?.title || SERVER_SECTION_TITLE[type],
      content: def ? composeText(def, values) : values?.referencesNote ?? s?.content ?? '',
      sortOrder: i,
      sourceAnswerRevisionIds: s?.sourceAnswerRevisionIds ?? [],
      attachmentIds: type === 'REFERENCES' ? refIds : [],
    };
  });

  const others = serverSections
    .filter((s) => !SERVER_SECTION_ORDER.includes(upper(s.type)))
    .map((s, i) => ({
      ...(s.id != null && { id: s.id }),
      type: s.type,
      title: s.title,
      content: s.content ?? '',
      sortOrder: SERVER_SECTION_ORDER.length + i,
      sourceAnswerRevisionIds: s.sourceAnswerRevisionIds ?? [],
      attachmentIds: [],
    }));

  return [...known, ...others];
};

/* 서버 섹션이 이 규칙(type)으로 저장된 문서인지 (목업처럼 fields가 따로 있는 데이터는 제외) */
export const isTypedSections = (sections = []) =>
  sections.length > 0 && sections.every((s) => !Array.isArray(s.fields)) && sections.some((s) => s.type);

/* 서버 섹션(정규화 전) → 열람 화면 5개 영역
   각 영역: { key, sectionId, sectionIds, type, title, sortOrder, basis, warning, fields[], attachments[] }
   - key / sectionId: 그 영역의 첫 서버 섹션 id (Q&A '원문 보기'의 topicId와 맞춰요)
   - sectionIds: 영역에 포함된 서버 섹션 id 전체 (TOOLS_ACCOUNTS 등으로 와도 찾을 수 있게)
   - fields[].fieldKey: 저장할 때 values로 되돌리는 키
   normalizeAttachment: 첨부 정규화 함수 */
export const toViewSections = (serverSections = [], normalizeAttachment = (a) => a) => {
  const values = sectionsToValues(serverSections);
  const ofTypes = (types) => serverSections.filter((s) => types.includes(upper(s.type)));
  const allAttachments = [];
  const seen = new Set();
  serverSections.forEach((s) =>
    (s.attachments ?? []).forEach((a) => {
      const n = normalizeAttachment(a);
      if (seen.has(n.attachmentId)) return;
      seen.add(n.attachmentId);
      allAttachments.push(n);
    })
  );

  return VIEW_SECTIONS.map((view, i) => {
    const sources = ofTypes(view.types);
    const primary = sources[0];
    const key = String(primary?.id ?? view.id);
    const answerCount = new Set(sources.flatMap((s) => s.sourceAnswerRevisionIds ?? [])).size;
    const isReferences = view.id === 'references';
    const empty = (k) => valuesOf(values[k]).length === 0;
    const needsWarn = view.warnWhen?.some(empty);

    let basis = '';
    if (isReferences) basis = allAttachments.length ? `업로드 파일 ${allAttachments.length}건` : '';
    else if (needsWarn && view.weakBasis) basis = view.weakBasis;
    else if (answerCount > 0) basis = `AI 인터뷰 답변 ${answerCount}건`;

    // 참고 자료 섹션에 글이 있으면 그대로 보여 줘요
    const refNote = isReferences ? String(primary?.content ?? '').trim() : '';
    const fields = isReferences
      ? refNote
        ? [{ key: `${key}-note`, fieldKey: 'referencesNote', label: '', multiline: true, values: [refNote] }]
        : []
      : view.fields.map((f) => {
          const def = DRAFT_SECTIONS.find((d) => d.textKey === f.key);
          const raw = values[f.key];
          const vals =
            def?.textMode === 'block' ? [typeof raw === 'string' ? raw : valuesOf(raw).join('\n')] : valuesOf(raw);
          return {
            key: `${view.id}-${f.key}`,
            fieldKey: f.key,
            label: f.label,
            multiline: Boolean(f.multiline),
            values: vals.length ? vals : [''],
          };
        });

    return {
      key,
      viewId: view.id,
      sectionId: primary?.id ?? null,
      sectionIds: sources.map((s) => s.id).filter((id) => id != null).map(String),
      type: isReferences ? 'REFERENCES' : view.types[0],
      title: view.title,
      sortOrder: i,
      sourceAnswerRevisionIds: sources.flatMap((s) => s.sourceAnswerRevisionIds ?? []),
      basis,
      warning: needsWarn ? view.warn : null,
      fields,
      attachments: isReferences ? allAttachments : [],
      // 저장할 때 서버 섹션 id·근거를 그대로 쓰려고 원본을 보관해요
      serverSections: sources.map((s) => ({
        id: s.id ?? null,
        type: upper(s.type),
        title: s.title,
        content: s.content ?? '',
        sortOrder: s.sortOrder ?? 0,
        sourceAnswerRevisionIds: s.sourceAnswerRevisionIds ?? [],
        attachmentIds: (s.attachments ?? []).map((a) => normalizeAttachment(a).attachmentId),
      })),
    };
  });
};

/* 열람 화면 영역 → values (화면에서 고친 값) */
export const viewSectionsToValues = (viewSections = []) => {
  const values = {};
  viewSections.forEach((s) =>
    s.fields.forEach((f) => {
      if (!f.fieldKey) return;
      const def = DRAFT_SECTIONS.find((d) => d.textKey === f.fieldKey);
      values[f.fieldKey] = def?.textMode === 'block' ? f.values.join('\n') : f.values;
    })
  );
  return values;
};
