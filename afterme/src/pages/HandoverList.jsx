import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Button from '../components/Button';
import Tag from '../components/Tag';
import HandoverCard from '../components/HandoverCard';
import HandoverTable from '../components/HandoverTable';
import InviteCode from '../components/InviteCode';
import Pagination from '../components/Pagination';
import Modal from '../components/Modal';
import { ExtendDeadlineModal, DeleteHandoverModal, SuccessorInviteModal } from '../components/HandoverModals';
import { getLatestInvite, saveInviteCode } from '../utils/inviteCodeStore';
import arrowDown from '../assets/images/card_arrowDown.svg';
import Empty from '../assets/images/list_empty.svg';
import { HANDOVERS_CHANGED, fetchHandovers, completeHandover, extendDeadline, deleteHandover, inviteSuccessor, withSuccessorQuizStatus } from '../api/handoverApi';
import { ROLE, HANDOVER_STATUS } from '../utils/handoverFormat';
import { submitErrorMessage } from '../utils/apiError';
import { getMe } from '../api/user';
import styles from './HandoverList.module.css';

const FILTERS = [
  { key: 'ALL', label: '전체' },
  { key: ROLE.PREDECESSOR, label: '전임자' },
  { key: ROLE.SUCCESSOR, label: '후임자' },
  { key: HANDOVER_STATUS.IN_PROGRESS, label: '진행 중' },
  { key: HANDOVER_STATUS.COMPLETED, label: '완료' },
];
const CARD_VIEW_FILTERS = [ROLE.PREDECESSOR, ROLE.SUCCESSOR];

const SORTS = [
  { key: 'latest', label: '최신순' },
  { key: 'deadline', label: '마감 임박 순' },
  { key: 'incomplete', label: '미완료 순' },
  { key: 'oldest', label: '오래된 순' },
];

const byDate = (field, dir = 1) => (a, b) => dir * (new Date(a[field]) - new Date(b[field]));

const sorters = {
  latest: byDate('createdAt', -1),
  deadline: byDate('deadline'),
  incomplete: (a, b) =>
    (a.status === HANDOVER_STATUS.COMPLETED) - (b.status === HANDOVER_STATUS.COMPLETED) ||
    byDate('deadline')(a, b),
  oldest: byDate('createdAt'),
};

const matchFilter = (item, filter) =>
  filter === 'ALL' || item.myRole === filter || item.status === filter;

const PAGE_SIZE = 8;

const EmptyState = ({ onInvite, onCreate }) => (
  <div className={styles.empty}>
    <div className={styles.emptyIcon}>
      <img src={Empty} alt="" width={48} height={48} />
    </div>
    <p className={styles.emptyTitle}>참여 중인 인수인계가 없어요.</p>
    <p className={styles.emptyDesc}>
      전임자라면 새 인수인계를 만들고, 후임자라면 받은 초대 코드로 참여해 보세요.
    </p>
    <div className={styles.emptyActions}>
      <Button text="초대 코드 입력" variant="white" className={styles.emptyBtn} onClick={onInvite} />
      <Button text="인수인계 생성" variant="primary" className={styles.emptyBtn} onClick={onCreate} />
    </div>
  </div>
);

const SortDropdown = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();

  const current = SORTS.find((o) => o.key === value) ?? SORTS[0];
  const others = SORTS.filter((o) => o.key !== current.key); 

  useEffect(() => {
    if (!open) return undefined;
    const handleClick = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  const openList = () => {
    setActiveIndex(0);
    setOpen(true);
  };

  const close = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  };

  const select = (key) => {
    onChange(key);
    close();
  };

  const handleButtonKeyDown = (e) => {
    if (['ArrowDown', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      openList();
    }
  };

  const handleListKeyDown = (e) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActiveIndex((i) => Math.min(i + 1, others.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActiveIndex((i) => Math.max(i - 1, 0));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (others[activeIndex]) select(others[activeIndex].key);
        break;
      case 'Escape':
        e.preventDefault();
        close();
        break;
      case 'Tab':
        close(false);
        break;
      default:
    }
  };

    return (
    <div className={`${styles.sortRoot} ${open ? styles.sortOpen : ''}`} ref={rootRef}>
      <div className={styles.sortBox}>
        <button
          ref={buttonRef}
          type="button"
          className={styles.sortTrigger}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={`정렬: ${current.label}`}
          onClick={() => (open ? close() : openList())}
          onKeyDown={handleButtonKeyDown}
        >
          <span>{current.label}</span>
          <img src={arrowDown} alt="" width={16} height={16} className={styles.sortArrow} />
        </button>

        {open && (
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label="정렬"
            aria-activedescendant={others[activeIndex] ? `${listId}-${activeIndex}` : undefined}
            className={styles.sortList}
            onKeyDown={handleListKeyDown}
          >
            {others.map((option, i) => (
              <li
                key={option.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={false}
                className={`${styles.sortOption} ${i === activeIndex ? styles.sortOptionActive : ''}`}
                onMouseEnter={() => setActiveIndex(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(option.key)}
              >
                {option.label}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

function HandoverList() {
  const navigate = useNavigate();
  const location = useLocation();

  const [handovers, setHandovers] = useState([]);
  // 로그인한 사람 이름: 후임자가 여러 명인 카드에서 내 이름을 찾는 데 써요
  const [myName, setMyName] = useState('');
  useEffect(() => {
    getMe()
      .then((me) => setMyName(me?.name ?? ''))
      .catch(() => {});
  }, []);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [sort, setSort] = useState('latest');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [inviteMode, setInviteMode] = useState(null); 
  const [extendTarget, setExtendTarget] = useState(null); 
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [inviteTarget, setInviteTarget] = useState(null); // '후임자 초대하기'를 누른 카드

  const loadSeq = useRef(0); // 다시 불러오면 이전 요청의 퀴즈 결과 갱신은 버려요
  const loadHandovers = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadError('');
    try {
      const list = await fetchHandovers();
      setHandovers(list);
      // 진행 중 카드: /completeness로 완성도를 다시 채우고, 전임자 카드는 후임자 퀴즈 결과도 반영해요 (목록은 먼저 보여 주고 뒤이어 갱신)
      withSuccessorQuizStatus(list)
        .then((next) => seq === loadSeq.current && setHandovers(next))
        .catch(() => {});
      // 사이드바(퀴즈·Q&A 메뉴가 갈 인수인계)도 바뀐 목록으로 다시 확인 (삭제·참여 직후)
      window.dispatchEvent(new Event(HANDOVERS_CHANGED));
    } catch {
      setLoadError('인수인계 목록을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHandovers();
  }, [loadHandovers]);

  const openInvite = useCallback(() => {
    setFilter('ALL');
    setPage(1);
    setInviteMode(handovers.length > 0 ? 'modal' : 'inline');
  }, [handovers.length]);

  useEffect(() => {
    if (loading || !location.state?.openInvite) return;
    openInvite();
    navigate(location.pathname, { replace: true, state: null });
  }, [loading, location.state, location.pathname, navigate, openInvite]);

  const counts = useMemo(
    () => ({
      total: handovers.length,
      predecessor: handovers.filter((h) => h.myRole === ROLE.PREDECESSOR).length,
      successor: handovers.filter((h) => h.myRole === ROLE.SUCCESSOR).length,
    }),
    [handovers]
  );

  const visible = useMemo(
    () => handovers.filter((h) => matchFilter(h, filter)).sort(sorters[sort]),
    [handovers, filter, sort]
  );

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const isEmpty = !loading && !loadError && handovers.length === 0;
  const isCardView = CARD_VIEW_FILTERS.includes(filter);

  const handleFilterChange = (key) => {
    setFilter(key);
    setPage(1);
  };

  const handleSortChange = (key) => {
    setSort(key);
    setPage(1);
  };

  const handleSelect = (projectId, checked) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(projectId);
      else next.delete(projectId);
      return next;
    });
  };

  const handleJoined = async () => {
    setInviteMode(null);
    await loadHandovers();
  };

  const handleComplete = async (item) => {
    if (!window.confirm(`'${item.title}' 인수인계를 완료 처리할까요?`)) return;
    try {
      await completeHandover(item.projectId);
      await loadHandovers();
    } catch (err) {
      const message = submitErrorMessage(err, {
        conflict: err?.response?.data?.message ?? '아직 완료 요건을 충족하지 못했어요.',
        forbidden: '이 인수인계의 전임자만 완료 처리할 수 있어요.',
      });
      if (message) alert(message);
    }
  };

  const handleExtend = async (deadline, reason) => {
    await extendDeadline(extendTarget.projectId, {
      deadline,
      reason,
      expectedVersion: extendTarget.resourceVersion,
    });
    setExtendTarget(null);
    await loadHandovers();
  };

  // 이메일로 후임자 초대·재전송 → 받은 코드와 만료 시각을 저장해 둬요
  const handleInviteSend = async (email) => {
    const { projectId, roleName } = inviteTarget;
    const res = await inviteSuccessor(projectId, { email, roleName });
    saveInviteCode(projectId, email, res.code, res.expiresAt);
    return res;
  };

  const handleDelete = async () => {
    const { projectId } = deleteTarget;
    try {
      await deleteHandover(projectId); // 204
    } catch (err) {
      // 404: 이미 삭제됐거나 없는 인수인계 → 삭제된 것과 같으니 목록에서 빼고 새로고침
      if (err?.response?.status !== 404) throw err; // 403·409 등은 모달이 안내
    }
    setDeleteTarget(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(projectId);
      return next;
    });
    await loadHandovers();
  };

  const handleBulkApproval = () => alert('일괄 승인 요청 기능은 준비 중이에요.');
  const handleBulkPdf = () => alert('PDF 일괄 내보내기 기능은 준비 중이에요.');

  let body;
  if (loading) {
    body = <p className={styles.message}>불러오는 중...</p>;
  } else if (loadError) {
    body = (
      <div className={styles.message}>
        <p>{loadError}</p>
        <Button text="다시 시도" variant="white" onClick={loadHandovers} />
      </div>
    );
  } else if (isEmpty) {
    body =
      inviteMode === 'inline' ? (
        <div className={styles.inlineInvite}>
          <InviteCode variant="inline" onJoined={handleJoined} />
        </div>
      ) : (
        <EmptyState onInvite={openInvite} onCreate={() => navigate('/handovers/create')} />
      );
  } else if (visible.length === 0) {
    body = <p className={styles.message}>조건에 맞는 인수인계가 없어요.</p>;
  } else if (isCardView) {
    body = (
      <div className={styles.cardGrid}>
        {pageItems.map((item) => (
          <HandoverCard
            key={item.projectId}
            item={item}
            myName={myName}
            selected={selectedIds.has(item.projectId)}
            onSelect={handleSelect}
            onComplete={handleComplete}
            onExtend={setExtendTarget}
            onDelete={setDeleteTarget}
            onInvite={setInviteTarget}
          />
        ))}
      </div>
    );
  } else {
    body = <HandoverTable items={pageItems} selectedIds={selectedIds} onSelect={handleSelect} />;
  }

  const showListChrome = !loading && !loadError && !isEmpty;

  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <h1 className={styles.title}>인수인계 목록</h1>
        <p className={styles.summary}>
          참여 중인 인수인계 <strong>{counts.total}건</strong> · 내 역할: 전임자 {counts.predecessor} /
          후임자 {counts.successor}
        </p>

        <div className={styles.toolbar}>
          <div className={styles.filters} role="group" aria-label="인수인계 필터">
            {FILTERS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                className={styles.filterBtn}
                aria-pressed={filter === key}
                onClick={() => handleFilterChange(key)}
              >
                <Tag
                  text={label}
                  variant={filter === key ? 'active' : 'inactive'}
                  className={styles.filterTag}
                />
              </button>
            ))}
          </div>

          <SortDropdown value={sort} onChange={handleSortChange} />
        </div>

        {showListChrome && (
          <div className={styles.selectionBar}>
            <span>
              선택한 항목 <strong>{selectedIds.size}</strong>개
            </span>
            <Button
              text="일괄 승인 요청"
              variant="white"
              className={styles.smallBtn}
              disabled={selectedIds.size === 0}
              onClick={handleBulkApproval}
            />
            <Button
              text="PDF 일괄 내보내기"
              variant="white"
              className={styles.smallBtn}
              disabled={selectedIds.size === 0}
              onClick={handleBulkPdf}
            />
          </div>
        )}

        <div className={styles.listArea}>{body}</div>

        {showListChrome && (
          <div className={styles.footer}>
            <span />
            <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} />
            <div className={styles.footerRight}>
              <Button text="초대 코드 입력" variant="white" className={styles.smallBtn} onClick={openInvite} />
            </div>
          </div>
        )}
      </div>

      {inviteMode === 'modal' && (
        <Modal bare label="초대 코드 입력" onClose={() => setInviteMode(null)}>
          <InviteCode variant="modal" onClose={() => setInviteMode(null)} onJoined={handleJoined} />
        </Modal>
      )}

      {inviteTarget && (
        <SuccessorInviteModal
          saved={getLatestInvite(inviteTarget.projectId)}
          onClose={() => setInviteTarget(null)}
          onSend={handleInviteSend}
        />
      )}

      {extendTarget && (
        <ExtendDeadlineModal
          item={extendTarget}
          onClose={() => setExtendTarget(null)}
          onSubmit={handleExtend}
        />
      )}

      {deleteTarget && (
        <DeleteHandoverModal
          item={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onSubmit={handleDelete}
        />
      )}
    </div>
  );
}

export default HandoverList;