import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styles from './Notifications.module.css';
import bellIcon from '../assets/images/icon-bell.svg';
import emptyIcon from '../assets/images/noti-empty.svg';
import questionIcon from '../assets/images/noti-question.svg';
import deadlineIcon from '../assets/images/noti-deadline.svg';
import quizIcon from '../assets/images/noti-quiz.svg';
import documentIcon from '../assets/images/noti-document.svg';
import inviteIcon from '../assets/images/noti-invite.svg';
import { emitUnreadCount, getNotifications, markNotificationRead } from '../api/notification';
import { clearTokens } from '../api/auth';

const PAGE_SIZE = 6;

// 알림 종류별 표시 정보 (아이콘 · 제목 · 바로가기 버튼 문구)
const TYPE_META = {
  question: { label: '질문', icon: questionIcon, action: 'Q&A 바로가기' },
  answer: { label: '답변 완료', icon: questionIcon, action: 'Q&A 바로가기' },
  answerUpdated: { label: '답변 수정', icon: questionIcon, action: 'Q&A 바로가기' },
  interview: { label: 'AI 인터뷰', icon: questionIcon, action: '인터뷰 바로가기' },
  document: { label: '문서 공개', icon: documentIcon, action: '인수인계 바로가기' },
  quiz: { label: '퀴즈', icon: quizIcon, action: '퀴즈 바로가기' },
  deadline: { label: '마감', icon: deadlineIcon, action: '인수인계 현황' },
  invite: { label: '초대', icon: inviteIcon, action: '초대하기' },
};

// 상단 필터 (피그마 tag1) – 전체는 모든 종류
const FILTERS = [
  { key: 'all', label: '전체' },
  { key: 'question', label: '질문', types: ['question', 'answer', 'answerUpdated', 'interview'] },
  { key: 'document', label: '문서 공개', types: ['document'] },
  { key: 'quiz', label: '퀴즈', types: ['quiz'] },
  { key: 'deadline', label: '마감 일정', types: ['deadline'] },
  { key: 'invite', label: '초대', types: ['invite'] },
];

/*
 * 서버 응답 → 화면용 알림 변환
 * TODO: 알림 API 상세 명세를 받으면 필드 이름과 종류 값을 명세에 맞게 정리
 *  (지금은 예상되는 이름을 넓게 받아 둠)
 */
const TYPE_MAP = {
  QUESTION: 'question',
  QUESTION_REGISTERED: 'question',
  ANSWER: 'answer',
  ANSWER_COMPLETED: 'answer',
  INTERVIEW: 'interview',
  INTERVIEW_REQUEST: 'interview',
  AI_INTERVIEW_REQUEST: 'interview',
  DOCUMENT: 'document',
  DOCUMENT_PUBLISHED: 'document',
  QUIZ: 'quiz',
  QUIZ_SUBMITTED: 'quiz',
  QUIZ_TAKEN: 'quiz',
  DEADLINE: 'deadline',
  DEADLINE_IMMINENT: 'deadline',
  INVITATION: 'invite',
  INVITE: 'invite',
  QUESTION_CREATED: 'question',
  ANSWER_CREATED: 'answer', // 현재 서버 알림 유형: QUESTION_CREATED, ANSWER_CREATED, ANSWER_UPDATED
  ANSWER_UPDATED: 'answerUpdated', // 전임자가 답변을 수정하면 후임자에게 오는 알림
  REPLY_CREATED: 'answer',
  QUIZ_AVAILABLE: 'quiz',
};

/*
 * 알림의 연결 대상(target) → 이동할 화면 경로
 * 노션 명세: data.target = 연결 대상 정보. 정확한 구조는 백엔드 확인 중(요청 1-10)이라
 * 문자열(경로)과 객체({ projectId, threadId, documentId, versionId, quizSetId }) 모두 받는다.
 */
function toLink(raw, type) {
  const target = raw.target;
  if (typeof target === 'string') return target.startsWith('/') ? target : null;
  const t = target ?? {};
  const projectId = t.projectId ?? raw.projectId;
  if (!projectId) return raw.link ?? raw.targetUrl ?? null;

  const base = `/handovers/${projectId}`;
  if (t.threadId) return `${base}/questions/${t.threadId}`;
  if (t.quizSetId) return `${base}/quizzes`;
  if (t.versionId) return `${base}/documents?versionId=${t.versionId}`;
  switch (type) {
    case 'question':
    case 'answer':
    case 'answerUpdated':
      return `${base}/questions`;
    case 'quiz':
      return `${base}/quizzes`;
    case 'deadline':
      return `${base}/status`;
    default:
      return `${base}/documents`;
  }
}

function toNotification(raw) {
  const rawType = String(raw.type ?? raw.notificationType ?? '').toUpperCase();
  const type = TYPE_MAP[rawType] ?? 'question';
  return {
    id: raw.notificationId ?? raw.id,
    type,
    message: raw.message ?? raw.content ?? raw.title ?? '',
    createdAt: raw.createdAt ?? new Date().toISOString(),
    // 노션 명세: readAt(읽은 시각, 미열람이면 null)
    isRead: raw.readAt != null || Boolean(raw.isRead ?? raw.read),
    link: toLink(raw, type),
  };
}

// 응답이 배열 / { content: [...] }(페이지) / { notifications: [...] } 어느 형태든 목록만 꺼냄
function toNotificationList(data) {
  const body = data && !Array.isArray(data) && 'data' in data ? data.data : data; // axiosClient 빈 배열 대비
  const list = Array.isArray(body)
    ? body
    : body?.content ?? body?.items ?? body?.notifications ?? [];
  return list.map(toNotification);
}

/**
 * 중복 알림 방지: 같은 id 의 알림은 하나만 남김 (나중에 받은 정보로 갱신)
 * - 새로고침·실시간 수신(폴링/웹소켓)으로 목록을 합칠 때 사용
 * - 서버에서도 같은 이벤트로 알림이 두 번 만들어지지 않도록 막아야 함
 */
export function mergeNotifications(prev, incoming) {
  const map = new Map(prev.map((n) => [n.id, n]));
  incoming.forEach((n) => map.set(n.id, { ...map.get(n.id), ...n }));
  return [...map.values()].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function formatRelativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}일 전`;
  if (days < 14) return '일주일 전';
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function NotificationItem({ item, onOpen }) {
  const meta = TYPE_META[item.type] ?? TYPE_META.question;
  const hasLink = Boolean(item.link);

  return (
    <li>
      <button
        type="button"
        className={`${styles.card} ${hasLink ? '' : styles.cardNoLink}`}
        onClick={() => onOpen(item)}
        aria-label={`${meta.label} 알림, ${item.isRead ? '읽음' : '읽지 않음'}, ${item.message}`}
      >
        <div className={styles.cardMain}>
          <img className={styles.typeIcon} src={meta.icon} alt="" width="50" height="50" />
          <div className={styles.cardText}>
            <div className={styles.cardHead}>
              <span className={styles.cardTitle}>
                {!item.isRead && <span className={styles.dot} aria-hidden="true" />}
                {meta.label}
              </span>
              <span className={styles.cardMeta}>
                <span className={item.isRead ? styles.badgeRead : styles.badgeUnread}>
                  {item.isRead ? '읽음' : '미읽음'}
                </span>
                <time className={styles.time} dateTime={item.createdAt}>
                  {formatRelativeTime(item.createdAt)}
                </time>
              </span>
            </div>
            <p className={styles.message}>{item.message}</p>
          </div>
        </div>

        {/* 바로가기 버튼 모양 (카드 전체가 하나의 버튼) */}
        <span className={styles.action} aria-hidden="true">
          {meta.action}
        </span>
      </button>
    </li>
  );
}

export default function Notifications() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');

  // 로그인이 풀린 경우: 토큰 지우고 로그인 화면으로
  const goLogin = useCallback(() => {
    clearTokens();
    navigate('/login');
  }, [navigate]);

  const loadNotifications = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await getNotifications();
      setNotifications((prev) => mergeNotifications(prev, toNotificationList(data)));
    } catch (err) {
      if (err.response?.status === 401) {
        goLogin();
        return;
      }
      setLoadError('알림을 불러오지 못했어요.');
    } finally {
      setIsLoading(false);
    }
  }, [goLogin]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  // 사이드바 빨간 점에 안 읽은 개수를 바로 반영 (불러오기 전·실패 시에는 보내지 않음)
  useEffect(() => {
    if (!isLoading && !loadError) emitUnreadCount(unreadCount);
  }, [unreadCount, isLoading, loadError]);

  const filtered = useMemo(() => {
    const target = FILTERS.find((f) => f.key === filter);
    if (!target?.types) return notifications;
    return notifications.filter((n) => target.types.includes(n.type));
  }, [notifications, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // 화면을 먼저 '읽음'으로 바꾸고 서버에 요청 → 실패한 알림만 원래대로 되돌림
  const markAsRead = async (ids) => {
    if (ids.length === 0) return;
    setActionError('');
    setNotifications((prev) => prev.map((n) => (ids.includes(n.id) ? { ...n, isRead: true } : n)));

    // '모두 읽음' 전용 API가 없어서 하나씩 요청
    const results = await Promise.allSettled(ids.map((id) => markNotificationRead(id)));
    const failedIds = ids.filter((_, i) => results[i].status === 'rejected');
    if (failedIds.length === 0) return;

    if (results.some((r) => r.status === 'rejected' && r.reason?.response?.status === 401)) {
      goLogin();
      return;
    }
    setNotifications((prev) =>
      prev.map((n) => (failedIds.includes(n.id) ? { ...n, isRead: false } : n)),
    );
    setActionError('읽음 처리하지 못한 알림이 있어요. 잠시 후 다시 시도해 주세요.');
  };

  // 알림 클릭 → 읽음 처리 후 해당 화면으로 이동
  const handleOpen = (item) => {
    if (!item.isRead) markAsRead([item.id]);
    if (item.link) navigate(item.link);
  };

  const handleMarkAll = () => {
    if (unreadCount === 0) return;
    markAsRead(notifications.filter((n) => !n.isRead).map((n) => n.id));
  };

  const handleFilter = (key) => {
    setFilter(key);
    setPage(1);
  };

  const activeFilterLabel = FILTERS.find((f) => f.key === filter)?.label;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>
          <img src={bellIcon} alt="" width="30" height="30" />
          알림 센터
        </h1>

        <div className={styles.summary}>
          <p className={styles.unread} aria-live="polite">
            읽지 않은 알림 {unreadCount}개
          </p>
          {/* 기능 명세: 읽지 않은 알림이 없으면 비활성화 */}
          <button
            type="button"
            className={styles.markAllButton}
            onClick={handleMarkAll}
            disabled={unreadCount === 0}
          >
            모두 읽음 처리
          </button>
        </div>
      </div>

      <div className={styles.filters} role="group" aria-label="알림 종류">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`${styles.filter} ${filter === f.key ? styles.filterActive : ''}`}
            onClick={() => handleFilter(f.key)}
            aria-pressed={filter === f.key}
          >
            {f.label}
          </button>
        ))}
      </div>

      {actionError && (
        <p className={styles.actionError} role="alert">
          {actionError}
        </p>
      )}

      {isLoading && notifications.length === 0 ? (
        <p className={styles.status} role="status">
          알림을 불러오는 중…
        </p>
      ) : loadError ? (
        <div className={styles.status} role="alert">
          {loadError}
          <button type="button" className={styles.retryButton} onClick={loadNotifications}>
            다시 시도
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyIcon}>
            <img src={emptyIcon} alt="" width="64" height="64" />
          </div>
          <p className={styles.emptyText}>
            {filter === 'all' ? '아직 알림이 없어요.' : `${activeFilterLabel} 알림이 없어요.`}
          </p>
        </div>
      ) : (
        <>
          <ul className={styles.list}>
            {pageItems.map((item) => (
              <NotificationItem key={item.id} item={item} onOpen={handleOpen} />
            ))}
          </ul>

          <nav className={styles.pagination} aria-label="페이지">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={`${styles.pageButton} ${n === currentPage ? styles.pageButtonActive : ''}`}
                onClick={() => setPage(n)}
                aria-current={n === currentPage ? 'page' : undefined}
              >
                {n}
              </button>
            ))}
          </nav>
        </>
      )}
    </div>
  );
}
