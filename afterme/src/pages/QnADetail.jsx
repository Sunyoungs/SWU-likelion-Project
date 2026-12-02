import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import Button from '../components/Button';
import QnAStatus from '../components/QnAStatus';
import AttachmentItem from '../components/AttachmentItem';
import styles from './QnADetail.module.css';
import BackIcon from '../assets/images/QnA_back.svg';
import DocumentIcon from '../assets/images/QnA_document.svg';
import CheckIcon from '../assets/images/QnA_check.svg';
import SuccessorAvatar from '../assets/images/QnA_avatarSuccessor.svg';
import PredecessorAvatar from '../assets/images/QnA_avatarPredecessor.svg';
import {
  getMyRole,
  getQuestionList,
  getQuestionDetail,
  createReply,
  updateReply,
  formatRelativeTime,
  openAttachment,
  topicLabel,
  ROLE_LABEL,
} from '../api/questions';
import LoadState from '../components/LoadState';
import { useApi } from '../hooks/useApi';
import { submitErrorMessage } from '../utils/apiError';

const ANSWER_PLACEHOLDER =
  '답변을 구체적으로 입력하세요.\n관련 업무 항목이나 상황을 함께 적으면 후임자가 더 명확하게 이해할 수 있습니다.';

// 작성자 · 시간 · 말풍선. role: 'successor'(질문, 보라) | 'predecessor'(답변, 파랑)
function ThreadMessage({ role, authorName, createdAt, children }) {
  const isAnswer = role === 'predecessor';
  return (
    <div className={styles.message}>
      <div className={styles.messageHead}>
        <span className={`${styles.avatar} ${isAnswer ? styles.avatarAnswer : ''}`}>
          <img src={isAnswer ? PredecessorAvatar : SuccessorAvatar} alt="" />
        </span>
        <span className={styles.messageAuthor}>{authorName} ({ROLE_LABEL[role]})</span>
        <span className={styles.messageTime}>{formatRelativeTime(createdAt)}</span>
      </div>
      <div className={styles.bubbleWrap}>{children}</div>
    </div>
  );
}

function QnADetail() {
  const { projectId, threadId } = useParams();
  const me$ = useApi(() => getMyRole(projectId, { withUserId: true }), [projectId]);
  const me = me$.data;
  const questions$ = useApi(() => getQuestionList(projectId), [projectId]);
  const { data: detail, loading, error, reload, refresh } = useApi(
    () => getQuestionDetail(projectId, threadId),
    [projectId, threadId],
  );

  if (!me) return <LoadState loading={me$.loading} error={me$.error} what="질문" onRetry={me$.reload} />;
  return (
    <QnADetailView
      // 다른 질문으로 이동하면 입력 상태를 초기화한다
      key={threadId}
      me={me}
      questions={questions$.data ?? []}
      detail={detail}
      loading={loading}
      error={error}
      onRetry={reload}
      // 답변 등록·수정 뒤에는 보던 화면을 그대로 두고 상세와 목록만 조용히 다시 받는다
      onChanged={() => {
        refresh();
        questions$.refresh();
      }}
    />
  );
}

function QnADetailView({ me, questions, detail, loading, error, onRetry, onChanged }) {
  const navigate = useNavigate();
  const { projectId, threadId } = useParams();
  const isPredecessor = me.role === 'predecessor';

  // 새 답변 입력과, 수정 중인 답변(가장 최근 답변)의 입력은 따로 둔다
  const [answer, setAnswer] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [fileError, setFileError] = useState(null);
  // 질문 등록·수정 화면에서 첨부 일부를 처리하지 못했을 때 넘겨주는 안내.
  // 한 번 보여 준 뒤 주소의 state에서 지운다. (새로고침하거나 다시 들어와도 같은 안내가 남지 않도록)
  const location = useLocation();
  const [notice] = useState(location.state?.notice ?? null);
  useEffect(() => {
    if (location.state?.notice) navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  const open = async (file) => {
    setFileError(null);
    try {
      await openAttachment(file);
    } catch (err) {
      // 다시 로그인해야 하는 경우는 공통 로그인 안내 모달이 뜨므로 따로 문구를 띄우지 않는다
      const message = submitErrorMessage(err);
      setFileError(message && `'${file.name}' 파일을 열지 못했어요. 잠시 후 다시 시도해 주세요.`);
    }
  };

  const answers = detail?.answers ?? [];
  const latestAnswer = answers[answers.length - 1];
  // 질문 하나에 답변 하나 (1:1). 답변이 있으면 입력 창 없이 수정만 할 수 있다
  const hasAnswer = answers.length > 0;
  // 수정은 가장 최근 답변만, 그 답변을 쓴 전임자 본인만 할 수 있다 (답변 authorId = 내 회원 id)
  const canEditLatest = Boolean(latestAnswer) && latestAnswer.authorId === me.userId;
  const canSubmit = answer.trim().length > 0 && !submitting;
  const canSaveEdit = editText.trim().length > 0 && !submitting;

  // request: 서버에 보내는 함수. messages: 오류 종류별 안내 문구
  // 실패해도 쓴 내용은 그대로 두고, 버튼 위에 안내만 띄운다
  const run = async (request, messages) => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      await request();
      onChanged();
    } catch (err) {
      setSubmitError(submitErrorMessage(err, messages));
    } finally {
      setSubmitting(false);
    }
  };

  // 답변 등록은 질문 버전(revision)을 함께 보낸다. 그 사이 질문이 수정됐으면 서버가 거절한다.
  const submitAnswer = () => {
    if (!canSubmit) return;
    run(
      async () => {
        await createReply(projectId, threadId, answer.trim(), detail.revision);
        setAnswer('');
      },
      { conflict: '그 사이 질문이 수정됐어요. 새로고침한 뒤 다시 등록해 주세요.' },
    );
  };

  const saveEdit = () => {
    if (!canSaveEdit) return;
    run(
      async () => {
        await updateReply(projectId, threadId, editingId, editText.trim());
        setEditingId(null);
      },
      {
        forbidden: '본인이 작성한 답변만 수정할 수 있어요.',
        notFound: '답변을 찾을 수 없어요. 새로고침한 뒤 다시 확인해 주세요.',
      },
    );
  };

  const startEditAnswer = () => {
    setSubmitError(null);
    setEditText(latestAnswer.content);
    setEditingId(latestAnswer.replyId);
  };

  const cancelEditAnswer = () => {
    setSubmitError(null);
    setEditingId(null);
  };

  // 하단 버튼: 역할과 질문 상태에 따라 바뀐다
  let footer = null;
  if (detail) {
    if (!isPredecessor) {
      // 후임자: 아직 답변이 없는 내 질문만 수정할 수 있다
      if (detail.status === 'unresolved') {
        footer = (
          <Button
            text="질문 수정"
            variant="white"
            className={styles.footerButton}
            onClick={() => navigate(`/handovers/${projectId}/questions/${threadId}/edit`)}
          />
        );
      }
    } else if (editingId !== null) {
      footer = (
        <div className={styles.footerGroup}>
          <Button text="취소" variant="white" className={styles.footerButton} onClick={cancelEditAnswer} />
          <Button
            text="수정 완료"
            variant={canSaveEdit ? 'primary' : 'deactivate'}
            className={styles.footerButton}
            onClick={saveEdit}
          />
        </div>
      );
    } else if (hasAnswer) {
      // 전임자: 질문 하나에 답변은 하나만. 답변을 단 뒤에는 수정만 할 수 있다
      if (canEditLatest) {
        footer = (
          <Button text="답변 수정" variant="white" className={styles.footerButton} onClick={startEditAnswer} />
        );
      }
    } else {
      footer = (
        <Button
          text="답변 등록"
          variant={canSubmit ? 'primary' : 'deactivate'}
          className={styles.footerButton}
          onClick={submitAnswer}
        />
      );
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <button
          type="button"
          className={styles.back}
          onClick={() => navigate(`/handovers/${projectId}/questions`)}
          aria-label="질문 목록으로"
        >
          <img src={BackIcon} alt="" />
          <h1 className={styles.title}>Q&amp;A</h1>
        </button>
        {me.teamName && <p className={styles.subtitle}>{me.teamName} 인수인계</p>}
      </div>

      <div className={styles.body}>
        {/* 왼쪽: 문항 목록 */}
        <aside className={styles.side}>
          <p className={styles.sideLabel}>문항 목록</p>
          <ul className={styles.cards}>
            {questions.map((q) => {
              const active = String(q.threadId) === threadId;
              return (
                <li key={q.threadId}>
                  <button
                    type="button"
                    className={`${styles.card} ${active ? styles[`${q.status}Active`] : ''}`}
                    onClick={() => navigate(`/handovers/${projectId}/questions/${q.threadId}`)}
                  >
                    <span className={styles.cardTop}>
                      <QnAStatus variant={q.status} />
                      <span className={styles.cardTime}>{formatRelativeTime(q.createdAt)}</span>
                    </span>
                    <span className={styles.cardTitle}>{q.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* 오른쪽: 질문 상세 */}
        <section className={styles.main}>
          {/* 조용히 다시 받는 동안(detail이 있을 때)은 로딩 화면을 띄우지 않는다 */}
          {((loading && !detail) || error) && <LoadState loading={loading && !detail} error={error} what="질문" onRetry={onRetry} />}
          {detail && (
            <>
              <div className={styles.content}>
                <div className={styles.question}>
                  <div className={styles.questionHead}>
                    <div className={styles.questionTitleRow}>
                      <img src={DocumentIcon} alt="" />
                      <h2 className={styles.questionTitle}>{detail.title}</h2>
                    </div>
                    <p className={styles.meta}>관련 항목 · {topicLabel(detail)}</p>
                  </div>

                  {notice && (
                    <p className={styles.fileError} role="status">
                      {notice}
                    </p>
                  )}

                  <div className={styles.thread}>
                    {/* 질문자가 참조한 인수인계서 원문 (서버가 주지 않으면 숨긴다) */}
                    {detail.document && (
                      <div className={styles.document}>
                        <p className={styles.documentLabel}>인수인계서 원문 · {topicLabel(detail.document)}</p>
                        <p className={styles.documentText}>{detail.document.excerpt}</p>
                      </div>
                    )}

                    <ThreadMessage role="successor" authorName={detail.authorName} createdAt={detail.createdAt}>
                      <p className={styles.bubble}>{detail.content}</p>
                      {detail.attachments?.length > 0 && (
                        <div className={styles.attachments}>
                          {detail.attachments.map((file) => (
                            <AttachmentItem key={file.id} name={file.name} size={file.size} contentType={file.contentType} onOpen={file.url ? () => open(file) : undefined} />
                          ))}
                        </div>
                      )}
                      {fileError && (
                        <p className={styles.fileError} role="alert">
                          {fileError}
                        </p>
                      )}
                    </ThreadMessage>

                    {/* 답변은 등록순으로 모두 보여 준다 */}
                    {answers.map((reply) => (
                      <ThreadMessage
                        key={reply.replyId}
                        role="predecessor"
                        authorName={reply.authorName}
                        createdAt={reply.createdAt}
                      >
                        {editingId === reply.replyId ? (
                          <textarea
                            className={`${styles.bubble} ${styles.bubbleAnswer} ${styles.bubbleInput}`}
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            aria-label="답변 수정"
                            autoFocus
                          />
                        ) : (
                          <p className={`${styles.bubble} ${styles.bubbleAnswer}`}>{reply.content}</p>
                        )}
                      </ThreadMessage>
                    ))}
                  </div>
                </div>

                {/* 가장 최근 답변이 반영된 인수인계서 안내 (서버 제공 값) */}
                {latestAnswer?.reflection && (
                  <p className={styles.reflection}>
                    <img src={CheckIcon} alt="" />
                    이 답변은 인수인계서 {latestAnswer.reflection.version} '{latestAnswer.reflection.topicId}.{' '}
                    {latestAnswer.reflection.topicName}'에 반영되었고, 완성도 점수(질문 해결률)에 포함됐어요.
                  </p>
                )}

                {/* 전임자: 아직 답변이 없을 때만 답변 입력 (답변은 하나만 달 수 있고, 이후엔 수정만) */}
                {isPredecessor && !hasAnswer && editingId === null && (
                  <>
                    <hr className={styles.divider} />
                    <div className={styles.answer}>
                      <label htmlFor="qna-answer" className={styles.answerLabel}>
                        답변 하기
                      </label>
                      <textarea
                        id="qna-answer"
                        className={styles.answerInput}
                        placeholder={ANSWER_PLACEHOLDER}
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                      />
                    </div>
                  </>
                )}
              </div>

              {submitError && (
                <p className={styles.submitError} role="alert">
                  {submitError}
                </p>
              )}
              {footer}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export default QnADetail;
