import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Button from '../components/Button';
import StateMessage from '../components/StateMessage';
import ProgressBar from '../components/ProgressBar';
import QuizNumber from '../components/QuizNumber';
import QuizOption from '../components/QuizOption';
import QuizQuestionCard from '../components/QuizQuestionCard';
import styles from './QuizSession.module.css';
import CheckIcon from '../assets/images/Quiz_check.svg';
import {
  startAttempt,
  getAttemptQuestions,
  submitAttempt,
  getGenerationStatus,
  retryGeneration,
  questionTypeLabel,
  isQuizRetryWait,
  isQuizExhausted,
  isQuizGenerating,
  isQuizForbidden,
  QUESTION_STATUS,
} from '../api/quiz';
import LoadState from '../components/LoadState';
import { useApi } from '../hooks/useApi';
import { submitErrorMessage } from '../utils/apiError';

function QuizSession() {
  const { projectId, quizSetId } = useParams();
  const navigate = useNavigate();
  const toList = () => navigate(`/handovers/${projectId}/quizzes`);

  // 화면에 들어오면 응시를 시작(POST)하고, 발급된 attemptId로 문항을 조회한다.
  // 제출하지 않은 응시가 있으면 서버가 그 응시를 돌려주므로, 시작 요청이 두 번 가도 응시는 하나만 생긴다.
  // 2·3회차는 서버가 새 문항을 만드는 동안 문항이 없으므로, 준비될 때까지 생성 안내를 보여 준다.
  const { data, loading, error, reload } = useApi(async () => {
    const started = await startAttempt(projectId, quizSetId);
    if (started.status !== QUESTION_STATUS.READY) return { started, quizSet: null };
    return { started, quizSet: await getAttemptQuestions(projectId, quizSetId, started.attemptId) };
  }, [projectId, quizSetId]);

  // 지금 응시할 수 없는 경우: 이유와 함께 목록으로 돌아갈 버튼을 보여 준다
  if (isQuizRetryWait(error)) {
    return (
      <StateMessage
        title="아직 다시 응시할 수 없어요"
        desc="재응시 가능일은 퀴즈 목록에서 확인할 수 있어요."
        actionText="퀴즈 목록으로"
        onAction={toList}
      />
    );
  }
  if (isQuizExhausted(error)) {
    return (
      <StateMessage
        title="응시 횟수를 모두 사용했어요"
        desc="퀴즈는 최대 3회까지 응시할 수 있어요. 지난 결과는 퀴즈 목록에서 볼 수 있어요."
        actionText="퀴즈 목록으로"
        onAction={toList}
      />
    );
  }
  if (isQuizForbidden(error)) {
    return (
      <StateMessage title="퀴즈는 후임자만 응시할 수 있어요" actionText="퀴즈 목록으로" onAction={toList} />
    );
  }
  // 시작 응답과 문항 조회 사이에 상태가 바뀐 경우: 다시 시작 요청을 보내 현재 상태를 받는다
  if (isQuizGenerating(error)) return <QuestionGenerating started={{}} onReady={reload} />;
  if (loading || error) return <LoadState loading={loading} error={error} what="퀴즈" onRetry={reload} />;
  if (!data.quizSet) return <QuestionGenerating started={data.started} onReady={reload} />;
  return <QuizSessionView quizSet={data.quizSet} attemptId={data.started.attemptId} />;
}

const POLL_MS = 3000;

// 재응시(2·3회차) 문항 생성 대기 화면.
// 생성 작업 상태를 3초마다 조회하고, 끝나면 onReady로 응시 시작을 다시 불러 문항을 받는다.
// 생성에 실패하면 [다시 만들기]로 작업을 재시도한다. 재시도해도 응시 횟수는 늘지 않는다.
function QuestionGenerating({ started, onReady }) {
  const { projectId } = useParams();
  const { generationJobId: jobId, attemptNo } = started;
  const [failed, setFailed] = useState(started.status === QUESTION_STATUS.FAILED);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState(null);

  // 앞 조회가 끝난 뒤에 다음 조회를 예약한다. (조회가 3초 넘게 걸려도 요청이 겹치지 않는다)
  useEffect(() => {
    if (failed) return undefined;
    let cancelled = false;
    let timer;
    const poll = async () => {
      // 작업 id가 없으면(상태가 막 바뀐 경우) 응시 시작을 다시 불러 확인한다
      if (!jobId) {
        onReady();
        return;
      }
      try {
        const status = await getGenerationStatus(projectId, jobId);
        if (cancelled) return;
        if (status === 'SUCCEEDED') {
          onReady();
          return;
        }
        if (status === 'FAILED') {
          setFailed(true);
          return;
        }
      } catch {
        // 조회가 한 번 실패해도 다음 주기에 다시 조회한다
      }
      if (!cancelled) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [failed, jobId, projectId, onReady]);

  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      await retryGeneration(projectId, jobId);
      setFailed(false);
    } catch (err) {
      setRetryError(submitErrorMessage(err, { conflict: '이미 다시 만들고 있어요. 잠시 후 확인해 주세요.' }));
    } finally {
      setRetrying(false);
    }
  };

  const what = attemptNo ? `${attemptNo}차 퀴즈 문제` : '퀴즈 문제';
  if (!failed) {
    return (
      <div className={styles.generating} role="status" aria-live="polite">
        <span className={styles.spinner} aria-hidden="true" />
        <p className={styles.generatingTitle}>{what}를 만들고 있어요</p>
        <p className={styles.generatingNote}>재응시는 새 문제로 출제돼요. 준비되면 바로 시작할게요.</p>
      </div>
    );
  }
  return (
    <div className={styles.generating} role="alert">
      <p className={styles.generatingTitle}>{what}를 만들지 못했어요</p>
      <p className={styles.generatingNote}>다시 만들어도 응시 횟수는 늘어나지 않아요.</p>
      {retryError && <p className={styles.generatingError}>{retryError}</p>}
      {jobId && (
        <Button text={retrying ? '요청 중…' : '다시 만들기'} variant="primary" className={styles.navButton} onClick={retry} />
      )}
    </div>
  );
}

// 고른 답은 제출 전까지 브라우저에 저장해 둔다.
// 풀다가 다른 화면에 다녀오거나 새로고침해도 '이어서 풀기'로 돌아오면 답이 그대로 남는다.
const answersKey = (attemptId) => `quiz-answers:${attemptId}`;

const loadAnswers = (attemptId, questions) => {
  try {
    const saved = JSON.parse(localStorage.getItem(answersKey(attemptId)) ?? '{}');
    // 지금 문항에 없는 답은 버린다
    const ids = new Set(questions.map((q) => String(q.id)));
    return Object.fromEntries(Object.entries(saved).filter(([id]) => ids.has(id)));
  } catch {
    return {};
  }
};

const saveAnswers = (attemptId, answers) => {
  try {
    localStorage.setItem(answersKey(attemptId), JSON.stringify(answers));
  } catch {
    // 저장할 수 없는 환경(사생활 보호 모드 등)이면 화면 안에서만 기억한다
  }
};

const clearAnswers = (attemptId) => {
  try {
    localStorage.removeItem(answersKey(attemptId));
  } catch {
    // 지우지 못해도 다음 응시는 attemptId가 달라 섞이지 않는다
  }
};

function QuizSessionView({ quizSet, attemptId }) {
  const { teamName, passingScore, questions } = quizSet;
  const navigate = useNavigate();
  const { projectId, quizSetId } = useParams();
  const [answers, setAnswers] = useState(() => loadAnswers(attemptId, questions));
  // 저장된 답이 있으면 처음 안 푼 문항부터 보여 준다
  const [currentIndex, setCurrentIndex] = useState(() => {
    const first = questions.findIndex((q) => answers[q.id] === undefined || answers[q.id] === '');
    return first >= 0 ? first : 0;
  });
  const [showError, setShowError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const total = questions.length;
  const current = questions[currentIndex];
  const isAnswered = (q) => answers[q.id] !== undefined && answers[q.id] !== '';
  const answeredCount = questions.filter(isAnswered).length;
  const choiceCount = questions.filter((q) => q.type === 'choice').length;
  const shortCount = total - choiceCount;

  const allAnswered = answeredCount === total;
  const currentAnswered = isAnswered(current);
  const isLast = currentIndex === total - 1;
  // 마지막 문항인데 앞에 안 푼 문항이 남은 경우, '다음 문제' 대신 그 문항으로 보낸다
  const firstUnanswered = questions.findIndex((q) => !isAnswered(q));

  useEffect(() => {
    saveAnswers(attemptId, answers);
  }, [attemptId, answers]);

  const setAnswer = (value) => {
    setAnswers((prev) => ({ ...prev, [current.id]: value }));
    setShowError(false);
  };

  const goTo = (index) => {
    setCurrentIndex(Math.min(Math.max(index, 0), total - 1));
    setShowError(false);
  };

  const handleNext = () => {
    // 답을 선택하지 않고 넘어가려 하면 안내 문구를 보여준다.
    if (!currentAnswered) {
      setShowError(true);
      return;
    }
    goTo(isLast ? firstUnanswered : currentIndex + 1);
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await submitAttempt(projectId, quizSetId, attemptId, answers);
      clearAnswers(attemptId);
      // 응시 화면을 기록에서 지운다. 결과 화면에서 '뒤로'를 눌러도 응시 시작 요청이 다시 가지 않는다.
      navigate(`/handovers/${projectId}/quizzes/${quizSetId}/attempts/${attemptId}`, { replace: true });
    } catch (err) {
      // 실패해도 고른 답은 그대로 두고, 버튼 위에 안내만 띄운다
      setSubmitError(
        submitErrorMessage(err, { conflict: '이미 제출했거나 제출할 수 없는 응시예요. 퀴즈 목록에서 확인해 주세요.' }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const summary = [
    teamName && `${teamName} 인수인계`,
    // 한 유형만 있으면 괄호 안 내역은 생략한다 (지금 서버는 객관식만 만든다)
    choiceCount && shortCount ? `총 ${total}문항 (객관식 ${choiceCount}, 단답형 ${shortCount})` : `총 ${total}문항`,
    `통과 기준 ${passingScore}%`,
  ]
    .filter(Boolean)
    .join(' · ');

  const getVariant = (q, index) => {
    if (index === currentIndex) return 'current';
    return isAnswered(q) ? 'answered' : 'default';
  };

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>퀴즈</h1>

      <div className={styles.summary}>
        <img src={CheckIcon} alt="" className={styles.summaryIcon} />
        <p className={styles.summaryText}>{summary}</p>
      </div>

      <div className={styles.body}>
        <aside className={styles.side}>
          <div className={styles.numbers}>
            <p className={styles.label}>문항</p>
            <div className={styles.numberGrid}>
              {questions.map((q, index) => (
                <QuizNumber
                  key={q.id}
                  number={index + 1}
                  variant={getVariant(q, index)}
                  onClick={() => goTo(index)}
                />
              ))}
            </div>
          </div>

          <div className={styles.progress}>
            <p className={styles.progressText}>{answeredCount}/{total} 답변 완료</p>
            <ProgressBar value={(answeredCount / total) * 100} />
          </div>
        </aside>

        <section className={styles.main}>
          <QuizQuestionCard
            number={currentIndex + 1}
            typeLabel={questionTypeLabel(current)}
            text={current.text}
            error={showError}
          >
            {current.type === 'choice' ? (
              <div className={styles.options} role="radiogroup">
                {current.options.map((option, index) => (
                  <QuizOption
                    // 보기 문구가 같을 수 있어 순서로 구분한다 (보기 순서는 바뀌지 않는다)
                    key={index}
                    text={option}
                    selected={answers[current.id] === index}
                    onClick={() => setAnswer(index)}
                  />
                ))}
              </div>
            ) : (
              <input
                className={styles.shortInput}
                type="text"
                placeholder="답을 입력하세요"
                value={answers[current.id] ?? ''}
                onChange={(e) => setAnswer(e.target.value)}
              />
            )}
          </QuizQuestionCard>

          <div className={styles.navWrap}>
            <p className={styles.errorText} role="alert">
              {showError
                ? '답을 선택해 주세요.'
                : submitError ??
                  (isLast && currentAnswered && !allAnswered ? `${firstUnanswered + 1}번 문제에 아직 답하지 않았어요.` : '')}
            </p>
            <div className={styles.nav}>
              <Button
                text="이전 문제"
                variant="white"
                className={styles.navButton}
                onClick={() => goTo(currentIndex - 1)}
              />
              {allAnswered ? (
                <Button
                  text="제출하기"
                  variant="primary"
                  className={styles.navButton}
                  onClick={handleSubmit}
                />
              ) : (
                <Button
                  text={isLast && currentAnswered ? '안 푼 문제로' : '다음 문제'}
                  variant={currentAnswered ? 'primary' : 'deactivate'}
                  className={styles.navButton}
                  onClick={handleNext}
                />
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default QuizSession;
