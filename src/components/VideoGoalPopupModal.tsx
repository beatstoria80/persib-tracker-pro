'use client';

import React, { useEffect, useState } from 'react';
import { useClubTracker } from '@/context/ClubTrackerContext';
import {
  VideoPopupDefaultSource,
  VideoPopupPosition,
  VideoPopupSize,
} from '@/types/club';
import {
  Play,
  X,
  Film,
  Settings,
  Copy,
  Check,
  RotateCcw,
  SlidersHorizontal,
  Maximize2,
  Minimize2,
} from 'lucide-react';

const SIZE_CLASS_MAP: Record<VideoPopupSize, string> = {
  compact: 'max-w-[350px]',
  standard: 'max-w-[400px]',
  cinema: 'max-w-[96vw] sm:max-w-3xl',
};

const POSITION_CONTAINER_MAP: Record<VideoPopupPosition, string> = {
  floating: 'items-end justify-center p-3 pb-24',
  center: 'items-center justify-center p-3.5 sm:p-5',
  bottom: 'items-end justify-center p-3 pb-24 sm:p-5',
};

export function VideoGoalPopupModal() {
  const {
    activeGoalVideo,
    setActiveGoalVideo,
    videoPopupConfig,
    updateVideoPopupConfig,
    resetVideoPopupConfig,
    isVideoPopupSettingsOpen,
    setIsVideoPopupSettingsOpen,
  } = useClubTracker();

  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);

  const isOpen = Boolean(activeGoalVideo || isVideoPopupSettingsOpen);
  const isFloatingMode = videoPopupConfig.position === 'floating' && !isVideoPopupSettingsOpen;

  const handleCloseAll = () => {
    setActiveGoalVideo(null);
    setIsVideoPopupSettingsOpen(false);
    setCopiedUrl(false);
  };

  useEffect(() => {
    if (!isOpen || !videoPopupConfig.closeOnEsc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveGoalVideo(null);
        setIsVideoPopupSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, videoPopupConfig.closeOnEsc, setActiveGoalVideo, setIsVideoPopupSettingsOpen]);

  if (!isOpen) return null;

  const sizeClass = SIZE_CLASS_MAP[videoPopupConfig.windowSize];
  const containerAlignClass = POSITION_CONTAINER_MAP[videoPopupConfig.position];

  // Keep background transparent/subtle like the reference screenshot so the app never turns into a black page
  const backdropClass = videoPopupConfig.backdropBlur
    ? 'bg-slate-950/25 backdrop-blur-[2px]'
    : 'bg-transparent';

  const containerPointerClass = isFloatingMode && !videoPopupConfig.closeOnBackdrop
    ? 'pointer-events-none'
    : 'pointer-events-auto';

  const handleCopyShareLink = async () => {
    if (!activeGoalVideo?.externalHighlightUrl || typeof navigator === 'undefined') return;
    try {
      await navigator.clipboard.writeText(activeGoalVideo.externalHighlightUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  const hasFullHighlightOption = Boolean(
    activeGoalVideo?.fullHighlightYoutubeId &&
      activeGoalVideo.fullHighlightYoutubeId !== activeGoalVideo.youtubeId
  );

  return (
    <div
      role="dialog"
      aria-modal={!isFloatingMode}
      aria-label={activeGoalVideo ? activeGoalVideo.title : 'Konfigurasi Sistem Jendela Pop-up Video'}
      className={`fixed inset-0 z-[100000] flex ${containerAlignClass} ${backdropClass} ${containerPointerClass} animate-in fade-in duration-200`}
      onClick={() => {
        if (videoPopupConfig.closeOnBackdrop) {
          handleCloseAll();
        }
      }}
    >
      <div
        className={`pointer-events-auto w-full ${sizeClass} rounded-3xl overflow-hidden shadow-[0_20px_50px_rgba(2,6,23,0.45)] border border-blue-500/40 bg-[#0B0F19] text-white transition-all animate-in zoom-in-95 duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pop-up Header (Tanpa tombol perbesar agar tidak membuka tampilan full layar gelap) */}
        <div className="p-3.5 sm:p-4 bg-gradient-to-r from-blue-950 via-[#0E1528] to-blue-950 border-b border-blue-900/40 flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 mb-1 flex-wrap">
              <span
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-black flex items-center gap-1 border ${
                  !activeGoalVideo
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30'
                    : activeGoalVideo.isShorts
                    ? 'bg-rose-600/20 text-rose-400 border-rose-500/30'
                    : activeGoalVideo.videoType === 'youtube'
                    ? 'bg-red-600/20 text-red-400 border-red-500/30'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                }`}
              >
                {!activeGoalVideo ? (
                  <>
                    <SlidersHorizontal className="w-2.5 h-2.5" />
                    <span>SISTEM POP-UP</span>
                  </>
                ) : (
                  <>
                    <Play className="w-2.5 h-2.5 fill-current" />
                    <span>
                      {activeGoalVideo.isShorts
                        ? 'YOUTUBE SHORTS GOL'
                        : activeGoalVideo.videoType === 'youtube'
                        ? 'YOUTUBE POP-UP'
                        : 'KLIP PEMAIN MP4'}
                    </span>
                  </>
                )}
              </span>
              <span className="text-[10px] font-mono text-slate-400 truncate">
                {activeGoalVideo
                  ? activeGoalVideo.matchTitle
                  : 'Pengaturan Jendela Pemutar Video Laga'}
              </span>
            </div>
            <h3 className="text-sm sm:text-base font-black text-white leading-snug truncate">
              {activeGoalVideo ? activeGoalVideo.title : 'Konfigurasi Jendela Pop-up Video'}
            </h3>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsVideoPopupSettingsOpen((prev) => !prev)}
              title="Konfigurasi Sistem Jendela Pop-up"
              aria-label="Konfigurasi Jendela Pop-up"
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
                isVideoPopupSettingsOpen
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCloseAll}
              aria-label="Tutup jendela pop-up"
              className="w-8 h-8 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-all active:scale-90 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* System Pop-up Configuration Panel */}
        {isVideoPopupSettingsOpen && (
          <div className="p-4 bg-[#090D18] border-b border-blue-900/40 space-y-3 max-h-[60vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-black text-cyan-300 uppercase tracking-wider">
                  Setting Sistem Konfigurasi Pop-up
                </p>
                <p className="text-[10.5px] text-slate-400">
                  Semua video gol diputar di jendela pop-up (tanpa berpindah halaman).
                </p>
              </div>
              <button
                type="button"
                onClick={resetVideoPopupConfig}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition-all cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            {/* Ukuran Jendela */}
            <div className="space-y-1">
              <span className="text-[10px] font-mono font-bold text-slate-400 uppercase">
                Ukuran Jendela Pop-up
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'compact', label: 'Ringkas' },
                    { id: 'standard', label: 'Standar' },
                    { id: 'cinema', label: 'Lebar' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateVideoPopupConfig({ windowSize: opt.id })}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      videoPopupConfig.windowSize === opt.id
                        ? 'bg-blue-600 text-white border-blue-400 shadow-xs'
                        : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Posisi Jendela */}
            <div className="space-y-1">
              <span className="text-[10px] font-mono font-bold text-slate-400 uppercase">
                Posisi Jendela
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'floating', label: 'Mengambang' },
                    { id: 'center', label: 'Tengah' },
                    { id: 'bottom', label: 'Bawah' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateVideoPopupConfig({ position: opt.id })}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      videoPopupConfig.position === opt.id
                        ? 'bg-blue-600 text-white border-blue-400 shadow-xs'
                        : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Prioritas Sumber Video */}
            <div className="space-y-1">
              <span className="text-[10px] font-mono font-bold text-slate-400 uppercase">
                Prioritas Sumber Putar
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'auto', label: 'Otomatis' },
                    { id: 'youtube', label: 'YouTube' },
                    { id: 'mp4', label: 'Klip MP4' },
                  ] as const
                ).map((opt: { id: VideoPopupDefaultSource; label: string }) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateVideoPopupConfig({ defaultSource: opt.id })}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                      videoPopupConfig.defaultSource === opt.id
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow-xs'
                        : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Boolean Behaviour Toggles */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              {(
                [
                  { key: 'autoplay', label: 'Autoplay Video' },
                  { key: 'mutedOnOpen', label: 'Mulai Tanpa Suara' },
                  { key: 'backdropBlur', label: 'Redupkan Latar' },
                  { key: 'closeOnBackdrop', label: 'Tutup Klik Luar' },
                  { key: 'closeOnEsc', label: 'Tutup Tombol ESC' },
                ] as const
              ).map((toggle) => {
                const enabled = videoPopupConfig[toggle.key];
                return (
                  <button
                    key={toggle.key}
                    type="button"
                    onClick={() =>
                      updateVideoPopupConfig({ [toggle.key]: !enabled })
                    }
                    className={`flex items-center justify-between px-2.5 py-2 rounded-xl border text-[10.5px] font-bold transition-all cursor-pointer ${
                      enabled
                        ? 'bg-blue-950/60 border-blue-500/40 text-white'
                        : 'bg-slate-900/80 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span className="truncate pr-2">{toggle.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black ${
                        enabled ? 'bg-emerald-500 text-slate-950' : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {enabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Goal Video Player Section */}
        {activeGoalVideo && (
          <>
            {/* In-Popup Source Switcher (YouTube Shorts / Full Highlight / Local MP4) */}
            {(activeGoalVideo.youtubeId || activeGoalVideo.videoUrl || hasFullHighlightOption) && (
              <div className="px-3.5 py-2 bg-[#090C15] border-b border-blue-900/30 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] text-slate-400 font-mono">Sumber di Pop-up:</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {activeGoalVideo.youtubeId && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveGoalVideo((prev) =>
                          prev ? { ...prev, videoType: 'youtube' } : null
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer ${
                        activeGoalVideo.videoType === 'youtube'
                          ? 'bg-red-600 text-white shadow-xs'
                          : 'bg-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      {activeGoalVideo.isShorts ? 'YouTube Shorts' : 'YouTube Resmi'}
                    </button>
                  )}
                  {hasFullHighlightOption && activeGoalVideo.fullHighlightYoutubeId && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveGoalVideo((prev) =>
                          prev && prev.fullHighlightYoutubeId
                            ? {
                                ...prev,
                                videoType: 'youtube',
                                isShorts: false,
                                youtubeId: prev.fullHighlightYoutubeId,
                                externalHighlightUrl: `https://www.youtube.com/watch?v=${prev.fullHighlightYoutubeId}`,
                              }
                            : prev
                        )
                      }
                      className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-slate-800 hover:bg-slate-700 text-cyan-300 transition-all cursor-pointer"
                    >
                      Highlight Penuh
                    </button>
                  )}
                  {activeGoalVideo.videoUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveGoalVideo((prev) =>
                          prev ? { ...prev, videoType: 'mp4' } : null
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer ${
                        activeGoalVideo.videoType === 'mp4'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      Klip Pemain MP4
                    </button>
                  )}
                </div>
              </div>
            )}

                {/* Embedded Video Player (Strictly In-Popup, Never Navigates Away, Fullscreen Enabled) */}
            <div className="relative bg-black aspect-video flex items-center justify-center overflow-hidden">
              {activeGoalVideo.videoType === 'youtube' && activeGoalVideo.youtubeId ? (
                <iframe
                  key={`${activeGoalVideo.youtubeId}-${videoPopupConfig.autoplay}-${videoPopupConfig.mutedOnOpen}`}
                  src={`https://www.youtube-nocookie.com/embed/${activeGoalVideo.youtubeId}?autoplay=${
                    videoPopupConfig.autoplay ? 1 : 0
                  }&mute=${videoPopupConfig.mutedOnOpen ? 1 : 0}&rel=0&modestbranding=1&playsinline=1`}
                  title={activeGoalVideo.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  allowFullScreen
                  className="w-full h-full border-0 select-none"
                />
              ) : activeGoalVideo.videoUrl ? (
                <video
                  key={activeGoalVideo.videoUrl}
                  src={activeGoalVideo.videoUrl}
                  controls
                  autoPlay={videoPopupConfig.autoplay}
                  muted={videoPopupConfig.mutedOnOpen}
                  playsInline
                  className="w-full h-full object-contain"
                >
                  Browser Anda tidak mendukung tag video.
                </video>
              ) : (
                <div className="p-6 text-center space-y-2">
                  <Film className="w-10 h-10 text-slate-500 mx-auto" />
                  <h4 className="text-xs font-black text-white">
                    Klip Video Gol Belum Tersedia untuk Laga Ini
                  </h4>
                  <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                    Mode pop-up aktif — tidak mengalihkan Anda ke halaman baru.
                  </p>
                </div>
              )}
            </div>

            {/* Video Description & Footer Actions */}
            <div className="p-3.5 sm:p-4 bg-[#0A0D16] space-y-2.5">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-200">
                  Aksi Gol:{' '}
                  <span className="text-emerald-400 font-black">{activeGoalVideo.scorer}</span> (
                  {activeGoalVideo.minute})
                </p>
                {activeGoalVideo.detail && (
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    {activeGoalVideo.detail}
                  </p>
                )}
              </div>

              <div className="pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      activeGoalVideo.isShorts ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'
                    } inline-block`}
                  />
                  <span>Mode Pop-up In-App</span>
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateVideoPopupConfig({
                        windowSize:
                          videoPopupConfig.windowSize === 'cinema' ? 'standard' : 'cinema',
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-cyan-300 transition-all active:scale-95 cursor-pointer"
                    title={
                      videoPopupConfig.windowSize === 'cinema'
                        ? 'Kembalikan ke ukuran standar'
                        : 'Perlebar jendela pop-up video'
                    }
                  >
                    {videoPopupConfig.windowSize === 'cinema' ? (
                      <>
                        <Minimize2 className="w-3 h-3" />
                        <span>Standar</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3 h-3" />
                        <span>Perlebar</span>
                      </>
                    )}
                  </button>
                  {activeGoalVideo.externalHighlightUrl && (
                    <button
                      type="button"
                      onClick={handleCopyShareLink}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 transition-all active:scale-95 cursor-pointer"
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Salin Link</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCloseAll}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white transition-all active:scale-95 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
