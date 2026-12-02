// 인수인계별로 발급한 초대 코드를 이 브라우저에 기억해 둬요.
// 백엔드에 '발급한 초대 코드 조회' API가 없어서, 생성 화면에서 받은 코드를
// 목록의 '후임자 초대하기' 모달에서 다시 보여 주려고 저장해요.
// (다른 기기·브라우저에서는 보이지 않아요 → 조회 API가 생기면 그 값으로 교체)
// 저장 형태: { [email]: { code, expiresAt, issuedAt } }

const keyOf = (projectId) => `afterme.inviteCodes.${projectId}`;

const read = (projectId) => {
  try {
    return JSON.parse(localStorage.getItem(keyOf(projectId))) ?? {};
  } catch {
    return {};
  }
};

// expiresAt: 서버가 준 만료 시각(ISO). 같은 이메일로 재초대하면 서버가 기존 코드를 돌려줘서 그대로 덮어써요.
export const saveInviteCode = (projectId, email, code, expiresAt = null) => {
  if (projectId == null || !code) return;
  try {
    const all = read(projectId);
    all[email || '_'] = { code, expiresAt, issuedAt: Date.now() };
    localStorage.setItem(keyOf(projectId), JSON.stringify(all));
  } catch {
    /* 저장 실패는 무시 (모달에서 코드만 안 보일 뿐) */
  }
};

// 가장 최근에 발급한 초대 { email, code, expiresAt } (없으면 null)
export const getLatestInvite = (projectId) => {
  const rows = Object.entries(read(projectId)).map(([email, v]) => ({ email: email === '_' ? '' : email, ...v }));
  if (rows.length === 0) return null;
  return rows.sort((a, b) => (b.issuedAt ?? 0) - (a.issuedAt ?? 0))[0];
};

// 가장 최근에 발급한 코드 (없으면 '')
export const getInviteCode = (projectId) => getLatestInvite(projectId)?.code ?? '';
