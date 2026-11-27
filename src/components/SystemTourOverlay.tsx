import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTour } from '@/contexts/TourContext';
import { VOICE_COMMAND_GUIDE } from '@/data/tourSteps';
import { MaterialIcon } from '@/components/ui/material-icon';
import { BrandLogo } from '@/components/BrandLogo';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
  radius: number;
}

const PAD = 10;

const SystemTourOverlay: React.FC = () => {
  const {
    isActive,
    isPlaying,
    steps,
    currentStepIndex,
    currentStep,
    currentCueIndex,
    activeWordIndex,
    stepProgress,
    isMuted,
    showSubtitles,
    speechRate,
    isFullscreen,
    voiceCommandsEnabled,
    voiceSupported,
    isListening,
    lastCommandFeedback,
    stopTour,
    restartTour,
    togglePlayPause,
    nextStep,
    prevStep,
    goToStep,
    replayStep,
    toggleMute,
    toggleSubtitles,
    cycleSpeechRate,
    toggleFullscreen,
    toggleVoiceCommands,
  } = useTour();

  const [spotlightRect, setSpotlightRect] = useState<SpotlightRect | null>(null);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [voiceHelpOpen, setVoiceHelpOpen] = useState(false);
  const [viewport, setViewport] = useState({ w: 1280, h: 800 });

  const scrolledStepRef = useRef<string | null>(null);
  const observedElRef = useRef<HTMLElement | null>(null);

  const measureTarget = useCallback(() => {
    if (!isActive || !currentStep) {
      setSpotlightRect(null);
      return null;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewport({ w: vw, h: vh });

    const selector = vw < 768 && currentStep.mobileSelector ? currentStep.mobileSelector : currentStep.selector;
    if (!selector) {
      setSpotlightRect(null);
      return null;
    }

    const el = document.querySelector(selector) as HTMLElement | null;
    if (!el) {
      setSpotlightRect(null);
      return null;
    }

    // Scroll target cleanly into view the first time it mounts for this slide
    const scrollKey = `${currentStepIndex}:${currentStep.id}`;
    if (
      scrolledStepRef.current !== scrollKey &&
      selector !== '[data-tour="main-workspace"]' &&
      selector !== '[data-tour="sidebar-nav"]' &&
      selector !== '[data-tour="top-bar"]' &&
      selector !== '[data-tour="mobile-nav"]' &&
      selector !== '[data-tour="header-actions"]' &&
      selector !== '[data-tour="quick-search"]'
    ) {
      scrolledStepRef.current = scrollKey;
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setSpotlightRect(null);
      return el;
    }

    const bottomReserve = showSubtitles ? 186 : 98;
    const top = Math.max(8, rect.top - PAD);
    const left = Math.max(8, rect.left - PAD);
    const maxBottom = Math.min(vh - bottomReserve, rect.bottom + PAD);
    const maxRight = Math.min(vw - 8, rect.right + PAD);
    const width = Math.max(48, maxRight - left);
    const height = Math.max(48, Math.min(maxBottom - top, vh - top - bottomReserve));

    setSpotlightRect({
      top,
      left,
      width,
      height,
      radius: Math.min(24, Math.min(width, height) / 4),
    });

    return el;
  }, [isActive, currentStep, currentStepIndex, showSubtitles]);

  // Dynamically lock spotlight onto lazy-loaded pages & resized widgets via MutationObserver + ResizeObserver
  useEffect(() => {
    if (!isActive || !currentStep) return;

    scrolledStepRef.current = null;
    observedElRef.current = null;

    let rafId: number | null = null;
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
              measureTarget();
            });
          })
        : null;

    const syncTarget = () => {
      const el = measureTarget();
      if (resizeObserver && el && observedElRef.current !== el) {
        if (observedElRef.current) {
          resizeObserver.unobserve(observedElRef.current);
        }
        observedElRef.current = el;
        resizeObserver.observe(el);
      }
    };

    syncTarget();
    const t1 = setTimeout(syncTarget, 180);
    const t2 = setTimeout(syncTarget, 550);
    const t3 = setTimeout(syncTarget, 1100);

    const mutationObserver = new MutationObserver(() => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncTarget);
    });
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    window.addEventListener('resize', syncTarget);
    window.addEventListener('scroll', syncTarget, true);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', syncTarget);
      window.removeEventListener('scroll', syncTarget, true);
    };
  }, [isActive, currentStep, currentStepIndex, measureTarget]);

  if (!isActive || !currentStep) return null;

  const activeSubtitleText = currentStep.subtitles[currentCueIndex] || currentStep.subtitles[0] || '';
  const activeSubtitleWords = activeSubtitleText.split(/\s+/).filter(Boolean);
  const isFirstStep = currentStepIndex === 0;
  const isLastStep = currentStepIndex === steps.length - 1;
  const isCenteredCinema = !spotlightRect || currentStep.id === 'welcome' || currentStep.id === 'tour-complete';

  // Safe clearance above the cinema subtitle bar + floating dock so the Brief Card NEVER overlaps them
  const bottomSafeClearance = showSubtitles ? 196 : 104;

  const getCardPositionStyle = (): React.CSSProperties => {
    const maxCardHeight = Math.max(230, viewport.h - bottomSafeClearance - 22);

    // Mobile (< 768px): place BELOW top-area spotlights so the highlighted element stays completely visible!
    if (viewport.w < 768) {
      if (!isCenteredCinema && spotlightRect) {
        const belowTop = spotlightRect.top + spotlightRect.height + 12;
        const availableBelow = viewport.h - bottomSafeClearance - belowTop;
        if (spotlightRect.top < viewport.h * 0.35 && availableBelow >= 230) {
          return {
            top: `${belowTop}px`,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'calc(100vw - 24px)',
            maxWidth: '460px',
            maxHeight: `${availableBelow - 6}px`,
          };
        }
      }

      return {
        top: isCenteredCinema ? '16px' : '14px',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'calc(100vw - 24px)',
        maxWidth: '460px',
        maxHeight: `${maxCardHeight}px`,
      };
    }

    // Centered presentation intro/outro or while a lazy route is mounting
    if (isCenteredCinema || !spotlightRect) {
      const centerTop = Math.max(24, (viewport.h - bottomSafeClearance) / 2);
      return {
        top: `${centerTop}px`,
        left: '50%',
        transform: 'translate(-50%, -50%)',
        width: 'min(620px, calc(100vw - 48px))',
        maxHeight: `${maxCardHeight}px`,
      };
    }

    const cardWidth = 440;
    const estCardHeight = 330;
    const maxAllowedTop = Math.max(20, viewport.h - bottomSafeClearance - estCardHeight);
    const spaceRight = viewport.w - (spotlightRect.left + spotlightRect.width);
    const spaceLeft = spotlightRect.left;
    const belowTop = spotlightRect.top + spotlightRect.height + 16;
    const availableBelow = viewport.h - bottomSafeClearance - belowTop;

    // Sidebar highlighted -> cleanly to the right of sidebar
    if (currentStep.selector === '[data-tour="sidebar-nav"]' && spaceRight >= cardWidth + 32) {
      return {
        top: `${Math.min(104, maxAllowedTop)}px`,
        left: `${spotlightRect.left + spotlightRect.width + 24}px`,
        width: `${cardWidth}px`,
        maxHeight: `${maxCardHeight}px`,
      };
    }

    // Header actions on top-right -> directly below on the right
    if (currentStep.selector === '[data-tour="header-actions"]') {
      return {
        top: `${Math.min(belowTop, maxAllowedTop)}px`,
        right: '24px',
        width: `${cardWidth}px`,
        maxHeight: `${Math.min(maxCardHeight, Math.max(250, availableBelow))}px`,
      };
    }

    // Top search bar -> centered cleanly below
    if (currentStep.selector === '[data-tour="quick-search"]') {
      return {
        top: `${Math.min(belowTop, maxAllowedTop)}px`,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(520px, calc(100vw - 48px))',
        maxHeight: `${Math.min(maxCardHeight, Math.max(250, availableBelow))}px`,
      };
    }

    // Wide feature bands (Dashboard KPIs, Tasks Controls, Jobs Summary, Petty Cash Header, Inventory Summary, Role Tabs, Invoices)
    // Place centered cleanly BELOW the highlighted widget whenever space allows so ZERO cards are covered!
    if (spotlightRect.width > viewport.w * 0.45 && availableBelow >= 250) {
      return {
        top: `${belowTop}px`,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(560px, calc(100vw - 48px))',
        maxHeight: `${availableBelow - 8}px`,
      };
    }

    // Side placement if there is room beside the highlighted target
    if (spaceRight >= cardWidth + 24) {
      return {
        top: `${Math.min(Math.max(24, spotlightRect.top), maxAllowedTop)}px`,
        left: `${spotlightRect.left + spotlightRect.width + 20}px`,
        width: `${cardWidth}px`,
        maxHeight: `${maxCardHeight}px`,
      };
    }

    if (spaceLeft >= cardWidth + 24) {
      return {
        top: `${Math.min(Math.max(24, spotlightRect.top), maxAllowedTop)}px`,
        left: `${spotlightRect.left - cardWidth - 20}px`,
        width: `${cardWidth}px`,
        maxHeight: `${maxCardHeight}px`,
      };
    }

    // Tall full-area panels (e.g. Team Chat or long Invoice Table) -> dock neatly top-right leaving left pane unobstructed
    return {
      top: `${Math.min(84, maxAllowedTop)}px`,
      right: '24px',
      width: `${cardWidth}px`,
      maxHeight: `${maxCardHeight}px`,
    };
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Interactive System Guided Tour"
      className="fixed inset-0 z-[100] pointer-events-auto select-none"
    >
      {/* ─── ANIMATED SVG SPOTLIGHT BACKDROP MASK ─── */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <mask id="dag-tour-spotlight-mask">
            <rect width="100%" height="100%" fill="white" />
            {!isCenteredCinema && spotlightRect && (
              <rect
                x={spotlightRect.left}
                y={spotlightRect.top}
                width={spotlightRect.width}
                height={spotlightRect.height}
                rx={spotlightRect.radius}
                ry={spotlightRect.radius}
                fill="black"
                style={{ transition: 'all 0.52s cubic-bezier(0.22, 1, 0.36, 1)' }}
              />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill={isCenteredCinema ? 'rgba(9, 13, 24, 0.80)' : 'rgba(9, 13, 24, 0.64)'}
          mask="url(#dag-tour-spotlight-mask)"
          style={{ transition: 'fill 0.35s ease' }}
        />
      </svg>

      {/* ─── ANIMATED GLOWING SPOTLIGHT HIGHLIGHT RING ─── */}
      {!isCenteredCinema && spotlightRect && (
        <div
          className="fixed pointer-events-none z-[101]"
          style={{
            top: spotlightRect.top,
            left: spotlightRect.left,
            width: spotlightRect.width,
            height: spotlightRect.height,
            borderRadius: spotlightRect.radius,
            transition: 'all 0.52s cubic-bezier(0.22, 1, 0.36, 1)',
            boxShadow:
              '0 0 0 3px #1C86BE, 0 0 0 7px rgba(28, 134, 190, 0.28), 0 0 36px rgba(28, 134, 190, 0.48)',
          }}
        >
          {spotlightRect.width >= 120 && (
            <span className="absolute -top-3 left-4 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3 py-0.5 text-[11px] font-display font-semibold text-white shadow-md">
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-ping" />
              Spotlight Focus
            </span>
          )}
        </div>
      )}

      {/* ─── TOP-CENTER LIVE VOICE COMMAND / STATUS FEEDBACK PILL ─── */}
      {lastCommandFeedback && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[106] animate-fade-in">
          <div className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-xl">
            <MaterialIcon name="mic" filled size={17} />
            <span>{lastCommandFeedback}</span>
          </div>
        </div>
      )}

      {/* ─── PRESENTATION SLIDE BRIEF CARD (SOLID OPAQUE HIGH-CONTRAST MATERIAL 3 SURFACE) ─── */}
      <div
        className="fixed z-[103] flex flex-col transition-all duration-500 ease-out"
        style={getCardPositionStyle()}
      >
        <div className="rounded-3xl bg-card border border-border shadow-2xl overflow-hidden flex flex-col max-h-full">
          {/* Design Asia + Google 4-color top accent strip */}
          <div className="h-1.5 w-full flex shrink-0">
            <span className="flex-1 bg-[#1C86BE]" />
            <span className="flex-1 bg-[#4285F4]" />
            <span className="flex-1 bg-[#FBBC05]" />
            <span className="flex-1 bg-[#34A853]" />
          </div>

          <div
            key={currentStep.id}
            className={cn(
              'overflow-y-auto custom-scrollbar animate-fade-in',
              isCenteredCinema ? 'p-4 sm:p-6 space-y-3 sm:space-y-4' : 'p-3.5 sm:p-4 space-y-2',
            )}
          >
            {/* Header Row */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {currentStep.id === 'welcome' || currentStep.id === 'tour-complete' ? (
                  <div className="inline-flex h-11 px-2 items-center justify-center rounded-2xl bg-surface-container shrink-0">
                    <BrandLogo variant="mark" markClassName="h-7" />
                  </div>
                ) : (
                  <div className="inline-flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-2xl bg-primary-container text-primary shrink-0">
                    <MaterialIcon name={currentStep.icon} filled size={23} />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-display font-bold uppercase tracking-wider text-primary">
                      {currentStep.category}
                    </span>
                    <span className="text-xs text-muted-foreground">•</span>
                    <span className="text-xs font-medium text-muted-foreground">
                      Slide {currentStepIndex + 1} of {steps.length}
                    </span>
                    <span
                      className={cn(
                        'hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        isPlaying
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-surface-container text-muted-foreground',
                      )}
                    >
                      <span
                        className={cn(
                          'h-1.5 w-1.5 rounded-full',
                          isPlaying ? 'bg-emerald-500 animate-pulse' : 'bg-muted-foreground/60',
                        )}
                      />
                      {isPlaying ? 'Auto-playing' : 'Paused'}
                    </span>
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-bold leading-snug text-foreground mt-0.5">
                    {currentStep.title}
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={stopTour}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors shrink-0"
                aria-label="Exit tour"
                title="Exit tour (Esc)"
              >
                <MaterialIcon name="close" size={20} />
              </button>
            </div>

            {/* Summary */}
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {currentStep.summary}
            </p>

            {/* Key Feature Points */}
            <div className="grid grid-cols-1 gap-1">
              {currentStep.highlights.map((item) => (
                <div
                  key={item}
                  className="flex items-start gap-2 rounded-xl bg-surface-container px-3 py-1.5 text-xs sm:text-[13px] text-foreground"
                >
                  <MaterialIcon name="check_circle" filled size={15} className="text-success mt-0.5 shrink-0" />
                  <span className="leading-snug">{item}</span>
                </div>
              ))}
            </div>

            {/* Step Progress & Interactive Slide Controls */}
            <div className="space-y-2 pt-1">
              <div className="h-1.5 w-full rounded-full bg-primary/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                  style={{ width: `${stepProgress}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {steps.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => goToStep(idx)}
                      title={`${idx + 1}. ${s.title}`}
                      className={cn(
                        'h-2 rounded-full transition-all duration-300',
                        idx === currentStepIndex
                          ? 'w-6 bg-primary'
                          : idx < currentStepIndex
                            ? 'w-2 bg-primary/50 hover:bg-primary'
                            : 'w-2 bg-border hover:bg-muted-foreground/50',
                      )}
                      aria-label={`Go to slide ${idx + 1}: ${s.title}`}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isFirstStep && (
                    <Button size="sm" variant="outline" onClick={prevStep} className="h-8 px-3 text-xs">
                      <MaterialIcon name="arrow_back" size={15} />
                      Back
                    </Button>
                  )}
                  {isLastStep ? (
                    <>
                      <Button size="sm" variant="outline" onClick={restartTour} className="h-8 px-3 text-xs">
                        <MaterialIcon name="replay" size={15} />
                        Replay
                      </Button>
                      <Button size="sm" onClick={stopTour} className="h-8 px-4 text-xs">
                        <MaterialIcon name="check" size={16} />
                        Finish Tour
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" onClick={nextStep} className="h-8 px-3.5 text-xs">
                      Next
                      <MaterialIcon name="arrow_forward" size={15} />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── FLOATING SYNCHRONIZED CINEMA SUBTITLES BAR (HIGH-CONTRAST SOLID DARK SURFACE) ─── */}
      {showSubtitles && (
        <div className="fixed bottom-[76px] sm:bottom-[84px] left-1/2 -translate-x-1/2 z-[104] w-[calc(100vw-16px)] max-w-3xl pointer-events-none px-1">
          <div className="rounded-2xl bg-slate-950/95 border border-white/15 px-4 sm:px-6 py-2.5 sm:py-3 shadow-2xl text-center">
            <div className="flex items-center justify-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1 text-[10px] font-display font-semibold uppercase tracking-wider text-[#7DD3FC]">
                <MaterialIcon name={isMuted ? 'subtitles' : 'graphic_eq'} size={14} />
                {isPlaying ? 'Live Subtitles' : 'Paused'}
              </span>
              <span className="text-[10px] text-white/55">
                {currentCueIndex + 1} / {currentStep.subtitles.length}
              </span>
            </div>
            <p className="text-xs sm:text-base md:text-[17px] leading-relaxed font-medium text-white">
              {activeSubtitleWords.map((word, idx) => {
                const isSpoken = idx < activeWordIndex;
                const isCurrent = idx === activeWordIndex;
                return (
                  <span
                    key={`${currentCueIndex}-${idx}`}
                    className={cn(
                      'inline-block mr-[0.32em] transition-colors duration-150',
                      isCurrent
                        ? 'text-[#7DD3FC] font-semibold underline decoration-[#7DD3FC]/80 underline-offset-4'
                        : isSpoken
                          ? 'text-white'
                          : 'text-white/70',
                    )}
                  >
                    {word}
                  </span>
                );
              })}
            </p>
          </div>
        </div>
      )}

      {/* ─── CHAPTERS OUTLINE POPOVER (SOLID OPAQUE CARD) ─── */}
      {chaptersOpen && (
        <div className="fixed bottom-[82px] left-1/2 -translate-x-1/2 z-[106] w-[calc(100vw-24px)] max-w-md rounded-3xl bg-card border border-border shadow-2xl p-3 animate-fade-in">
          <div className="flex items-center justify-between px-3 py-2 border-b border-border/70 mb-2">
            <div className="flex items-center gap-2">
              <MaterialIcon name="format_list_numbered" size={20} className="text-primary" />
              <span className="font-display font-semibold text-sm text-foreground">Tour Slides</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={cycleSpeechRate}
                className="sm:hidden h-7 px-2 rounded-full bg-surface-container text-[11px] font-mono font-semibold text-foreground"
                title="Playback speed"
              >
                {speechRate}x
              </button>
              <button
                type="button"
                onClick={() => {
                  replayStep();
                  setChaptersOpen(false);
                }}
                className="sm:hidden h-7 w-7 rounded-full inline-flex items-center justify-center bg-surface-container text-foreground"
                title="Replay slide"
              >
                <MaterialIcon name="replay" size={16} />
              </button>
              <button
                type="button"
                onClick={() => setChaptersOpen(false)}
                className="h-7 w-7 rounded-full inline-flex items-center justify-center hover:bg-secondary text-muted-foreground"
              >
                <MaterialIcon name="close" size={18} />
              </button>
            </div>
          </div>
          <div className="max-h-[250px] overflow-y-auto custom-scrollbar space-y-1">
            {steps.map((s, idx) => {
              const active = idx === currentStepIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    goToStep(idx);
                    setChaptersOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm transition-colors',
                    active
                      ? 'bg-primary-container text-primary-on-container font-semibold'
                      : 'hover:bg-surface-container text-foreground',
                  )}
                >
                  <MaterialIcon
                    name={s.icon}
                    filled={active}
                    size={19}
                    className={active ? 'text-primary' : 'text-muted-foreground'}
                  />
                  <span className="flex-1 truncate">
                    {idx + 1}. {s.title}
                  </span>
                  {idx < currentStepIndex && (
                    <MaterialIcon name="check_circle" filled size={16} className="text-success shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── VOICE COMMANDS CHEAT-SHEET POPOVER (SOLID OPAQUE CARD) ─── */}
      {voiceHelpOpen && (
        <div className="fixed bottom-[82px] left-1/2 -translate-x-1/2 z-[106] w-[calc(100vw-24px)] max-w-md rounded-3xl bg-card border border-border shadow-2xl p-4 animate-fade-in">
          <div className="flex items-center justify-between pb-2.5 border-b border-border/70 mb-2.5">
            <div className="flex items-center gap-2">
              <MaterialIcon name="record_voice_over" filled size={20} className="text-primary" />
              <div>
                <p className="font-display font-semibold text-sm text-foreground">Voice Commands</p>
                <p className="text-[11px] text-muted-foreground">
                  {voiceSupported
                    ? 'Tap the Mic button in the dock, then speak any phrase below'
                    : 'Voice commands are not supported in this browser'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setVoiceHelpOpen(false)}
              className="h-7 w-7 rounded-full inline-flex items-center justify-center hover:bg-secondary text-muted-foreground"
            >
              <MaterialIcon name="close" size={18} />
            </button>
          </div>
          <div className="max-h-[240px] overflow-y-auto custom-scrollbar space-y-1.5">
            {VOICE_COMMAND_GUIDE.map((cmd) => (
              <div
                key={cmd.phrases}
                className="flex items-center justify-between gap-3 rounded-xl bg-surface-container px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MaterialIcon name={cmd.icon} size={16} className="text-primary shrink-0" />
                  <span className="font-semibold text-foreground truncate">{cmd.phrases}</span>
                </div>
                <span className="text-muted-foreground shrink-0">{cmd.action}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─── FLOATING MATERIAL 3 PLAYBACK & VOICE CONTROL DOCK (GUARANTEED FIT ON 360px+ MOBILE) ─── */}
      <div
        className="fixed bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-[105] max-w-[calc(100vw-16px)]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex items-center gap-0.5 sm:gap-1.5 rounded-full bg-slate-950/95 border border-white/15 px-1.5 sm:px-3 py-1.5 text-white shadow-2xl">
          {/* Slides / Chapters */}
          <button
            type="button"
            onClick={() => {
              setVoiceHelpOpen(false);
              setChaptersOpen((p) => !p);
            }}
            className={cn(
              'inline-flex h-9 w-9 sm:w-auto sm:px-3 items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-colors shrink-0',
              chaptersOpen ? 'bg-white/20 text-white' : 'hover:bg-white/15 text-white/90',
            )}
            title="Tour slides"
            aria-label="Tour slides"
          >
            <MaterialIcon name="list" size={20} />
            <span className="hidden md:inline">Slides</span>
          </button>

          <div className="hidden sm:block h-5 w-px bg-white/15 shrink-0" />

          {/* Prev / Play-Pause / Next / Replay */}
          <button
            type="button"
            onClick={prevStep}
            disabled={isFirstStep}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-35 transition-colors shrink-0"
            title="Previous slide (←)"
            aria-label="Previous slide"
          >
            <MaterialIcon name="skip_previous" size={21} />
          </button>

          <button
            type="button"
            onClick={togglePlayPause}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary hover:bg-primary-hover text-white shadow-md transition-all active:scale-95 shrink-0"
            title={isPlaying ? 'Pause slideshow (Space)' : 'Play slideshow (Space)'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            <MaterialIcon name={isPlaying ? 'pause' : 'play_arrow'} filled size={23} />
          </button>

          <button
            type="button"
            onClick={nextStep}
            disabled={isLastStep}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-35 transition-colors shrink-0"
            title="Next slide (→)"
            aria-label="Next slide"
          >
            <MaterialIcon name="skip_next" size={21} />
          </button>

          {/* Replay & Speed: visible on sm+ (also accessible inside Slides drawer on mobile) */}
          <button
            type="button"
            onClick={replayStep}
            className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15 text-white/90 transition-colors shrink-0"
            title="Replay slide (R)"
            aria-label="Replay slide"
          >
            <MaterialIcon name="replay" size={20} />
          </button>

          <div className="hidden sm:block h-5 w-px bg-white/15 shrink-0" />

          <button
            type="button"
            onClick={cycleSpeechRate}
            className="hidden sm:inline-flex h-9 px-2.5 items-center justify-center rounded-full hover:bg-white/15 text-xs font-mono font-semibold text-white/90 transition-colors shrink-0"
            title="Change narration speed"
          >
            {speechRate}x
          </button>

          {/* Mute / Unmute */}
          <button
            type="button"
            onClick={toggleMute}
            className={cn(
              'inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors shrink-0',
              isMuted ? 'bg-red-500/25 text-red-300' : 'hover:bg-white/15 text-white/90',
            )}
            title={isMuted ? 'Unmute voice (M)' : 'Mute voice (M)'}
            aria-label={isMuted ? 'Unmute voice' : 'Mute voice'}
          >
            <MaterialIcon name={isMuted ? 'volume_off' : 'volume_up'} size={19} />
          </button>

          {/* Subtitles CC */}
          <button
            type="button"
            onClick={toggleSubtitles}
            className={cn(
              'inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors shrink-0',
              showSubtitles ? 'bg-primary/40 text-[#7DD3FC]' : 'hover:bg-white/15 text-white/75',
            )}
            title={showSubtitles ? 'Hide subtitles (C)' : 'Show subtitles (C)'}
            aria-label="Toggle subtitles"
          >
            <MaterialIcon name="subtitles" filled={showSubtitles} size={19} />
          </button>

          {/* Voice Commands Mic Toggle (Opt-In) */}
          <button
            type="button"
            onClick={toggleVoiceCommands}
            className={cn(
              'inline-flex h-9 w-9 sm:w-auto sm:px-3 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all shrink-0',
              voiceCommandsEnabled
                ? 'bg-[#EA4335] text-white shadow-md'
                : 'bg-white/10 hover:bg-white/20 text-white/90',
            )}
            title={voiceCommandsEnabled ? 'Turn off voice commands (V)' : 'Turn on voice commands (V)'}
            aria-label="Toggle voice commands"
          >
            <MaterialIcon
              name={voiceCommandsEnabled ? 'mic' : 'mic_none'}
              filled={voiceCommandsEnabled}
              size={19}
              className={isListening ? 'animate-pulse' : ''}
            />
            <span className="hidden sm:inline">
              {voiceCommandsEnabled ? (isListening ? 'Listening' : 'Voice ON') : 'Voice'}
            </span>
          </button>

          {/* Voice commands help */}
          <button
            type="button"
            onClick={() => {
              setChaptersOpen(false);
              setVoiceHelpOpen((p) => !p);
            }}
            className={cn(
              'inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors shrink-0',
              voiceHelpOpen ? 'bg-white/20 text-white' : 'hover:bg-white/15 text-white/85',
            )}
            title="View voice commands list"
            aria-label="View voice commands list"
          >
            <MaterialIcon name="help_outline" size={19} />
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15 text-white/85 transition-colors shrink-0"
            title={isFullscreen ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}
            aria-label="Toggle fullscreen"
          >
            <MaterialIcon name={isFullscreen ? 'fullscreen_exit' : 'fullscreen'} size={20} />
          </button>

          {/* Exit Tour */}
          <button
            type="button"
            onClick={stopTour}
            className="inline-flex h-9 w-9 sm:w-auto sm:px-3 items-center justify-center gap-1 rounded-full bg-white/15 hover:bg-red-500/85 text-xs font-semibold text-white transition-colors shrink-0"
            title="Exit tour (Esc)"
            aria-label="Exit tour"
          >
            <MaterialIcon name="close" size={18} />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default SystemTourOverlay;
