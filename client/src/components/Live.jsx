import { offlineVoice } from './offlineVoice.mjs'
import { learn, feedbackOptions, loadWeights } from './adaptive.mjs'
import vision from './vision.json'
import { connectPreview } from './preview.mjs'
import { createPortal } from 'react-dom'
import { pencil } from './ink.mjs'
import { slideReader } from './slideReader.mjs'
import { screenLocator } from './screenRegion.mjs'
import './Live.css'
import React, { useRef, useState, useEffect } from 'react'
import { api, getToken, getServerUrl, getTeamId } from '../api.js'
import { captions, capture } from './notes.mjs'
import { analyze, createLecture, setBoundaryModel, parseTranscript, cleanTitle } from './lecture.mjs'
import { styles, renderLecture, renderOverview, renderSection, renderClosing, renderDraft, DRAFT_LABEL, lectureSheet, videoLink, fit } from './lectureNotes.mjs'
import { topicOf, decorate } from './topics.mjs'

// The sentence-boundary model is loaded on demand. Until then rules are used.
let boundaryReady = null
function loadBoundary() {
  boundaryReady ||= import('./boundary.json')
    .then((m) => setBoundaryModel(m.default || m))
    .catch(() => {})
  return boundaryReady
}

const native = window.qcDesktop?.platform === 'win32' && window.qcDesktop.liveArm ? window.qcDesktop : null
let pending
async function getDesktopStream(voice) {
  if (!(await native.liveArm(voice))) throw Error('Another Live session is active.')
  return navigator.mediaDevices.getDisplayMedia({ video: true, audio: true, systemAudio: 'include' })
}
function release(stream) {
  stream?.getTracks().forEach((t) => t.stop())
}

export function LiveLauncher({ notebooks, open }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function launch() {
    setBusy(true)
    setError('')
    let stream, deadline
    const team = getTeamId(),
      token = getToken()
    try {
      const voice = native && (await api('/live/status', { retries: 0 }).catch(() => null))?.enabled
      if (native) stream = await getDesktopStream(!!voice)
      if (stream) deadline = setTimeout(() => release(stream), 15000)
      if (team !== getTeamId() || token !== getToken()) throw Error('Session changed.')
      const title = 'Lecture · ' + new Date().toLocaleString()
      const book = notebooks.find(
        (n) => n.title === 'Agram Live' && n.visibility === 'private' && n.access === 'owner',
      )
      const result = book
        ? await api('/notebooks/' + book.id + '/pages', { method: 'POST', body: { title } })
        : await api('/notebooks', {
            method: 'POST',
            body: { visibility: 'private', title: 'Agram Live', first_page: { title } },
          })
      const pageId = book ? result.id : result.first_page_id
      if (stream && !stream.active) throw Error('Screen sharing ended while opening the page.')
      const request = { pageId, voice, stream, team, token }
      pending = request
      setTimeout(() => {
        if (pending === request) {
          release(stream)
          pending = null
        }
      }, 12000)
      open(book?.id || result.id, pageId)
    } catch (e) {
      release(stream)
      setError(e.name === 'NotAllowedError' ? 'Sharing cancelled.' : e.message)
    } finally {
      clearTimeout(deadline)
      setBusy(false)
    }
  }
  return (
    <>
      <button
        className="btn"
        disabled={busy || !notebooks}
        title="Start a new private lecture page"
        onClick={launch}
      >
        {busy ? 'Opening…' : 'Agram Live'}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  )
}

const clockOf = (t) => [Math.floor(t / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':')
// The preview's plain text as headings ("12:04 · Topic"), the topic in progress, and points.
function previewNodes(text) {
  const out = []
  let box = null
  text.split('\n').forEach((raw, i) => {
    const line = raw.trim()
    if (!line) return
    const now = line.match(/^Now · (.*)$/)
    const head = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+·\s+(.*)$/)
    if (now) {
      box = { key: i, title: now[1], items: [] }
      out.push(box)
    } else if (head) {
      box = null
      out.push(
        <h4 key={i}>
          <time>{head[1]}</time>
          {head[2]}
        </h4>,
      )
    } else {
      const p = <p key={i}>{line.replace(/^[•·-]\s*/, '')}</p>
      if (box) box.items.push(p)
      else out.push(p)
    }
  })
  return out.map((x) =>
    x?.items ? (
      <div className="now" key={x.key}>
        <h4>Now · {x.title}</h4>
        {x.items}
      </div>
    ) : (
      x
    ),
  )
}
const PLACEHOLDER = 'Agram Live is following the lecture. The summary, topic list and key terms appear here when it ends.'
function previewText(nodes) {
  function plain(node) {
    if (node.type === 'text') return node.text
    if (node.type === 'toggle') return ''
    return (node.content || [])
      .map(plain)
      .join(node.type === 'lectureFlow' ? ' → ' : ['paragraph', 'heading'].includes(node.type) ? '' : '\n')
  }
  return nodes.map(plain).filter(Boolean).join('\n')
}

// Pages Agram Live may rename: still untitled, or named by Agram Live itself.
const CAPTION_STATUS = {
  launched: 'Live Captions · Opening',
  waiting: 'Live Captions · Turn on (Win+Ctrl+L)',
  ready: 'Live Captions · Listening',
  failed: 'Live Captions unavailable · Slides only',
}
const DEFAULT_TITLE = /^(?:|untitled|lecture · .*|lecture notes)$/i
export default function Live({ ed, onChange, pageId, userId, pageTitle = '', onTitle }) {
  // Name the page after the lecture, unless the person already named it.
  const autoTitle = useRef('')
  const currentTitle = useRef(pageTitle)
  currentTitle.current = pageTitle
  function nameLecture(name) {
    if (!onTitle || !name) return
    const title = name.replace(/\s+/g, ' ').trim().slice(0, 140)
    const now = (currentTitle.current || '').trim()
    if (!title || title === now) return
    if (!DEFAULT_TITLE.test(now) && now !== autoTitle.current) return
    autoTitle.current = title
    onTitle(title)
  }
  const [preview, setPreview] = useState('')
  const [showPreview, setShowPreview] = useState(false)
  useEffect(() => {
    if (!pending || String(pageId) !== String(pending.pageId)) return
    const timer = setInterval(() => {
      if (!pending || String(pageId) !== String(pending.pageId)) return clearInterval(timer)
      if (!ed.current?.editor?.isEditable) return
      clearInterval(timer)
      const request = pending
      pending = null
      if (request.team !== getTeamId() || request.token !== getToken()) return release(request.stream)
      if (request.stream) shareTab(!!request.voice, request.stream, true)
      else connect()
    }, 100)
    return () => clearInterval(timer)
  }, [pageId])

  const [phase, setPhase] = useState('idle')
  const [voice, setVoice] = useState(false)
  const [message, setMessage] = useState('')
  const [style, setStyle] = useState('Study guide')
  const [count, setCount] = useState(0)
  const [mixed, setMixed] = useState(() => {
    try {
      return localStorage.getItem('agram.live.language') === 'mixed'
    } catch {
      return false
    }
  })
  const [skipped, setSkipped] = useState(0)
  const [full, setFull] = useState(0)
  const [topicNow, setTopicNow] = useState('')
  const [topics, setTopics] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  // The notch's clock runs while a lecture is followed.
  useEffect(() => {
    if (!['voice', 'tab', 'finishing'].includes(phase)) return
    const started = Date.now() - elapsed * 1000
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [phase === 'idle' || phase === 'import']) // eslint-disable-line react-hooks/exhaustive-deps
  const [paste, setPaste] = useState('')
  const panel = useRef(null)
  const session = useRef(null)
  const history = useRef([])
  const changed = useRef(onChange)
  changed.current = onChange

  useEffect(() => {
    let mounted = true
    api('/live/status', { retries: 0 })
      .then((r) => {
        if (mounted) setVoice(r.enabled)
      })
      .catch(() => {})
    return () => {
      mounted = false
      const run = session.current
      session.current = null
      clearInterval(run?.timer)
      run?.release?.()
      run?.abort.abort()
      run?.stop?.()
    }
  }, [])

  const preferenceKey = 'agram.live.preferences.v1.' + [getServerUrl(), getTeamId(), userId].join('.')
  const weights = useRef(null)
  if (!weights.current) {
    try {
      weights.current = loadWeights(JSON.parse(localStorage.getItem(preferenceKey)))
    } catch {
      weights.current = loadWeights()
    }
  }
  const lastPlan = useRef(null)
  const [plan, setPlan] = useState('')
  const [feedback, setFeedback] = useState('')
  function respond(action) {
    if (action !== 'reset' && (!lastPlan.current || !Object.hasOwn(feedbackOptions, action))) return
    const reset = action === 'reset'
    weights.current = reset ? loadWeights() : learn(weights.current, lastPlan.current.features, action)
    let result = reset
      ? 'Preferences reset.'
      : feedbackOptions[action] + ' · Applied to future study guides and new copies.'
    try {
      if (reset) localStorage.removeItem(preferenceKey)
      else localStorage.setItem(preferenceKey, JSON.stringify(weights.current))
    } catch {
      result += ' Storage unavailable. This change lasts until you leave the page.'
    }
    setFeedback(result)
    if (session.current) {
      session.current.feedback = result
      session.current.publish()
    }
  }
  const controls = plan && style === 'Study guide' && (
    <div className="agram-feedback">
      <small>Adjust future notes · {plan}</small>
      <div>
        {Object.entries(feedbackOptions).map(([action, title]) => (
          <button key={action} type="button" onClick={() => respond(action)}>
            {title}
          </button>
        ))}
      </div>
      {feedback && <small role="status">{feedback}</small>}
    </div>
  )
  const preferences = () => ({
    weights: weights.current,
    observe: (value) => (lastPlan.current = value),
  })
  function editorOrThrow() {
    const editor = ed.current?.editor
    if (!editor?.isEditable) throw Error('The editor is unavailable. Try again when the page has loaded.')
    return editor
  }
  function insertAt(pos, content) {
    const editor = editorOrThrow()
    if (!content.length) return
    if (!editor.commands.insertContentAt(pos, content, { updateSelection: false }))
      throw Error('The editor is unavailable. Try again when the page has loaded.')
    changed.current(editor.getJSON())
  }
  function showPlan() {
    if (lastPlan.current) setPlan(lastPlan.current.focus)
  }
  // Notes for a whole lecture at once (import, paste, full transcript, another style).
  function append(cues, link, titles = {}) {
    const model = analyze(cues, { mixed, link, ...titles })
    if (model.title !== 'Lecture notes') nameLecture(model.title)
    setSkipped(model.skipped)
    if (!model.sentences.length && !model.slides.length) throw Error('No readable lecture text found.')
    const content = renderLecture(model, style, { preferences: preferences() })
    const editor = editorOrThrow()
    insertAt(editor.state.doc.content.size, content)
    showPlan()
    return model
  }

  function begin(mode) {
    if (panel.current) panel.current.dataset.latest = ''
    setPlan('')
    setFeedback('')
    lastPlan.current = null
    setPreview('')
    setShowPreview(false)
    history.current = []
    setCount(0)
    setSkipped(0)
    setFull(0)
    setTopicNow('')
    setTopics(0)
    setElapsed(0)
    setPhase(mode)
    setMessage('')
    const run = { buffer: [], abort: new AbortController(), lecture: createLecture({ mixed }), sections: 0 }
    session.current = run
    run.notes = ''
    loadBoundary()
    run.publish = () => {
      if (run.native)
        native.liveUpdate({
          notes: run.shown || '',
          topic: run.topicNow || '',
          topics: run.sections || 0,
          level: run.level || 0,
          status: run.status,
          canLearn: !!lastPlan.current,
          feedback: run.feedback,
        })
    }
    run.add = (cue) => {
      if (session.current !== run) return
      if (cue.link && !run.link) run.link = videoLink(cue.link)
      history.current.push(cue)
      run.buffer.push(cue)
      run.lecture.add(cue)
      setCount(history.current.length)
    }
    // A placeholder marks where the lecture overview goes. Its position follows edits.
    run.ensureAnchor = () => {
      if (run.anchor !== undefined) return
      const editor = editorOrThrow()
      run.anchor = editor.state.doc.content.size
      insertAt(run.anchor, [{ type: 'paragraph', content: [{ type: 'text', text: PLACEHOLDER, marks: [{ type: 'italic' }] }] }])
      run.track = ({ transaction }) => {
        if (!transaction.docChanged) return
        run.anchor = transaction.mapping.map(run.anchor, -1)
        if (run.draftAt !== undefined) run.draftAt = transaction.mapping.map(run.draftAt, -1)
      }
      editor.on('transaction', run.track)
    }
    run.context = () => ({ timed: true, link: run.link, cues: history.current })
    // The "In progress" block for the topic being taught, kept up to date in place.
    run.draftNode = () => {
      const editor = ed.current?.editor
      if (!editor || run.draftAt === undefined) return null
      const node = editor.state.doc.nodeAt(Math.min(run.draftAt, editor.state.doc.content.size))
      return node && node.textContent.includes(DRAFT_LABEL) ? node : null
    }
    run.clearDraft = () => {
      const node = run.draftNode()
      if (node) {
        const editor = ed.current.editor
        editor.commands.deleteRange({ from: run.draftAt, to: run.draftAt + node.nodeSize })
        changed.current(editor.getJSON())
      }
      run.draftAt = undefined
      run.draftKey = ''
    }
    run.writeDraft = (force = false) => {
      const draft = run.lecture.draft()
      if (!draft) return
      const key = draft.title + '|' + draft.points.map((p) => p.text).join('|')
      if (!force && (key === run.draftKey || (run.draftWritten && Date.now() - run.draftWritten < 8000))) return
      run.ensureAnchor()
      const editor = editorOrThrow()
      const content = [renderDraft(run.context(), draft)]
      const node = run.draftNode()
      if (node) {
        editor.commands.insertContentAt({ from: run.draftAt, to: run.draftAt + node.nodeSize }, content, { updateSelection: false })
        changed.current(editor.getJSON())
      } else {
        run.draftAt = editor.state.doc.content.size
        insertAt(run.draftAt, content)
      }
      run.draftKey = key
      run.draftWritten = Date.now()
    }
    // Write every topic that is now complete. With final=true, write the rest too.
    run.commit = (final = false) => {
      if (session.current !== run && !final) return
      const ready = run.lecture.take(final)
      if (ready.length) {
        run.ensureAnchor()
        run.clearDraft()
        const all = run.lecture.pending().concat(...run.lecture.sections.map((s) => s.sentences))
        run.topic = topicOf(all.map((s) => s.text).join(' ').slice(0, 40000), run.topic || 'general')
        const content = decorate(
          ready.flatMap((sec) => renderSection(run.context(), sec, style, { preferences: preferences() })),
          run.topic,
        )
        const editor = editorOrThrow()
        insertAt(editor.state.doc.content.size, fit(content, 400000))
        run.sections += ready.length
        setTopics(run.sections)
        showPlan()
        run.notes = (run.notes + '\n\n' + previewText(content.filter((n) => n.type !== 'toggle'))).trim().slice(-4000)
      }
      run.preview(ready.length > 0)
      if (!final) run.writeDraft(ready.length > 0)
    }
    run.preview = (force = false) => {
      // The draft re-reads the open topic; once every two seconds is plenty.
      if (!force && run.lastPreview && Date.now() - run.lastPreview < 2000) return
      run.lastPreview = Date.now()
      const draft = run.lecture.draft()
      run.topicNow = draft?.title || ''
      setTopicNow(run.topicNow)
      const now = draft
        ? '\n\nNow · ' + (draft.title || 'Listening') + '\n' + draft.points.map((p) => '• ' + p.text).join('\n')
        : ''
      const text = ((run.notes || '') + now).trim().slice(-4800)
      run.shown = text
      if (panel.current && phase !== 'import') panel.current.dataset.latest = text
      setPreview(text)
      run.publish()
    }
    run.flush = () => {
      if (session.current !== run) return
      run.buffer = []
      run.commit(false)
    }
    run.overview = () => {
      if (run.anchor === undefined) return
      const editor = editorOrThrow()
      const model = run.lecture.model(run.link, { pageTitle: run.pageTitle, screenTitle: run.screenTitle })
      setSkipped(model.skipped)
      nameLecture(model.title !== 'Lecture notes' ? model.title : '')
      const overview = decorate(renderOverview(model, style), run.topic || 'general')
      const at = Math.min(run.anchor, editor.state.doc.content.size)
      const node = editor.state.doc.nodeAt(at)
      if (node?.type.name === 'paragraph' && node.textContent === PLACEHOLDER) {
        editor.commands.insertContentAt({ from: at, to: at + node.nodeSize }, overview, { updateSelection: false })
        changed.current(editor.getJSON())
      } else insertAt(at, overview)
      insertAt(editor.state.doc.content.size, renderClosing(model, style, history.current))
    }
    run.finish = (msg) => {
      if (session.current !== run) return
      clearInterval(run.timer)
      run.release?.()
      try {
        run.commit(true)
        run.clearDraft()
        run.overview()
      } catch (e) {
        msg = e.message
      }
      if (run.track) ed.current?.editor?.off('transaction', run.track)
      session.current = null
      setPhase('idle')
      setMessage(
        msg ||
          (history.current.length
            ? run.sections === 1
              ? 'Finished · 1 topic. The summary is at the top of these notes.'
              : run.sections
                ? `Finished · ${run.sections} topics. The summary is at the top of these notes.`
                : 'Finished. Check the notes below.'
            : 'No readable text found. Try opening the video transcript or import a file.'),
      )
    }
    return run
  }

  function connect() {
    const run = begin('tab')
    setMessage('Click the Agram Live extension here, then click it on the lecture tab.')
    run.last = Date.now()
    run.timer = setInterval(() => {
      if (Date.now() - run.last > 130000) return run.finish()
      try {
        run.flush()
      } catch (e) {
        run.finish(e.message)
      }
    }, 4000)
  }
  useEffect(() => {
    const node = panel.current
    function receive(event) {
      const run = session.current
      if (!run || phase !== 'tab') return
      const cue = JSON.parse(event.detail)
      run.last = Date.now()
      if (cue.ready)
        return setMessage('Click the extension on your lecture tab within two minutes. CC can stay off.')
      if (cue.ended) return run.finish()
      if (typeof cue.pageTitle === 'string' && cue.pageTitle !== run.pageTitle) {
        run.pageTitle = cue.pageTitle.slice(0, 300)
        // The video's title names the page straight away; the overview refines it later.
        nameLecture(cleanTitle(run.pageTitle))
      }
      if (Array.isArray(cue.full)) {
        run.full = cue.full
          .filter((r) => Number.isFinite(r.time) && typeof r.text === 'string')
          .slice(0, 30000)
          .map((r) => ({ time: r.time, text: r.text.slice(0, 2000), source: cue.source || 'YouTube transcript', link: cue.link }))
        if (cue.link && !run.link) run.link = videoLink(cue.link)
        setFull(run.full.length)
        return
      }
      if (cue.heartbeat) {
        if (!run.lastText || Date.now() - run.lastText > 12000)
          setMessage(
            'Waiting for readable text. On YouTube, open Show transcript if available. Speech is not being transcribed.',
          )
        return
      }
      run.lastText = Date.now()
      setMessage(
        cue.source === 'Slide scan'
          ? 'Reading printed slides only · Check the text and numbers.'
          : (cue.source || 'Lecture') + ' · Adding notes as the lecture progresses.',
      )
      if (Number.isFinite(cue.time) && typeof cue.text === 'string' && cue.text.length <= 4000) {
        run.add(cue)
        if (!run.notes) run.preview()
        if (!run.draftWritten) {
          try {
            run.writeDraft(true)
          } catch (e) {
            run.finish(e.message)
          }
        }
      }
    }
    node.addEventListener('agram-cue', receive)
    return () => node.removeEventListener('agram-cue', receive)
  }, [phase])

  async function shareTab(withAudio, existing, desktopMode = !!native) {
    const run = begin('voice')
    const team = getTeamId(),
      token = getToken(),
      server = getServerUrl()
    let local
    async function upload(body, time) {
      if (session.current !== run || token !== getToken() || team !== getTeamId())
        throw Error('Session changed.')
      if (local) {
        try {
          const text = await local.read(body)
          if (session.current !== run || token !== getToken() || team !== getTeamId()) return
          if (text) run.add({ text, time, source: 'Agram Voice', experimental: true })
        } catch {
          if (session.current !== run) return
          run.status = 'Voice unavailable · Slides only'
          run.voiceFailed = true
          run.publish()
        }
        run.buffer.sort((a, b) => a.time - b.time)
        run.flush()
        return
      }
      const result = await fetch(server + '/api/live/notes', {
        method: 'POST',
        body,
        signal: run.abort.signal,
        headers: { Authorization: 'Bearer ' + token, 'X-Team': String(team) },
      })
      if (!result.ok) throw Error('Voice processing failed. Check the Agram server.')
      const { text } = await result.json()
      if (text) run.add({ text, time, source: 'Agram Voice' })
      run.buffer.sort((a, b) => a.time - b.time)
      run.flush()
    }
    try {
      const stream =
        existing ||
        (desktopMode
          ? await getDesktopStream(withAudio)
          : await navigator.mediaDevices.getDisplayMedia({
              video: { displaySurface: 'browser' },
              audio: withAudio,
              selfBrowserSurface: 'exclude',
              surfaceSwitching: 'exclude',
              monitorTypeSurfaces: 'exclude',
            }))
      if (desktopMode && !stream.getAudioTracks().length) withAudio = false
      if (
        session.current !== run ||
        (!desktopMode && stream.getVideoTracks()[0]?.getSettings().displaySurface !== 'browser') ||
        (withAudio && !stream.getAudioTracks().length)
      ) {
        stream.getTracks().forEach((t) => t.stop())
        return run.finish(
          withAudio ? 'Choose a browser tab with audio enabled.' : 'Choose a single browser tab.',
        )
      }
      const closeTracks = () => stream.getTracks().forEach((t) => t.stop())
      run.release = closeTracks
      stream.getTracks().forEach((t) =>
        t.addEventListener('ended', () => {
          if (!withAudio) return run.finish()
          if (session.current === run) setPhase('finishing')
        }),
      )
      const screen = document.createElement('video')
      screen.muted = true
      screen.srcObject = new MediaStream(stream.getVideoTracks())
      run.video = screen.srcObject
      const started = performance.now()
      let playbackReady = !desktopMode || !stream.getAudioTracks().length || withAudio
      let pendingText = ''
      function acceptText(value) {
        if (session.current !== run || !stream.active) return
        if (!playbackReady) {
          pendingText = value
          return
        }
        pendingText = ''
        run.add({
          time: Math.floor((performance.now() - started) / 1000),
          text: value,
          source: 'Slide scan',
          slide: true,
        })
        if (!withAudio) {
          try {
            run.flush()
          } catch (e) {
            run.finish(e.message)
          }
        }
      }
      // A shared screen or tab shows more than the lecture. Read only where it plays.
      const stopReader = slideReader(
        screen,
        acceptText,
        () => setMessage('Video text unavailable. Use a transcript or readable video source.'),
        vision,
        screenLocator(),
        (title) => {
          if (session.current !== run) return
          run.screenTitle = title
          nameLecture(cleanTitle(title))
        },
      )
      run.release = () => {
        stopReader()
        screen.srcObject = null
        closeTracks()
      }
      if (desktopMode) {
        const audio = stream.getAudioTracks().length > 0
        let context, monitor
        run.native = true
        run.status = audio
          ? withAudio
            ? 'Screen + playback · Transcribing'
            : 'Screen · Audio meter only'
          : 'Screen only · No playback audio'
        const stopPreview = connectPreview(native, run.video, respond)
        const detach = native.liveOnStop(() => {
          if (session.current === run) stopSession()
        })
        const cleanup = run.release
        run.release = () => {
          detach()
          local?.close()
          stopPreview()
          clearInterval(monitor)
          context?.close().catch(() => {})
          cleanup()
          native.liveEnd()
        }
        let captions
        const stopCaptions = native.liveOnVideo?.((msg) => {
          if (!captions || session.current !== run) return
          if (msg?.type === 'caption-status') {
            captions = msg.status
            run.status = CAPTION_STATUS[msg.status] || run.status
            run.publish()
          } else if (msg?.type === 'caption' && typeof msg.text === 'string' && msg.text.trim()) {
            captions = 'ready'
            run.add({
              text: msg.text.slice(0, 2000),
              time: Math.floor((performance.now() - started) / 1000),
              source: 'Windows Live Captions',
            })
            run.buffer.sort((a, b) => a.time - b.time)
            try {
              run.flush()
            } catch (e) {
              run.finish(e.message)
            }
          }
        })
        const releaseCaptions = run.release
        run.release = () => {
          stopCaptions?.()
          releaseCaptions()
        }
        const mode = await native.liveStart()
        if (!mode || session.current !== run) return run.finish('Unable to open the desktop notch.')
        if (mode === 'captions') {
          captions = 'waiting'
          run.status = CAPTION_STATUS.waiting
        }
        if (mode === 'local' && audio && !withAudio) {
          local = offlineVoice()
          withAudio = true
          run.status = 'English beta · Waiting'
        }
        run.publish()
        if (audio) {
          try {
            context = new AudioContext()
            const meter = context.createAnalyser()
            context.createMediaStreamSource(stream).connect(meter)
            const samples = new Float32Array(meter.fftSize)
            monitor = setInterval(() => {
              meter.getFloatTimeDomainData(samples)
              const active = samples.some((v) => Math.abs(v) > 0.003)
              if (active) {
                playbackReady = true
                if (pendingText) acceptText(pendingText)
              }
              run.level = Math.min(1, Math.sqrt(samples.reduce((v, x) => v + x * x, 0) / samples.length) * 10)
              if (captions)
                run.status = captions === 'ready' ? (active ? 'Live Captions · Listening' : 'Live Captions · Waiting for audio') : CAPTION_STATUS[captions] || run.status
              else if (!run.voiceFailed)
                run.status = withAudio
                  ? local
                    ? active
                      ? 'English beta · Listening'
                      : 'English beta · Waiting'
                    : 'Transcribing'
                  : (active ? 'Playback detected' : 'Waiting for audio') + ' · Slides only'
              run.publish()
            }, 180)
          } catch {
            playbackReady = true
            run.status = withAudio ? 'Voice · Meter unavailable' : 'Slides only · Audio meter unavailable'
            run.publish()
          }
        }
      }
      screen.play().catch(() => {
        if (session.current === run) {
          if (withAudio) setMessage('Reading audio only. Slide scanning unavailable.')
          else run.finish('Cannot read this video.')
        }
      })
      if (!withAudio) {
        setMessage(
          desktopMode
            ? run.status
            : 'Reading printed text from the selected tab on this device. Audio is off.',
        )
        run.stop = () => run.finish()
        return
      }
      setMessage(
        local
          ? 'English voice beta runs locally. Verify every note.'
          : 'Reading this tab locally and sending audio to your Agram server.',
      )
      run.stop = capture(stream, upload, () => run.finish(), run.finish)
    } catch {
      run.finish('Sharing cancelled or unavailable.')
    }
  }

  // Whole-lecture notes from a file, a pasted transcript or the full video transcript.
  async function whole(getCues, link, titles) {
    begin('import')
    setMessage('Reading the lecture…')
    await new Promise((r) => setTimeout(r, 30))
    try {
      await loadBoundary()
      const cues = await getCues()
      if (!cues.length) throw Error('Choose a valid SRT, WebVTT or plain text transcript.')
      history.current = cues
      setCount(cues.length)
      const model = append(cues, link, titles)
      session.current = null
      setPhase('idle')
      const n = model.sections.length
      setMessage(n === 1 ? 'Done · 1 topic. Scroll down to read.' : `Done · ${n} topics. Scroll down to read.`)
    } catch (e) {
      session.current = null
      setPhase('idle')
      setMessage(e.message)
    }
  }
  function load(file) {
    if (!file) return
    whole(async () => {
      if (file.size > 3000000) throw Error('Choose a transcript under 3 MB.')
      const data = await file.text()
      return /\.(?:vtt|srt)$/i.test(file.name) ? captions(data) : parseTranscript(data)
    })
  }
  function useFull() {
    const run = session.current
    const cues = run?.full
    const link = run?.link
    if (!cues?.length) return
    run.release?.()
    clearInterval(run.timer)
    session.current = null
    whole(async () => cues, link, { pageTitle: run?.pageTitle })
  }

  function stopSession() {
    const run = session.current
    if (run?.stop) {
      setPhase('finishing')
      run.stop()
    } else run?.finish()
  }
  return (
    <section ref={panel} data-live-waiting={phase === 'tab' ? 'yes' : undefined} className="agram-live">
      {!native &&
        ['voice', 'tab', 'finishing'].includes(phase) &&
        createPortal(
          <div className="agram-notch" role="region" aria-label="Agram Live">
            <button className="agram-notch-main" aria-expanded={showPreview} onClick={() => setShowPreview(!showPreview)}>
              <span className="agram-orb" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="agram-notch-label">
                <strong>Agram Live</strong>
                <small>
                  {phase === 'finishing' ? (
                    'Finishing…'
                  ) : topicNow ? (
                    <>
                      <b>Now · </b>
                      {topicNow}
                    </>
                  ) : count ? (
                    `${count} captions read`
                  ) : (
                    'Waiting for the lecture'
                  )}
                </small>
              </span>
              {topics > 0 && <span className="agram-count">{topics === 1 ? '1 topic' : `${topics} topics`}</span>}
              <time>{clockOf(elapsed)}</time>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="m4 6 4 4 4-4" />
              </svg>
            </button>
            <button className="agram-notch-stop" aria-label="Stop and finish notes" title="Stop and finish notes" disabled={phase === 'finishing'} onClick={stopSession} />
            {showPreview && (
              <aside className="agram-side">
                <header>
                  <span>Live notes</span>
                  <button aria-label="Close preview" onClick={() => setShowPreview(false)}>
                    ×
                  </button>
                </header>
                {session.current?.video && (
                  <video
                    aria-label="Live lecture"
                    muted
                    autoPlay
                    playsInline
                    ref={(el) => {
                      if (el) el.srcObject = session.current?.video || null
                    }}
                  />
                )}
                <div className="agram-side-notes">{preview ? previewNodes(preview) : <p className="empty">Notes appear here as the lecture goes on.</p>}</div>
              </aside>
            )}
          </div>,
          document.body,
        )}
      <div className="agram-intro">
        <span aria-hidden="true" className="agram-pencil" dangerouslySetInnerHTML={{ __html: pencil }} />
        <div>
          <div className="agram-title">
            Agram <span>Live</span>
          </div>
          <small>Watch your lecture. Your notes will appear right here.</small>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
        <select
          className="btn sm"
          aria-label="Note style"
          value={style}
          disabled={phase !== 'idle'}
          onChange={(e) => setStyle(e.target.value)}
        >
          {styles.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {phase === 'idle' ? (
          <>
            {native && (
              <button className="btn sm agram-start" onClick={() => shareTab(voice)}>
                Agram Live
              </button>
            )}
            {!native && (
              <button className="btn sm agram-start" onClick={connect}>
                Connect tab
              </button>
            )}
            <label className="btn sm">
              Import transcript
              <input
                hidden
                type="file"
                accept=".vtt,.srt,.txt,.text"
                onChange={(e) => {
                  load(e.target.files[0])
                  e.target.value = ''
                }}
              />
            </label>
            {!native && (
              <button className="btn sm" onClick={() => shareTab(false)}>
                Scan slides
              </button>
            )}
            {!native && voice && (
              <button className="btn sm" onClick={() => shareTab(true)}>
                Share audio + screen
              </button>
            )}
            {count > 0 && (
              <button
                className="btn sm"
                onClick={() => {
                  const link = document.createElement('a')
                  const model = analyze(history.current, { mixed, link: history.current.find((c) => c.link)?.link })
                  link.href = URL.createObjectURL(
                    new Blob([lectureSheet(model, style, { preferences: { weights: weights.current } })], {
                      type: 'text/html',
                    }),
                  )
                  link.download = 'Agram-' + style.replace(/\s+/g, '-').toLowerCase() + '.html'
                  link.click()
                  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
                }}
              >
                Download study guide
              </button>
            )}
            {count > 0 && (
              <button
                className="btn sm"
                onClick={() => {
                  try {
                    append(history.current, history.current.find((c) => c.link)?.link)
                    setMessage('Added another version below.')
                  } catch (e) {
                    setMessage(e.message)
                  }
                }}
              >
                Append as {style}
              </button>
            )}
          </>
        ) : (
          <button className="btn sm" disabled={['finishing', 'import'].includes(phase)} onClick={stopSession}>
            {phase === 'finishing' ? 'Finishing…' : 'Stop & finish'}
          </button>
        )}
      </div>
      {phase === 'tab' && full > 0 && (
        <div className="agram-full">
          <small>{`The whole transcript is available (${full} lines).`}</small>
          <button className="btn sm agram-start" type="button" onClick={useFull}>
            Make notes for the whole video now
          </button>
        </div>
      )}
      {phase === 'idle' && (
        <details className="agram-paste">
          <summary>Paste a transcript</summary>
          <textarea
            aria-label="Lecture transcript"
            value={paste}
            rows={6}
            placeholder={'Paste the transcript here. Timestamps such as 0:00 or 12:04 are kept.'}
            onChange={(e) => setPaste(e.target.value)}
          />
          <button
            className="btn sm agram-start"
            type="button"
            disabled={!paste.trim()}
            onClick={() => {
              const value = paste
              setPaste('')
              whole(async () => parseTranscript(value))
            }}
          >
            Make notes
          </button>
        </details>
      )}
      {controls}
      <details style={{ marginTop: 12 }}>
        <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 650 }}>
          Settings · {mixed ? 'Mix of languages' : 'English'}
        </summary>
        <p className="hint">
          Your choices update numeric preferences on this device. No lecture text is stored for training.
        </p>
        <button className="btn sm" type="button" onClick={() => respond('reset')}>
          Reset note preferences
        </button>
        <label>
          Note language{' '}
          <select
            className="btn sm"
            value={mixed ? 'mixed' : 'en'}
            disabled={phase !== 'idle'}
            onChange={(e) => {
              setMixed(e.target.value === 'mixed')
              try {
                localStorage.setItem('agram.live.language', e.target.value)
              } catch {}
            }}
          >
            <option value="en">English</option>
            <option value="mixed">Mix of languages</option>
          </select>
        </label>
        <p className="hint">
          English uses a limited Hindi glossary. Mixed notes keep the original words. Changes apply to the
          next session or copy.
        </p>
      </details>
      {skipped > 0 && (
        <p role="alert">
          {skipped} passages needed translation. Choose Mix of languages and append another copy to include
          them.
        </p>
      )}
      <p className="hint" role="status">
        {message ||
          'CC can stay off. Connect the extension to follow a transcript or scan readable slides. You can also import SRT, VTT or TXT.'}
      </p>
      <small className="hint">
        Only share with permission. Notes are visible to everyone with access to this notebook.
      </small>
    </section>
  )
}
