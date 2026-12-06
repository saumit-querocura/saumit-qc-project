import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export function useThreadUnread({ conversationId, teamId, subscribe, connected }) {
  const [state, setState] = useState({ rows:[], next:null, loading:false, error:false, moreError:false });
  const rev = useRef(0);
  const timer = useRef(null);
  const shown = useRef(15);
  const request = useCallback(async (before = null) => {
    const ticket = ++rev.current;
    setState(s => ({...s, loading:true, moreError:false}));
    const path = `/conversations/${conversationId}/unread-replies`;
    const fetchPage = cursor => api(path + (cursor ? `?before=${cursor}` : ''), {teamId,retries:0});
    try {
      const pages = [await fetchPage(before)];
      if (!before) while (pages.at(-1)?.next && pages.length * 15 < shown.current && ticket === rev.current) {
        pages.push(await fetchPage(pages.at(-1).next));
      }
      if (ticket !== rev.current) return;
      if (pages.some(page=>!Array.isArray(page.threads))) throw new Error('Missing unread data');
      const rows = pages.flatMap(page=>page.threads);
      setState(s => {
        const merged = before ? [...new Map([...s.rows, ...rows].map(r=>[r.root_id,r])).values()] : rows;
        if (before) shown.current = Math.max(shown.current, merged.length);
        return { rows:merged,next:pages.at(-1).next,loading:false,error:false,moreError:false };
      });
    } catch {
      if (ticket === rev.current) setState(s => before
        ? {...s,loading:false,moreError:true}
        : {rows:[],next:null,loading:false,error:true,moreError:false});
    }
  }, [conversationId,teamId]);
  useEffect(() => {
    request();
    window.addEventListener('focus', requestOnFocus);
    const unsub = subscribe(({type,payload})=>{
      if (payload?.conversation_id !== conversationId || !['thread:changed','thread:read','message:deleted'].includes(type)) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(()=>request(),100);
    });
    function requestOnFocus() { request(); }
    return () => { rev.current++; clearTimeout(timer.current); unsub(); window.removeEventListener('focus', requestOnFocus); };
  }, [conversationId, request, subscribe, connected]);
  return {...state,refresh:request};
}
