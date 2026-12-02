import axiosClient from './axiosClient';
import { toTeamName } from './project';
import { SERVER_SECTION_TITLE } from '../utils/handoverSections';
import { mockQuizPage, mockQuizHistory, mockQuizSet, mockQuizGrading, mockQuizAttempt, mockQuizWeakAreas, mockTopics } from './mock-data';

// 퀴즈 API. 백엔드(SWU-likelion-BE quiz 모듈) 응답을 화면이 쓰는 모양으로 바꿔서 돌려준다.
// 화면(pages/Quiz*.jsx)은 아래 "반환" 모양만 알면 되고, 서버 필드 이름은 이 파일 안에서만 다룬다.
// (axiosClient는 응답의 { data }를 언랩해서 반환하므로 .data를 다시 꺼내지 않는다.)
//
// 흐름: 목록 조회 → 응시 시작(attemptId 발급) → 응시 문항 조회 → 답안 제출 → 결과 및 해설 조회

// 백엔드 연결 전에는 true → 목업 데이터로 화면 확인
// 지금 백엔드는 퀴즈를 만드는 AI 워커가 연결되지 않아 실제 퀴즈 세트가 없다. 연결되면 false로 바꾼다.
export const USE_MOCK = false;

// 문제 유형 표기. 화면의 type 값('choice' | 'short')에 대응한다.
export const TYPE_LABEL = { choice: '객관식', short: '단답형' };

// 문제 카드 위 표기: '객관식 · 상황형'. 서버가 category를 주지 않으면 '객관식'만.
export const questionTypeLabel = (q) => [TYPE_LABEL[q.type], q.category].filter(Boolean).join(' · ');

// 서버 문제 유형 → 화면 유형. 지금 서버는 객관식(MULTIPLE_CHOICE)만 만든다.
const SERVER_TYPE = { MULTIPLE_CHOICE: 'choice', SHORT_ANSWER: 'short' };
const toType = (type) => SERVER_TYPE[type] ?? 'choice';

// 지금은 응시를 시작할 수 없을 때 서버가 내려주는 오류(409)
const errorCode = (error) => error?.response?.data?.code;
// 재응시 대기(미통과 후 3일). 예전 서버는 같은 상황에 CONFLICT를 준다.
export const isQuizRetryWait = (error) => ['QUIZ_RETRY_WAIT', 'CONFLICT'].includes(errorCode(error));
// 최대 응시 횟수(3회)를 모두 썼을 때
export const isQuizExhausted = (error) => errorCode(error) === 'QUIZ_ATTEMPTS_EXHAUSTED';
// 재응시 문항을 아직 만드는 중일 때 (문항 조회·제출 시)
export const isQuizGenerating = (error) =>
  ['QUIZ_GENERATION_PENDING', 'QUIZ_GENERATION_FAILED'].includes(errorCode(error));
// 후임자가 아니라서 응시·결과를 볼 수 없을 때
export const isQuizForbidden = (error) => errorCode(error) === 'FORBIDDEN';

// 서버 문항 분류 → 화면 표기. 분류 없이 만들어진 예전 문항은 null이라 표기하지 않는다.
const CATEGORY_LABEL = { SITUATIONAL: '상황형', KNOWLEDGE: '지식형' };

// ---------- 팀 이름 ----------

// 백엔드에는 팀(소속) 이름 필드가 따로 없다. 인수인계 생성 때 '소속 직책'을 합쳐 roleName으로 저장한다.
// (HandoverCreate: roleName = `${org} ${role}` → '홍보팀 팀장') 그래서 인수인계 상세의 roleName 앞 단어를 팀 이름으로 쓴다.
// 팀 이름은 부제 장식이라, 조회에 실패해도 퀴즈 화면은 그대로 보여 준다.
// GET /handovers/{projectId} → { roleName, ... }
const getTeamName = (projectId) =>
  axiosClient
    .get(`/handovers/${projectId}`, { skipErrorAlert: true })
    .then((detail) => toTeamName(detail))
    .catch(() => '');

// ---------- 서버 응답 → 화면 모양 ----------

// 영역(topic): 서버는 문서 섹션 type(OVERVIEW 등)을 그대로 줘요 → 인수인계서 화면과 같은 이름으로 바꿔 보여 줘요
const topicLabel = (topic) => SERVER_SECTION_TITLE[String(topic ?? '').toUpperCase()] ?? topic ?? '';

// 해설: AI가 끝에 붙이는 근거 섹션 id 표기 '(Section 134, 135)' · '(섹션 12)' 등은 사용자에게 의미가 없어 지워요
// (근거 섹션 이동은 sectionId로 따로 해요. 백엔드 프롬프트 수정 요청 중)
const SECTION_REF = /\s*[([（]\s*(?:sections?|섹션)\s*(?:id\s*)?[:#]?\s*\d+(?:\s*[,、·/]\s*\d+)*\s*[)\]）]/gi;
const cleanExplanation = (text) => (typeof text === 'string' ? text.replace(SECTION_REF, '').trim() : text ?? '');

// 문제: { questionId, type, stem, options, topic, category } (결과 응답에는 sectionId도 있다)
const normalizeQuestion = (q) => ({
  id: q.questionId,
  type: toType(q.type),
  category: CATEGORY_LABEL[q.category] ?? '',
  topicId: q.topic, // 서버는 영역 id 없이 이름(topic)만 준다. 이름을 id처럼 쓴다.
  topicName: topicLabel(q.topic),
  sectionId: q.sectionId ?? null, // 근거 문서 섹션 (해설의 '해당 섹션 다시 읽기')
  text: q.stem,
  options: q.options,
});

// 한 사람이 볼 수 있는 최대 응시 횟수 (1차 + 재응시 2번 = 3번). 서버도 같은 상한을 쓴다.
// 남은 횟수는 서버의 remainingAttempts를 쓰고, 이 값은 결과 화면에서 '다음 회차가 있는지'만 판단한다.
export const MAX_ATTEMPTS = 3;

// 응시 기록 한 건: { attemptId, attemptNo, correctCount, totalCount, passed, submittedAt }
// n차 = 서버의 attemptNo. 2차부터는 재응시다.
const normalizeAttempt = (a) => ({
  attemptId: a.attemptId,
  round: a.attemptNo,
  retake: a.attemptNo >= 2,
  score: a.correctCount,
  total: a.totalCount,
  passed: a.passed,
  submittedAt: a.submittedAt,
});

// 다음 응시 안내 카드.
// - 제출하지 않은 응시(ongoingAttempt)가 있으면 그 회차를 지금 이어서 풀 수 있다. (3회차 진행 중이면 남은 횟수가 0이어도)
// - 남은 횟수가 없으면 카드를 숨긴다.
// - 아니면 다음 회차를 nextAllowedAt(미통과 후 3일)부터, 값이 없으면 지금 응시할 수 있다.
// 날짜는 서버 값을 그대로 쓰고 프론트에서 계산하지 않는다.
const toNextAttempt = (history, attempts) => {
  const now = new Date().toISOString();
  if (history.ongoingAttempt) return { round: history.ongoingAttempt.attemptNo, availableAt: now, ongoing: true };
  if (history.remainingAttempts <= 0) return null;
  const round = (attempts[0]?.round ?? 0) + 1;
  return { round, availableAt: history.nextAllowedAt ?? now, ongoing: false };
};

// 목록 응답의 퀴즈 세트 하나 + 그 세트의 내 응시 기록 → 화면 모양
// history: { attempts: [AttemptSummary], nextAllowedAt, remainingAttempts, ongoingAttempt } | null
// null이면(전임자처럼 응시 기록을 볼 수 없는 사람) 기록과 다음 응시 카드 없이 보여 준다.
const normalizeQuiz = (raw, history, teamName) => {
  // 서버는 오래된 응시가 앞. 화면은 최신 응시가 앞.
  const attempts = (history?.attempts ?? []).map(normalizeAttempt).reverse();
  return {
    id: raw.quizSetId,
    versionId: raw.versionId,
    questionCount: raw.questionCount,
    passingScore: raw.passingScore,
    teamName,
    attempts,
    remainingAttempts: history?.remainingAttempts ?? 0,
    nextAttempt: history ? toNextAttempt(history, attempts) : null,
    canAttempt: history != null, // 응시 기록을 볼 수 있는 사람(후임자)만 응시할 수 있다
  };
};

// 내 응시 기록 조회 (후임자만)
// GET /handovers/{projectId}/quizzes/{quizSetId}/attempts
// 후임자가 아니면 403 → null을 돌려주고 목록은 그대로 보여 준다.
const getAttemptHistory = (projectId, quizSetId) =>
  axiosClient
    .get(`/handovers/${projectId}/quizzes/${quizSetId}/attempts`, { skipErrorAlert: true })
    .catch((error) => {
      if (isQuizForbidden(error)) return null;
      throw error;
    });

// 채점 결과: Result { attemptId, attemptNo?, correctCount, totalCount, score, passingScore, passed,
//   submittedAt, nextAllowedAt, versionId, questions: [QuestionResult], topics: [TopicResult] }
const normalizeResult = (raw, teamName) => {
  const questions = raw.questions.map(normalizeQuestion);
  return {
    teamName,
    passingScore: raw.passingScore,
    attempt: raw.attemptNo ?? null, // n회차
    submittedAt: raw.submittedAt,
    retakeAt: raw.nextAllowedAt ?? null, // 통과하면 null → 재응시 영역을 숨긴다
    versionId: raw.versionId ?? null, // 근거 섹션이 있는 인수인계서 버전 (해설의 '해당 섹션 다시 읽기')
    correctCount: raw.correctCount,
    totalCount: raw.totalCount,
    passed: raw.passed,
    items: raw.questions.map((q, i) => ({
      questionId: q.questionId,
      type: questions[i].type,
      topicId: null, // 영역 번호가 없어 '1. 영역명' 대신 영역명만 보인다
      topicName: topicLabel(q.topic),
      correct: q.correct,
      aiEvaluation: q.aiEvaluation ?? '', // 단답형 AI 평가. 서버에 없음
    })),
    questions,
    grading: Object.fromEntries(
      raw.questions.map((q) => [
        q.questionId,
        { correct: q.correct, answerIndex: q.correctOption, myIndex: q.selectedOption, explanation: cleanExplanation(q.explanation) },
      ]),
    ),
    weakAreas: raw.topics.map((t) => ({
      topicId: t.topic,
      topicName: topicLabel(t.topic),
      correct: t.correctCount,
      total: t.totalCount,
    })),
  };
};

// 결과 화면의 재응시 안내에 필요한 응시 기록 요약.
// - remainingAttempts: 남은 응시 횟수. 0이면 재응시 영역 대신 '모두 사용했어요'를 보여 준다.
// - isLatest: 이 결과가 가장 최근에 제출한 응시인지. 이전 회차 결과에서는 재응시를 안내하지 않는다.
// - ongoingRound: 제출하지 않은 응시가 있으면 그 회차 (이어서 풀기)
// 기록을 받지 못하면(null) 결과 응답만으로 판단한다.
const toRetake = (history, attemptNo) => {
  if (!history) return null;
  const submitted = history.attempts ?? [];
  const latestNo = submitted.length ? submitted[submitted.length - 1].attemptNo : null;
  return {
    remainingAttempts: history.remainingAttempts,
    isLatest: latestNo == null || latestNo === attemptNo,
    ongoingRound: history.ongoingAttempt?.attemptNo ?? null,
  };
};

// ---------- API ----------

// 퀴즈 목록 조회: 퀴즈 세트 목록 + 세트마다 내 응시 기록
// GET /handovers/{projectId}/quizzes?page=0&size=20, GET /handovers/{projectId}/quizzes/{quizSetId}/attempts
// 반환: [{
//   id, versionId, questionCount, passingScore, teamName, remainingAttempts,
//   attempts: [{ attemptId, round, retake, score, total, passed, submittedAt }],  // 제출한 응시만, 최신이 앞
//   nextAttempt: { round, availableAt, ongoing } | null,                          // 더 응시할 수 없으면 null
//   canAttempt,                                                                   // false면 전임자처럼 응시할 수 없는 사람
// }]
export async function getQuizList(projectId) {
  if (USE_MOCK) {
    return mockQuizPage.items.map((raw) => normalizeQuiz(raw, mockQuizHistory, mockQuizSet.teamName));
  }
  const [page, teamName] = await Promise.all([
    axiosClient.get(`/handovers/${projectId}/quizzes`, { params: { page: 0, size: 20 }, skipErrorAlert: true }),
    getTeamName(projectId),
  ]);
  const items = page?.items ?? [];
  const histories = await Promise.all(items.map((raw) => getAttemptHistory(projectId, raw.quizSetId)));
  // 응시 기록을 볼 수 없는 사람(전임자)은 /completeness의 후임자 퀴즈 결과로 '맞힌 개수 / 문항 수'를 보여 준다
  const outcomes = histories.some((h) => h == null) ? await getSuccessorQuizOutcomes(projectId) : [];
  return items.map((raw, i) => {
    const quiz = normalizeQuiz(raw, histories[i], teamName);
    if (histories[i] == null) quiz.successorCorrect = toSuccessorCorrect(raw, outcomes);
    return quiz;
  });
}

// 후임자 퀴즈 결과 (전임자용)
// GET /handovers/{projectId}/completeness → evidence.quizzes: [{ userId, versionId, bestScore, passed }]
// 실패하면 빈 목록 (퀴즈 정보는 그대로 보여 준다)
const getSuccessorQuizOutcomes = (projectId) =>
  axiosClient
    .get(`/handovers/${projectId}/completeness`, { skipErrorAlert: true })
    .then((res) => res?.evidence?.quizzes ?? [])
    .catch(() => []);

// 이 퀴즈 세트(버전)의 후임자 최고 점수(100점 만점)를 맞힌 개수로 바꾼다.
// 후임자가 여러 명이면 가장 많이 맞힌 사람 기준. 아직 응시한 후임자가 없으면 null.
const toSuccessorCorrect = (raw, outcomes) => {
  const mine = outcomes.filter((o) => o.versionId == null || raw.versionId == null || o.versionId === raw.versionId);
  if (!mine.length) return null;
  const best = Math.max(...mine.map((o) => o.bestScore ?? 0));
  return Math.min(raw.questionCount, Math.round((best * raw.questionCount) / 100));
};

// 응시 문항 준비 상태. 1회차는 바로 READY. 2·3회차는 서버가 AI로 새 문항을 만드는 동안
// QUEUED / RUNNING이고, 실패하면 FAILED다.
export const QUESTION_STATUS = { READY: 'READY', FAILED: 'FAILED' };

// 퀴즈 응시 시작. 응시(attempt)를 만들고 attemptId를 발급한다.
// 제출하지 않은 응시가 있으면 서버가 그 응시를 그대로 돌려준다.
// 재응시 대기 중이면 409 QUIZ_RETRY_WAIT, 3회를 모두 쓰면 409 QUIZ_ATTEMPTS_EXHAUSTED.
// POST /handovers/{projectId}/quizzes/{quizSetId}/attempts
// 반환: { attemptId, attemptNo, status, generationJobId }
//   - status: 'READY'(문항 조회 가능) | 'QUEUED' | 'RUNNING' | 'FAILED'
//   - generationJobId: 2·3회차 문항 생성 작업 id ('quiz-12'). 1회차는 null
export async function startAttempt(projectId, quizSetId) {
  if (USE_MOCK) return { attemptId: mockQuizAttempt.attemptId, attemptNo: mockQuizAttempt.attempt, status: 'READY', generationJobId: null };
  const raw = await axiosClient.post(`/handovers/${projectId}/quizzes/${quizSetId}/attempts`, null, { skipErrorAlert: true });
  return {
    attemptId: raw.attemptId,
    attemptNo: raw.attemptNo,
    status: raw.status ?? QUESTION_STATUS.READY,
    generationJobId: raw.generationJobId ?? null,
  };
}

// 재응시 문항 생성 작업 상태 조회 (AI 작업 공통 API)
// GET /handovers/{projectId}/ai-jobs/{jobId}
// 반환: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED'
export async function getGenerationStatus(projectId, jobId) {
  const job = await axiosClient.get(`/handovers/${projectId}/ai-jobs/${jobId}`, { skipErrorAlert: true });
  return job.status;
}

// 실패한 문항 생성 작업 다시 시도. 응시 횟수는 더 쓰지 않는다.
// POST /handovers/{projectId}/ai-jobs/{jobId}/retries (202)
export function retryGeneration(projectId, jobId) {
  return axiosClient.post(`/handovers/${projectId}/ai-jobs/${jobId}/retries`, null, { skipErrorAlert: true });
}

// 응시 문항 조회. 정답과 해설은 포함하지 않는다.
// GET /handovers/{projectId}/quizzes/{quizSetId}/attempts/{attemptId}
// 반환: { teamName, passingScore, attemptNo, questions: [{ id, type, category, topicId, topicName, text, options? }] }
export async function getAttemptQuestions(projectId, quizSetId, attemptId) {
  if (USE_MOCK) return mockQuizSet;
  const [raw, teamName] = await Promise.all([
    axiosClient.get(`/handovers/${projectId}/quizzes/${quizSetId}/attempts/${attemptId}`, { skipErrorAlert: true }),
    getTeamName(projectId),
  ]);
  return {
    teamName,
    passingScore: raw.passingScore,
    attemptNo: raw.attemptNo,
    questions: raw.questions.map(normalizeQuestion),
  };
}

// 퀴즈 답안 제출. answers는 { [questionId]: 선택한 보기 index }
// 서버는 모든 문항의 답을 한 번에 받고, 제출 응답으로 채점 결과를 바로 준다.
// POST /handovers/{projectId}/quizzes/{quizSetId}/attempts/{attemptId}/submission
// 요청: { answers: [{ questionId, selectedOption }] }
// 반환: getAttemptResult와 같은 모양
export async function submitAttempt(projectId, quizSetId, attemptId, answers) {
  if (USE_MOCK) return getAttemptResult(projectId, quizSetId, attemptId);
  const body = {
    answers: Object.entries(answers).map(([questionId, selectedOption]) => ({
      questionId: Number(questionId),
      selectedOption,
    })),
  };
  // 제출 직후 결과 화면이 결과를 다시 조회하므로 팀 이름은 여기서 조회하지 않는다
  return normalizeResult(
    await axiosClient.post(`/handovers/${projectId}/quizzes/${quizSetId}/attempts/${attemptId}/submission`, body, { skipErrorAlert: true }),
    '',
  );
}

// 퀴즈 결과 및 해설 조회. 채점 결과 화면과 해설 화면이 같은 응답을 쓴다.
// GET /handovers/{projectId}/quizzes/{quizSetId}/attempts/{attemptId}/result
// 반환: {
//   teamName, passingScore, attempt, submittedAt, retakeAt, correctCount, totalCount, passed,
//   items: [{ questionId, type, topicId, topicName, correct, aiEvaluation }],   // 채점 결과 표
//   questions: [...getAttemptQuestions의 questions],                             // 해설: 문제 정의
//   grading: { [questionId]: { correct, answerIndex?, myIndex?, explanation } }, // 해설: 문항별 채점
//   weakAreas: [{ topicId, topicName, correct, total }],                         // 해설: 취약 영역 분석
//   versionId,                                                                   // 퀴즈를 만든 인수인계서 버전
//   retake: { remainingAttempts, isLatest, ongoingRound } | null,                // 결과 화면의 재응시 안내
// }
// - retakeAt이 null이면(통과) 재응시 영역을 숨긴다.
// - weakAreas의 순서와 영역별 문항 수(total)는 서버가 정해서 내려준다. (프론트에서 계산하지 않는다)
export async function getAttemptResult(projectId, quizSetId, attemptId) {
  if (USE_MOCK) {
    const { teamName, passingScore, questions } = mockQuizSet;
    const { attempt, submittedAt, retakeAt } = mockQuizAttempt;
    const correctCount = questions.filter((q) => mockQuizGrading[q.id].correct).length;
    return {
      teamName,
      passingScore,
      attempt,
      submittedAt,
      retakeAt,
      correctCount,
      totalCount: questions.length,
      passed: correctCount * 100 >= passingScore * questions.length,
      items: questions.map((q) => ({
        questionId: q.id,
        type: q.type,
        topicId: q.topicId,
        topicName: mockTopics[q.topicId],
        correct: mockQuizGrading[q.id].correct,
        aiEvaluation: mockQuizGrading[q.id].aiEvaluation,
      })),
      questions,
      grading: mockQuizGrading,
      weakAreas: mockQuizWeakAreas,
      versionId: null,
      retake: toRetake(mockQuizHistory, attempt),
    };
  }
  const [raw, teamName, history] = await Promise.all([
    axiosClient.get(`/handovers/${projectId}/quizzes/${quizSetId}/attempts/${attemptId}/result`, { skipErrorAlert: true }),
    getTeamName(projectId),
    // 재응시 안내에만 쓰므로 기록 조회가 실패해도 결과는 보여 준다
    getAttemptHistory(projectId, quizSetId).catch(() => null),
  ]);
  return { ...normalizeResult(raw, teamName), retake: toRetake(history, raw.attemptNo) };
}
