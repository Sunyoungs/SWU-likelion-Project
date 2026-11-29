/**
 * 백엔드 초안(sections[]: { sectionId, type, title, content(문자열) })  <->  화면 입력값(values) 변환
 *
 * 백엔드는 섹션당 content 문자열 하나만 줘서, 화면의 여러 입력칸을 아래 형식으로 직렬화해요.
 *   [업무명]
 *   홍보 업무
 *
 *   [업무 주기]
 *   매주
 * 라벨이 없는 content(AI가 자유 서술로 준 경우)는 섹션의 첫 입력칸에 통째로 넣어요.
 */
const DEFS = [
  {
    type: 'OVERVIEW', title: '업무 개요', keywords: ['개요'],
    fields: [['taskNames', '업무명'], ['cycle', '업무 주기'], ['importance', '중요도'], ['overview', '업무 개요 상세', true]],
  },
  {
    type: 'PROCESS', title: '정기 업무 절차', keywords: ['절차'],
    fields: [['summary', '절차 요약', true], ['deadlines', '주요 마감 일정'], ['tools', '관련 시스템 도구']],
  },
  {
    type: 'EXCEPTION', title: '예외 상황 대응', keywords: ['예외'],
    fields: [['exTypes', '예외 상황 유형'], ['exProcedure', '대응 절차 및 조치 방법', true], ['exTargets', '담당 에스컬레이션 대상']],
  },
  {
    type: 'CONTACT', title: '주요 연락처', keywords: ['연락'],
    fields: [['contactNames', '담당자 이름'], ['contactRoles', '소속 및 역할'], ['contactInfos', '연락처']],
  },
];

const LABEL_RE = /^\[([^\]\n]+)\]\s*$/;
const toItems = (text, multiline) => {
  const t = text.trim();
  if (!t) return [];
  return multiline ? [t] : t.split('\n').map((l) => l.trim()).filter(Boolean);
};

/** def에 해당하는 백엔드 섹션 찾기 (type 일치 → 제목 키워드 순, 이미 쓴 섹션 제외) */
function matchSections(sections) {
  const used = new Set();
  return DEFS.map((def) => {
    const found = sections.find(
      (s) => !used.has(s) && (String(s.type).toUpperCase() === def.type || def.keywords.some((k) => s.title?.includes(k)))
    );
    if (found) used.add(found);
    return found ?? null;
  });
}

function parseContent(def, content = '') {
  const out = {};
  const hasLabel = content.split('\n').some((l) => LABEL_RE.test(l.trim()));
  if (!hasLabel) {
    const [key, , multi] = def.fields[0];
    const items = toItems(content, multi);
    if (items.length) out[key] = items;
    return out;
  }
  const buf = {};
  let cur = null;
  content.split('\n').forEach((line) => {
    const m = line.trim().match(LABEL_RE);
    if (m) { cur = def.fields.find((f) => f[1] === m[1]); if (cur) buf[cur[0]] = []; return; }
    if (cur) buf[cur[0]].push(line);
  });
  def.fields.forEach(([key, , multi]) => {
    const items = toItems((buf[key] ?? []).join('\n'), multi);
    if (items.length) out[key] = items;   // 빈 값은 제외 → 1~3단계 입력값이 대신 채워져요
  });
  return out;
}

/** 백엔드 sections → buildInitial이 받는 aiDraft(값이 있는 키만) */
export function sectionsToValues(sections = []) {
  const matched = matchSections(sections);
  return DEFS.reduce((acc, def, i) => (matched[i] ? { ...acc, ...parseContent(def, matched[i].content) } : acc), {});
}

const serialize = (def, values) =>
  def.fields
    .map(([key, label, multi]) => {
      const items = (values[key] ?? []).map((t) => String(t).trim()).filter(Boolean);
      return `[${label}]\n${(multi ? items : items.map((t) => t.replace(/\n+/g, ' '))).join('\n')}`;
    })
    .join('\n\n');

/**
 * 화면 값 → PUT 본문의 sections.
 * 기존 섹션 순서/ID를 유지하고, 화면이 다루지 않는 섹션도 그대로 보내요(안 보내면 삭제돼요).
 */
export function valuesToSections(values, original = []) {
  const matched = matchSections(original);
  const replaced = new Map(); // 원본 섹션 → 새 content
  const added = [];
  DEFS.forEach((def, i) => {
    const content = serialize(def, values);
    if (matched[i]) replaced.set(matched[i], content);
    else added.push({ type: def.type, title: def.title, content });
  });
  const kept = original.map((s) => ({
    sectionId: s.sectionId,
    type: s.type,
    title: s.title,
    content: replaced.has(s) ? replaced.get(s) : s.content,
  }));
  return [...kept, ...added];
}