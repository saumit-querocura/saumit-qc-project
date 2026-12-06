import { Component, lazy, Suspense, useEffect, useState } from 'react';
import { downloadFile, fetchAttachment } from '../api.js';
import { Icon, Modal } from './ui.jsx';
import { BINARY_LIMIT, TEXT_LIMIT, previewCells, previewKind, readPreview } from './file-preview.js';
import './file-preview.css';

const PdfPreview = lazy(() => import('./PdfPreview.jsx'));
class PreviewBoundary extends Component {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    return this.state.failed ? <p className="file-preview-note" role="alert">The PDF viewer isn’t available. You can still download the file.</p> : this.props.children;
  }
}

const pending = { status:'loading' };
export const fmtSize = b => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;

export function FilePreview({ file, teamId, onClose }) {
  const kind = previewKind(file);
  const [state, setState] = useState(pending);
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const binary = kind?.type === 'image' || kind?.type === 'pdf';
  const tooLarge = binary && file.size > BINARY_LIMIT;
  useEffect(() => {
    if (!kind || tooLarge) return;
    const controller = new AbortController();
    let url;
    setState(pending);
    (async () => {
      try {
        const result = await readPreview(await fetchAttachment(file.id, {teamId, signal:controller.signal}), binary ? BINARY_LIMIT : TEXT_LIMIT);
        if (controller.signal.aborted) return;
        if (binary && result.limited) { setState({status:'large'}); return; }
        if (kind.type === 'image') {
          url = URL.createObjectURL(new Blob([result.blob], { type:kind.mime }));
          setState({status:'ready',url});
        } else if (kind.type === 'pdf') {
          const bytes = await result.blob.arrayBuffer();
          if (!controller.signal.aborted) setState({status:'ready',bytes});
        } else {
          const text = (await result.blob.text()).replace(/^\uFEFF/, '');
          if (controller.signal.aborted) return;
          setState({ status:'ready', text, limited:result.limited, table:kind.type === 'table' ? previewCells(text,kind.delimiter) : null });
        }
      } catch (error) {
        if (!controller.signal.aborted) setState({status:[403,404,410].includes(error.status) ? 'unavailable' : 'error'});
      }
    })();
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [file.id, teamId, kind?.type, kind?.mime, kind?.delimiter, binary, tooLarge, attempt]);
  const mayDownload = state.status !== 'unavailable';
  return <Modal title="File preview" onClose={onClose} trapFocus className="file-preview-dialog"
    footer={<>
      {downloadError && <span role="alert">Could not download the file. Try again.</span>}
      <button type="button" className="btn primary" disabled={downloading || !mayDownload} onClick={async () => {
        setDownloading(true); setDownloadError(false);
        try { await downloadFile(file, {teamId}); }
        catch { setDownloadError(true); }
        finally { setDownloading(false); }
      }}><Icon name="download" size={16} />{downloading ? 'Downloading…' : 'Download file'}</button>
    </>}>
    <header className="file-preview-header"><span className="file-preview-mark"><Icon name="file" size={22} /></span><div>
      <strong>{file.name}</strong><small>{fmtSize(file.size)}</small>
    </div></header>
    {!kind ? <p className="file-preview-note">Preview isn’t available for this file type. Download it to open it in another app.</p> :
      tooLarge || state.status === 'large' ? <p className="file-preview-note">This file is too large to preview. You can still download it.</p> :
      state.status === 'unavailable' ? <p className="file-preview-note" role="alert">This file is no longer available to you.</p> :
      state.status === 'error' ? <div className="file-preview-note" role="alert">Could not load a preview. <button type="button" className="btn sm" onClick={()=>setAttempt(a=>a+1)}>Try again</button></div> :
      state.status === 'image-error' ? <p className="file-preview-note">This image could not be displayed. You can still download it.</p> :
      state.status === 'loading' ? <p className="file-preview-note" role="status">Loading preview…</p> :
      state.url ? <div className="file-preview-image"><img src={state.url} alt={file.name} onError={()=>setState({status:'image-error'})} /></div> :
      state.bytes ? <PreviewBoundary><Suspense fallback={<p className="file-preview-note" role="status">Preparing PDF…</p>}><PdfPreview bytes={state.bytes} /></Suspense></PreviewBoundary> :
      <>
        {state.table ? <div className="file-preview-table" role="region" tabIndex={0} aria-label="Spreadsheet preview">
          {state.table.rows.length ? <table aria-label="File contents"><tbody>{state.table.rows.map((row,i)=><tr key={i}>
            <th scope="row" aria-label={`Row ${i+1}`}>{i+1}</th>{row.map((cell,j)=><td key={j}>{cell}</td>)}
          </tr>)}</tbody></table> : <p className="file-preview-note">This table is empty.</p>}
        </div> : <pre className="file-preview-text" tabIndex={0} aria-label="Text preview">{state.text || 'This file is empty.'}</pre>}
        {(state.limited || state.table?.limited) && <small className="file-preview-limit">Showing the beginning of the file. Download to see the rest.</small>}
      </>}
  </Modal>;
}
