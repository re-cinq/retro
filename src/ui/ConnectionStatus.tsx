import { useEffect, useState } from 'react';

// Simple online/offline indicator driven by navigator.onLine. When offline,
// users can keep typing — y-indexeddb accepts writes — and y-webrtc will
// reconnect once the browser reports back online.
export function ConnectionStatus() {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  if (online) return null;
  return (
    <span className="connection-status-offline" data-testid="offline-indicator" role="status">
      Offline — changes will sync when you reconnect
    </span>
  );
}
