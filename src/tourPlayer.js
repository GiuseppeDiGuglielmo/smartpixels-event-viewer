/**
 * Plays the guided tour of tour.js in the page: loads a few PixelAV events,
 * draws the others around the barrel, and drives the views, camera, particle
 * and captions from the tour time. Opened by `?tour` (plays once), `?tour=loop`
 * or `?tour=capture` (waits for window.tour.seek(t), used by
 * scripts/record-tour.mjs). Esc leaves the tour, Space pauses it.
 *
 * Everything drawn is a loaded PixelAV event; the display choices (the
 * azimuth spread, the Z stretch, the time slices paced with the particle) are
 * named in the on-screen footnote.
 */
import {
  TOUR_DURATION, TOUR_SCENES, TOUR_DISPLAY, footnoteFor, BARREL_TIMES, sceneAt, fadeAt, captionAt, overlayAzimuths, revealAt,
  othersOpacityAt, barrelProgressAt, barrelCameraAt, threeDAt, twoDAt, blendWindow, pickFeatured, pickTourEvents, tourOptions,
  tourContext,
} from './tour.js';
import { truthToParticle, chargeStats } from './pixelav.js';
import { traceParticle, intersectVolume } from './geometry.js';
import { barrelTrack } from './barrel.js';
import { mapWindow, FULL_WINDOW } from './pixelMap2d.js';

const DEFAULT_EVENTS = 10; // low-pT events of both charges (pickTourEvents), so the helices bend
const MAX_EVENTS = 16; // more would crowd the barrel (and repeat the track colours)

/** Keys the viewer uses to move the view (main.js); the tour keeps them from reaching it. */
const VIEWER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '0']);

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

export function startTour(app) {
  const { state } = app;
  const mode = app.mode === 'capture' ? 'capture' : app.mode === 'loop' ? 'loop' : 'once';
  document.body.classList.add('tour');
  const ui = buildOverlay();
  const returnTo = new URLSearchParams(location.search); // the viewer Esc goes back to (the tour rewrites file, event, view)
  for (const key of ['tour', 'events', 'featured']) returnTo.delete(key);

  let others = []; // { ev, phi } of the events drawn around the featured one
  let featured = null;
  let focusZoom = 1; // 3D zoom of the close-up on the track
  let trackWindow = FULL_WINDOW; // 2D window around the track
  let current = null; // view of the scene entered last
  let busy = Promise.resolve();
  let helices = true; // every drawn track is a helix (for the footnote)
  let context = {}; // numbers the captions quote from the loaded events
  let playing = false;
  let generation = 0; // one live tick chain at a time
  let ready = false; // play only once the events are loaded and drawn
  let startedAt = 0;
  let pausedAt = 0;

  async function prepare() {
    const source = await app.dataPanel.ensureSource();
    const fileId = app.dataPanel.currentFile();
    const file = source.manifest.files[fileId];
    const options = tourOptions(location.search);
    const pt = options.events ? null : (await source.loadIndex(fileId)).column('pt');
    const chosen = options.events ?? pickTourEvents(pt, DEFAULT_EVENTS, file.events);
    const indices = chosen.filter((i) => i < file.events).slice(0, MAX_EVENTS);
    if (!indices.length) throw new Error('The tour has no events to show.');
    const events = await Promise.all(indices.map((i) => source.getEvent(fileId, i)));
    let f = options.featured === null ? -1 : indices.indexOf(options.featured);
    if (f < 0) f = pickFeatured(events.map((ev) => chargeStats(ev.slices.at(-1), state.threshold).nAbove));
    await app.dataPanel.loadEvent(fileId, indices[f]);
    if (state.event?.eventIndex !== indices[f]) throw new Error('Could not load the featured event.');
    featured = state.event;
    Object.assign(state, TOUR_DISPLAY);
    const phis = overlayAzimuths(events.length);
    others = events.filter((_, i) => i !== f).map((ev, k) => ({ ev, phi: phis[k + 1] }));

    await app.setView('barrel');
    const view = app.barrelView;
    if (!view) throw new Error('The tour needs WebGL 2.');
    const params = others.map(({ ev }) => ({ ...state, ...truthToParticle(ev.truth, state.dataZ0), event: ev }));
    const bent = events.map((ev, i) => (i === f ? state : params[i < f ? i : i - 1])).map((p) => barrelTrack(p).helix !== null);
    helices = bent.every(Boolean);
    context = tourContext(featured, events, { bent, lowPt: !options.events && pt !== null && file.events > DEFAULT_EVENTS });
    view.setOverlays(params.map((p, k) => ({ params: p, phi: others[k].phi })));
    current = 'barrel';
    return { fileId, events: indices, featured: indices[f] }; // featured differs from ?featured= when that event is not in the list
  }

  /* ---------------- entering each view ---------------- */
  async function enter(view) {
    app.stopParticle();
    await app.setView(view);
    if (view === '3d') {
      state.progress = 1;
      focus3d();
    } else if (view === '2d') {
      state.mapFit = 'full';
      trackWindow = mapWindow('track', {
        trace: traceParticle(state),
        volume: intersectVolume(state),
        charge: { sparse: state.event.slices.at(-1) },
      });
    }
    current = view;
  }

  /** 3D close-up on the track and its final charge, framed for the direction the 3D part starts from. */
  function focus3d() {
    const start = threeDAt(TOUR_SCENES.find((s) => s.view === '3d').from);
    Object.assign(state, { azimuth: start.azimuth, elevation: start.elevation, zoom: 1 });
    app.renderer.setView?.('reset');
    app.renderer.setView?.('focus');
    focusZoom = state.zoom;
    refocus = false;
  }
  // A resize (e.g. going full screen) changes the close-up's zoom: frame it again before the next 3D frame.
  let refocus = false;
  window.addEventListener('resize', () => { refocus = true; });

  /* ---------------- one frame ---------------- */
  function apply(view, t) {
    if (view === 'barrel') {
      const bv = app.barrelView;
      const n = others.length + 1;
      const grow = revealAt(t, 0, n);
      bv.setReveal(grow);
      // The particle waits at the vertex (inside the luminous region) while the track grows, then runs into the sensor during the fly-in.
      state.progress = barrelProgressAt(t);
      bv.setOverlayStyle({ reveals: others.map((_, k) => revealAt(t, k + 1, n)), opacity: othersOpacityAt(t) });
      bv.setCamera(barrelCameraAt(t, bv.presetPose('barrel'), bv.presetPose('endOn'), bv.presetPose('sensor'), { aspect: innerWidth / innerHeight }));
    } else if (view === '3d') {
      if (refocus) focus3d();
      const d = threeDAt(t);
      state.azimuth = d.azimuth;
      state.elevation = d.elevation;
      state.zoom = focusZoom * d.zoomFactor;
      app.renderer.syncCamera?.();
      state.progress = d.progress;
    } else {
      const d = twoDAt(t);
      state.mapZoom = blendWindow(FULL_WINDOW, trackWindow, d.zoom);
      state.progress = d.progress;
    }
    app.update();
    ui.show(t, view, featured, context, footnoteFor(view, { helices, slices: featured?.slices.length }));
  }

  /**
   * Show the tour at time t (s). For the recorder (capture mode) it resolves
   * once the frame is on screen; live, as soon as the frame is set up, so the
   * playback keeps the display's frame rate.
   */
  function seek(t, { onScreen = mode === 'capture' } = {}) {
    const time = Math.min(Math.max(Number(t) || 0, 0), TOUR_DURATION);
    busy = busy.catch(() => {}).then(async () => {
      const { view } = sceneAt(time);
      if (view !== current) await enter(view);
      apply(view, time);
      if (!onScreen) return;
      await nextFrame();
      await nextFrame(); // the WebGL views draw in their own animation frame
    });
    return busy;
  }

  /* ---------------- live playback ---------------- */
  function tick(now, chain) {
    if (!playing || chain !== generation) return;
    let t = (now - startedAt) / 1000;
    if (t >= TOUR_DURATION) {
      if (mode !== 'loop') { playing = false; pausedAt = TOUR_DURATION; seek(TOUR_DURATION); return; }
      startedAt = now;
      t = 0;
    }
    // Skip frames rather than queue them when a frame takes longer than the display interval.
    seek(t).then(
      () => requestAnimationFrame((next) => tick(next, chain)),
      (error) => { playing = false; ui.error(error.message); },
    );
  }
  function play() {
    if (playing || !ready) return;
    if (pausedAt >= TOUR_DURATION) pausedAt = 0; // from the end: start over
    playing = true;
    startedAt = performance.now() - pausedAt * 1000;
    const chain = ++generation;
    requestAnimationFrame((now) => tick(now, chain));
  }
  function pause() {
    if (!playing) return;
    playing = false;
    pausedAt = (performance.now() - startedAt) / 1000;
  }
  window.addEventListener('keydown', (event) => {
    if (VIEWER_KEYS.has(event.key)) {
      event.stopPropagation(); // the tour drives the camera; the viewer's zoom and rotate keys would only fight it
    } else if (event.key === 'Escape') {
      location.search = returnTo.toString();
    } else if (event.key === ' ' && mode !== 'capture') {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (playing) pause(); else play();
    }
  }, { capture: true });
  // The tour clock is the wall clock: hold it while the tab is hidden (e.g. while showing slides).
  let resumeOnShow = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { resumeOnShow = playing; pause(); } else if (resumeOnShow) { resumeOnShow = false; play(); }
  });

  const api = {
    duration: TOUR_DURATION,
    seek,
    play,
    pause,
    ready: null,
  };
  api.ready = prepare().then(async (info) => {
    await seek(0);
    ready = true;
    if (mode !== 'capture') play();
    return info;
  }).catch((error) => {
    ui.error(error.message);
    throw error;
  });
  api.ready.catch(() => {}); // reported on screen; the recorder reads it from window.tour.ready
  window.tour = Object.freeze(api);
  return api;
}

/* ---------------- captions and fades ---------------- */
function buildOverlay() {
  const root = document.createElement('div');
  root.className = 'tour-overlay';
  root.setAttribute('aria-hidden', 'true');
  // The fade sits under the text: captions fade on their own, before each fade to black.
  root.innerHTML = '<div class="tour-fade"></div><div class="tour-caption"><h2></h2><p></p><ul class="tour-notes"></ul></div><div class="tour-bottom"><div class="tour-event"></div><div class="tour-foot"></div></div>';
  document.body.append(root);
  const caption = root.querySelector('.tour-caption');
  const title = caption.querySelector('h2');
  const subtitle = caption.querySelector('p');
  const notes = caption.querySelector('ul');
  const event = root.querySelector('.tour-event');
  const foot = root.querySelector('.tour-foot');
  const fade = root.querySelector('.tour-fade');
  // Each note pops up: it fades in while rising into place. Its own opacity
  // multiplies the caption's, so the note list is cleared with the caption.
  function showNotes(list) {
    while (notes.children.length > list.length) notes.lastChild.remove();
    while (notes.children.length < list.length) notes.append(document.createElement('li'));
    list.forEach((n, i) => {
      const li = notes.children[i];
      if (li.textContent !== n.text) li.textContent = n.text;
      li.style.opacity = String(n.opacity);
      li.style.transform = `translateY(${((1 - n.opacity) * 0.8).toFixed(3)}em)`;
    });
  }
  return {
    show(t, view, ev, context, footnote) {
      const c = captionAt(t, context);
      caption.style.opacity = c ? String(c.opacity) : '0';
      if (c) {
        if (title.textContent !== c.title) title.textContent = c.title;
        if (subtitle.textContent !== c.subtitle) subtitle.textContent = c.subtitle;
        showNotes(c.notes);
      }
      if (foot.textContent !== footnote) foot.textContent = footnote;
      const pt = ev?.truth?.pt;
      event.textContent = ev ? `PixelAV event #${ev.eventIndex}${Number.isFinite(pt) ? ` · pT ${Math.abs(pt).toFixed(2)} GeV` : ''}` : '';
      const cover = fadeAt(t);
      fade.style.opacity = String(cover);
      foot.style.opacity = String(1 - cover);
      event.style.opacity = view === 'barrel' && t < BARREL_TIMES.particleStart ? '0' : String(1 - cover);
    },
    error(message) {
      caption.style.opacity = '1';
      title.textContent = 'The tour could not start';
      subtitle.textContent = message;
      showNotes([]);
      fade.style.opacity = '0';
    },
  };
}
