import { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { pendingTemplate } from './pendingTemplate.js';
import { welcomePending } from './WelcomeQuestions.jsx';

/**
 * Opens a notebook template that came through its link (/t/<key>) once the workspace is ready and the
 * welcome questions are answered. It keeps offering it until the person makes the notebook or cancels.
 */
export default function TemplateOpener() {
  const { me, route, setRoute } = useStore();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const again = () => setTick((n) => n + 1);
    window.addEventListener('agram:welcome-done', again);
    return () => window.removeEventListener('agram:welcome-done', again);
  }, []);
  useEffect(() => {
    const key = pendingTemplate();
    if (!key || !me?.id || welcomePending(me) || route.template === key) return;
    setRoute({ view: 'notebooks', template: key });
  }, [me, route.template, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
