import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useLiveEvents } from './live.jsx';
import { EndpointFormModal } from '../components/EndpointFormModal.jsx';

const EndpointsContext = createContext(null);

/** Endpoint list shared by the sidebar and dashboard, plus the global "New endpoint" modal. */
export function EndpointsProvider({ children }) {
  const [endpoints, setEndpoints] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const timer = useRef();

  const refresh = useCallback(async () => {
    try {
      const d = await api('/api/endpoints');
      setEndpoints(d.endpoints); setError('');
    } catch (err) { setError(err.message); setEndpoints((e) => e ?? []); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Stats change as events arrive: refresh, but at most every 2s
  useLiveEvents(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(refresh, 2000);
  });

  const value = { endpoints, error, refresh, openCreate: () => setCreating(true) };
  return (
    <EndpointsContext.Provider value={value}>
      {children}
      {creating && (
        <EndpointFormModal
          onClose={() => setCreating(false)}
          onSaved={(ep) => { setCreating(false); refresh(); navigate(`/endpoints/${ep.id}`); }}
        />
      )}
    </EndpointsContext.Provider>
  );
}

export const useEndpoints = () => useContext(EndpointsContext);
