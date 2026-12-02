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
  expired: '만료된 초대코드입니다. 전임자에게 새 초대를 요청해 주세요.',
  used: '이미 사용된 초대코드입니다.',
  deleted: '삭제된 인수인계의 초대코드입니다.',
  badFormat: '초대 코드 형식이 올바르지 않습니다.',
  network: '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.',
  fallback: '잠시 후 다시 시도해 주세요.',
};

// axios 오류(err.response)와 ApiError(err.status/err.code) 모두에서 HTTP 상태·서버 code를 읽어요
export const errorStatus = (err) => err?.response?.status ?? err?.status;
export const errorCode = (err) => String(err?.response?.data?.code ?? err?.code ?? '').toUpperCase();
const serverMessage = (err) => err?.response?.data?.message ?? (err?.status ? err?.message : '');

// 로그인 계정 이메일 ≠ 초대받은 이메일 → 403 FORBIDDEN
export const isEmailMismatch = (err) => errorStatus(err) === 403;

// verify / join 오류 → 화면 문구 (초대 코드 화면 · 목록의 '초대 코드 입력' 모달 공통)
// 410 INVITATION_EXPIRED · 409 ALREADY_JOINED · 403 FORBIDDEN · 404 HANDOVER_DELETED · 400 INVALID_INPUT(없는 코드)
// eslint-disable-next-line no-unused-vars
export const inviteErrorMessage = (err, _step) => {
  const status = errorStatus(err);
  if (!status) return INVITE_TEXT.network;
  const code = errorCode(err);
  if (code === 'INVITATION_EXPIRED' || status === 410) return INVITE_TEXT.expired;
  if (code === 'ALREADY_JOINED' || status === 409) return INVITE_TEXT.used;
  if (code === 'HANDOVER_DELETED') return INVITE_TEXT.deleted;
  if (isEmailMismatch(err)) return INVITE_TEXT.emailMismatch;
  if (status === 400 || status === 404) return INVITE_TEXT.notFound;
  return serverMessage(err) || INVITE_TEXT.fallback;
};

// 초대 발급·재전송(POST /handovers/{id}/invitations) 오류 → 화면 문구
// 생성 화면 '초대 코드 생성' · 공개 단계 · 목록의 '후임자 초대하기' 모달 공통
export const inviteSendErrorMessage = (err, fallback = '초대를 보내지 못했어요. 잠시 후 다시 시도해 주세요.') => {
  const status = errorStatus(err);
  if (!status) return INVITE_TEXT.network;
  switch (errorCode(err)) {
    case 'ALREADY_JOINED':
      return '이미 참여한 후임자예요.';
    case 'HANDOVER_COMPLETED':
      return '완료된 인수인계는 초대할 수 없어요.';
    case 'PREDECESSOR_CANNOT_BE_INVITED':
      return '본인(전임자) 이메일은 초대할 수 없어요.';
    default:
      break;
  }
  if (status === 403) return '이 인수인계의 전임자만 후임자를 초대할 수 있어요.';
  return serverMessage(err) || fallback;
};

// 초대 코드 만료 시각(ISO, UTC) → '2026.12.09 16:00까지 유효' (브라우저 시간대 기준)
export const formatInviteExpiry = (expiresAt) => {
  if (!expiresAt) return '';
  const d = new Date(expiresAt);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}까지 유효`;
};

export const isInviteExpired = (expiresAt) => {
  if (!expiresAt) return false;
  const t = new Date(expiresAt).getTime();
  return !Number.isNaN(t) && t <= Date.now();
};
