import axiosClient from './axiosClient';

/**
 * 알림 목록 조회
 * GET /api/notifications · 로그인 필요
 * 화면이 직접 페이지를 나누므로 한 번에 넉넉히 받는다 (공통 목록 규칙: page 0부터, size 1~100)
 * 응답: { items: [{ id, type, message, target, readAt, createdAt, ... }], page, size, hasNext }
 */
export function getNotifications(params = { page: 0, size: 100 }) {
  return axiosClient.get('/notifications', { params, skipErrorAlert: true });
}

// ---------- 안 읽은 알림 개수 (사이드바 빨간 점) ----------
// 서버에 개수 API가 없어서 목록에서 readAt이 없는 알림을 센다. (최근 100건 기준)
const listOf = (data) => (Array.isArray(data) ? data : data?.items ?? data?.content ?? []);
const isUnread = (n) => n.readAt == null && !n.isRead && !n.read;

export const countUnread = (data) => listOf(data).filter(isUnread).length;

export async function getUnreadCount() {
  return countUnread(await getNotifications());
}

// 알림 센터에서 읽음 처리하면 사이드바가 다시 조회하지 않고 바로 개수를 바꾸도록 알린다.
const UNREAD_EVENT = 'afterme:unread-count';

export function emitUnreadCount(count) {
  window.dispatchEvent(new CustomEvent(UNREAD_EVENT, { detail: count }));
}

// 구독 해제 함수를 돌려준다 (useEffect cleanup에서 사용)
export function onUnreadCount(handler) {
  const listener = (e) => handler(e.detail);
  window.addEventListener(UNREAD_EVENT, listener);
  return () => window.removeEventListener(UNREAD_EVENT, listener);
}

/**
 * 알림 읽음 처리
 * PUT /api/notifications/{notificationId}/read · 로그인 필요
 */
export function markNotificationRead(notificationId) {
  return axiosClient.put(`/notifications/${notificationId}/read`, null, { skipErrorAlert: true });
}

/**
 * 알림 상세 조회
 * GET /api/notifications/{notificationId} · 로그인 필요
 * TODO: 응답 형식을 받으면 화면에서 쓸 곳(클릭 시 이동 정보 등)을 정해서 연결
 */
export function getNotification(notificationId) {
  return axiosClient.get(`/notifications/${notificationId}`, { skipErrorAlert: true });
}
