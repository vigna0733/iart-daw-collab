import { createClip, isCommitted, snapTick, ticksPerBar, ticksPerGrid, validateClip } from '@iart/shared';
import type { Clip, InstrumentRef, MixerState, PlaybackSnapshot, TrackEffects } from '@iart/shared';
import { inferBarHarmony } from '../drawboard/harmony';
import { ArrowUpFromLine, AudioLines, ChevronDown, CircleHelp, FolderClosed, LockKeyhole, Minus, Music2, PanelBottom, Plus, Share2, Trash2, Waves } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { encodeShare } from '../share/share';
import { buildAuditionSnapshot } from './audition';
import type { ArrangementPageProps, ArrangementTrack, EditorTransport, PlaybackPosition, Timing } from './contracts';
import { ChannelStrip } from './ChannelStrip';
import { hasDraftChanges, instrumentName, positionLabel, projectBars, visibleClips } from './project-view';
import { Timeline } from './Timeline';
import type { Selection } from './Timeline';
import { Transport } from './Transport';
import './arrangement.css';

const zoomLevels = [75, 100, 125, 150, 175, 200];

/** Editor label follows the injection switch in `main.tsx` (FR-1). */
const EDITOR_LABEL =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('editor') === 'pianoroll'
    ? '钢琴窗'
    : '画谱板';

export function ArrangementPage({ room, audio, PianoRoll, allowShare, initialError }: ArrangementPageProps & {
  allowShare?: boolean;
  initialError?: string;
}) {
  const subscribe = useCallback((listener: () => void) => room.subscribe(listener), [room]);
  const read = useCallback(() => room.getProject(), [room]);
  const project = useSyncExternalStore(subscribe, read, read);
  const [selection, setSelection] = useState<Selection | undefined>(() => {
    const track = room.getProject().tracks[0];
    return track ? { trackId: track.id, clipId: visibleClips(track)[0]?.id } : undefined;
  });
  const [position, setPosition] = useState<PlaybackPosition>({ tick: 0, state: 'stopped' });
  /** Editor audition playhead; kept separate from the main transport (v2.7). */
  const [auditionPosition, setAuditionPosition] = useState<PlaybackPosition>({ tick: 0, state: 'stopped' });
  const auditioningRef = useRef(false);
  const [zoomIndex, setZoomIndex] = useState(1);
  const [editorOpen, setEditorOpen] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [committing, setCommitting] = useState(false);
  /** True while the editor is auditioning the current clip (not the room snapshot). */
  const [auditioning, setAuditioning] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean; link?: string } | undefined>(
    initialError ? { text: initialError, error: true } : undefined
  );
  const activeSnapshot = useRef<PlaybackSnapshot | null>(null);
  const liveMix = useRef(new Map<string, Partial<Pick<MixerState, 'pan' | 'volume'>>>());
  /** Per-track save chain so two fast strokes cannot land out of order (v2 D3). */
  const clipSaves = useRef(new Map<string, Promise<void>>());
  const playRequest = useRef<symbol | undefined>(undefined);
  const commitPending = useRef(false);
  /** Refs for the document-level Space handler (v2.13). */
  const editorMountedRef = useRef(false);
  const playPauseRef = useRef<() => void>(() => {});
  const track = project.tracks.find((candidate) => candidate.id === selection?.trackId);
  const clip = track && visibleClips(track).find((candidate) => candidate.id === selection?.clipId);
  editorMountedRef.current = editorOpen && Boolean(track && clip);
  const bars = projectBars(project);
  const timing: Timing = { bpm: project.bpm, timeSignature: project.timeSignature, grid: project.grid, ppq: project.ppq, key: project.key, rhythm: project.rhythm, loopBars: project.loopBars };
  const barTicks = ticksPerBar(timing.timeSignature, timing.ppq);
  // Playback is a local listening action: read-only members may play too, and
  // another member's round never locks the main transport (v2.9 / v2.10).
  const canPlay = true;

  async function shareClip() {
    if (!track || !clip?.notes.length || committing) return;
    const url = new URL(window.location.href);
    try {
      url.searchParams.set('song', encodeShare({ clip, trackName: track.name, instrument: track.instrument, timing: project }));
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : '无法生成分享链接。', error: true });
      return;
    }
    try {
      await navigator.clipboard.writeText(url.href);
      setNotice({ text: '分享链接已复制。' });
    } catch {
      setNotice({ text: '无法访问剪贴板，请手动复制分享链接。', link: url.href });
    }
  }

  useEffect(() => {
    function applyMix(snapshot: PlaybackSnapshot, trackId: string) {
      const entry = snapshot.tracks.find((track) => track.trackId === trackId);
      if (!entry) return;
      const mixer = room.getProject().tracks.find((track) => track.id === trackId)?.mixer ?? entry.mixer;
      audio.setTrackMix(trackId, { ...mixer, ...liveMix.current.get(trackId) });
    }

    const unsubscribe = audio.onPosition((next) => {
      // The editor's audition drives the same engine, but it must not move the
      // main transport: otherwise the workbench looks like it is playing and a
      // later "resume" would replay the audition snapshot.
      if (auditioningRef.current) {
        setAuditionPosition(next);
        if (next.state === 'stopped') {
          auditioningRef.current = false;
          setAuditioning(false);
        }
        return;
      }
      if (next.state === 'stopped') {
        setAuditioning(false);
      }
      if (next.state === 'stopped' && activeSnapshot.current) {
        const snapshot = activeSnapshot.current;
        activeSnapshot.current = null;
        liveMix.current.clear();
        if (room.playback?.getState()?.snapshot.id === snapshot.id) {
          // Tell the server this client's own round ended; failures only leave a
          // stale record on the server and must not disturb local transport.
          void room.playback.transition('stop', snapshot.id, 0).catch(() => undefined);
        }
      }
      setPosition(next);
    });
    const unsubscribeLive = room.playback?.subscribeLive((message) => {
      const snapshot = activeSnapshot.current;
      if (!snapshot || snapshot.id !== message.snapshotId) return;
      liveMix.current.set(message.trackId, {
        ...liveMix.current.get(message.trackId),
        ...(message.pan !== undefined ? { pan: message.pan } : {}),
        ...(message.volume !== undefined ? { volume: message.volume } : {}),
      });
      applyMix(snapshot, message.trackId);
    });
    return () => {
      playRequest.current = undefined;
      activeSnapshot.current = null;
      liveMix.current.clear();
      unsubscribe();
      unsubscribeLive?.();
      audio.stop();
    };
  }, [audio, room]);

  // v2.13: with no clip editor mounted, Space toggles the main playback. When
  // the editor is open it owns Space for its own audition (DrawBoard handler).
  useEffect(() => {
    function onSpaceKey(event: KeyboardEvent) {
      if (event.code !== 'Space' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target.isContentEditable) return;
      }
      if (editorMountedRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      playPauseRef.current();
    }
    document.addEventListener('keydown', onSpaceKey, true);
    return () => { document.removeEventListener('keydown', onSpaceKey, true); };
  }, []);

  function report(error: unknown) {
    setNotice({ text: error instanceof Error ? error.message : '操作失败，请重试。', error: true });
  }

  async function run(operation: () => Promise<void>) {
    setNotice(undefined);
    try { await operation(); } catch (error) { report(error); }
  }

  async function playPause() {
    if (playRequest.current || !canPlay) return;
    if (commitPending.current) {
      setNotice({ text: '音轨正在提交，等提交完成再播放。' });
      return;
    }
    const request = Symbol();
    playRequest.current = request;
    setRequesting(true);
    let activatingAudio = false;
    try {
      setNotice(undefined);
      if (auditioningRef.current) {
        auditioningRef.current = false;
        audio.stop();
      }
      setAuditioning(false);
      const activeId = activeSnapshot.current?.id;
      if (position.state === 'playing') {
        audio.pause();
        if (activeId) {
          // Best effort: the local transport is authoritative for this client.
          void room.playback?.transition('pause', activeId, position.tick).catch(() => undefined);
        }
        return;
      }
      await audio.unlock();
      if (playRequest.current !== request) return;
      let startTick = position.tick;
      if (position.state === 'stopped' || !activeId) {
        // No usable snapshot (fresh start, or the engine was used for an
        // audition since): always ask for a new one so stale audio never plays.
        const snapshot = await room.requestPlayback(startTick);
        if (playRequest.current !== request) return;
        if (!snapshot.tracks.some((entry) => entry.content.clips.some((item) => item.notes.length > 0))) {
          setNotice({ text: '请先提交包含音符的音轨。' });
          return;
        }
        audio.loadSnapshot(snapshot);
        activeSnapshot.current = snapshot;
        startTick = snapshot.startTick;
      } else {
        // Resume this client's own round; never wait on the server for it.
        if (activeId) {
          void room.playback?.transition('resume', activeId, startTick).catch(() => undefined);
        }
        if (playRequest.current !== request || activeSnapshot.current?.id !== activeId) return;
      }
      activatingAudio = true;
      await audio.play(startTick);
      if (project.tracks.some((item) => item.draft && hasDraftChanges(item))) {
        // Playback is snapshot-based: uncommitted edits stay out of this round.
        setNotice({ text: '本轮播放使用已提交版本；草稿改动未包含，可在编辑面试听。' });
      }
    } catch (error) {
      if (playRequest.current === request) {
        if (activatingAudio) audio.stop();
        report(error);
      }
    } finally {
      if (playRequest.current === request) {
        playRequest.current = undefined;
        setRequesting(false);
      }
    }
  }
  playPauseRef.current = playPause;

  /**
   * Snapshot for the editor's audition: the whole project as it would play now,
   * but the edited track carries the live clip (drafts included). See
   * `audition.ts`; it never touches the room state.
   */
  function auditionSnapshot(target: ArrangementTrack, source: Clip): PlaybackSnapshot {
    return buildAuditionSnapshot(room.getProject(), target.id, source);
  }

  async function auditionPlay() {
    if (!track || !clip) return;
    try {
      setNotice(undefined);
      await audio.unlock();
      // loadSnapshot emits a stopped position first; flag the audition only
      // afterwards so that stop still reaches the main transport.
      audio.loadSnapshot(auditionSnapshot(track, clip));
      activeSnapshot.current = null;
      liveMix.current.clear();
      auditioningRef.current = true;
      setAuditioning(true);
      setAuditionPosition({ tick: 0, state: 'playing' });
      await audio.play(0);
    } catch (error) {
      auditioningRef.current = false;
      setAuditioning(false);
      report(error);
    }
  }

  function auditionStart() {
    // Resume the paused audition instead of restarting from zero (Space toggles).
    if (auditioningRef.current && auditionPosition.state === 'paused') {
      void audio.play(auditionPosition.tick);
      return;
    }
    void auditionPlay();
  }

  function auditionPause() {
    if (auditionPosition.state === 'playing') {
      audio.pause();
    } else {
      void audio.play(auditionPosition.tick);
    }
  }

  function auditionStop() {
    auditioningRef.current = false;
    setAuditioning(false);
    setAuditionPosition({ tick: 0, state: 'stopped' });
    audio.stop();
  }

  async function commit() {
    if (!track?.canEdit || commitPending.current) return;
    commitPending.current = true;
    setCommitting(true);
    try {
      setNotice(undefined);
      const committed = await room.commitTrack(track.id);
      setNotice({ text: `${track.name} 已提交 · V${committed.revision}` });
    } catch (error) {
      report(error);
    } finally {
      commitPending.current = false;
      setCommitting(false);
    }
  }

  function choose(next: Selection) {
    setSelection(next);
    if (next.clipId) setEditorOpen(true);
  }

  function createNewClip(target: ArrangementTrack, requestedTick?: number) {
    if (!target.canEdit) return;
    void run(async () => {
      const clips = visibleClips(target);
      const step = ticksPerGrid(timing.ppq, timing.grid);
      const requested = snapTick(requestedTick ?? position.tick, step);
      const occupied = clips.some((item) => item.start <= requested && item.start + item.duration > requested);
      if (occupied && requestedTick !== undefined) return;
      const start = occupied ? snapTick(Math.max(...clips.map((item) => item.start + item.duration)), step, 'ceil') : requested;
      const boundary = Math.min(...clips.filter((item) => item.start > start).map((item) => item.start));
      const duration = snapTick(Math.min(Math.max(barTicks, step), boundary - start), step, 'floor');
      if (duration < step) throw new Error('当前网格位置没有足够空间创建片段。');
      const next = createClip({ name: `片段 ${String(clips.length + 1).padStart(2, '0')}`, start, duration });
      await room.saveClip(target.id, next);
      choose({ trackId: target.id, clipId: next.id });
    });
  }

  function updateClip(target: ArrangementTrack, next: Clip) {
    if (!target.canEdit) return;
    // The piano roll edits notes directly, so the draw board's saved gestures
    // would go stale; drop them and let the board derive a line instead.
    const cleaned: Clip = EDITOR_LABEL === '钢琴窗' ? { ...next, strokes: undefined } : next;
    const result = validateClip(cleaned, timing);
    if (!result.ok) {
      const issue = result.errors[0];
      setNotice({ text: issue ? `片段校验失败（${issue.path} · ${issue.code}）` : '片段校验失败。', error: true });
      return;
    }
    // The draw board emits one change per stroke; chain saves per track so the
    // collaboration layer sees them in drawing order instead of racing.
    const previous = clipSaves.current.get(target.id) ?? Promise.resolve();
    const task = previous.then(() => room.saveClip(target.id, cleaned));
    const guarded = task.catch(() => undefined);
    clipSaves.current.set(target.id, guarded);
    void task
      .then(() => setNotice(undefined))
      .catch((error: unknown) => report(error))
      .finally(() => {
        if (clipSaves.current.get(target.id) === guarded) {
          clipSaves.current.delete(target.id);
        }
      });
  }

  function changeMix(trackId: string, patch: Partial<MixerState>) {
    void run(async () => {
      await room.updateTrackSettings(trackId, patch);
      if (room.playback) return;
      const snapshot = activeSnapshot.current;
      if (!snapshot) return;
      const current = room.getProject().tracks;
      // Push the full mixer state; the engine owns global solo/mute audibility.
      for (const entry of snapshot.tracks) {
        const mixer = current.find((item) => item.id === entry.trackId)?.mixer;
        if (!mixer) continue;
        audio.setTrackMix(entry.trackId, {
          volume: mixer.volume,
          pan: mixer.pan,
          muted: mixer.muted,
          soloed: mixer.soloed
        });
      }
    });
  }

  function changeInstrument(trackId: string, instrument: InstrumentRef) {
    void run(async () => {
      await room.updateTrackSettings(trackId, { instrument });
      // The engine only knows committed snapshot tracks; a draft picks up the
      // new sound on the next playback request.
      if (!room.playback && activeSnapshot.current?.tracks.some((entry) => entry.trackId === trackId)) {
        await audio.setTrackInstrument(trackId, instrument);
      }
    });
  }

  function changeEffects(trackId: string, effects: TrackEffects) {
    void run(async () => {
      await room.updateTrackSettings(trackId, { effects });
      if (!room.playback && activeSnapshot.current?.tracks.some((entry) => entry.trackId === trackId)) {
        audio.setTrackEffects(trackId, effects);
      }
    });
  }

  function changeTiming(next: Timing) {
    if (project.canEditTiming) void run(() => room.setTiming(next));
  }

  function addTrack() {
    void run(async () => {
      const trackId = await room.addTrack();
      choose({ trackId });
      setEditorOpen(true);
    });
  }

  function removeSelected() {
    if (!track?.canEdit) return;
    void run(async () => {
      if (clip) {
        await room.removeClip(track.id, clip.id);
        choose({ trackId: track.id });
      } else if (window.confirm(`删除「${track.name}」及其片段？`)) {
        await room.removeTrack(track.id);
        setSelection(undefined);
      }
    });
  }

  function previewNote(pitch: number, velocity: number) {
    if (!track) return;
    // The instrument lets the engine audition a draft track (not in the
    // playback snapshot yet) with its own sound instead of the default synth.
    void run(() => audio.previewNote(track.id, pitch, velocity, track.instrument));
  }

  const editable = track?.canEdit ?? false;
  // v2.18: infer the bar-by-bar chords from the other committed tracks so the
  // random generator can re-harmonise its phrases against the actual vamp.
  // Memoised on the arrangement (not the playhead tick) to keep playback cheap.
  const harmony = useMemo(
    () => clip && track
      ? inferBarHarmony(project.tracks, track.id, clip, { key: project.key, timeSignature: timing.timeSignature, ppq: timing.ppq })
      : undefined,
    [project.tracks, project.key, project.timeSignature, project.ppq, track?.id, clip?.start, clip?.duration]
  );
  const pianoRollProps = clip && track ? { clip, timing, color: track.color, onPreview: previewNote, instrument: track.instrument, harmony } : null;
  // The editor keeps its own audition transport: it plays the clip being edited
  // (draft notes included) through the same engine as the main transport, so a
  // draw can be heard without committing. It is local to this client and is
  // never blocked by (or visible to) another member's playback.
  const editorTransport: EditorTransport | undefined = clip && track && editable
    ? {
        // The editor draws in clip-local ticks; the engine reports project ticks.
        // This playhead comes from the audition position, never from the main
        // transport, so the workbench stays idle while the editor auditions.
        tick: auditioning ? Math.max(0, auditionPosition.tick - clip.start) : 0,
        playing: auditioning && auditionPosition.state === 'playing',
        canPlay: true,
        onPlay: () => { auditionStart(); },
        onPause: () => { auditionPause(); },
        onStop: () => { auditionStop(); }
      }
    : undefined;

  return (
    <main className="studio">
      <header className="studio-header">
        <div className="studio-brand"><span className="studio-mark"><AudioLines size={22} strokeWidth={2.5} /></span><span>iart<span className="brand-light"> studio</span></span></div>
        <div className="project-title"><FolderClosed size={16} /><h1>{project.name}</h1></div>
        <div className="studio-user"><span className="session-state"><span className="state-dot active" />{project.sessionLabel ?? '协作房间'}</span><span className="avatar" aria-label={`当前用户 ${project.memberName}`}>{project.memberName.slice(0, 1)}</span></div>
      </header>

      <Transport project={project} position={position} playbackTiming={activeSnapshot.current ?? undefined} pending={requesting || committing} canPlay={canPlay} onPlayPause={() => void playPause()} onStop={() => audio.stop()} onRewind={() => audio.seek(0)} onTiming={changeTiming} />

      <section className="workspace" aria-labelledby="arrangement-heading">
        <div className="workspace-header">
          <div className="workspace-title"><span className="workspace-icon"><Waves size={19} /></span><div><h2 id="arrangement-heading">编排视图</h2><p>{project.tracks.length} 条音轨 <span>·</span> {bars} 小节</p></div></div>
          <div className="workspace-actions">
            <div className="zoom-control" aria-label="时间轴缩放">
              <button type="button" className="icon-button" aria-label="缩小时间轴" title="缩小" disabled={zoomIndex === 0} onClick={() => setZoomIndex(zoomIndex - 1)}><Minus size={15} /></button>
              <button type="button" className="zoom-value" aria-label="重置缩放" title="重置缩放" onClick={() => setZoomIndex(1)}>{zoomLevels[zoomIndex]}%</button>
              <button type="button" className="icon-button" aria-label="放大时间轴" title="放大" disabled={zoomIndex === zoomLevels.length - 1} onClick={() => setZoomIndex(zoomIndex + 1)}><Plus size={15} /></button>
            </div>
            <button type="button" className="secondary-button" onClick={() => { if (track) createNewClip(track); }} disabled={!editable}><Plus size={15} />新建片段</button>
            {allowShare && <button type="button" className="secondary-button" disabled={!clip?.notes.length || committing} onClick={() => void shareClip()}><Share2 size={15} />分享</button>}
            <button type="button" className="commit-button" disabled={!track || !hasDraftChanges(track) || committing} onClick={() => void commit()}><ArrowUpFromLine size={15} />{committing ? '提交中' : '提交音轨'}</button>
          </div>
        </div>
        <Timeline project={project} selection={selection} position={position.tick} bars={bars} zoom={zoomLevels[zoomIndex] ?? 100} onSelect={choose} onSeek={(tick) => { if (!playRequest.current) audio.seek(tick); }} onAddTrack={addTrack} onCreateClip={createNewClip} onEditClip={updateClip} onMix={changeMix} onOpenMixer={(trackId) => { choose({ trackId }); setEditorOpen(true); }} onOpenClip={() => setEditorOpen(true)} />

        <div className="editor">
          <div className="editor-header">
            <button type="button" className="editor-toggle" aria-expanded={editorOpen} aria-controls="clip-editor" onClick={() => setEditorOpen(!editorOpen)}><PanelBottom size={16} />{EDITOR_LABEL}<ChevronDown size={14} className={editorOpen ? '' : 'closed-chevron'} /></button>
            {clip && <span className="editor-title">{clip.name}</span>}
            {track && <span className={`editor-badge ${!editable ? 'readonly' : ''}`}>{!editable ? <><LockKeyhole size={11} />只读{isCommitted(track) ? ` · V${track.revision}` : ''}</> : hasDraftChanges(track) || !isCommitted(track) ? '草稿' : `已提交 · V${track.revision}`}</span>}
          </div>
          {editorOpen && (
            <div className="editor-body" id="clip-editor">
              {track && (
                <ChannelStrip key={track.id} track={track}
                  onMix={(patch) => changeMix(track.id, patch)}
                  onInstrument={(instrument) => changeInstrument(track.id, instrument)}
                  onEffects={(effects) => changeEffects(track.id, effects)} />
              )}
              <aside className="editor-info">
                <span className={`editor-art${track ? ` color-${track.color}` : ''}`}><Music2 size={19} /></span>
                <div><strong>{clip?.name ?? track?.name ?? '片段'}</strong><p>{track ? `${track.name}${clip ? ` · ${positionLabel(clip.start, timing)}` : ` · ${instrumentName(track.instrument)}`}` : '从时间轴中选择'}</p></div>
                {editable && track && <button type="button" className="icon-button delete-button" aria-label={clip ? '删除片段' : '删除音轨'} title={clip ? '删除片段' : '删除音轨'} onClick={removeSelected}><Trash2 size={15} /></button>}
              </aside>
              {pianoRollProps && track ? (
                editable ? <PianoRoll key={clip?.id} {...pianoRollProps} mode="edit" transport={editorTransport} onChange={(next) => updateClip(track, next)} />
                  : <PianoRoll key={clip?.id} {...pianoRollProps} mode="readonly" transport={editorTransport} />
              ) : <div className="editor-empty">{editable ? '双击时间轴空白处，或选择「新建片段」。' : '选择一个片段以打开钢琴窗。'}</div>}
            </div>
          )}
        </div>
      </section>

      <footer className="studio-footer">
        <button type="button" className="help-button" aria-expanded={helpOpen} onClick={() => setHelpOpen(!helpOpen)}><CircleHelp size={15} />操作帮助</button>
        <span className={notice?.error ? 'notice error' : 'notice'} role={notice?.error ? 'alert' : 'status'}>{notice?.text}</span>
        {notice?.link && <input className="share-link" aria-label="分享链接" value={notice.link} readOnly onFocus={(event) => event.currentTarget.select()} />}
        <div className="snapshot-label" role="status"><span className="state-dot" />{activeSnapshot.current
          ? `播放快照 · ${activeSnapshot.current.tracks.length} 轨（本机）`
          : '播放来源 · 已提交版本'}</div>
      </footer>
      {helpOpen && <aside className="help-panel"><strong>快捷操作</strong><p>空格：没有打开片段时播放/暂停整曲；打开片段时试听该片段。</p><p>双击轨道空白处创建片段。拖动片段移动，拖动右缘调整长度。</p><p>片段获得焦点时，按方向键移动一格，按住 Shift 调整长度。</p><p>点击时间轴定位；在编辑面板里按住拖动即可画出音符（1–5 切换工具，Ctrl+Z 撤销整笔），右击音符删除。</p></aside>}
    </main>
  );
}
