import { Navigate, Route, Routes } from 'react-router-dom';
import { Board } from './routes/Board';
import { randomSlug } from './slug';

export function App() {
  return (
    <Routes>
      <Route path="/b/:slug" element={<Board />} />
      <Route path="*" element={<Navigate to={`/b/${randomSlug()}`} replace />} />
    </Routes>
  );
}
