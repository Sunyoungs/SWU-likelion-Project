import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../Button';
import Checkbox from '../Checkbox';
import RoleBadge from '../RoleBadge';
import StatusBadge from '../StatusBadge';
import cardMenu from '../../assets/images/card_menu.svg';
import cardCheck from '../../assets/images/card_check.svg';
import { ROLE, HANDOVER_STATUS, QUIZ_STATUS, formatPeriod, getDdayBadge, isCompletenessMet, completenessText } from '../../utils/handoverFormat';
import styles from './HandoverCard.module.css';

const HandoverCard = ({ item, myName = '', selected, onSelect, onComplete, onExtend, onDelete, onInvite }) => {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const base = `/handovers/${item.projectId}`;
  const isPredecessor = item.myRole === ROLE.PREDECESSOR;
  const isCompleted = item.status === HANDOVER_STATUS.COMPLETED;
  const met = isCompletenessMet(item);
  const quiz = QUIZ_STATUS[item.quizStatus] ?? QUIZ_STATUS.NOT_TAKEN;
  const dday = getDdayBadge(item.deadline, item.status);
  const isOverdue = !isCompleted && (item.overdue || dday.tone === 'pink');
  const canComplete = !isCompleted && met && item.quizStatus === 'PASSED';
  const pending = item.completenessEvaluated === false; // 완성도 산정 대기
  const score = pending ? 0 : Math.max(0, Math.min(100, item.completenessScore));
  const cutline = Math.max(0, Math.min(100, item.minCompletenessScore));

  // 후임자 표시: 후임자가 여러 명이면
  // - 전임자 카드: 모두 보여 줘요 (A, B)
  // - 후임자 카드: 내 이름을 보여 줘요 (참여자 응답에 사용자 id가 없어 로그인한 사람 이름으로 찾아요)
  const successors = item.successors ?? [item.successor];
  const successorShown = isPredecessor
    ? { name: successors.map((s) => s.name).join(', '), assignedRole: '' }
    : successors.find((s) => myName && s.name === myName) ?? item.successor;

  const menuItems = [
    // 완료된 인수인계는 초대·재전송이 안 돼요 (409 HANDOVER_COMPLETED)
    { label: '후임자 초대하기', onClick: () => onInvite(item), hidden: isCompleted },
    { label: '기간 연장하기', onClick: () => onExtend(item), hidden: isCompleted },
    // 삭제: 전임자 카드에서만 (메뉴 자체가 전임자에게만 보여요) · 완료된 인수인계는 후임자가 계속 봐야 해서 숨겨요
    { label: '삭제', onClick: () => onDelete(item), danger: true, hidden: isCompleted },
  ].filter((m) => !m.hidden);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleClick = (e) => {
      if (!menuRef.current?.contains(e.target)) setMenuOpen(false);
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const personRow = (label, person, isMe) => (
    <div className={`${styles.personRow} ${isMe ? styles.me : ''}`}>
      <dt>{label}</dt>
      <dd>
        {person.name}
        {person.assignedRole && ` (${person.assignedRole})`}
      </dd>
    </div>
  );

  const checkIcon = <img src={cardCheck} alt="" width={16} height={16} />;
  const completedButton = (
    <Button
      text="인수인계 완료"
      variant="green"
      icon={checkIcon}
      className={`${styles.actionBtn} ${styles.staticBtn}`}
      tabIndex={-1}
    />
  );

  let predecessorAction;
  if (isCompleted) {
    predecessorAction = completedButton;
  } else if (isOverdue) {
    predecessorAction = (
      <Button text="기간 연장하기" variant="pink" className={styles.actionBtn} onClick={() => onExtend(item)} />
    );
  } else if (canComplete) {
    predecessorAction = (
      <Button
        text="완료 하기"
        variant="green"
        icon={checkIcon}
        className={styles.actionBtn}
        onClick={() => onComplete(item)}
      />
    );
  } else {
    predecessorAction = (
      <Button
        text="완료 하기"
        variant="deactivate"
        disabled
        title="최소 완성도와 퀴즈 기준을 충족하면 완료할 수 있어요."
        className={styles.actionBtn}
      />
    );
  }

  return (
    <article className={styles.card}>
      <div className={styles.top}>
        <div className={styles.topLeft}>
          <Checkbox
            checked={selected}
            onChange={(checked) => onSelect(item.projectId, checked)}
            label={`${item.title} 선택`}
          />
          <RoleBadge role={item.myRole} size="sm" />
        </div>
        <div className={styles.topRight} ref={menuRef}>
          <StatusBadge {...dday} />
          {/* 완료된 카드는 메뉴 항목이 모두 숨겨져서 ⋮ 버튼도 숨겨요 */}
          {isPredecessor && menuItems.length > 0 && (
            <>
              <button
                type="button"
                className={styles.kebab}
                aria-label="더보기"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <img src={cardMenu} alt="" width={18} height={18} />
              </button>
              {menuOpen && (
                <ul className={styles.menu} role="menu">
                  {menuItems.map((menu) => (
                    <li key={menu.label} role="none">
                      <button
                        type="button"
                        role="menuitem"
                        className={`${styles.menuItem} ${menu.danger ? styles.menuDanger : ''}`}
                        onClick={() => {
                          setMenuOpen(false);
                          menu.onClick();
                        }}
                      >
                        {menu.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>

      <p className={styles.id}>ID : {item.projectId}</p>
      <h3 className={styles.title} title={item.title}>
        {item.title}
      </h3>
      <p className={styles.period}>{formatPeriod(item.startDate, item.deadline)}</p>

      <dl className={styles.people}>
        {personRow('전임자', item.predecessor, isPredecessor)}
        {personRow('후임자', successorShown, !isPredecessor)}
      </dl>

      <div className={styles.scoreHead}>
        <span>완성도 점수</span>
        <span className={`${styles.scoreValue} ${pending ? styles.pending : met ? styles.met : styles.unmet}`}>
          {completenessText(item)}
        </span>
      </div>
      <div
        className={styles.bar}
        role="progressbar"
        aria-valuenow={score}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={pending ? `완성도 산정 대기, 최소 기준 ${cutline}점` : `완성도 ${score}점, 최소 기준 ${cutline}점`}
      >
        <div
          className={`${styles.fill} ${met ? styles.fillMet : styles.fillUnmet}`}
          style={{ width: `${score}%` }}
        />
        <span className={styles.marker} style={{ left: `${cutline}%` }} />
      </div>
      <p className={styles.quizRow}>
        <strong className={styles[quiz.tone]}>{quiz.label}</strong> · 통과 기준 {item.quizCutline}점
      </p>

      <div className={styles.actions}>
        {isPredecessor ? (
          <>
            <Button
              text="현황 보기"
              variant="white"
              className={styles.actionBtn}
              onClick={() => navigate(`${base}/status`)}
            />
            {predecessorAction}
          </>
        ) : (
          <>
            <Button
              text="인수인계서 열람"
              variant="white"
              className={styles.actionBtn}
              onClick={() => navigate(`${base}/documents`)}
            />
            {isCompleted ? (
              completedButton
            ) : (
              <Button
                text="퀴즈 풀기"
                variant="purple"
                className={styles.actionBtn}
                onClick={() => navigate(`${base}/quizzes`)}
              />
            )}
          </>
        )}
      </div>
    </article>
  );
};

export default HandoverCard;