import React from 'react';
import Button from '../Button';
import styles from './StateMessage.module.css';

// 화면을 쓸 수 없을 때의 안내 (권한 없음, 응시 대기, 이미 답변된 질문 등).
// title: 굵은 한 줄. desc: 설명. actionText + onAction: 돌아갈 곳 버튼.
function StateMessage({ title, desc, actionText, onAction, className = '' }) {
  return (
    <div className={`${styles.wrap} ${className}`} role="status">
      <p className={styles.title}>{title}</p>
      {desc && <p className={styles.desc}>{desc}</p>}
      {actionText && onAction && (
        <Button text={actionText} variant="white" className={styles.button} onClick={onAction} />
      )}
    </div>
  );
}

export default StateMessage;
