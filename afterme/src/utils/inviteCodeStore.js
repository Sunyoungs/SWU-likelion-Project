// 인수인계별로 발급한 초대 코드를 이 브라우저에 기억해 둬요.
// 백엔드에 '발급한 초대 코드 조회' API가 없어서, 생성 화면에서 받은 코드를
// 목록의 '후임자 초대하기' 모달에서 다시 보여 주려고 저장해요.
// (다른 기기·브라우저에서는 보이지 않아요 → 조회 API가 생기면 그 값으로 교체)
// 저장 형태: { [email]: { code, issuedAt } }

const keyOf = (projectId) => `afterme.inviteCodes.${projectId}`;

const read = (projectId) => {
  try {
    return JSON.parse(localStorage.getItem(keyOf(projectId))) ?? {};
  } catch {
    return {};
  }
};

export const saveInviteCode = (projectId, email, code) => {
  if (projectId == null || !code) return;
  try {
    const all = read(projectId);
    all[email || '_'] = { code, issuedAt: Date.now() };
    localStorage.setItem(keyOf(projectId), JSON.stringify(all));
  } catch {
    /* 저장 실패는 무시 (모달에서 코드만 안 보일 뿐) */
  }
};

// 가장 최근에 발급한 코드 (없으면 '')
export const getInviteCode = (projectId) => {
  const rows = Object.values(read(projectId));
  if (rows.length === 0) return '';
  return rows.sort((a, b) => (b.issuedAt ?? 0) - (a.issuedAt ?? 0))[0].code ?? '';
};
