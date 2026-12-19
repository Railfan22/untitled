"use strict";

// QLab start-up, in the page. These two used to be pushed into the page by
// main.js once it had loaded (so a reload lost them): connecting to QLab
// once a Pro licence is active, and a cue-sync list that only rebuilds when
// QLab's cue list changes, not on every playhead tick.
if (/Electron/.test(navigator.userAgent)) {
      (() => {
        if (window.__electronQLabBootstrap) return;
        window.__electronQLabBootstrap = true;
        let attempts = 0;
        const bootstrap = () => {
          attempts++;
          try {
            const tier = window.License && typeof window.License.getTier === 'function'
              ? String(window.License.getTier()).toLowerCase()
              : 'free';
            if (tier !== 'pro') {
              if (attempts < 150) return setTimeout(bootstrap, 100);
              console.log('🔒 QLab UI/connection waiting for Pro license activation');
              attempts = 0;
              return setTimeout(bootstrap, 1000);
            }
            if (!window.QLab) {
              return setTimeout(bootstrap, 100);
            }
            if (typeof window.QLab.loadSettings === 'function') window.QLab.loadSettings();
            if (typeof window.QLab.renderSettings === 'function') window.QLab.renderSettings();
            if (typeof window.QLab.connect === 'function') { console.log('🎵 Electron: starting QLab bridge connection'); window.QLab.connect(); }
            setTimeout(() => { try { if (window.QLab && typeof window.QLab.syncCues === 'function') { console.log('🎵 Electron: forcing QLab cue sync'); window.QLab.syncCues(); } } catch (err) { console.error('❌ Electron QLab sync failed:', err); } }, 750);
          } catch (err) { setTimeout(bootstrap, 1000); }
        };
        bootstrap();
      })();

      (() => {
        if (window.__qlabStableCueRendererLoader) return;
        window.__qlabStableCueRendererLoader = true;
        let attempts = 0;
        const install = () => {
          attempts++; if (!window.QLab || typeof window.QLab.renderCueSync !== 'function') { if (attempts < 150) return setTimeout(install, 100); return; }
          if (window.__qlabStableCueRenderer) return; const qlab = window.QLab; const originalRenderCueSync = qlab.renderCueSync.bind(qlab); let lastStructureSignature = null; let hasRendered = false;
          const getCueNumber = cue => String(cue?.number ?? '').trim();
          const getStructureSignature = () => JSON.stringify((Array.isArray(qlab.cues) ? qlab.cues : []).map(cue => { const q = getCueNumber(cue); const triggers = qlab.timeTriggers?.[q] || []; return { q, name: cue?.name ?? cue?.displayName ?? cue?.type ?? cue?.cueType ?? 'Unnamed', triggers: triggers.map(t => ({ time: Number(t?.time) || 0, lights: Array.isArray(t?.lights) ? t.lights : [] })) }; }));
          const annotateRows = () => { const box = document.getElementById('qlabSyncList'); const cues = Array.isArray(qlab.cues) ? qlab.cues : []; if (!box) return; let rowIndex = 0; cues.forEach(cue => { const q = getCueNumber(cue); if (!q) return; const row = box.children[rowIndex++]; if (row) row.dataset.qlabCueNumber = q; }); };
          const updatePlaybackOnly = () => { const box = document.getElementById('qlabSyncList'); const cues = Array.isArray(qlab.cues) ? qlab.cues : []; if (!box || !cues.length || box.children.length !== cues.filter(c => getCueNumber(c)).length) return false; let rowIndex = 0; for (const cue of cues) { const q = getCueNumber(cue); if (!q) continue; const row = box.children[rowIndex++]; if (!row || row.dataset.qlabCueNumber !== q) return false; const active = q === String(qlab.activeCue ?? ''); row.style.background = active ? '#1a3a2a' : '#2a2a3a'; row.style.borderLeft = '3px solid ' + (active ? '#0f6' : '#444'); let elapsed = row.querySelector('.qlab-active-time'); if (active) { if (!elapsed) { elapsed = document.createElement('span'); elapsed.className = 'qlab-active-time'; elapsed.style.cssText = 'font-size:11px;color:#0f6;'; const goButton = row.querySelector('button'); row.insertBefore(elapsed, goButton || null); } elapsed.textContent = '▶ ' + Number(qlab.activeElapsed || 0).toFixed(2) + 's'; } else if (elapsed) elapsed.remove(); } return true; };
          qlab.renderCueSync = function stableRenderCueSync() { const signature = getStructureSignature(); if (!hasRendered || signature !== lastStructureSignature) { originalRenderCueSync(); lastStructureSignature = signature; hasRendered = true; annotateRows(); return; } if (!updatePlaybackOnly()) { originalRenderCueSync(); lastStructureSignature = signature; annotateRows(); } };
          window.__qlabStableCueRenderer = true;
        };
        install();
      })();
}
