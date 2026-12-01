// 초대 코드 참여 흐름 공통
// 1) 로그인 전에 입력한 코드를 기억했다가 로그인(회원가입 → 로그인) 후 초대 코드 화면에서 다시 채워요.
// 2) verify / join 오류를 화면 문구로 바꿔요. (초대 코드 화면 · 목록의 '초대 코드 입력' 모달 공통)

const PENDING_INVITE_KEY = 'afterme.pendingInviteCode';

export const readPendingInvite = () => {
  try {
    return sessionStorage.getItem(PENDING_INVITE_KEY) ?? '';
  } catch {
    return '';
  }
};

export const savePendingInvite = (code) => {
  try {
    if (code) sessionStorage.setItem(PENDING_INVITE_KEY, code);
    else sessionStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    /* 저장 실패 시 로그인 후 코드를 다시 입력하면 돼요 */
  }
};

export const INVITE_TEXT = {
  notFound: '해당 초대코드는 존재하지 않습니다.',
  emailMismatch: '초대받은 이메일과 로그인한 계정이 달라요. 초대받은 이메일 계정으로 로그인해 주세요.',
  used: '이미 사용된 초대코드입니다.',
  usedOrJoined: '이미 사용된 코드이거나 이미 참여한 인수인계입니다.',
  badFormat: '초대 코드 형식이 올바르지 않습니다.',
  network: '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.',
  fallback: '잠시 후 다시 시도해 주세요.',
};

// 로그인 계정 이메일 ≠ 초대받은 이메일
// 백엔드가 정확한 code를 알려 주기 전까지는 403 또는 EMAIL·MISMATCH가 들어간 code로 판단해요.
export const isEmailMismatch = (err) => {
  const status = err?.response?.status;
  const code = String(err?.response?.data?.code ?? '').toUpperCase();
  return status === 403 || /EMAIL|MISMATCH/.test(code);
};

// step: 'verify'(코드 확인) | 'join'(참여)
export const inviteErrorMessage = (err, step) => {
  if (!err?.response) return INVITE_TEXT.network;
  if (isEmailMismatch(err)) return INVITE_TEXT.emailMismatch;
  switch (err.response.status) {
    case 400:
      return INVITE_TEXT.badFormat;
    case 404:
      return INVITE_TEXT.notFound;
    case 409:
      return step === 'join' ? INVITE_TEXT.usedOrJoined : INVITE_TEXT.used;
    default:
      return err.response.data?.message ?? INVITE_TEXT.fallback;
  }
};
