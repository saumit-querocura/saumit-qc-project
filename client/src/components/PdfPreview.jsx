import { useEffect, useRef, useState } from 'react';
import { AnnotationMode, getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerURL from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { Icon } from './ui.jsx';

GlobalWorkerOptions.workerSrc = workerURL;

export default function PdfPreview({ bytes }) {
  const canvas = useRef(null);
  const [document, setDocument] = useState(null);
  const [number, setNumber] = useState(1);
  const [drawn, setDrawn] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const handle = getDocument({
      data: new Uint8Array(bytes.slice(0)), stopAtErrors:true, enableXfa:false,
      useWasm:false, isOffscreenCanvasSupported:false, maxImageSize:12_000_000,
      useWorkerFetch:false, useSystemFonts:true,
    });
    handle.promise.then(doc => { if (active) setDocument(doc); }, () => { if (active) setFailed(true); });
    return () => { active = false; handle.destroy().catch(() => {}); };
  }, [bytes]);

  useEffect(() => {
    if (!document) return;
    let active = true, render;
    (async () => {
      const page = await document.getPage(number);
      if (!active || !canvas.current) return;
      const base = page.getViewport({scale:1});
      if (!base.width || !base.height) throw Error('Invalid page size.');
      const view = page.getViewport({scale:Math.min(2.1, 1700 / base.width, 2200 / base.height)});
      const output = canvas.current;
      output.width = Math.ceil(view.width);
      output.height = Math.ceil(view.height);
      render = page.render({canvas:output, viewport:view, annotationMode:AnnotationMode.DISABLE, background:'#fff'});
      await render.promise;
      if (active) setDrawn(number);
    })().catch(() => { if (active) setFailed(true); });
    return () => { active = false; render?.cancel(); };
  }, [document, number]);

  if (failed) return <p className="file-preview-note" role="alert">This PDF could not be previewed. Download it to open it in another app.</p>;
  return <section className="pdf-preview" aria-label="PDF preview">
    {!document ? <p className="file-preview-note" role="status">Preparing PDF…</p> : <>
      <div className="pdf-preview-pager">
        <button type="button" className="icon-btn" aria-label="Previous page" disabled={number <= 1} onClick={()=>setNumber(n=>n-1)}><Icon name="left" size={19} /></button>
        <span role="status">Page {number} of {document.numPages}</span>
        <button type="button" className="icon-btn" aria-label="Next page" disabled={number >= document.numPages} onClick={()=>setNumber(n=>n+1)}><Icon name="chevron" size={19} /></button>
      </div>
      <div className="pdf-preview-paper" role="region" tabIndex={0} aria-label="PDF page viewer">
        {drawn !== number && <p className="file-preview-note" role="status">Rendering page…</p>}
        <canvas ref={canvas} role="img" aria-label={`PDF page ${number}`} style={{display:drawn === number ? 'block' : 'none'}} />
      </div>
    </>}
  </section>;
}
