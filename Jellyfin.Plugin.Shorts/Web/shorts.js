(function () {
  'use strict';

  // State
  let videos = [];
  let currentIndex = 0;
  let isLoading = false;
  let hasMore = true;
  let isMuted = localStorage.getItem('shorts_muted') !== 'false';
  let viewportMode = localStorage.getItem('shorts_viewport_mode') || 'full';
  if (viewportMode !== 'full' && viewportMode !== 'phone') {
    viewportMode = 'full';
  }
  const RATIO_PRESETS = [
    { id: 'contain', shortLabel: '原比例', name: '原始比例', desc: '保持原画比例完整显示，不裁剪' },
    { id: 'cover', shortLabel: '铺满', name: '铺满裁剪', desc: '等比放大填满窗口，裁去边缘' },
    { id: 'fill', shortLabel: '拉伸', name: '拉伸铺满', desc: '强制拉伸填满当前窗口，无黑边' },
    { id: '16-9', shortLabel: '16:9', name: '16:9 横屏', desc: '强制按 16:9 画面比例显示' },
    { id: '9-16', shortLabel: '9:16', name: '9:16 竖屏', desc: '强制按 9:16 画面比例显示' },
    { id: '4-3', shortLabel: '4:3', name: '4:3 经典', desc: '强制按 4:3 画面比例显示' }
  ];
  const VIEWPORT_MODES = [
    { id: 'full', name: '全屏宽屏', desc: '铺满可用屏幕（不压缩）' },
    { id: 'phone', name: '手机窄屏', desc: '居中 520px 竖屏窗口' }
  ];
  let currentRatio = localStorage.getItem('shorts_aspect_ratio');
  if (!currentRatio) {
    currentRatio = localStorage.getItem('shorts_fit_cover') === 'true' ? 'cover' : 'contain';
  }
  if (!RATIO_PRESETS.some(r => r.id === currentRatio)) {
    currentRatio = 'contain';
  }
  let isRandom = localStorage.getItem('shorts_random') !== 'false';
  let isAutoAdvance = localStorage.getItem('shorts_auto_advance') === 'true';
  const PHOTO_INTERVALS = [2, 3, 5, 8, 10];
  let photoIntervalSec = parseInt(localStorage.getItem('shorts_photo_interval') || '3', 10);
  if (!PHOTO_INTERVALS.includes(photoIntervalSec)) {
    photoIntervalSec = 3;
  }
  const MEDIA_FILTERS = ['video', 'all', 'photo'];
  let userPausedManually = false;
  let autoUnmutePending = false;
  let feedSeed = Math.floor(Math.random() * 2147483647);

  // Quality presets
  const QUALITY_PRESETS = [
    { id: 'original', name: '原画', desc: 'Direct Play 原生直出', bitrate: 0, shortEdge: 0, longEdge: 0 },
    { id: '1080p', name: '1080P', desc: '8 Mbps 超清转码', bitrate: 8000000, shortEdge: 1080, longEdge: 1920 },
    { id: '720p', name: '720P', desc: '3.5 Mbps 高清流畅', bitrate: 3500000, shortEdge: 720, longEdge: 1280 },
    { id: '480p', name: '480P', desc: '1.2 Mbps 标清省流', bitrate: 1200000, shortEdge: 480, longEdge: 854 },
    { id: '360p', name: '360P', desc: '600 Kbps 极速极简', bitrate: 600000, shortEdge: 360, longEdge: 640 }
  ];
  let currentQuality = localStorage.getItem('shorts_quality') || 'original';
  if (!QUALITY_PRESETS.some(q => q.id === currentQuality)) {
    currentQuality = 'original';
  }

  // Extract query parameters
  const urlParams = new URLSearchParams(window.location.search);
  const folderId = urlParams.get('folderId') || '';
  let startItemId = urlParams.get('startItemId') || '';
  let mediaFilter = (urlParams.get('mediaFilter') || localStorage.getItem('shorts_media_filter') || 'video').toLowerCase();
  if (!MEDIA_FILTERS.includes(mediaFilter)) {
    mediaFilter = 'video';
  }
  let token = urlParams.get('token') || urlParams.get('api_key') || '';
  let userId = urlParams.get('userId') || '';

  // Inherit credentials from Jellyfin Web if available
  if (!token) {
    try {
      if (window.parent && window.parent.ApiClient) {
        token = window.parent.ApiClient.accessToken();
        userId = userId || window.parent.ApiClient.getCurrentUserId();
      }
    } catch (e) {}
  }
  if (!token) {
    try {
      const stored = localStorage.getItem('jellyfin_credentials');
      if (stored) {
        const creds = JSON.parse(stored);
        if (creds && creds.Servers && creds.Servers[0]) {
          token = creds.Servers[0].AccessToken || '';
          userId = userId || creds.Servers[0].UserId || '';
        }
      }
    } catch (e) {}
  }

  // DOM Elements
  const container = document.getElementById('shorts-container');
  const viewport = document.getElementById('viewport');
  const cardPrev = document.getElementById('card-prev');
  const cardCurrent = document.getElementById('card-current');
  const cardNext = document.getElementById('card-next');
  const videoPrev = cardPrev.querySelector('video');
  const videoCurrent = cardCurrent.querySelector('video');
  const videoNext = cardNext.querySelector('video');
  const photoPrev = cardPrev.querySelector('.photo-view');
  const photoCurrent = cardCurrent.querySelector('.photo-view');
  const photoNext = cardNext.querySelector('.photo-view');

  const btnPlaylist = document.getElementById('btn-playlist');
  const topTitle = document.getElementById('top-title');
  const infoTitle = document.getElementById('info-title');
  const infoTags = document.getElementById('info-tags');
  const btnClose = document.getElementById('btn-close');
  const mediaFilterTabs = document.getElementById('media-filter-tabs');
  const btnMute = document.getElementById('btn-mute');
  const btnSettings = document.getElementById('btn-settings');
  const settingsModal = document.getElementById('settings-modal');
  const btnCloseSettings = document.getElementById('btn-close-settings');
  const orderModeOptionsEl = document.getElementById('order-mode-options');
  const autoNextModeOptionsEl = document.getElementById('autonext-mode-options');
  const photoIntervalOptionsEl = document.getElementById('photo-interval-options');
  const viewportModeOptionsEl = document.getElementById('viewport-mode-options');
  const ratioOptionsEl = document.getElementById('ratio-options');
  const qualityOptionsEl = document.getElementById('quality-options');
  const btnLike = document.getElementById('btn-like');
  const likeLabel = document.getElementById('like-label');
  const playlistModal = document.getElementById('playlist-modal');
  const playlistSearch = document.getElementById('playlist-search');
  const playlistItemsEl = document.getElementById('playlist-items');
  const playlistCount = document.getElementById('playlist-count');
  const btnClosePlaylist = document.getElementById('btn-close-playlist');

  const centerIndicator = document.getElementById('center-indicator');
  const spinner = document.getElementById('spinner');
  const emptyMessage = document.getElementById('empty-message');

  const seekPreview = document.getElementById('seek-preview');
  const progressContainer = document.getElementById('progress-container');
  const progressFill = document.getElementById('progress-fill');
  const progressBuffered = document.getElementById('progress-buffered');
  const progressThumb = document.getElementById('progress-thumb');

  // Likes memory (client-side persisted)
  const likedItems = new Set(JSON.parse(localStorage.getItem('shorts_likes') || '[]'));

  // ==========================================
  // 1. Asynchronous Idle Preloader, Blob Pool & Stream/HLS Playback
  // ==========================================
  const MAX_BLOB_CACHE = 4;
  const blobCache = new Map(); // itemId -> { blobUrl, size, timestamp }
  let currentPreloadAbortCtrl = null;
  let preloadIdleTimer = null;
  let hlsCurrent = null;
  let activePlaySessionId = '';
  let pendingSeekHandler = null;
  const DEVICE_ID = 'shorts-web';

  function buildAuthHeaders() {
    const headers = {};
    if (token) {
      headers['X-Emby-Token'] = token;
      headers['Authorization'] = `MediaBrowser Client="Jellyfin Shorts", Device="Web", DeviceId="${DEVICE_ID}", Version="1.0.0", Token="${token}"`;
    }
    return headers;
  }

  function clearBlobCache() {
    if (currentPreloadAbortCtrl) {
      currentPreloadAbortCtrl.abort();
      currentPreloadAbortCtrl = null;
    }
    clearTimeout(preloadIdleTimer);
    for (const [id, entry] of blobCache.entries()) {
      if (entry.blobUrl) URL.revokeObjectURL(entry.blobUrl);
    }
    blobCache.clear();
  }

  function pruneBlobCache() {
    if (blobCache.size <= MAX_BLOB_CACHE) return;
    const currentVideoIds = new Set();
    for (let i = currentIndex - 1; i <= currentIndex + 2; i++) {
      if (videos[i]) currentVideoIds.add(videos[i].id || videos[i].Id);
    }

    for (const [id, entry] of blobCache.entries()) {
      if (!currentVideoIds.has(id)) {
        if (entry.blobUrl) URL.revokeObjectURL(entry.blobUrl);
        blobCache.delete(id);
        if (blobCache.size <= MAX_BLOB_CACHE) break;
      }
    }
  }

  // Preloads the single next video only in Original (Direct Play) mode
  function preloadNextVideoQuietly() {
    if (currentQuality !== 'original') return;
    const nextIdx = currentIndex + 1;
    if (nextIdx >= videos.length) return;

    const item = videos[nextIdx];
    if (isPhotoItem(item)) return;
    const itemId = item.id || item.Id;
    if (!itemId || blobCache.has(itemId)) return;

    if (currentPreloadAbortCtrl) {
      currentPreloadAbortCtrl.abort();
    }

    const abortCtrl = new AbortController();
    currentPreloadAbortCtrl = abortCtrl;
    const streamUrl = buildDirectStreamUrl(item);

    fetch(streamUrl, {
      headers: buildAuthHeaders(),
      signal: abortCtrl.signal,
      priority: 'low'
    })
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then(blob => {
        if (abortCtrl.signal.aborted || currentPreloadAbortCtrl !== abortCtrl) return;
        const blobUrl = URL.createObjectURL(blob);
        blobCache.set(itemId, { blobUrl, size: blob.size, timestamp: Date.now() });
        pruneBlobCache();

        // If next video card is standing by, update it to use blobUrl
        if (currentIndex + 1 === nextIdx && videoNext.dataset.src && currentQuality === 'original') {
          videoNext.dataset.src = blobUrl;
          videoNext.src = blobUrl;
        }

        currentPreloadAbortCtrl = null;
      })
      .catch(() => {
        if (currentPreloadAbortCtrl === abortCtrl) {
          currentPreloadAbortCtrl = null;
        }
      });
  }

  function resolveDirectSource(item) {
    const itemId = item.id || item.Id;
    const entry = blobCache.get(itemId);
    if (entry && entry.blobUrl) {
      return entry.blobUrl;
    }
    return buildDirectStreamUrl(item);
  }

  function getMediaSourceId(item) {
    const itemId = item.id || item.Id || '';
    return item.mediaSourceId || item.MediaSourceId || itemId.replace(/-/g, '');
  }

  function getResolutionBounds(item, preset) {
    const w = item.width || item.Width || 0;
    const h = item.height || item.Height || 0;
    if (h > w && w > 0) {
      return { maxWidth: preset.shortEdge, maxHeight: preset.longEdge };
    }
    return { maxWidth: preset.longEdge, maxHeight: preset.shortEdge };
  }

  function buildDirectStreamUrl(item) {
    const itemId = item.id || item.Id;
    const msId = getMediaSourceId(item);
    let url = `/Videos/${itemId}/stream?static=true&mediaSourceId=${encodeURIComponent(msId)}`;
    if (token) url += `&api_key=${encodeURIComponent(token)}`;
    return url;
  }

  function buildTranscodeParams(item, preset, playSessionId) {
    const msId = getMediaSourceId(item);
    const { maxWidth, maxHeight } = getResolutionBounds(item, preset);
    const params = new URLSearchParams({
      mediaSourceId: msId,
      deviceId: DEVICE_ID,
      playSessionId: playSessionId,
      videoCodec: 'h264',
      audioCodec: 'aac',
      videoBitRate: String(preset.bitrate),
      audioBitRate: '128000',
      maxAudioChannels: '2',
      maxWidth: String(maxWidth),
      maxHeight: String(maxHeight),
      allowVideoStreamCopy: 'false',
      enableAutoStreamCopy: 'false',
      transcodeReasons: 'ContainerBitrateExceedsLimit'
    });
    if (token) params.set('api_key', token);
    return params;
  }

  function buildHlsUrl(item, preset, playSessionId) {
    const itemId = item.id || item.Id;
    const params = buildTranscodeParams(item, preset, playSessionId);
    params.set('segmentContainer', 'ts');
    params.set('minSegments', '1');
    params.set('segmentLength', '3');
    params.set('breakOnNonKeyFrames', 'true');
    return `/Videos/${itemId}/master.m3u8?${params.toString()}`;
  }

  function buildFallbackTranscodeUrl(item, preset, playSessionId, seekTime = 0) {
    const itemId = item.id || item.Id;
    const params = buildTranscodeParams(item, preset, playSessionId);
    params.set('static', 'false');
    if (seekTime > 0.25) {
      params.set('startTimeTicks', String(Math.floor(seekTime * 10000000)));
    }
    return `/Videos/${itemId}/stream.mp4?${params.toString()}`;
  }

  function stopActiveEncoding(sessionId) {
    if (!sessionId || !token) return;
    const url = `/Videos/ActiveEncodings?deviceId=${encodeURIComponent(DEVICE_ID)}&playSessionId=${encodeURIComponent(sessionId)}&api_key=${encodeURIComponent(token)}`;
    fetch(url, {
      method: 'DELETE',
      headers: buildAuthHeaders(),
      keepalive: true
    }).catch(() => {});
  }

  function teardownCurrentPlayback() {
    if (pendingSeekHandler) {
      videoCurrent.removeEventListener('loadedmetadata', pendingSeekHandler);
      pendingSeekHandler = null;
    }
    if (hlsCurrent) {
      try {
        hlsCurrent.destroy();
      } catch (e) {}
      hlsCurrent = null;
    }
    if (activePlaySessionId) {
      const oldSessionId = activePlaySessionId;
      activePlaySessionId = '';
      stopActiveEncoding(oldSessionId);
    }
  }

  function applySeekOnceReady(seekTime) {
    if (!seekTime || seekTime <= 0.25) return;
    pendingSeekHandler = () => {
      pendingSeekHandler = null;
      const dur = videoCurrent.duration;
      if (isFinite(dur) && dur > 0) {
        videoCurrent.currentTime = Math.min(seekTime, Math.max(0, dur - 0.5));
      } else {
        videoCurrent.currentTime = seekTime;
      }
    };
    videoCurrent.addEventListener('loadedmetadata', pendingSeekHandler, { once: true });
  }

  function loadCurrentVideoSource(item, seekTime = 0, forceReload = false) {
    const hadHls = Boolean(hlsCurrent);

    if (currentQuality === 'original') {
      const targetSrc = resolveDirectSource(item);
      if (!forceReload && !hadHls && videoCurrent.dataset.src === targetSrc) {
        playCurrentVideo();
        return;
      }
      teardownCurrentPlayback();
      if (hadHls) {
        videoCurrent.removeAttribute('src');
        videoCurrent.load();
      }
      applySeekOnceReady(seekTime);
      videoCurrent.dataset.src = targetSrc;
      videoCurrent.src = targetSrc;
      playCurrentVideo();
      return;
    }

    const preset = QUALITY_PRESETS.find(q => q.id === currentQuality) || QUALITY_PRESETS[0];
    teardownCurrentPlayback();
    videoCurrent.removeAttribute('src');
    videoCurrent.load();
    spinner.classList.add('active');

    const playSessionId = `shorts_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    activePlaySessionId = playSessionId;

    const canUseHlsJs = Boolean(window.Hls && window.Hls.isSupported());
    const canUseNativeHls = Boolean(videoCurrent.canPlayType && videoCurrent.canPlayType('application/vnd.apple.mpegurl'));

    if (token && canUseHlsJs) {
      const hlsUrl = buildHlsUrl(item, preset, playSessionId);
      const hls = new window.Hls({
        startPosition: seekTime > 0.25 ? seekTime : -1,
        enableWorker: true,
        maxBufferLength: 20,
        maxMaxBufferLength: 40,
        xhrSetup: function (xhr) {
          const authHeaders = buildAuthHeaders();
          Object.keys(authHeaders).forEach(k => xhr.setRequestHeader(k, authHeaders[k]));
        }
      });

      hlsCurrent = hls;
      videoCurrent.dataset.src = hlsUrl;

      let retriedNetwork = false;
      let recoveredMedia = false;

      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (!userPausedManually) {
          playCurrentVideo();
        }
      });

      hls.on(window.Hls.Events.ERROR, (event, data) => {
        if (!data || !data.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && !retriedNetwork) {
          retriedNetwork = true;
          hls.startLoad();
          return;
        }
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && !recoveredMedia) {
          recoveredMedia = true;
          hls.recoverMediaError();
          return;
        }
        console.error('[Shorts] Fatal HLS error:', data);
        spinner.classList.remove('active');
        if (hlsCurrent === hls) {
          const fallbackSeek = videoCurrent.currentTime || seekTime || 0;
          teardownCurrentPlayback();
          const directUrl = resolveDirectSource(item);
          videoCurrent.removeAttribute('src');
          videoCurrent.load();
          applySeekOnceReady(fallbackSeek);
          videoCurrent.dataset.src = directUrl;
          videoCurrent.src = directUrl;
          flashCenterNotice('转码失败，已自动回退原画');
          if (!userPausedManually) {
            playCurrentVideo();
          }
        } else {
          try { hls.destroy(); } catch (e) {}
          stopActiveEncoding(playSessionId);
        }
      });

      hls.loadSource(hlsUrl);
      hls.attachMedia(videoCurrent);
      return;
    }

    if (token && canUseNativeHls) {
      const hlsUrl = buildHlsUrl(item, preset, playSessionId);
      applySeekOnceReady(seekTime);
      videoCurrent.dataset.src = hlsUrl;
      videoCurrent.src = hlsUrl;
      playCurrentVideo();
      return;
    }

    const fallbackUrl = buildFallbackTranscodeUrl(item, preset, playSessionId, seekTime);
    videoCurrent.dataset.src = fallbackUrl;
    videoCurrent.src = fallbackUrl;
    playCurrentVideo();
  }

  function isPhotoItem(item) {
    return Boolean(item && (item.mediaType === 'Photo' || item.MediaType === 'Photo'));
  }

  function buildPhotoUrl(item) {
    const itemId = item.id || item.Id;
    let url = `/Items/${itemId}/Images/Primary`;
    if (token) url += `?api_key=${encodeURIComponent(token)}`;
    return url;
  }

  let photoSlideshowTimer = null;
  let photoProgressRaf = null;
  let photoSlideStartMs = 0;

  function cancelPhotoSlideshow() {
    clearTimeout(photoSlideshowTimer);
    photoSlideshowTimer = null;
    if (photoProgressRaf) {
      cancelAnimationFrame(photoProgressRaf);
      photoProgressRaf = null;
    }
  }

  function startPhotoSlideshow() {
    cancelPhotoSlideshow();
    if (!isAutoAdvance || userPausedManually || isAnyModalOpen()) {
      updateProgressVisual(0);
      return;
    }
    const item = videos[currentIndex];
    if (!isPhotoItem(item) || !photoReadyForSlideshow) return;

    const durationMs = photoIntervalSec * 1000;
    photoSlideStartMs = performance.now();

    function tick(now) {
      const elapsed = now - photoSlideStartMs;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      updateProgressVisual(pct);
      if (elapsed < durationMs && !userPausedManually && isAutoAdvance && !isAnyModalOpen()) {
        photoProgressRaf = requestAnimationFrame(tick);
      }
    }
    photoProgressRaf = requestAnimationFrame(tick);

    photoSlideshowTimer = setTimeout(() => {
      cancelPhotoSlideshow();
      if (!isAutoAdvance || userPausedManually || isAnyModalOpen()) return;
      if (isPhotoItem(videos[currentIndex])) {
        goToNext();
      }
    }, durationMs);
  }

  function clearAllCardsAndUi() {
    cancelPhotoSlideshow();
    teardownCurrentPlayback();
    container.classList.remove('is-photo-mode');
    [
      [cardPrev, videoPrev, photoPrev],
      [cardCurrent, videoCurrent, photoCurrent],
      [cardNext, videoNext, photoNext]
    ].forEach(([cardEl, videoEl, imgEl]) => {
      cardEl.classList.remove('is-photo');
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.dataset.src = '';
      videoEl.load();
      imgEl.removeAttribute('src');
      imgEl.dataset.src = '';
    });
    topTitle.textContent = '';
    infoTitle.textContent = '';
    infoTags.innerHTML = '';
    updateProgressVisual(0);
    progressBuffered.style.width = '0%';
  }

  // ==========================================
  // 2. Feed Loader & Rendering
  // ==========================================
  let feedAbortCtrl = null;
  let feedRequestSeq = 0;
  let photoReadyForSlideshow = false;
  let isTransitioning = false;

  function fetchFeed(initial = false, opts = {}) {
    if (initial) {
      if (feedAbortCtrl) {
        feedAbortCtrl.abort();
        feedAbortCtrl = null;
      }
    } else if (isLoading || !hasMore) {
      return;
    }

    isLoading = true;
    const mySeq = ++feedRequestSeq;
    const abortCtrl = new AbortController();
    feedAbortCtrl = abortCtrl;
    const reqSeed = initial ? Math.floor(Math.random() * 2147483647) : feedSeed;
    const reqFilter = opts.filterOverride || mediaFilter;
    const reqStartItemId = (opts.startItemOverride !== undefined) ? opts.startItemOverride : startItemId;
    if (initial) {
      spinner.classList.add('active');
    }

    const startIndex = initial ? 0 : videos.length;
    let url = `/Shorts/Feed?startIndex=${startIndex}&limit=20&random=${isRandom}&seed=${reqSeed}&mediaFilter=${encodeURIComponent(reqFilter)}`;
    if (folderId) url += `&folderId=${encodeURIComponent(folderId)}`;
    if (reqStartItemId) url += `&startItemId=${encodeURIComponent(reqStartItemId)}`;
    if (userId) url += `&userId=${encodeURIComponent(userId)}`;
    if (token) url += `&api_key=${encodeURIComponent(token)}`;

    fetch(url, { headers: buildAuthHeaders(), signal: abortCtrl.signal })
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(res => {
        if (mySeq !== feedRequestSeq) return;
        const items = res.items || res.Items || [];
        if (initial) {
          feedSeed = reqSeed;
          mediaFilter = reqFilter;
          startItemId = reqStartItemId;
          if (opts.filterOverride) {
            localStorage.setItem('shorts_media_filter', mediaFilter);
            updateMediaFilterUI();
            flashCenterNotice(mediaFilter === 'photo' ? '仅看图片' : (mediaFilter === 'all' ? '视频 + 图片' : '仅看视频'));
          }
          videos = items;
          currentIndex = 0;
          if (videos.length === 0) {
            clearAllCardsAndUi();
            emptyMessage.style.display = 'block';
            emptyMessage.textContent = mediaFilter === 'photo' ? '当前目录暂无图片' : (mediaFilter === 'all' ? '当前目录暂无视频或图片' : '当前文件夹暂无短视频内容');
          } else {
            emptyMessage.style.display = 'none';
            renderCurrent();
          }
        } else {
          videos.push(...items);
        }

        hasMore = (res.totalRecordCount || res.TotalRecordCount || 0) > videos.length;
      })
      .catch(err => {
        if (err && err.name === 'AbortError') return;
        if (mySeq !== feedRequestSeq) return;
        console.error('Fetch feed error:', err);
        if (initial && videos.length === 0) {
          emptyMessage.style.display = 'block';
          emptyMessage.textContent = '加载失败: ' + err.message;
        } else if (opts.filterOverride) {
          updateMediaFilterUI();
          flashCenterNotice('切换失败: ' + err.message);
        }
      })
      .finally(() => {
        if (mySeq !== feedRequestSeq) return;
        feedAbortCtrl = null;
        isLoading = false;
        spinner.classList.remove('active');
      });
  }

  function formatDuration(seconds) {
    if (!seconds || isNaN(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function setupAutoUnmuteOnFirstTouch() {
    if (autoUnmutePending) return;
    autoUnmutePending = true;

    function handleFirstUserInteraction(e) {
      if (e && e.target && e.target.closest('#btn-mute')) return;

      window.removeEventListener('pointerdown', handleFirstUserInteraction, true);
      window.removeEventListener('keydown', handleFirstUserInteraction, true);
      autoUnmutePending = false;

      // Only restore unmuted audio if user preferred sound (shorts_muted === 'false')
      const storedMute = localStorage.getItem('shorts_muted');
      if (storedMute === 'false') {
        isMuted = false;
        videoCurrent.muted = false;
        updateMuteState();
        flashCenterNotice('已开启声音');
      }
    }

    window.addEventListener('pointerdown', handleFirstUserInteraction, true);
    window.addEventListener('keydown', handleFirstUserInteraction, true);
  }

  function playCurrentVideo() {
    if (userPausedManually) return;
    videoCurrent.loop = !isAutoAdvance;

    const userWantsSound = (localStorage.getItem('shorts_muted') === 'false');

    if (userWantsSound) {
      videoCurrent.muted = false;
      const playPromise = videoCurrent.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            isMuted = false;
            updateMuteState();
          })
          .catch(err => {
            if (err && err.name === 'AbortError') return;
            console.warn('[Shorts] Unmuted autoplay blocked by browser policy, falling back to muted autoplay:', err);
            // Fallback immediately to muted playback so it ALWAYS starts automatically!
            videoCurrent.muted = true;
            isMuted = true;
            updateMuteState();

            const retryPromise = videoCurrent.play();
            if (retryPromise !== undefined) {
              retryPromise
                .then(() => {
                  flashCenterNotice('已为您自动播放 (已静音，轻触开启声音)');
                  setupAutoUnmuteOnFirstTouch();
                })
                .catch(retryErr => {
                  console.error('[Shorts] Muted autoplay also failed:', retryErr);
                });
            }
          });
      }
    } else {
      videoCurrent.muted = true;
      isMuted = true;
      updateMuteState();
      const playPromise = videoCurrent.play();
      if (playPromise !== undefined) {
        playPromise.catch(err => {
          console.warn('[Shorts] Play prevented:', err);
        });
      }
    }
  }

  function renderCurrent() {
    if (!videos.length || currentIndex < 0 || currentIndex >= videos.length) return;

    // Cancel any in-progress seek/drag gesture & photo slideshow so they cannot leak onto the new item
    cancelActiveSeeks(false);
    cancelPhotoSlideshow();

    // Abort any in-flight background download so new current item gets 100% bandwidth!
    if (currentPreloadAbortCtrl) {
      currentPreloadAbortCtrl.abort();
      currentPreloadAbortCtrl = null;
    }
    clearTimeout(preloadIdleTimer);

    const item = videos[currentIndex];
    const currentIsPhoto = isPhotoItem(item);
    topTitle.textContent = item.parentName || item.ParentName || 'Jellyfin Shorts';
    infoTitle.textContent = item.name || item.Name || '';

    // Render metadata tags
    const resStr = (item.width && item.height) ? `${item.width}x${item.height}` : '';
    if (currentIsPhoto) {
      infoTags.innerHTML = `
        <span class="meta-badge">图片</span>
        ${resStr ? `<span class="meta-badge">${resStr}</span>` : ''}
      `;
    } else {
      const durSec = item.durationSeconds || item.DurationSeconds || 0;
      const durStr = formatDuration(durSec);
      const codecStr = (item.videoCodec || item.VideoCodec || '').toUpperCase();
      infoTags.innerHTML = `
        <span class="meta-badge">${durStr}</span>
        ${resStr ? `<span class="meta-badge">${resStr}</span>` : ''}
        ${codecStr ? `<span class="meta-badge">${codecStr}</span>` : ''}
      `;
    }

    // Like state
    const itemId = item.id || item.Id;
    if (likedItems.has(itemId)) {
      btnLike.classList.add('liked');
      likeLabel.textContent = '已赞';
    } else {
      btnLike.classList.remove('liked');
      likeLabel.textContent = '喜欢';
    }

    // Current item rendering (Photo vs Video)
    userPausedManually = false;
    updateProgressVisual(0);
    progressBuffered.style.width = '0%';

    if (currentIsPhoto) {
      container.classList.add('is-photo-mode');
      cardCurrent.classList.add('is-photo');
      teardownCurrentPlayback();
      videoCurrent.pause();
      videoCurrent.removeAttribute('src');
      videoCurrent.dataset.src = '';
      videoCurrent.load();

      const photoUrl = buildPhotoUrl(item);
      if (photoCurrent.dataset.src !== photoUrl) {
        photoReadyForSlideshow = false;
        spinner.classList.add('active');
        photoCurrent.dataset.src = photoUrl;
        photoCurrent.src = photoUrl;
      } else if (photoCurrent.complete && photoCurrent.naturalWidth > 0) {
        photoReadyForSlideshow = true;
        spinner.classList.remove('active');
        startPhotoSlideshow();
      } else {
        photoReadyForSlideshow = false;
        spinner.classList.add('active');
      }
    } else {
      photoReadyForSlideshow = false;
      container.classList.remove('is-photo-mode');
      cardCurrent.classList.remove('is-photo');
      photoCurrent.removeAttribute('src');
      photoCurrent.dataset.src = '';
      loadCurrentVideoSource(item, 0);
    }

    // Standby prev/next cards
    function syncStandbyCard(cardEl, videoEl, imgEl, targetItem) {
      if (!targetItem) {
        cardEl.classList.remove('is-photo');
        imgEl.removeAttribute('src');
        imgEl.dataset.src = '';
        videoEl.removeAttribute('src');
        videoEl.dataset.src = '';
        return;
      }
      if (isPhotoItem(targetItem)) {
        cardEl.classList.add('is-photo');
        videoEl.removeAttribute('src');
        videoEl.dataset.src = '';
        const pUrl = buildPhotoUrl(targetItem);
        if (imgEl.dataset.src !== pUrl) {
          imgEl.dataset.src = pUrl;
          imgEl.src = pUrl;
        }
        return;
      }
      cardEl.classList.remove('is-photo');
      imgEl.removeAttribute('src');
      imgEl.dataset.src = '';
      if (currentQuality === 'original') {
        const vSrc = resolveDirectSource(targetItem);
        if (videoEl.dataset.src !== vSrc) {
          videoEl.dataset.src = vSrc;
          videoEl.src = vSrc;
          videoEl.preload = 'none';
        }
      } else {
        videoEl.removeAttribute('src');
        videoEl.dataset.src = '';
      }
    }

    syncStandbyCard(cardPrev, videoPrev, photoPrev, currentIndex > 0 ? videos[currentIndex - 1] : null);
    syncStandbyCard(cardNext, videoNext, photoNext, currentIndex + 1 < videos.length ? videos[currentIndex + 1] : null);

    // Check if near end to load more feed
    if (currentIndex + 4 >= videos.length && hasMore) {
      fetchFeed(false);
    }

    scheduleIdleHide();
  }

  photoCurrent.addEventListener('load', () => {
    spinner.classList.remove('active');
    if (isPhotoItem(videos[currentIndex])) {
      photoReadyForSlideshow = true;
      startPhotoSlideshow();
    }
  });
  photoCurrent.addEventListener('error', () => {
    if (!photoCurrent.getAttribute('src')) return;
    photoReadyForSlideshow = false;
    cancelPhotoSlideshow();
    spinner.classList.remove('active');
    flashCenterNotice('图片加载失败');
  });

  // Once current video is playing smoothly, schedule quiet background preload for next video
  videoCurrent.addEventListener('playing', () => {
    spinner.classList.remove('active');
    scheduleIdleHide();
    clearTimeout(preloadIdleTimer);
    preloadIdleTimer = setTimeout(() => {
      if (!videoCurrent.paused) {
        preloadNextVideoQuietly();
      }
    }, 1200);
  });

  videoCurrent.addEventListener('waiting', () => {
    if (!videoCurrent.paused && videoCurrent.dataset.src) {
      spinner.classList.add('active');
    }
  });

  videoCurrent.addEventListener('loadeddata', () => {
    spinner.classList.remove('active');
  });

  videoCurrent.addEventListener('canplay', () => {
    spinner.classList.remove('active');
    if (videoCurrent.paused && !userPausedManually && !isScrubbing && gestureAxis !== 'horizontal') {
      playCurrentVideo();
    }
  });

  videoCurrent.addEventListener('error', () => {
    if (!videoCurrent.getAttribute('src') && !hlsCurrent) return;
    spinner.classList.remove('active');
    console.warn('[Shorts] Video playback error:', videoCurrent.error);
    if (activePlaySessionId && !hlsCurrent) {
      teardownCurrentPlayback();
    }
    flashCenterNotice('视频加载失败，可尝试切换画质');
  });

  // When current video ends, automatically advance to next if auto-advance mode is on
  videoCurrent.addEventListener('ended', () => {
    if (isAutoAdvance) {
      goToNext();
    }
  });

  function goToNext() {
    if (isTransitioning) return;
    cancelPhotoSlideshow();
    if (currentIndex + 1 >= videos.length) {
      viewport.style.transition = 'transform 0.25s cubic-bezier(0.2, 0.9, 0.4, 1)';
      viewport.style.transform = 'translateY(0)';
      flashCenterNotice('已经是最后一个了');
      return;
    }

    isTransitioning = true;
    userPausedManually = false;
    videoCurrent.pause();
    viewport.style.transition = 'transform 0.28s cubic-bezier(0.2, 0.9, 0.4, 1)';
    viewport.style.transform = 'translateY(-100%)';

    setTimeout(() => {
      isTransitioning = false;
      currentIndex++;
      viewport.style.transition = 'none';
      viewport.style.transform = 'translateY(0)';
      renderCurrent();
    }, 280);
  }

  function goToPrev() {
    if (isTransitioning) return;
    cancelPhotoSlideshow();
    if (currentIndex <= 0) {
      viewport.style.transition = 'transform 0.25s cubic-bezier(0.2, 0.9, 0.4, 1)';
      viewport.style.transform = 'translateY(0)';
      flashCenterNotice('已经是第一个了');
      return;
    }

    isTransitioning = true;
    userPausedManually = false;
    videoCurrent.pause();
    viewport.style.transition = 'transform 0.28s cubic-bezier(0.2, 0.9, 0.4, 1)';
    viewport.style.transform = 'translateY(100%)';

    setTimeout(() => {
      isTransitioning = false;
      currentIndex--;
      viewport.style.transition = 'none';
      viewport.style.transform = 'translateY(0)';
      renderCurrent();
    }, 280);
  }

  // ==========================================
  // 3. UI Controls Auto-Hiding (Idle Detection)
  // ==========================================
  let idleTimer = null;
  let isSettingsModalOpen = false;
  let isPlaylistModalOpen = false;

  function isAnyModalOpen() {
    return isSettingsModalOpen || isPlaylistModalOpen;
  }

  function isCurrentMediaPaused() {
    return isPhotoItem(videos[currentIndex]) ? (userPausedManually || !isAutoAdvance) : videoCurrent.paused;
  }

  function wakeControls() {
    clearTimeout(idleTimer);
    container.classList.remove('idle-hidden');

    if (isCurrentMediaPaused() || isAnyModalOpen()) {
      return;
    }

    idleTimer = setTimeout(() => {
      if (!isCurrentMediaPaused() && !isAnyModalOpen()) {
        container.classList.add('idle-hidden');
      }
    }, 2500);
  }

  function scheduleIdleHide() {
    clearTimeout(idleTimer);

    if (isCurrentMediaPaused() || isAnyModalOpen()) {
      return;
    }

    // CRITICAL: If controls were already hidden, keep them hidden!
    // Never wake up controls during hands-free auto-advance or smooth background transitions!
    if (container.classList.contains('idle-hidden')) {
      return;
    }

    idleTimer = setTimeout(() => {
      if (!isCurrentMediaPaused() && !isAnyModalOpen()) {
        container.classList.add('idle-hidden');
      }
    }, 2500);
  }

  // Wake up controls on user activity (with coordinate filter for pointermove)
  let lastPointerX = -1;
  let lastPointerY = -1;

  window.addEventListener('pointermove', (e) => {
    // Ignore touch pointer movement so swiping on mobile never wakes hidden controls
    if (e.pointerType === 'touch') {
      return;
    }
    // Ignore synthetic pointermove events dispatched by browser during CSS transforms
    if (e.clientX === lastPointerX && e.clientY === lastPointerY) {
      return;
    }
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    wakeControls();
  }, { passive: true });

  // Wake controls on keyboard activity (Space, Esc, Arrows)
  ['keydown'].forEach(evt => {
    window.addEventListener(evt, wakeControls, { passive: true });
  });

  // Only wake controls if the user explicitly/manually paused the video!
  // Internal pause during slide transitions or ended events will NOT wake controls!
  videoCurrent.addEventListener('pause', () => {
    if (userPausedManually) {
      wakeControls();
    }
  });

  // ==========================================
  // 4. Media Filter Tabs (Top Bar)
  // ==========================================
  function updateMediaFilterUI() {
    mediaFilterTabs.querySelectorAll('.filter-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.filter === mediaFilter);
    });
  }

  mediaFilterTabs.querySelectorAll('.filter-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextFilter = btn.dataset.filter;
      if (!MEDIA_FILTERS.includes(nextFilter) || nextFilter === mediaFilter) return;
      clearBlobCache();
      fetchFeed(true, { filterOverride: nextFilter, startItemOverride: '' });
    });
  });

  // ==========================================
  // 5. Unified Playback Settings Sheet
  // ==========================================
  function updateQualityUI() {
    qualityOptionsEl.innerHTML = QUALITY_PRESETS.map(q => `
      <div class="quality-option-item ${q.id === currentQuality ? 'selected' : ''}" data-id="${q.id}">
        <div>
          <span class="quality-name">${q.name}</span>
          <span class="quality-desc">${q.desc}</span>
        </div>
        <div class="quality-check">✓</div>
      </div>
    `).join('');

    qualityOptionsEl.querySelectorAll('.quality-option-item').forEach(el => {
      el.addEventListener('click', () => {
        const selectedId = el.dataset.id;
        if (selectedId !== currentQuality) {
          switchQuality(selectedId);
        }
        closeSettingsModal();
      });
    });
  }

  function updateOrderAndAutoNextUI() {
    orderModeOptionsEl.innerHTML = [
      { val: true, title: '随机推荐', desc: '洗牌播放' },
      { val: false, title: '顺序播放', desc: '按目录名称' }
    ].map(o => `
      <div class="viewport-pill ${isRandom === o.val ? 'selected' : ''}" data-val="${o.val}">
        <span class="viewport-pill-title">${o.title}</span>
        <span class="viewport-pill-desc">${o.desc}</span>
      </div>
    `).join('');

    orderModeOptionsEl.querySelectorAll('.viewport-pill').forEach(el => {
      el.addEventListener('click', () => {
        const nextVal = el.dataset.val === 'true';
        if (nextVal !== isRandom) {
          isRandom = nextVal;
          localStorage.setItem('shorts_random', isRandom);
          updateOrderAndAutoNextUI();
          const currentItem = videos[currentIndex];
          startItemId = currentItem ? (currentItem.id || currentItem.Id) : startItemId;
          clearBlobCache();
          flashCenterNotice(isRandom ? '已开启随机流' : '已切换为顺序播放');
          fetchFeed(true);
        }
      });
    });

    autoNextModeOptionsEl.innerHTML = [
      { val: true, title: '自动连播', desc: '播完/到时切下个' },
      { val: false, title: '单项停留', desc: '视频循环/图片静止' }
    ].map(o => `
      <div class="viewport-pill ${isAutoAdvance === o.val ? 'selected' : ''}" data-val="${o.val}">
        <span class="viewport-pill-title">${o.title}</span>
        <span class="viewport-pill-desc">${o.desc}</span>
      </div>
    `).join('');

    autoNextModeOptionsEl.querySelectorAll('.viewport-pill').forEach(el => {
      el.addEventListener('click', () => {
        const nextVal = el.dataset.val === 'true';
        if (nextVal !== isAutoAdvance) {
          isAutoAdvance = nextVal;
          localStorage.setItem('shorts_auto_advance', isAutoAdvance);
          videoCurrent.loop = !isAutoAdvance;
          updateOrderAndAutoNextUI();
          flashCenterNotice(isAutoAdvance ? '已开启自动连播' : '已切换为单项停留');
          if (isPhotoItem(videos[currentIndex])) {
            if (isAutoAdvance && !isSettingsModalOpen) {
              startPhotoSlideshow();
            } else {
              cancelPhotoSlideshow();
              updateProgressVisual(0);
            }
          }
        }
      });
    });

    photoIntervalOptionsEl.innerHTML = PHOTO_INTERVALS.map(sec => `
      <div class="setting-chip ${photoIntervalSec === sec ? 'selected' : ''}" data-sec="${sec}">${sec}s</div>
    `).join('');

    photoIntervalOptionsEl.querySelectorAll('.setting-chip').forEach(el => {
      el.addEventListener('click', () => {
        const sec = parseInt(el.dataset.sec, 10);
        if (sec && sec !== photoIntervalSec) {
          photoIntervalSec = sec;
          localStorage.setItem('shorts_photo_interval', String(sec));
          updateOrderAndAutoNextUI();
          flashCenterNotice(`图片轮播间隔: ${sec}s`);
        }
      });
    });
  }

  function updateSettingsModalUI() {
    updateOrderAndAutoNextUI();
    updateDisplaySettingsUI();
    updateQualityUI();
  }

  function openSettingsModal() {
    isSettingsModalOpen = true;
    cancelPhotoSlideshow();
    updateSettingsModalUI();
    settingsModal.classList.add('active');
    wakeControls();
  }

  function closeSettingsModal() {
    isSettingsModalOpen = false;
    settingsModal.classList.remove('active');
    if (isPhotoItem(videos[currentIndex]) && isAutoAdvance && !userPausedManually) {
      startPhotoSlideshow();
    }
    scheduleIdleHide();
  }

  function switchQuality(newQualityId) {
    currentQuality = newQualityId;
    localStorage.setItem('shorts_quality', currentQuality);
    updateQualityUI();

    const preset = QUALITY_PRESETS.find(q => q.id === currentQuality) || QUALITY_PRESETS[0];
    flashCenterNotice(`画质已切换: ${preset.name}`);

    clearBlobCache();

    if (videos.length && currentIndex < videos.length && !isPhotoItem(videos[currentIndex])) {
      const item = videos[currentIndex];
      const prevTime = videoCurrent.currentTime || 0;

      videoPrev.removeAttribute('src');
      videoPrev.dataset.src = '';
      videoNext.removeAttribute('src');
      videoNext.dataset.src = '';

      userPausedManually = false;
      loadCurrentVideoSource(item, prevTime, true);
    }
  }

  btnSettings.addEventListener('click', openSettingsModal);
  btnCloseSettings.addEventListener('click', closeSettingsModal);
  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) closeSettingsModal();
  });

  // ==========================================
  // 5.5 Playlist / Starting Video Picker
  // ==========================================
  let playlistSearchTimer = null;
  let playlistAbortCtrl = null;
  let playlistItemsCache = [];
  let playlistTotalCount = 0;
  let playlistLoading = false;
  let playlistCurrentQuery = '';

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text || '';
    return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function buildThumbUrl(itemId) {
    let url = `/Items/${encodeURIComponent(itemId)}/Images/Primary?maxWidth=160&quality=80`;
    if (token) url += `&api_key=${encodeURIComponent(token)}`;
    return url;
  }

  function renderPlaylistItems(items, totalCount) {
    playlistCount.textContent = totalCount > 0 ? `(${totalCount})` : '';
    if (!items.length) {
      playlistItemsEl.innerHTML = '<div class="playlist-empty">没有找到匹配的内容</div>';
      return;
    }

    const activeItem = videos[currentIndex];
    const activeId = activeItem ? (activeItem.id || activeItem.Id) : '';

    const rowsHtml = items.map((it, idx) => {
      const id = it.id || it.Id;
      const name = it.name || it.Name || '未命名内容';
      const parentName = it.parentName || it.ParentName || '';
      const isPhoto = isPhotoItem(it);
      const dur = isPhoto ? '图片' : formatDuration(it.durationSeconds || it.DurationSeconds || 0);
      const isActive = id === activeId;
      const metaParts = [];
      if (isActive) metaParts.push('当前');
      if (parentName && !folderId) metaParts.push(parentName);
      metaParts.push(dur);
      const thumbUrl = buildThumbUrl(id);
      return `
        <div class="playlist-item ${isActive ? 'active' : ''}" data-id="${escapeHtml(id)}" data-name="${escapeHtml(name)}">
          <div class="playlist-thumb-wrap">
            <img class="playlist-thumb" src="${escapeHtml(thumbUrl)}" loading="lazy" decoding="async" alt="">
          </div>
          <div class="playlist-item-info">
            <span class="playlist-item-name">${idx + 1}. ${escapeHtml(name)}</span>
            <span class="playlist-item-meta">${escapeHtml(metaParts.join(' · '))}</span>
          </div>
        </div>
      `;
    }).join('');

    const hasMorePlaylist = items.length < totalCount;
    const footerHtml = hasMorePlaylist
      ? `<div id="playlist-load-more" class="playlist-empty" style="cursor:pointer;padding:12px 0;">还有 ${totalCount - items.length} 项内容，向下滚动或点击加载更多</div>`
      : '';

    playlistItemsEl.innerHTML = rowsHtml + footerHtml;

    playlistItemsEl.querySelectorAll('.playlist-thumb').forEach(img => {
      img.addEventListener('error', () => {
        img.style.display = 'none';
      }, { once: true });
    });

    playlistItemsEl.querySelectorAll('.playlist-item').forEach(el => {
      el.addEventListener('click', () => {
        const pickedId = el.dataset.id;
        const pickedName = el.dataset.name;
        closePlaylistModal();
        if (!pickedId) return;

        startItemId = pickedId;
        clearBlobCache();
        flashCenterNotice(`从「${pickedName.slice(0, 14)}${pickedName.length > 14 ? '...' : ''}」开始`);
        fetchFeed(true);
      });
    });

    const loadMoreEl = document.getElementById('playlist-load-more');
    if (loadMoreEl) {
      loadMoreEl.addEventListener('click', () => {
        loadPlaylistItems(playlistCurrentQuery, true);
      });
    }
  }

  function loadPlaylistItems(queryText = '', append = false) {
    if (append) {
      if (playlistLoading || playlistItemsCache.length >= playlistTotalCount) return;
    } else {
      if (playlistAbortCtrl) {
        playlistAbortCtrl.abort();
        playlistAbortCtrl = null;
      }
      playlistCurrentQuery = queryText;
      playlistItemsCache = [];
      playlistTotalCount = 0;
      playlistItemsEl.innerHTML = '<div class="playlist-empty">加载中...</div>';
    }

    playlistLoading = true;
    const abortCtrl = new AbortController();
    playlistAbortCtrl = abortCtrl;
    const startIdx = append ? playlistItemsCache.length : 0;

    let url = `/Shorts/Items?startIndex=${startIdx}&limit=200&mediaFilter=${encodeURIComponent(mediaFilter)}`;
    if (folderId) url += `&folderId=${encodeURIComponent(folderId)}`;
    if (userId) url += `&userId=${encodeURIComponent(userId)}`;
    if (playlistCurrentQuery) url += `&q=${encodeURIComponent(playlistCurrentQuery)}`;
    if (token) url += `&api_key=${encodeURIComponent(token)}`;

    fetch(url, { headers: buildAuthHeaders(), signal: abortCtrl.signal })
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(res => {
        if (playlistAbortCtrl !== abortCtrl) return;
        const items = res.items || res.Items || [];
        playlistTotalCount = res.totalRecordCount || res.TotalRecordCount || items.length;
        playlistItemsCache = append ? playlistItemsCache.concat(items) : items;
        renderPlaylistItems(playlistItemsCache, playlistTotalCount);
      })
      .catch(err => {
        if (err && err.name === 'AbortError') return;
        if (playlistAbortCtrl !== abortCtrl) return;
        console.error('[Shorts] Load playlist items error:', err);
        if (!append) {
          playlistItemsEl.innerHTML = '<div class="playlist-empty">列表加载失败</div>';
        }
      })
      .finally(() => {
        if (playlistAbortCtrl === abortCtrl) {
          playlistAbortCtrl = null;
          playlistLoading = false;
        }
      });
  }

  playlistItemsEl.addEventListener('scroll', () => {
    if (playlistLoading || playlistItemsCache.length >= playlistTotalCount) return;
    if (playlistItemsEl.scrollTop + playlistItemsEl.clientHeight >= playlistItemsEl.scrollHeight - 80) {
      loadPlaylistItems(playlistCurrentQuery, true);
    }
  }, { passive: true });

  function openPlaylistModal() {
    isPlaylistModalOpen = true;
    cancelPhotoSlideshow();
    playlistModal.classList.add('active');
    wakeControls();
    loadPlaylistItems(playlistSearch.value.trim());
  }

  function closePlaylistModal() {
    isPlaylistModalOpen = false;
    playlistModal.classList.remove('active');
    if (isPhotoItem(videos[currentIndex]) && isAutoAdvance && !userPausedManually) {
      startPhotoSlideshow();
    }
    scheduleIdleHide();
  }

  btnPlaylist.addEventListener('click', openPlaylistModal);
  btnClosePlaylist.addEventListener('click', closePlaylistModal);
  playlistModal.addEventListener('click', (e) => {
    if (e.target === playlistModal) closePlaylistModal();
  });
  playlistSearch.addEventListener('input', () => {
    clearTimeout(playlistSearchTimer);
    playlistSearchTimer = setTimeout(() => {
      loadPlaylistItems(playlistSearch.value.trim());
    }, 220);
  });

  // ==========================================
  // 6. Playback & Touch Interactions
  // ==========================================
  function togglePlayPause() {
    if (isPhotoItem(videos[currentIndex])) {
      if (!isAutoAdvance) {
        wakeControls();
        flashCenterNotice('请在设置中开启自动连播');
        return;
      }
      if (userPausedManually) {
        userPausedManually = false;
        startPhotoSlideshow();
        showCenterIcon('play');
        scheduleIdleHide();
      } else {
        userPausedManually = true;
        cancelPhotoSlideshow();
        showCenterIcon('pause');
        wakeControls();
      }
      return;
    }

    if (videoCurrent.paused) {
      userPausedManually = false;
      playCurrentVideo();
      showCenterIcon('play');
      scheduleIdleHide();
    } else {
      userPausedManually = true;
      videoCurrent.pause();
      showCenterIcon('pause');
      wakeControls();
    }
  }

  function showCenterIcon(type) {
    if (type === 'play') {
      centerIndicator.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
    } else {
      centerIndicator.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>';
    }
    centerIndicator.classList.add('visible');
    setTimeout(() => {
      centerIndicator.classList.remove('visible');
    }, 450);
  }

  function flashCenterNotice(text) {
    centerIndicator.textContent = '';
    const span = document.createElement('span');
    span.style.cssText = 'font-size:13px;padding:6px 14px;color:#fff;white-space:nowrap';
    span.textContent = text;
    centerIndicator.appendChild(span);
    centerIndicator.classList.add('visible');
    setTimeout(() => {
      centerIndicator.classList.remove('visible');
    }, 700);
  }

  function triggerHeartAnimation(x, y) {
    const heart = document.createElement('div');
    heart.className = 'heart-burst';
    heart.style.left = `${x}px`;
    heart.style.top = `${y}px`;
    heart.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
    document.body.appendChild(heart);
    setTimeout(() => heart.remove(), 800);
  }

  function toggleLike(e) {
    if (!videos.length) return;
    const item = videos[currentIndex];
    const itemId = item.id || item.Id;

    if (likedItems.has(itemId)) {
      likedItems.delete(itemId);
      btnLike.classList.remove('liked');
      likeLabel.textContent = '喜欢';
    } else {
      likedItems.add(itemId);
      btnLike.classList.add('liked');
      likeLabel.textContent = '已赞';
      if (e) triggerHeartAnimation(e.clientX || window.innerWidth / 2, e.clientY || window.innerHeight / 2);
    }
    localStorage.setItem('shorts_likes', JSON.stringify(Array.from(likedItems)));
  }

  // Gesture & Tap/Swipe Handling
  // ==========================================
  let touchStartX = 0;
  let touchStartY = 0;
  let touchDiffY = 0;
  let gestureAxis = null; // null | 'horizontal' | 'vertical'
  let seekStartTime = 0;
  let seekPreviewTarget = 0;
  let seekPreviewHideTimer = null;
  let seekItemId = '';
  let activeTouchId = null;
  let longPressTimer = null;
  let longPressTriggered = false;
  let wasPlayingBeforeScrub = false;
  let liveScrubStartTime = 0;
  let liveScrubItemId = '';
  let lastLiveSeekMs = 0;
  let lastLiveSeekTime = -1;
  let isSwiping = false;
  let isTouchMoved = false;
  let touchActive = false;
  let lastTouchEndTime = 0;
  let lastTapTime = 0;
  let tapTimer = null;
  let isScrubbing = false;
  let scrubPointerId = null;
  let scrubTargetTime = 0;
  let scrubItemId = '';

  function toggleControls() {
    if (container.classList.contains('idle-hidden')) {
      wakeControls();
    } else {
      clearTimeout(idleTimer);
      container.classList.add('idle-hidden');
    }
  }

  function clearLongPressTimer() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function canLiveScrub() {
    return currentQuality === 'original' && !hlsCurrent && !isPhotoItem(videos[currentIndex]);
  }

  function beginLiveScrub() {
    wasPlayingBeforeScrub = false;
    liveScrubStartTime = 0;
    liveScrubItemId = '';
    lastLiveSeekMs = 0;
    lastLiveSeekTime = -1;
    if (!canLiveScrub()) return;
    liveScrubStartTime = videoCurrent.currentTime || 0;
    liveScrubItemId = getCurrentVideoId();
    wasPlayingBeforeScrub = !videoCurrent.paused && !userPausedManually;
    if (wasPlayingBeforeScrub) {
      videoCurrent.pause();
    }
  }

  function applyLiveScrubFrame(targetTime) {
    if (!canLiveScrub() || videoCurrent.seeking) return;
    const now = performance.now();
    if (now - lastLiveSeekMs < 90 || Math.abs(targetTime - lastLiveSeekTime) < 0.35) return;
    lastLiveSeekMs = now;
    lastLiveSeekTime = targetTime;
    try {
      videoCurrent.currentTime = targetTime;
    } catch (err) {}
  }

  function endLiveScrub(shouldResume, restoreStart = false) {
    const sameItem = Boolean(liveScrubItemId && liveScrubItemId === getCurrentVideoId());
    const startTime = liveScrubStartTime;
    const resume = wasPlayingBeforeScrub && shouldResume && sameItem && !userPausedManually;
    wasPlayingBeforeScrub = false;
    liveScrubStartTime = 0;
    liveScrubItemId = '';
    lastLiveSeekMs = 0;
    lastLiveSeekTime = -1;
    if (restoreStart && sameItem && videoCurrent.duration && isFinite(videoCurrent.duration)) {
      try {
        videoCurrent.currentTime = startTime;
        updateProgressVisual((startTime / videoCurrent.duration) * 100);
      } catch (err) {}
    }
    if (resume) {
      playCurrentVideo();
    }
  }

  function getCurrentVideoId() {
    const item = videos[currentIndex];
    return item ? (item.id || item.Id || '') : '';
  }

  function findTouchById(touchList, id) {
    if (!touchList || id === null) return null;
    for (let i = 0; i < touchList.length; i++) {
      if (touchList[i].identifier === id) return touchList[i];
    }
    return null;
  }

  function cancelActiveSeeks(restorePlayback = true) {
    clearLongPressTimer();
    longPressTriggered = false;
    if (isScrubbing) {
      const capturedId = scrubPointerId;
      isScrubbing = false;
      scrubPointerId = null;
      scrubItemId = '';
      if (capturedId !== null) {
        try {
          progressContainer.releasePointerCapture(capturedId);
        } catch (err) {}
      }
      endLiveScrub(restorePlayback, restorePlayback);
    }
    if (touchActive || gestureAxis === 'horizontal') {
      const wasHorizontal = gestureAxis === 'horizontal';
      touchActive = false;
      activeTouchId = null;
      gestureAxis = null;
      isSwiping = false;
      isTouchMoved = false;
      touchDiffY = 0;
      seekItemId = '';
      viewport.style.transform = 'translateY(0)';
      if (wasHorizontal) {
        endLiveScrub(restorePlayback, restorePlayback);
      }
    }
    progressContainer.classList.remove('scrubbing');
    hideSeekPreview();
  }

  function updateProgressVisual(pct) {
    const clamped = Math.max(0, Math.min(100, pct));
    progressFill.style.width = `${clamped}%`;
    progressThumb.style.left = `${clamped}%`;
  }

  function showSeekPreview(targetTime, duration, deltaSec = null, autoHideMs = 0) {
    if (!seekPreview || !isFinite(duration) || duration <= 0) return;
    clearTimeout(seekPreviewHideTimer);
    const timeText = `${formatDuration(targetTime)} / ${formatDuration(duration)}`;
    if (deltaSec !== null && deltaSec !== 0) {
      const prefix = deltaSec > 0 ? `▶▶ +${deltaSec}s` : `◀◀ ${deltaSec}s`;
      seekPreview.textContent = `${prefix}  ·  ${timeText}`;
    } else {
      seekPreview.textContent = timeText;
    }
    seekPreview.classList.add('visible');
    if (autoHideMs > 0) {
      seekPreviewHideTimer = setTimeout(() => {
        seekPreview.classList.remove('visible');
      }, autoHideMs);
    }
  }

  function hideSeekPreview() {
    clearTimeout(seekPreviewHideTimer);
    if (seekPreview) seekPreview.classList.remove('visible');
  }

  function seekByDelta(deltaSeconds) {
    const dur = videoCurrent.duration;
    if (!dur || !isFinite(dur)) return;
    const target = Math.max(0, Math.min(dur, (videoCurrent.currentTime || 0) + deltaSeconds));
    videoCurrent.currentTime = target;
    updateProgressVisual((target / dur) * 100);
    showSeekPreview(target, dur, Math.round(deltaSeconds), 700);
    wakeControls();
  }

  function isScrollableModalTarget(target) {
    return Boolean(target && target.closest('.playlist-list, .settings-sheet'));
  }

  // Unconditionally block document-level elastic rubber-banding on mobile browsers,
  // except inside scrollable modal lists
  document.addEventListener('touchmove', (e) => {
    if (isScrollableModalTarget(e.target)) return;
    if (e.cancelable) {
      e.preventDefault();
    }
  }, { passive: false });

  window.addEventListener('touchstart', (e) => {
    // Exclude touches on interactive buttons, progress bar, or modal sheet
    if (e.target.closest('button, input, .action-item, .progress-container, .modal-backdrop')) {
      if (gestureAxis === 'horizontal') {
        cancelActiveSeeks();
      }
      touchActive = false;
      activeTouchId = null;
      return;
    }

    // Multi-touch cancels any active horizontal seek to avoid stuck scrubbing state
    if (e.touches.length > 1 || touchActive) {
      cancelActiveSeeks();
      return;
    }

    const t = e.touches[0];
    touchActive = true;
    activeTouchId = t.identifier;
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    touchDiffY = 0;
    gestureAxis = null;
    seekStartTime = videoCurrent.currentTime || 0;
    seekPreviewTarget = seekStartTime;
    seekItemId = getCurrentVideoId();
    isSwiping = false;
    isTouchMoved = false;
    longPressTriggered = false;
    clearLongPressTimer();
    viewport.style.transition = 'none';

    const pressX = t.clientX;
    const pressY = t.clientY;
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      if (!touchActive || isTouchMoved || gestureAxis || !videos.length) return;
      longPressTriggered = true;
      if (navigator.vibrate) {
        try { navigator.vibrate(25); } catch (err) {}
      }
      const item = videos[currentIndex];
      const wasLiked = item && likedItems.has(item.id || item.Id);
      toggleLike({ clientX: pressX, clientY: pressY });
      flashCenterNotice(wasLiked ? '已取消收藏' : '已收藏');
    }, 480);
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (isScrollableModalTarget(e.target)) return;
    if (e.cancelable) {
      e.preventDefault();
    }
    if (!touchActive || longPressTriggered || e.touches.length !== 1) return;

    const t = findTouchById(e.touches, activeTouchId);
    if (!t) return;
    const diffX = t.clientX - touchStartX;
    const diffY = t.clientY - touchStartY;

    // Movement > 5px indicates a genuine swipe rather than a tap
    if (Math.abs(diffX) > 5 || Math.abs(diffY) > 5) {
      isTouchMoved = true;
      clearLongPressTimer();
    }

    // Lock gesture direction once movement passes threshold
    if (!gestureAxis && (Math.abs(diffX) > 8 || Math.abs(diffY) > 8)) {
      const dur = videoCurrent.duration;
      const canSeekHorizontal = !isPhotoItem(videos[currentIndex]) && dur && isFinite(dur) && dur > 0;
      if (Math.abs(diffX) > Math.abs(diffY) * 1.2 && canSeekHorizontal) {
        gestureAxis = 'horizontal';
        progressContainer.classList.add('scrubbing');
        beginLiveScrub();
      } else {
        gestureAxis = 'vertical';
      }
    }

    isSwiping = true;

    if (gestureAxis === 'horizontal') {
      const dur = videoCurrent.duration;
      if (!dur || !isFinite(dur) || dur <= 0) return;
      viewport.style.transform = 'translateY(0)';
      const fullSwipeSeconds = Math.min(Math.max(dur * 0.6, 30), 150);
      const rawDelta = (diffX / Math.max(window.innerWidth, 320)) * fullSwipeSeconds;
      seekPreviewTarget = Math.max(0, Math.min(dur, seekStartTime + rawDelta));
      const deltaSec = Math.round(seekPreviewTarget - seekStartTime);
      updateProgressVisual((seekPreviewTarget / dur) * 100);
      showSeekPreview(seekPreviewTarget, dur, deltaSec);
      applyLiveScrubFrame(seekPreviewTarget);
      return;
    }

    if (gestureAxis === 'vertical') {
      touchDiffY = diffY;
      // Hard stop at boundary ends (no elastic rubber-band stretch on first/last video)
      let moveY = touchDiffY;
      if ((currentIndex === 0 && touchDiffY > 0) || (currentIndex === videos.length - 1 && touchDiffY < 0)) {
        moveY = 0;
      }
      viewport.style.transform = `translateY(${moveY}px)`;
    }
  }, { passive: false });

  function finishTouchGesture(e, cancelled = false) {
    if (!touchActive) return;
    const endedTouch = findTouchById(e.changedTouches, activeTouchId);
    if (!endedTouch) return;

    clearLongPressTimer();
    touchActive = false;
    activeTouchId = null;

    if (longPressTriggered) {
      longPressTriggered = false;
      lastTouchEndTime = Date.now();
      gestureAxis = null;
      isSwiping = false;
      isTouchMoved = false;
      touchDiffY = 0;
      return;
    }

    if (gestureAxis === 'horizontal') {
      const sameItem = Boolean(seekItemId && seekItemId === getCurrentVideoId());
      seekItemId = '';
      progressContainer.classList.remove('scrubbing');
      hideSeekPreview();
      if (!cancelled && sameItem && videoCurrent.duration && isFinite(videoCurrent.duration)) {
        videoCurrent.currentTime = seekPreviewTarget;
        updateProgressVisual((seekPreviewTarget / videoCurrent.duration) * 100);
      }
      endLiveScrub(sameItem, cancelled && sameItem);
      lastTouchEndTime = Date.now();
      gestureAxis = null;
      isSwiping = false;
      isTouchMoved = false;
      touchDiffY = 0;
      return;
    }

    seekItemId = '';
    const activeAxis = gestureAxis;
    gestureAxis = null;

    // If the finger dragged vertically -> handle video transition
    if (isSwiping && isTouchMoved && activeAxis === 'vertical' && !cancelled) {
      isSwiping = false;
      isTouchMoved = false;
      viewport.style.transition = 'transform 0.25s cubic-bezier(0.2, 0.9, 0.4, 1)';

      if (touchDiffY < -30) {
        goToNext();
      } else if (touchDiffY > 30) {
        goToPrev();
      } else {
        viewport.style.transform = 'translateY(0)';
      }
      touchDiffY = 0;
      return;
    }

    if (cancelled) {
      viewport.style.transition = 'transform 0.2s cubic-bezier(0.2, 0.9, 0.4, 1)';
      viewport.style.transform = 'translateY(0)';
      isSwiping = false;
      isTouchMoved = false;
      touchDiffY = 0;
      return;
    }

    isSwiping = false;

    // If the finger did not drag -> It's a genuine tap!
    if (!isTouchMoved) {
      lastTouchEndTime = Date.now();
      const touchPos = e.changedTouches ? e.changedTouches[0] : null;
      handleTapOrClick(touchPos ? touchPos.clientX : window.innerWidth / 2, touchPos ? touchPos.clientY : window.innerHeight / 2);
    }
    isTouchMoved = false;
  }

  window.addEventListener('touchend', (e) => finishTouchGesture(e, false));
  window.addEventListener('touchcancel', (e) => finishTouchGesture(e, true));

  // Desktop click on card-current
  cardCurrent.addEventListener('click', (e) => {
    // If this click is a synthetic ghost click following a touch on mobile, completely ignore it!
    if (Date.now() - lastTouchEndTime < 600) return;
    if (e.target.closest('.side-actions') || e.target.closest('.top-bar') || e.target.closest('.bottom-overlay') || e.target.closest('.modal-backdrop')) return;

    handleTapOrClick(e.clientX, e.clientY);
  });

  // Handle single tap (toggle controls) and double tap (toggle play/pause)
  function handleTapOrClick() {
    const now = Date.now();

    // Double tap -> Toggle Play / Pause!
    if (now - lastTapTime < 260) {
      clearTimeout(tapTimer);
      tapTimer = null;
      lastTapTime = 0;
      togglePlayPause();
      return;
    }

    // Single tap -> Show / Hide controls!
    lastTapTime = now;
    tapTimer = setTimeout(() => {
      tapTimer = null;
      toggleControls();
    }, 260);
  }

  // Mouse Wheel Gesture (throttled)
  let lastWheelTime = 0;
  window.addEventListener('wheel', (e) => {
    if (isAnyModalOpen()) return;
    const now = Date.now();
    if (now - lastWheelTime < 500) return;
    if (Math.abs(e.deltaY) > 35) {
      lastWheelTime = now;
      if (e.deltaY > 0) {
        goToNext();
      } else {
        goToPrev();
      }
    }
  }, { passive: true });

  function closeActiveModal() {
    if (isSettingsModalOpen) { closeSettingsModal(); return true; }
    if (isPlaylistModalOpen) { closePlaylistModal(); return true; }
    return false;
  }

  // Keyboard navigation
  window.addEventListener('keydown', (e) => {
    if (isAnyModalOpen()) {
      if (e.key === 'Escape') closeActiveModal();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'j') {
      goToNext();
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      goToPrev();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (isPhotoItem(videos[currentIndex])) goToPrev(); else seekByDelta(-5);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (isPhotoItem(videos[currentIndex])) goToNext(); else seekByDelta(5);
    } else if (e.key === ' ') {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key === 'Escape') {
      closeShorts();
    } else if (e.key === 'm') {
      toggleMute();
    } else if (e.key === 'l' || e.key === 'L') {
      isAutoAdvance = !isAutoAdvance;
      localStorage.setItem('shorts_auto_advance', isAutoAdvance);
      videoCurrent.loop = !isAutoAdvance;
      flashCenterNotice(isAutoAdvance ? '已开启自动连播' : '已切换为单项停留');
      if (isPhotoItem(videos[currentIndex])) {
        if (isAutoAdvance) startPhotoSlideshow(); else { cancelPhotoSlideshow(); updateProgressVisual(0); }
      }
    }
  });

  // Progress Bar live updating
  videoCurrent.addEventListener('timeupdate', () => {
    if (!videoCurrent.duration || isScrubbing || gestureAxis === 'horizontal') return;
    const pct = (videoCurrent.currentTime / videoCurrent.duration) * 100;
    updateProgressVisual(pct);

    if (videoCurrent.buffered.length > 0) {
      const bufferedEnd = videoCurrent.buffered.end(videoCurrent.buffered.length - 1);
      const bufPct = (bufferedEnd / videoCurrent.duration) * 100;
      progressBuffered.style.width = `${bufPct}%`;
    }
  });

  // Progress scrubbing (Pointer Events: smooth drag on both touch & mouse)
  function getScrubRatio(clientX) {
    const rect = progressContainer.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  progressContainer.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const dur = videoCurrent.duration;
    if (!dur || !isFinite(dur)) return;

    e.preventDefault();
    e.stopPropagation();
    isScrubbing = true;
    scrubPointerId = e.pointerId;
    scrubItemId = getCurrentVideoId();
    progressContainer.classList.add('scrubbing');
    try {
      progressContainer.setPointerCapture(e.pointerId);
    } catch (err) {}

    const ratio = getScrubRatio(e.clientX);
    scrubTargetTime = ratio * dur;
    beginLiveScrub();
    updateProgressVisual(ratio * 100);
    showSeekPreview(scrubTargetTime, dur);
    applyLiveScrubFrame(scrubTargetTime);
    wakeControls();
  });

  progressContainer.addEventListener('pointermove', (e) => {
    if (!isScrubbing || e.pointerId !== scrubPointerId) return;
    const dur = videoCurrent.duration;
    if (!dur || !isFinite(dur)) return;

    e.preventDefault();
    e.stopPropagation();
    const ratio = getScrubRatio(e.clientX);
    scrubTargetTime = ratio * dur;
    updateProgressVisual(ratio * 100);
    showSeekPreview(scrubTargetTime, dur);
    applyLiveScrubFrame(scrubTargetTime);
  });

  function finishProgressScrub(e, cancelled = false) {
    if (!isScrubbing || e.pointerId !== scrubPointerId) return;
    isScrubbing = false;
    const capturedId = scrubPointerId;
    const sameItem = Boolean(scrubItemId && scrubItemId === getCurrentVideoId());
    scrubPointerId = null;
    scrubItemId = '';
    progressContainer.classList.remove('scrubbing');
    try {
      progressContainer.releasePointerCapture(capturedId);
    } catch (err) {}
    hideSeekPreview();

    const dur = videoCurrent.duration;
    if (!cancelled && sameItem && dur && isFinite(dur)) {
      videoCurrent.currentTime = scrubTargetTime;
      updateProgressVisual((scrubTargetTime / dur) * 100);
    }
    endLiveScrub(sameItem, cancelled && sameItem);
    scheduleIdleHide();
  }

  progressContainer.addEventListener('pointerup', (e) => finishProgressScrub(e, false));
  progressContainer.addEventListener('pointercancel', (e) => finishProgressScrub(e, true));

  progressContainer.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  // Action Buttons
  function updateMuteState() {
    videoCurrent.muted = isMuted;
    videoPrev.muted = isMuted;
    videoNext.muted = isMuted;
    btnMute.innerHTML = isMuted
      ? '<svg viewBox="0 0 24 24"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>';
  }

  function toggleMute() {
    isMuted = !isMuted;
    localStorage.setItem('shorts_muted', isMuted);
    updateMuteState();
    flashCenterNotice(isMuted ? '已静音' : '已开启声音');
  }

  btnMute.addEventListener('click', toggleMute);

  const FORCED_RATIO_MAP = { '16-9': 16 / 9, '9-16': 9 / 16, '4-3': 4 / 3 };
  const supportsContainerQuery = Boolean(window.CSS && CSS.supports && CSS.supports('width', '1cqw'));

  function applyDisplayLayout() {
    if (viewportMode === 'phone') {
      container.classList.add('viewport-phone');
    } else {
      container.classList.remove('viewport-phone');
    }

    const ratioClasses = ['fit-cover', 'ratio-cover', 'ratio-fill', 'ratio-16-9', 'ratio-9-16', 'ratio-4-3'];
    const forcedRatio = FORCED_RATIO_MAP[currentRatio];
    const cw = container.clientWidth || window.innerWidth;
    const ch = container.clientHeight || window.innerHeight;

    [cardPrev, cardCurrent, cardNext].forEach(card => {
      card.classList.remove(...ratioClasses);
      if (currentRatio !== 'contain') {
        card.classList.add(`ratio-${currentRatio}`);
      }
      card.querySelectorAll('video, .photo-view').forEach(mediaEl => {
        if (forcedRatio && !supportsContainerQuery && cw > 0 && ch > 0) {
          const w = Math.min(cw, ch * forcedRatio);
          const h = Math.min(ch, cw / forcedRatio);
          mediaEl.style.width = `${Math.round(w)}px`;
          mediaEl.style.height = `${Math.round(h)}px`;
        } else {
          mediaEl.style.width = '';
          mediaEl.style.height = '';
        }
      });
    });
  }

  window.addEventListener('resize', () => {
    if (!supportsContainerQuery && FORCED_RATIO_MAP[currentRatio]) {
      applyDisplayLayout();
    }
  });

  function updateDisplaySettingsUI() {
    viewportModeOptionsEl.innerHTML = VIEWPORT_MODES.map(m => `
      <div class="viewport-pill ${m.id === viewportMode ? 'selected' : ''}" data-mode="${m.id}">
        <span class="viewport-pill-title">${m.name}</span>
        <span class="viewport-pill-desc">${m.desc}</span>
      </div>
    `).join('');

    viewportModeOptionsEl.querySelectorAll('.viewport-pill').forEach(el => {
      el.addEventListener('click', () => {
        const mode = el.dataset.mode;
        if (mode !== viewportMode) {
          viewportMode = mode;
          localStorage.setItem('shorts_viewport_mode', viewportMode);
          applyDisplayLayout();
          updateDisplaySettingsUI();
          const mObj = VIEWPORT_MODES.find(m => m.id === viewportMode);
          flashCenterNotice(`视口: ${mObj ? mObj.name : viewportMode}`);
        }
      });
    });

    ratioOptionsEl.innerHTML = RATIO_PRESETS.map(r => `
      <div class="setting-chip ${r.id === currentRatio ? 'selected' : ''}" data-ratio="${r.id}">${r.name}</div>
    `).join('');

    ratioOptionsEl.querySelectorAll('.setting-chip').forEach(el => {
      el.addEventListener('click', () => {
        const ratioId = el.dataset.ratio;
        if (ratioId !== currentRatio) {
          currentRatio = ratioId;
          localStorage.setItem('shorts_aspect_ratio', currentRatio);
          localStorage.setItem('shorts_fit_cover', String(currentRatio === 'cover'));
          applyDisplayLayout();
          updateDisplaySettingsUI();
          const rObj = RATIO_PRESETS.find(r => r.id === currentRatio);
          flashCenterNotice(`画面比例: ${rObj ? rObj.name : currentRatio}`);
        }
      });
    });
  }

  btnLike.addEventListener('click', toggleLike);

  function closeShorts() {
    cancelPhotoSlideshow();
    clearBlobCache();
    teardownCurrentPlayback();
    if (window.parent && window.parent !== window && window.parent.closeShortsModal) {
      window.parent.closeShortsModal();
    } else if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = '/web/index.html';
    }
  }

  window.addEventListener('pagehide', () => {
    cancelPhotoSlideshow();
    teardownCurrentPlayback();
  });

  btnClose.addEventListener('click', closeShorts);

  // Initialize
  videoCurrent.defaultMuted = isMuted;
  videoCurrent.muted = isMuted;
  videoCurrent.loop = !isAutoAdvance;
  updateMuteState();
  updateMediaFilterUI();
  applyDisplayLayout();
  updateSettingsModalUI();
  fetchFeed(true);

})();
