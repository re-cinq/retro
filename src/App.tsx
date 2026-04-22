import { Navigate, Route, Routes } from 'react-router-dom';
import { Board } from './routes/Board';

export function App() {
  return (
    <Routes>
      <Route path="/b/:slug" element={<Board />} />
      <Route path="*" element={<Navigate to={`/b/${randomSlug()}`} replace />} />
    </Routes>
  );
}

function randomSlug(): string {
  return Math.random().toString(36).slice(2, 10);
}
