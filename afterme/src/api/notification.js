import axiosClient from './axiosClient';

/**
 * 알림 목록 조회
 * GET /api/notifications · 로그인 필요
 * 화면이 직접 페이지를 나누므로 한 번에 넉넉히 받는다 (공통 목록 규칙: page 0부터, size 1~100)
 * 응답 항목: { id, type, message, target, readAt, createdAt } (노션 알림 상세 명세 기준)
 * TODO(BE 요청 1-10): 목록 응답 형식과 type 값 목록 확정되면 확인
 */
export function getNotifications(params = { page: 0, size: 100 }) {
  return axiosClient.get('/notifications', { params, skipErrorAlert: true });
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
