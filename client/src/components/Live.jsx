import { offlineVoice } from './offlineVoice.mjs'
import { learn, feedbackOptions, loadWeights } from './adaptive.mjs'
import vision from './vision.json'
import { connectPreview } from './preview.mjs'
import { createPortal } from 'react-dom'
import { pencil } from './ink.mjs'
import { slideReader } from './slideReader.mjs'
import './Live.css'
import React, { useRef, useState, useEffect } from 'react'
import { api, getToken, getServerUrl, getTeamId } from '../api.js'
import { sections, captions, capture, styles, studySheet } from './notes.mjs'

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

export default function Live({ ed, onChange, pageId, userId }) {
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
  function append(cues, seen) {
    let pendingPlan
    const content = sections(cues, style, seen, mixed, (n) => setSkipped((old) => (seen ? old + n : n)), {
      weights: weights.current,
      observe: (value) => (pendingPlan = value),
    })
    if (!content.length) return
    if (cues.some((c) => c.experimental) && !seen?.has('\0localVoiceBeta')) {
      seen?.add('\0localVoiceBeta')
      content.unshift({
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Experimental English transcription · Check all notes against the lecture.',
            marks: [{ type: 'bold' }],
          },
        ],
      })
    }
    const editor = ed.current?.editor
    if (
      !editor?.isEditable ||
      !editor.commands.insertContentAt(editor.state.doc.content.size, content, { updateSelection: false })
    )
      throw Error('The editor is unavailable. Try again when the page has loaded.')
    changed.current(editor.getJSON())
    if (pendingPlan) {
      lastPlan.current = pendingPlan
      setPlan(pendingPlan.focus)
    }
    if (session.current) {
      const run = session.current
      run.notes = (run.notes + '\n\n' + previewText(content)).trim().slice(-4800)
      if (panel.current && phase !== 'import') panel.current.dataset.latest = run.notes
      setPreview(run.notes)
      run.publish()
    }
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
    setPhase(mode)
    setMessage('')
    const run = { seen: new Set(), buffer: [], abort: new AbortController() }
    session.current = run
    run.notes = ''
    run.publish = () => {
      if (run.native)
        native.liveUpdate({
          notes: run.notes,
          level: run.level || 0,
          status: run.status,
          canLearn: !!lastPlan.current,
          feedback: run.feedback,
        })
    }
    run.add = (cue) => {
      if (session.current !== run) return
      history.current.push(cue)
      run.buffer.push(cue)
      setCount(history.current.length)
    }
    run.flush = () => {
      if (session.current !== run) return
      append(run.buffer, run.seen)
      run.buffer = []
    }
    run.finish = (msg) => {
      if (session.current !== run) return
      clearInterval(run.timer)
      run.release?.()
      try {
        run.flush()
      } catch (e) {
        msg = e.message
      }
      session.current = null
      setPhase('idle')
      setMessage(
        msg ||
          (history.current.length
            ? 'Finished. Check the notes below.'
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
        if (
          !run.notes &&
          (cue.slide || /[.!?।]$/.test(cue.text) || cue.text.trim().split(/\s+/).length >= 6)
        ) {
          try {
            run.flush()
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
      const stopReader = slideReader(
        screen,
        acceptText,
        () => setMessage('Video text unavailable. Use a transcript or readable video source.'),
        vision,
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
        const mode = await native.liveStart()
        if (!mode || session.current !== run) return run.finish('Unable to open the desktop notch.')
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
              if (!run.voiceFailed)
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

  async function load(file) {
    if (!file) return
    const run = begin('import')
    try {
      if (file.size > 200000) throw Error('Split the file into sections under 200 KB.')
      const data = await file.text()
      const cues = /\.txt$/i.test(file.name)
        ? data
            .split(/\n+/)
            .filter(Boolean)
            .map((text) => ({ text, time: 0 }))
        : captions(data)
      if (!cues.length) throw Error('Choose a valid SRT, WebVTT or plain text transcript.')
      cues.forEach(run.add)
      run.finish()
    } catch (e) {
      run.finish(e.message)
    }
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
          <div className="agram-notch">
            <i />
            <button aria-expanded={showPreview} onClick={() => setShowPreview(!showPreview)}>
              Agram Live · {phase === 'finishing' ? 'Finishing' : count + ' cues'}
            </button>
            {showPreview && (
              <aside className="agram-side">
                {' '}
                <strong>Live notes</strong>
                {session.current?.video && (
                  <video
                    aria-label="Live lecture"
                    muted
                    autoPlay
                    playsInline
                    style={{ display: 'block', width: '100%', borderRadius: 10, marginTop: 10 }}
                    ref={(el) => {
                      if (el) el.srcObject = session.current?.video || null
                    }}
                  />
                )}
                <p>{preview || 'Waiting for lecture content…'}</p>
              </aside>
            )}
            <button disabled={phase === 'finishing'} onClick={stopSession}>
              Stop
            </button>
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
                accept=".vtt,.srt,.txt"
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
                  link.href = URL.createObjectURL(
                    new Blob([studySheet(history.current, mixed, { weights: weights.current })], {
                      type: 'text/html',
                    }),
                  )
                  link.download = 'Agram-study-guide.html'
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
                    append(history.current)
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
