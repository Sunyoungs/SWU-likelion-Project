import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import HandoverCreate from './HandoverCreate';
import HandoverGenerating from './HandoverGenerating';
import HandoverDraft from './HandoverDraft';
import { ApiError, createHandoverApi } from '../api/handoverCreateApi';
import { sectionsToValues, valuesToSections } from './draftMapper';

const DRAFT_SECTIONS = 6;

const PUBLISH_ERROR = {
  400: '후임자 이름과 이메일을 다시 확인해 주세요.',
  401: '로그인이 만료되었어요. 다시 로그인해 주세요.',
  403: '이 인수인계서의 전임자만 후임자를 등록하고 공개할 수 있어요.',
  404: '인수인계서를 찾을 수 없어요.',
  409: '다른 곳에서 내용이 바뀌었거나 이미 처리된 상태예요. 새로고침 후 다시 시도해 주세요.',
};

export default function HandoverFlow({
  organizationId,
  accessToken,
  currentMemberId,
  onPublished,
  onSaveDraft,
}) {
  const api = useMemo(() => createHandoverApi(accessToken), [accessToken]);

  const [phase, setPhase] = useState('form');
  const [project, setProject] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [aiDraft, setAiDraft] = useState(null);
  const [progress, setProgress] = useState({ done: 0, drafted: 0 });
  const [genError, setGenError] = useState(false);

  const alive = useRef(true);
  /** email -> 참여 코드. 공개 승인을 재시도해도 중복 등록되지 않게 해요. */
  const invited = useRef(new Map());
  const uploadedHere = useRef(new Set());
  const published = useRef(false);
  /**
   * 서버가 마지막으로 준 초안. revision은 저장할 때마다 바뀌므로 state가 아닌 ref로 들고 있어요.
   * { taskId, documentId, versionId, revision, title, sections }
   */
  const doc = useRef(null);
  const confirmationId = useRef(null);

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

      // 1) 인터뷰 확정 → confirmationId (초안 생성에 필수). 재시도 시 다시 호출하지 않아요.
      if (!confirmationId.current) {
        const sessionId = snap?.interviewSessionId ?? snap?.sessions?.[0]?.sessionId; // TODO: HandoverCreate가 넘겨주는 키에 맞추세요
        confirmationId.current = snap?.confirmationId ?? null;
        if (!confirmationId.current && sessionId) {
          try {
            confirmationId.current = (await api.confirmInterview(projectId, sessionId))?.confirmationId ?? null;
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 409)) throw e; // 이미 확정된 세션이면 계속 진행
          }
        }
      }

      // 2) AI 초안 생성 (⚠ 백엔드 미구현: 404/405/501)
      const generated = await api.generateDocument(projectId, taskId);
      updateProgress({ done: 2 });

      // 3) 초안 조회 → sections[] 를 화면 입력값으로 변환
      const d = await api.getDraft(projectId, taskId, generated.versionId);
      doc.current = {
        taskId,
        documentId: d.documentId,
        versionId: d.versionId,
        revision: d.revision,
        title: d.title,
        sections: d.sections ?? [],
      };
      updateProgress({ done: 3, drafted: DRAFT_SECTIONS });

      if (!alive.current) return;
      setAiDraft(sectionsToValues(d.sections));
      updateProgress({ done: 4 });
      setPhase('draft');
    } catch (err) {
      if (!alive.current) return;
      if ([404, 405, 501].includes(err?.status)) {
        // 초안 생성 API 구현 전: 사용자가 쓴 내용으로 초안 화면만 열어요. (doc.current 없음 → 공개 불가)
        setAiDraft({});
        setPhase('draft');
        return;
      }
      setGenError(true);
    }
  }, [api]);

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

  // roleName은 초대 API 필수값이에요. 입력받는 필드가 없으면 프로젝트의 역할명을 써요.
  const successors = (snapshot?.successors ?? [])
    .filter((s) => s.email.trim())
    .map((s) => ({
      email: s.email.trim(),
      name: s.name.trim(),
      roleName: (s.roleName ?? project?.roleName ?? snapshot?.roleName ?? '').trim(),
    }));

  const uploadNewFiles = async (projectId, files) => {
    const taskId = snapshot?.tasks?.[0]?.taskId;
    if (!taskId) return;
    const uploaded = snapshot?.uploadedFiles ?? uploadedHere.current;
    for (const f of files ?? []) {
      if (uploaded.has(f)) continue;
      await api.uploadAttachment(projectId, taskId, f);
      uploaded.add(f);
    }
  };

  const saveDraft = async (values, files) => {
    const projectId = project.projectId ?? project.id;
    await uploadNewFiles(projectId, files);

    // 공개된 버전은 수정할 수 없어요(409). 공개 후엔 PUT을 보내지 않아요.
    if (doc.current && !published.current) {
      const d = doc.current;
      const res = await api.updateDraft(projectId, d.taskId, d.versionId, {
        revision: d.revision,
        title: d.title,
        sections: valuesToSections(values, d.sections),
      });
      // 저장할 때마다 revision이 올라가므로 응답 값으로 갱신 (공개 expectedVersion에도 사용)
      doc.current = {
        ...d,
        revision: res.revision,
        title: res.title ?? d.title,
        sections: res.sections ?? d.sections,
      };
    }
    await onSaveDraft?.(projectId, values, files);
  };

  const publish = async (values, files) => {
    const projectId = project.projectId ?? project.id;

    if (!doc.current && !published.current) {
      throw new Error('AI 초안이 아직 만들어지지 않아 공개할 수 없어요. 초안 생성 후 다시 시도해 주세요.');
    }

    try {
      await saveDraft(values, files);

      // 후임자 등록 (한 명씩, 아직 등록되지 않은 사람만). 이메일은 발송되지 않으므로 코드를 따로 전달해야 해요.
      const pending = successors.filter((s) => !invited.current.has(s.email));
      if (pending.length > 0) {
        await api.createInvitations(projectId, pending, (email, code) => invited.current.set(email, code));
      }

      if (!published.current) {
        const d = doc.current;
        await api.publishDocumentVersion(projectId, d.documentId, d.versionId, d.revision);
        published.current = true;
      }
    } catch (err) {
      if (err instanceof ApiError) {
        throw new Error(PUBLISH_ERROR[err.status] ?? err.message ?? '공개하지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
      throw new Error('네트워크 연결을 확인한 뒤 다시 시도해 주세요.');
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
          organizationId={organizationId}
          accessToken={accessToken}
          currentMemberId={currentMemberId}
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