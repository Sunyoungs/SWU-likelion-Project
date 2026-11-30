import React, { useMemo, useState } from 'react';
import Modal, { modalStyles } from '../Modal';
import Button from '../Button';
import WarningImg from '../../assets/images/delete_warning.svg';
import styles from './HandoverModals.module.css';

const pad = (n) => String(n).padStart(2, '0');
const DAY = 86400000;
const MAX_DAYS = 31; 

const startOfDay = (value) => {
  const d = new Date(value);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};
const daysInMonth = (year, month) => new Date(year, month, 0).getDate();
const formatDot = (d) => `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;

const errorMessage = (err, fallback) => err?.response?.data?.message || fallback;

export const ExtendDeadlineModal = ({ item, onClose, onSubmit }) => {
  const today = startOfDay(new Date());
  const currentDeadline = item.deadline ? startOfDay(item.deadline) : null;

  const initial = useMemo(() => {
    const base = currentDeadline && currentDeadline > today ? currentDeadline : today;
    const limit = new Date(today.getTime() + MAX_DAYS * DAY);
    const next = new Date(Math.min(base.getTime() + 7 * DAY, limit.getTime()));
    return { year: next.getFullYear(), month: next.getMonth() + 1, day: next.getDate() };
  }, []);

  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [day, setDay] = useState(initial.day);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const maxDay = daysInMonth(year, month);
  const safeDay = Math.min(day, maxDay);
  const selected = new Date(year, month - 1, safeDay);
  const diff = Math.round((selected - today) / DAY);

  let validation = '';
  if (diff <= 0) validation = '오늘 이후 날짜를 선택해 주세요.';
  else if (currentDeadline && selected <= currentDeadline)
    validation = `현재 마감일(${formatDot(currentDeadline)}) 이후로 선택해 주세요.`;
  else if (diff > MAX_DAYS) validation = `마감일은 오늘부터 ${MAX_DAYS}일 이내로만 설정할 수 있어요.`;
  const reasonMissing = !reason.trim();

  const years = [today.getFullYear(), today.getFullYear() + 1];
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const days = Array.from({ length: maxDay }, (_, i) => i + 1);

  const handleSubmit = async () => {
    if (validation || reasonMissing || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(`${year}-${pad(month)}-${pad(safeDay)}`, reason.trim());
    } catch (err) {
      const status = err?.response?.status;
      setError(
        status === 403
          ? '마감일 연장은 조직 관리자만 할 수 있어요. 관리자(회장)에게 요청해 주세요.'
          : status === 409
            ? '이미 완료됐거나 다른 곳에서 변경된 인수인계예요. 새로고침 후 다시 시도해 주세요.'
            : errorMessage(err, '기간을 연장하지 못했어요. 잠시 후 다시 시도해 주세요.')
      );
      setSubmitting(false);
    }
  };

  const select = (label, value, options, onChange) => (
    <label className={styles.dateField}>
      <span className={styles.selectWrap}>
        <select
          className={styles.select}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          disabled={submitting}
        >
          {options.map((o) => (
            <option key={o} value={o}>
              {label === '년' ? o : pad(o)}
            </option>
          ))}
        </select>
      </span>
      <span className={styles.unit}>{label}</span>
    </label>
  );

  return (
    <Modal onClose={submitting ? undefined : onClose} labelledBy="extend-title" width={340}>
      <h2 id="extend-title" className={modalStyles.title}>
        {'인수인계 기간을\n연장하시겠습니까?'}
      </h2>

      <div className={styles.dateHead}>
        <span>연장할 날짜</span>
        <strong className={validation ? styles.ddayInvalid : ''}>
          {diff > 0 ? `D-${pad(diff)}` : diff === 0 ? 'D-DAY' : '-'}
        </strong>
      </div>
      <div className={styles.dateRow}>
        {select('년', year, years, setYear)}
        {select('월', month, months, setMonth)}
        {select('일', safeDay, days, setDay)}
      </div>

      <label className={styles.reasonField}>
        <span className={styles.reasonLabel}>연장 사유</span>
        <textarea
          className={styles.reasonInput}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="연장이 필요한 이유를 입력해 주세요."
          rows={3}
          maxLength={500}
          disabled={submitting}
        />
      </label>

      {(validation || error) && (
        <p className={modalStyles.error} role="alert">
          {validation || error}
        </p>
      )}

      <div className={modalStyles.actions}>
        <Button text="취소" variant="white" className={modalStyles.cancelBtn} onClick={onClose} disabled={submitting} />
        <Button
          text={submitting ? '연장 중...' : '연장하기'}
          variant="primary"
          className={modalStyles.confirmBtn}
          onClick={handleSubmit}
          disabled={Boolean(validation) || reasonMissing || submitting}
        />
      </div>
    </Modal>
  );
};

export const DeleteHandoverModal = ({ item, onClose, onSubmit }) => {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit();
    } catch (err) {
      setError(errorMessage(err, '삭제하지 못했어요. 잠시 후 다시 시도해 주세요.'));
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={submitting ? undefined : onClose} labelledBy="delete-title" width={340}>
      <h2 id="delete-title" className={modalStyles.title}>
        인수인계를 <span className={modalStyles.pinkText}>삭제</span>하시겠습니까?
      </h2>
      <p className={styles.itemName}>{item.title}</p>
      <p className={`${modalStyles.desc} ${styles.danger}`}>
        <img src={WarningImg} alt="" width={14} height={14} />
        삭제 시 복구할 수 없으며, 필요시 재생성해야 합니다.
      </p>

      {error && (
        <p className={modalStyles.error} role="alert">
          {error}
        </p>
      )}

      <div className={modalStyles.actions}>
        <Button text="취소" variant="white" className={modalStyles.cancelBtn} onClick={onClose} disabled={submitting} />
        <Button
          text={submitting ? '삭제 중...' : '삭제하기'}
          variant="pink"
          className={modalStyles.confirmBtn}
          onClick={handleSubmit}
          disabled={submitting}
        />
      </div>
    </Modal>
  );
};