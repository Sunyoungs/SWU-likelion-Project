import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import styles from './App.module.css';

import Layout from "./components/Layout";
import Login from './pages/Login';
import Signup from './pages/Signup';
import HandoverList from './pages/HandoverList';
import HandoverFlow from './pages/HandoverFlow';
import TaskCreate from './pages/TaskCreate';
import Interview from './pages/Interview';
import DocumentViewer from './pages/DocumentViewer';
import QuizList from './pages/QuizList';
import QuizSession from './pages/QuizSession';
import QuizResult from './pages/QuizResult';
import QuizExplanation from './pages/QuizExplanation';
import QnA from './pages/QnA';
import Mypage from './pages/Mypage';
import Loading from './pages/Loading';
import Notifications from './pages/Notifications';
import QnACreate from './pages/QnACreate';
import QnADetail from './pages/QnADetail';
import NotFound from './pages/NotFound';
import DocumentVersions from './pages/DocumentVersions';
import HandoverStatus from './pages/HandoverStatus';

function App() {
  return (
    <BrowserRouter>
      <div className={styles.appWrapper}>
        <Routes>
          <Route path="/" element={<Login />} />
          <Route path="/login" element={<Login />} />
          <Route path="/join" element={<Signup />} />
          <Route path="/loading" element={<Loading />} />
          <Route element={<Layout />}>
            <Route path="/handovers" element={<HandoverList />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="mypage" element={<Mypage />} />
            <Route
              path="/handovers/create"
              element={
                <HandoverFlow
                  organizationId={process.env.REACT_APP_ORGANIZATION_ID}
                  currentMemberId={process.env.REACT_APP_MEMBER_ID}
                />
              }
            />
            <Route path="handovers/:projectId">
              <Route index element={<Navigate to="documents" replace />} />
              <Route path="tasks/create" element={<TaskCreate />} />
              <Route path="tasks/:taskId/interviews" element={<Interview />} />
              <Route path="documents" element={<DocumentViewer />} />
              <Route path="documents/versions" element={<DocumentVersions />} />
              <Route path="status" element={<HandoverStatus />} />
              <Route path="questions" element={<QnA />} />
              <Route path="questions/create" element={<QnACreate />} />
              <Route path="questions/:threadId" element={<QnADetail />} />
              <Route path="questions/:threadId/edit" element={<QnACreate />} />
              <Route path="quizzes" element={<QuizList />} />
              <Route path="quizzes/:quizSetId/attempts" element={<QuizSession />} />
              <Route path="quizzes/:quizSetId/attempts/:attemptId" element={<QuizResult />} />
              <Route path="quizzes/:quizSetId/attempts/:attemptId/explanations" element={<QuizExplanation />} /> 
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}

export default App;
