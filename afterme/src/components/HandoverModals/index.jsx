import React, { useEffect, useMemo, useRef, useState } from 'react';
import Modal, { modalStyles } from '../Modal';
import Button from '../Button';
import WarningImg from '../../assets/images/delete_warning.svg';
import CheckImg from '../../assets/images/card_check.svg';
import { copyText } from '../../utils/copyText';
import { formatInviteExpiry, inviteSendErrorMessage, isInviteExpired } from '../../utils/inviteFlow';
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
          ? '마감일 연장은 이 인수인계의 전임자만 할 수 있어요.'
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

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FEEDBACK_MS = 3000; // 복사 '완료' 표시 · 전송 완료 후 창 닫힘까지

// 후임자 초대하기: 이 브라우저에 저장해 둔 초대 코드를 복사하거나, 후임자 이메일로 초대(재전송)해요.
// - saved: 저장해 둔 최근 초대 { email, code, expiresAt } (없으면 null)
// - onSend(email): POST /invitations → { code, emailSent, expiresAt, reused }
//   같은 이메일에 유효한 코드가 있으면 서버가 기존 코드로 메일만 다시 보내고, 만료됐으면 새 코드를 발급해요.
export const SuccessorInviteModal = ({ saved, onClose, onSend }) => {
  const savedExpired = isInviteExpired(saved?.expiresAt);
  const [invite, setInvite] = useState(() =>
    saved?.code && !savedExpired ? { code: saved.code, expiresAt: saved.expiresAt ?? null } : null
  );
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState(saved?.email ?? '');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [mailFailed, setMailFailed] = useState(false); // 코드는 발급됐지만 메일 발송 실패 (emailSent: false)
  const [error, setError] = useState('');
  const timers = useRef([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn) => timers.current.push(setTimeout(fn, FEEDBACK_MS));

  const emailValid = EMAIL_REGEX.test(email.trim());
  const code = invite?.code ?? '';
  const expiry = formatInviteExpiry(invite?.expiresAt);

  const handleCopy = async () => {
    if (!code) return;
    await copyText(code);
    setCopied(true);
    later(() => setCopied(false));
  };

  const handleSend = async () => {
    if (!emailValid || sending || sent) return;
    setSending(true);
    setError('');
    try {
      const res = await onSend(email.trim());
      // 보낸 이메일의 코드로 바꿔 보여 줘요 (재초대면 기존 코드, 만료였으면 새 코드)
      if (res?.code) setInvite({ code: res.code, expiresAt: res.expiresAt ?? null });
      if (res?.emailSent === false) {
        setMailFailed(true);
        return;
      }
      setMailFailed(false);
      setSent(true);
      later(onClose);
    } catch (err) {
      setError(inviteSendErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  let sendText = mailFailed ? '다시 보내기' : '이메일 전송';
  if (sending) sendText = '전송 중...';

  let emptyText = '이메일을 입력하면 초대 코드를 발급해 메일로 보내요.';
  if (savedExpired) emptyText = '만료된 코드예요. 이메일을 입력해 새로 발급해 주세요.';

  return (
    <Modal onClose={sending ? undefined : onClose} labelledBy="invite-title" width={340}>
      <h2 id="invite-title" className={modalStyles.title}>
        {'초대코드를 복사하거나\n후임자의 이메일을 입력하세요.'}
      </h2>

      <div className={styles.codeBox}>
        <span className={code ? styles.codeText : styles.codeEmpty}>{code || emptyText}</span>
        {code && (
          <button
            type="button"
            className={`${styles.copyBtn} ${copied ? styles.copyDone : ''}`}
            onClick={handleCopy}
            aria-label={copied ? '초대 코드 복사됨' : '초대 코드 복사'}
          >
            {copied && <img src={CheckImg} alt="" width={12} height={12} />}
            {copied ? '완료' : '복사'}
          </button>
        )}
      </div>
      {expiry && <p className={styles.codeExpiry}>{expiry}</p>}

      <input
        type="email"
        className={styles.emailInput}
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          setError('');
          setMailFailed(false);
        }}
        onKeyDown={(e) => e.key === 'Enter' && handleSend()}
        placeholder="example@gmail.com"
        aria-label="후임자 이메일"
        disabled={sending || sent}
      />
      <p className={styles.codeExpiry}>
        유효한 코드가 있으면 같은 코드를 다시 보내고, 만료됐으면 새 코드를 발급해요.
      </p>

      {mailFailed && !error && (
        <p className={modalStyles.error} role="alert">
          코드는 발급됐지만 메일을 보내지 못했어요. 코드를 복사해 전달하거나 다시 보내 주세요.
        </p>
      )}
      {error && (
        <p className={modalStyles.error} role="alert">
          {error}
        </p>
      )}

      <div className={modalStyles.actions}>
        <Button text="취소" variant="white" className={modalStyles.cancelBtn} onClick={onClose} disabled={sending} />
        {sent ? (
          <Button
            text="이메일 전송"
            variant="green"
            icon={<img src={CheckImg} alt="" width={14} height={14} />}
            className={`${modalStyles.confirmBtn} ${styles.staticBtn}`}
            tabIndex={-1}
            aria-live="polite"
          />
        ) : (
          <Button
            text={sendText}
            variant={emailValid ? 'primary' : 'deactivate'}
            className={modalStyles.confirmBtn}
            onClick={handleSend}
            disabled={!emailValid || sending}
          />
        )}
      </div>
    </Modal>
  );
};

export const DeleteHandoverModal =({ item, onClose, onSubmit }) => {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit();
    } catch (err) {
      // DELETE /handovers/{projectId}: 403 전임자 아님 · 409 완료된 인수인계 (404는 목록에서 처리)
      const status = err?.response?.status;
      setError(
        status === 403
          ? '이 인수인계의 전임자만 삭제할 수 있어요.'
          : status === 409
            ? '완료된 인수인계는 삭제할 수 없어요. 후임자가 계속 열람할 수 있도록 보관돼요.'
            : errorMessage(err, '삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
      );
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