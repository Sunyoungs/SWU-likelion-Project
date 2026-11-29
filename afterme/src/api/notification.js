import axiosClient from './axiosClient';

/**
 * 알림 목록 조회
 * GET /api/notifications · 로그인 필요
 * TODO: 상세 명세(쿼리 파라미터, 응답 필드)를 받으면 확인
 */
export function getNotifications(params) {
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
