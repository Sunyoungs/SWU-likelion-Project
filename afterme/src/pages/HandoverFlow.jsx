import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import HandoverCreate from './HandoverCreate';
import HandoverGenerating from './HandoverGenerating';
import HandoverDraft from './HandoverDraft';
import { ApiError, createHandoverApi } from '../api/handoverCreateApi';
import { saveInviteCode } from '../utils/inviteCodeStore';
import { inviteSendErrorMessage } from '../utils/inviteFlow';

const DRAFT_SECTIONS = 6;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PUBLISH_ERROR = {
  400: '후임자 이름과 이메일을 다시 확인해 주세요.',
  401: '로그인이 만료되었어요. 다시 로그인해 주세요.',
  403: '이 인수인계서의 전임자만 후임자를 등록할 수 있어요.',
  404: '인수인계서를 찾을 수 없어요.',
  409: '현재 상태와 충돌해서 처리하지 못했어요. 새로고침 후 다시 시도해 주세요.',
};

// 조직 ID는 HandoverCreate가 GET /users/me/organizations 로 찾고,
// 전임자는 요청자로 서버가 자동 등록해서 조직·멤버 ID를 넘기지 않아요.
export default function HandoverFlow({
  accessToken,
  onPublished,
  onSaveDraft,
}) {
  const api = useMemo(() => createHandoverApi(accessToken), [accessToken]);

  const [phase, setPhase] = useState('form');
  const [project, setProject] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [aiDraft, setAiDraft] = useState(null);
  const [docMeta, setDocMetaState] = useState({ documentId: null, versionId: null });
  const docMetaRef = useRef(docMeta);
  const setDocMeta = useCallback((next) => {
    docMetaRef.current = next;
    setDocMetaState(next);
  }, []);
  const [progress, setProgress] = useState({ done: 0, drafted: 0 });
  const [genError, setGenError] = useState(false);

  const alive = useRef(true);
  const invited = useRef(new Map());
  /* 초안 화면에서 올린 파일 (File → 첨부 id). snapshot.uploadedFiles가 없을 때만 사용 */
  const uploadedHere = useRef(new Map());
  const published = useRef(false);
  /* 퀴즈 생성 요청: 공개된 versionId, 재시도에도 같은 키, 요청 성공 여부 */
  const publishedVersionId = useRef(null);
  const quizKey = useRef(null);
  const quizRequested = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const generate = useCallback(async (proj, snap) => {
    setGenError(false);
    setProgress({ done: 0, drafted: 0 });
    setPhase('generating');

    const updateProgress = (p) => {
      if (alive.current) setProgress((prev) => ({ ...prev, ...p }));
    };

    try {
      const projectId = proj.projectId ?? proj.id;
      let taskId = snap?.tasks?.[0]?.taskId;
      if (!taskId) {
        const tasks = await api.getTasks(projectId);
        taskId = tasks[0]?.taskId ?? tasks[0]?.id;
      }

      updateProgress({ done: 1 });
      const generated = await api.generateDocument(projectId, taskId);
      updateProgress({ done: 2 });

      for (let i = 1; i <= DRAFT_SECTIONS; i += 1) {
        await wait(120);
        updateProgress({ drafted: i });
      }
      updateProgress({ done: 3 });

      // 작업 결과의 documentVersionId로 초안을 조회해 documentId·revision·섹션을 받아요.
      const { versionId } = generated;
      if (!versionId) throw new Error('초안 버전을 찾지 못했어요.');
      const res = await api.getDraft(projectId, taskId, versionId);
      const meta = {
        documentId: res.documentId,
        versionId: res.versionId,
        taskId,
        revision: res.revision, // 수정·공개 때 expectedVersion
        title: res.title || proj.title || '',
        sections: res.sections, // 수정 때 전체를 다시 보내야 해요 (빠지면 삭제)
      };

      if (!alive.current) return;
      setDocMeta(meta);
      setAiDraft(res.draft);
      updateProgress({ done: 4 });
      await wait(300);
      if (alive.current) setPhase('draft');
    } catch {
      if (alive.current) setGenError(true);
    }
  }, [api, setDocMeta]);

  const handleCreated = (data, snap) => {
    setSnapshot(snap);
    Object.entries(snap?.invitedCodes ?? {}).forEach(([email, code]) => invited.current.set(email, code));

    if (project) {
      setPhase('draft');
      return;
    }
    setProject(data);
    generate(data, snap);
  };

  const successors = (snapshot?.successors ?? [])
    .filter((s) => s.email.trim())
    .map((s) => ({ email: s.email.trim(), name: s.name.trim() }));

  /* 초안 화면 '참고 자료'의 파일을 첫 번째 업무에 올리고, 지금 남아 있는 파일 전체의 첨부 id를 돌려줘요.
     - 1~4단계에서 이미 올린 파일(snapshot.uploadedFiles: File → id)은 다시 올리지 않아요.
     - 후임자는 공개본 섹션에 연결된 첨부만 볼 수 있어서, 이 id 목록을 참고 자료 섹션에 연결해요.
     업무 정보가 없으면 null (서버의 기존 연결을 그대로 둬요) */
  const syncFiles = async (projectId, files) => {
    const taskId = snapshot?.tasks?.[0]?.taskId;
    if (!taskId) return null;
    const uploaded = snapshot?.uploadedFiles ?? uploadedHere.current;
    for (const f of files ?? []) {
      if (uploaded.has(f)) continue;
      const res = await api.uploadAttachment(projectId, taskId, f);
      uploaded.set(f, res?.id ?? null);
    }
    return (files ?? []).map((f) => uploaded.get(f)).filter(Boolean);
  };

  const saveDraft = async (values, files) => {
    const projectId = project.projectId ?? project.id;
    const referenceAttachmentIds = await syncFiles(projectId, files);
    // 이미 공개한 버전은 수정 요청을 다시 보내지 않아요. (공개 후 수정은 새 버전으로 만들어야 해요)
    // PATCH .../documents/{documentId}/versions/{versionId} 는 마지막으로 받은 revision을 보내야 해요(다르면 409).
    const meta = docMetaRef.current;
    if (meta.documentId && meta.versionId && !published.current) {
      const saved = await api.saveDraft(projectId, meta.documentId, meta.versionId, {
        expectedVersion: meta.revision,
        title: meta.title || project.title || '인수인계서',
        values,
        prevSections: meta.sections,
        referenceAttachmentIds,
      });
      setDocMeta({ ...meta, revision: saved.revision, sections: saved.sections });
    }
    await onSaveDraft?.(projectId, values, files);
  };

  const publish = async (values, files) => {
    const projectId = project.projectId ?? project.id;

    try {
      await saveDraft(values, files);
      const pending = successors.filter((s) => !invited.current.has(s.email));
      if (pending.length > 0) {
        try {
          await api.createInvitations(
            projectId,
            pending,
            (email, code, info) => {
              invited.current.set(email, code);
              saveInviteCode(projectId, email, code, info?.expiresAt); // 목록의 '후임자 초대하기' 모달에서 다시 보여 줘요
            },
            project.roleName
          );
        } catch (err) {
          // 이미 참여 · 완료된 인수인계 · 전임자 이메일 등 초대 오류는 그 이유를 그대로 보여 줘요
          throw Object.assign(new Error(inviteSendErrorMessage(err)), { inviteError: true });
        }
      }

      // expectedVersion: 초안의 revision (바로 위 저장으로 갱신된 값)
      const meta = docMetaRef.current;
      if (meta.documentId && meta.versionId && !published.current) {
        const res = await api.publishDocumentVersion(projectId, meta.documentId, meta.versionId, meta.revision);
        published.current = true;
        publishedVersionId.current = res?.publishedVersionId ?? meta.versionId;
      }
    } catch (err) {
      if (err?.inviteError) throw err; // 위에서 만든 초대 오류 문구
      if (err instanceof ApiError) {
        throw new Error(PUBLISH_ERROR[err.status] ?? err.message ?? '공개하지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
      throw new Error('네트워크 연결을 확인한 뒤 다시 시도해 주세요.');
    }

    // 퀴즈 생성: 공개 API는 퀴즈를 자동으로 만들지 않아서, 공개 성공 직후 공개된 versionId로 요청해요.
    // 실패해도 공개는 이미 끝났으므로, 안내만 띄우고 화면에 남겨 둬요.
    // 다시 '공개'를 누르면 공개는 건너뛰고 같은 키로 퀴즈 생성만 다시 요청해요.
    if (published.current && publishedVersionId.current && !quizRequested.current) {
      quizKey.current = quizKey.current ?? api.newIdempotencyKey();
      try {
        await api.requestQuizGeneration(projectId, publishedVersionId.current, quizKey.current);
        quizRequested.current = true;
      } catch {
        throw new Error('인수인계서는 공개됐지만 퀴즈 생성 요청에 실패했어요. 한 번 더 눌러 다시 요청해 주세요.');
      }
    }

    onPublished?.(
      project,
      successors.map((s) => ({ ...s, code: invited.current.get(s.email) }))
    );
  };

  return (
    <>
      <div hidden={phase !== 'form'}>
        <HandoverCreate
          accessToken={accessToken}
          createdProject={project}
          onCreated={handleCreated}
        />
      </div>

      {phase === 'generating' && (
        <HandoverGenerating
          progress={progress}
          interviewCount={snapshot.answeredCount}
          fileCount={snapshot.files.length}
          total={DRAFT_SECTIONS}
          error={genError}
          onRetry={() => generate(project, snapshot)}
        />
      )}

      {snapshot && aiDraft && (
        <div hidden={phase !== 'draft'}>
          <HandoverDraft
            snapshot={snapshot}
            aiDraft={aiDraft}
            successors={successors}
            onBack={() => setPhase('form')}
            onSave={saveDraft}
            onPublish={publish}
          />
        </div>
      )}
    </>
  );
}
