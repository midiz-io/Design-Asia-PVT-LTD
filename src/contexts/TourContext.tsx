import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionContext';
import { SYSTEM_TOUR_STEPS, TourStep } from '@/data/tourSteps';

type SpeechRate = 0.85 | 1 | 1.15 | 1.25;

interface TourContextValue {
  isActive: boolean;
  isPlaying: boolean;
  steps: TourStep[];
  currentStepIndex: number;
  currentStep: TourStep | null;
  currentCueIndex: number;
  activeWordIndex: number;
  stepProgress: number;
  isMuted: boolean;
  showSubtitles: boolean;
  speechRate: SpeechRate;
  isFullscreen: boolean;
  voiceCommandsEnabled: boolean;
  voiceSupported: boolean;
  isListening: boolean;
  lastCommandFeedback: string | null;
  startTour: (options?: { fromStep?: number; withVoiceCommands?: boolean }) => void;
  stopTour: () => void;
  restartTour: () => void;
  togglePlayPause: () => void;
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (index: number) => void;
  replayStep: () => void;
  toggleMute: () => void;
  toggleSubtitles: () => void;
  cycleSpeechRate: () => void;
  setSpeechRate: (rate: SpeechRate) => void;
  toggleFullscreen: () => void;
  toggleVoiceCommands: () => void;
}

const TourContext: React.Context<TourContextValue | undefined> =
  ((globalThis as any).__DAG_TOUR_CONTEXT__ as React.Context<TourContextValue | undefined> | undefined) ??
  ((globalThis as any).__DAG_TOUR_CONTEXT__ = createContext<TourContextValue | undefined>(undefined));

const SPEECH_RATES: SpeechRate[] = [0.85, 1, 1.15, 1.25];

const prefetchTourRoute = (route?: string) => {
  if (!route) return;
  switch (route) {
    case '/dashboard':
    case '/dashboard/admin': import('@/pages/Dashboard'); break;
    case '/dashboard/manager': import('@/pages/dashboards/ManagerDashboard'); break;
    case '/dashboard/supervisor': import('@/pages/dashboards/SupervisorDashboard'); break;
    case '/dashboard/employee': import('@/pages/dashboards/EmployeeDashboard'); break;
    case '/tasks': import('@/pages/Tasks'); break;
    case '/jobs': import('@/pages/Jobs'); break;
    case '/chat': import('@/pages/Chat'); break;
    case '/petty-cash': import('@/pages/PettyCash'); break;
    case '/inventory': import('@/pages/Inventory'); break;
    case '/invoices': import('@/pages/Invoices'); break;
    case '/reports': import('@/pages/Reports'); break;
    case '/permissions': import('@/pages/PermissionManagement'); break;
  }
};

const selectBestEnglishVoice = (): SpeechSynthesisVoice | null => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const preferredPatterns = [
    /google us english/i,
    /google uk english female/i,
    /google uk english/i,
    /microsoft aria/i,
    /microsoft jenny/i,
    /microsoft guy/i,
    /natural/i,
    /samantha/i,
  ];

  for (const pattern of preferredPatterns) {
    const match = voices.find((v) => pattern.test(v.name) && v.lang.toLowerCase().startsWith('en'));
    if (match) return match;
  }

  return (
    voices.find((v) => v.lang.toLowerCase() === 'en-us') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    voices[0] ||
    null
  );
};

export const TourProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAdmin, isManager, isSupervisor, isEmployee } = useAuth();
  const { hasAccess } = usePermissions();
  const navigate = useNavigate();
  const location = useLocation();

  const [isActive, setIsActive] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [currentCueIndex, setCurrentCueIndex] = useState(0);
  const [activeWordIndex, setActiveWordIndex] = useState(0);
  const [stepProgress, setStepProgress] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [speechRate, setSpeechRateState] = useState<SpeechRate>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [voiceCommandsEnabled, setVoiceCommandsEnabled] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [lastCommandFeedback, setLastCommandFeedback] = useState<string | null>(null);
  const [playbackNonce, setPlaybackNonce] = useState(0);

  const voiceSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  }, []);

  const dashboardRoute = useMemo(() => {
    if (isAdmin) return '/dashboard/admin';
    if (isManager) return '/dashboard/manager';
    if (isSupervisor) return '/dashboard/supervisor';
    if (isEmployee) return '/dashboard/employee';
    return '/dashboard';
  }, [isAdmin, isManager, isSupervisor, isEmployee]);

  // Build permission-aware steps list (supports both authenticated workspace tour & sign-in preview tour)
  const steps = useMemo<TourStep[]>(() => {
    if (!user) {
      return SYSTEM_TOUR_STEPS.filter((step) =>
        [
          'welcome',
          'tasks-whatsapp',
          'jobs-management',
          'team-chat',
          'petty-cash',
          'inventory',
          'invoices-reports',
          'tour-complete',
        ].includes(step.id),
      ).map((step) => ({
        ...step,
        route: undefined,
        selector: step.id === 'welcome' || step.id === 'tour-complete' ? undefined : '[data-tour="auth-card"]',
        mobileSelector: step.id === 'welcome' || step.id === 'tour-complete' ? undefined : '[data-tour="auth-card"]',
      }));
    }

    return SYSTEM_TOUR_STEPS.filter((step) => {
      if (!step.resource || step.resource === 'dashboard') return true;
      return hasAccess(step.resource);
    }).map((step) => ({
      ...step,
      route: step.route === 'DASHBOARD' ? dashboardRoute : step.route,
    }));
  }, [user, hasAccess, dashboardRoute]);

  const currentStep = isActive ? steps[currentStepIndex] ?? null : null;

  // Refs for clean async slideshow playback and echo-safe voice command handlers
  const recognitionRef = useRef<any>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const wordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepAliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommandTimeRef = useRef<number>(0);
  const isSpeakingRef = useRef<boolean>(false);
  const speechTailUntilRef = useRef<number>(0);
  const activeUtteranceTextRef = useRef<string>('');
  const originPathRef = useRef<string | null>(null);

  const clearPlaybackTimers = useCallback(() => {
    if (wordTimerRef.current) {
      clearInterval(wordTimerRef.current);
      wordTimerRef.current = null;
    }
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (speakDelayRef.current) {
      clearTimeout(speakDelayRef.current);
      speakDelayRef.current = null;
    }
    if (startWatchdogRef.current) {
      clearTimeout(startWatchdogRef.current);
      startWatchdogRef.current = null;
    }
    if (keepAliveRef.current) {
      clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    utteranceRef.current = null;
    if (isSpeakingRef.current) {
      speechTailUntilRef.current = Date.now() + 750;
    }
    isSpeakingRef.current = false;
  }, []);

  const flashCommandFeedback = useCallback((label: string) => {
    setLastCommandFeedback(label);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setLastCommandFeedback(null);
    }, 2400);
  }, []);

  // Track browser fullscreen state
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Ensure voices are loaded in Chrome
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.getVoices();
    const onVoicesChanged = () => {
      window.speechSynthesis.getVoices();
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoicesChanged);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoicesChanged);
    };
  }, []);

  const enterFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Browser may decline fullscreen if not triggered by user gesture
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void exitFullscreen();
    } else {
      void enterFullscreen();
    }
  }, [enterFullscreen, exitFullscreen]);

  const startTour = useCallback(
    (options?: { fromStep?: number; withVoiceCommands?: boolean }) => {
      clearPlaybackTimers();
      // Prime speechSynthesis synchronously inside user click gesture for reliable autoplay
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          window.speechSynthesis.resume();
        } catch {
          // ignore
        }
      }
      void enterFullscreen();
      originPathRef.current = `${location.pathname}${location.search}`;
      const targetIndex = Math.max(0, Math.min(options?.fromStep ?? 0, steps.length - 1));
      setCurrentStepIndex(targetIndex);
      setCurrentCueIndex(0);
      setActiveWordIndex(0);
      setStepProgress(0);
      setIsPlaying(true);
      setIsActive(true);
      setPlaybackNonce((n) => n + 1);
      // Opt-in mic by default so speaker narration can never self-trigger commands
      const enableVoice = options?.withVoiceCommands ?? false;
      setVoiceCommandsEnabled(enableVoice && voiceSupported);
    },
    [clearPlaybackTimers, enterFullscreen, location.pathname, location.search, steps.length, voiceSupported],
  );

  const stopTour = useCallback(() => {
    clearPlaybackTimers();
    setIsActive(false);
    setIsPlaying(false);
    setVoiceCommandsEnabled(false);
    setIsListening(false);
    setCurrentCueIndex(0);
    setActiveWordIndex(0);
    setStepProgress(0);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    void exitFullscreen();
    if (originPathRef.current && originPathRef.current !== `${location.pathname}${location.search}`) {
      navigate(originPathRef.current);
    }
    originPathRef.current = null;
  }, [clearPlaybackTimers, exitFullscreen, location.pathname, location.search, navigate]);

  const goToStep = useCallback(
    (index: number) => {
      if (!steps.length) return;
      const clamped = Math.max(0, Math.min(index, steps.length - 1));
      clearPlaybackTimers();
      setCurrentStepIndex(clamped);
      setCurrentCueIndex(0);
      setActiveWordIndex(0);
      setStepProgress(0);
      setPlaybackNonce((n) => n + 1);
    },
    [steps.length, clearPlaybackTimers],
  );

  const restartTour = useCallback(() => {
    clearPlaybackTimers();
    setCurrentStepIndex(0);
    setCurrentCueIndex(0);
    setActiveWordIndex(0);
    setStepProgress(0);
    setIsPlaying(true);
    setPlaybackNonce((n) => n + 1);
  }, [clearPlaybackTimers]);

  const nextStep = useCallback(() => {
    if (currentStepIndex < steps.length - 1) {
      goToStep(currentStepIndex + 1);
    } else {
      clearPlaybackTimers();
      setIsPlaying(false);
      setStepProgress(100);
    }
  }, [currentStepIndex, steps.length, goToStep, clearPlaybackTimers]);

  const prevStep = useCallback(() => {
    if (currentStepIndex > 0) {
      goToStep(currentStepIndex - 1);
    }
  }, [currentStepIndex, goToStep]);

  const replayStep = useCallback(() => {
    clearPlaybackTimers();
    setCurrentCueIndex(0);
    setActiveWordIndex(0);
    setStepProgress(0);
    setIsPlaying(true);
    setPlaybackNonce((n) => n + 1);
  }, [clearPlaybackTimers]);

  const togglePlayPause = useCallback(() => {
    setIsPlaying((prev) => {
      if (prev) {
        clearPlaybackTimers();
        return false;
      }
      setPlaybackNonce((n) => n + 1);
      return true;
    });
  }, [clearPlaybackTimers]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      clearPlaybackTimers();
      setPlaybackNonce((n) => n + 1);
      return !prev;
    });
  }, [clearPlaybackTimers]);

  const toggleSubtitles = useCallback(() => {
    setShowSubtitles((prev) => !prev);
  }, []);

  const setSpeechRate = useCallback(
    (rate: SpeechRate) => {
      setSpeechRateState(rate);
      clearPlaybackTimers();
      setPlaybackNonce((n) => n + 1);
    },
    [clearPlaybackTimers],
  );

  const cycleSpeechRate = useCallback(() => {
    const idx = SPEECH_RATES.indexOf(speechRate);
    const next = SPEECH_RATES[(idx + 1) % SPEECH_RATES.length];
    setSpeechRate(next);
  }, [speechRate, setSpeechRate]);

  const toggleVoiceCommands = useCallback(() => {
    if (!voiceSupported) {
      flashCommandFeedback('Voice commands are not supported in this browser');
      return;
    }
    setVoiceCommandsEnabled((prev) => {
      const next = !prev;
      flashCommandFeedback(next ? 'Voice Commands ON' : 'Voice Commands OFF');
      return next;
    });
  }, [voiceSupported, flashCommandFeedback]);

  // Auto-navigate to the step's route and prefetch the upcoming route
  useEffect(() => {
    if (!isActive || !currentStep) return;

    if (currentStep.route && location.pathname !== currentStep.route) {
      navigate(currentStep.route);
    }

    const upcoming = steps[currentStepIndex + 1];
    if (upcoming?.route) {
      prefetchTourRoute(upcoming.route);
    }
  }, [isActive, currentStep, currentStepIndex, steps, location.pathname, navigate]);

  // Synchronized Slideshow Playback + Voice Narration + Word-by-Word Subtitles Engine
  useEffect(() => {
    if (!isActive || !currentStep || !isPlaying) {
      return;
    }

    let cancelled = false;
    clearPlaybackTimers();

    const cues = currentStep.subtitles;
    const totalCues = cues.length;

    const runCue = (cueIdx: number) => {
      if (cancelled) return;
      if (cueIdx >= totalCues) {
        setStepProgress(100);
        // Smooth presentation beat before automatically transitioning to the next slide
        if (currentStepIndex < steps.length - 1) {
          advanceTimerRef.current = setTimeout(() => {
            if (!cancelled) {
              setCurrentStepIndex((prev) => Math.min(prev + 1, steps.length - 1));
              setCurrentCueIndex(0);
              setActiveWordIndex(0);
              setStepProgress(0);
            }
          }, 1150);
        } else {
          setIsPlaying(false);
        }
        return;
      }

      const text = cues[cueIdx];
      const words = text.split(/\s+/).filter(Boolean);
      setCurrentCueIndex(cueIdx);
      setActiveWordIndex(0);

      const baseProgress = (cueIdx / totalCues) * 100;
      const cueSpan = 100 / totalCues;
      setStepProgress(Math.round(baseProgress));

      // Natural presentation reading pace scaled by speechRate
      const estimatedMs = Math.max(2600, Math.round((text.length * 62) / speechRate));
      const msPerWord = Math.max(130, Math.round(estimatedMs / Math.max(words.length, 1)));

      const startWordTicker = () => {
        let wordPos = 0;
        if (wordTimerRef.current) clearInterval(wordTimerRef.current);
        wordTimerRef.current = setInterval(() => {
          if (cancelled) return;
          wordPos = Math.min(wordPos + 1, words.length - 1);
          setActiveWordIndex(wordPos);
          const cuePct = (wordPos + 1) / Math.max(words.length, 1);
          setStepProgress(Math.min(99, Math.round(baseProgress + cueSpan * cuePct)));
        }, msPerWord);
      };

      const canSpeak =
        !isMuted &&
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        typeof SpeechSynthesisUtterance !== 'undefined';

      if (!canSpeak) {
        startWordTicker();
        advanceTimerRef.current = setTimeout(() => {
          if (wordTimerRef.current) {
            clearInterval(wordTimerRef.current);
            wordTimerRef.current = null;
          }
          setActiveWordIndex(Math.max(0, words.length - 1));
          setStepProgress(Math.min(100, Math.round(((cueIdx + 1) / totalCues) * 100)));
          advanceTimerRef.current = setTimeout(() => runCue(cueIdx + 1), 350);
        }, estimatedMs);
        return;
      }

      let boundaryReceived = false;
      let started = false;
      let finished = false;

      const clearCueTimers = () => {
        if (wordTimerRef.current) {
          clearInterval(wordTimerRef.current);
          wordTimerRef.current = null;
        }
        if (keepAliveRef.current) {
          clearInterval(keepAliveRef.current);
          keepAliveRef.current = null;
        }
        if (advanceTimerRef.current) {
          clearTimeout(advanceTimerRef.current);
          advanceTimerRef.current = null;
        }
        if (startWatchdogRef.current) {
          clearTimeout(startWatchdogRef.current);
          startWatchdogRef.current = null;
        }
        if (speakDelayRef.current) {
          clearTimeout(speakDelayRef.current);
          speakDelayRef.current = null;
        }
      };

      const completeCue = () => {
        if (finished || cancelled) return;
        finished = true;
        if (isSpeakingRef.current) {
          speechTailUntilRef.current = Date.now() + 750;
        }
        isSpeakingRef.current = false;
        utteranceRef.current = null;
        clearCueTimers();
        setActiveWordIndex(Math.max(0, words.length - 1));
        setStepProgress(Math.min(100, Math.round(((cueIdx + 1) / totalCues) * 100)));
        advanceTimerRef.current = setTimeout(() => runCue(cueIdx + 1), 360);
      };

      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }

      // Start smooth word-by-word subtitle progression immediately
      startWordTicker();

      // Brief 80ms delay after cancel() prevents Chrome Windows SAPI from dropping utterances
      speakDelayRef.current = setTimeout(() => {
        if (cancelled || finished) return;
        try {
          const utterance = new SpeechSynthesisUtterance(text);
          utteranceRef.current = utterance;
          const preferredVoice = selectBestEnglishVoice();
          if (preferredVoice) {
            utterance.voice = preferredVoice;
            utterance.lang = preferredVoice.lang;
          } else {
            utterance.lang = 'en-US';
          }
          utterance.rate = speechRate;
          utterance.pitch = 1;
          utterance.volume = 1;

          utterance.onstart = () => {
            if (cancelled || finished) return;
            started = true;
            isSpeakingRef.current = true;
            activeUtteranceTextRef.current = text.toLowerCase();
            if (startWatchdogRef.current) {
              clearTimeout(startWatchdogRef.current);
              startWatchdogRef.current = null;
            }
          };

          utterance.onboundary = (event: SpeechSynthesisEvent) => {
            if (cancelled || finished || event.name === 'sentence') return;
            if (!boundaryReceived) {
              boundaryReceived = true;
              if (wordTimerRef.current) {
                clearInterval(wordTimerRef.current);
                wordTimerRef.current = null;
              }
            }
            const charIndex = event.charIndex ?? 0;
            const prefix = text.slice(0, charIndex).trim();
            const wordIdx = prefix ? prefix.split(/\s+/).length : 0;
            const clampedWord = Math.min(wordIdx, words.length - 1);
            setActiveWordIndex(clampedWord);
            const cuePct = (clampedWord + 1) / Math.max(words.length, 1);
            setStepProgress(Math.min(99, Math.round(baseProgress + cueSpan * cuePct)));
          };

          utterance.onend = completeCue;

          utterance.onerror = () => {
            // If speech synthesis fails or is blocked by autoplay policy, continue smoothly on reading pace
            if (finished || cancelled) return;
            isSpeakingRef.current = false;
            if (startWatchdogRef.current) {
              clearTimeout(startWatchdogRef.current);
              startWatchdogRef.current = null;
            }
            if (advanceTimerRef.current) {
              clearTimeout(advanceTimerRef.current);
              advanceTimerRef.current = null;
            }
            advanceTimerRef.current = setTimeout(completeCue, Math.max(2000, Math.round(estimatedMs * 0.85)));
          };

          // Chrome keep-alive watchdog (prevents Chromium TTS freeze after ~14s)
          keepAliveRef.current = setInterval(() => {
            if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
              window.speechSynthesis.pause();
              window.speechSynthesis.resume();
            }
          }, 10_000);

          // Hard safety timeout so slideshow playback can NEVER stall if browser drops onend
          advanceTimerRef.current = setTimeout(completeCue, Math.max(estimatedMs + 4200, 9000));

          // Silent-audio detector: if browser never starts audio within 950ms, fall back to clean reading cadence
          startWatchdogRef.current = setTimeout(() => {
            if (!started && !finished && !cancelled && !window.speechSynthesis.speaking) {
              if (advanceTimerRef.current) {
                clearTimeout(advanceTimerRef.current);
              }
              advanceTimerRef.current = setTimeout(completeCue, Math.max(1600, estimatedMs - 950));
            }
          }, 950);

          window.speechSynthesis.speak(utterance);
        } catch {
          if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
          advanceTimerRef.current = setTimeout(completeCue, estimatedMs);
        }
      }, 80);
    };

    // Give lazy-loaded pages time to mount and spotlight cleanly before speaking
    const isRouteChange = Boolean(currentStep.route && location.pathname !== currentStep.route);
    const initialDelay = isRouteChange ? 850 : 380;
    advanceTimerRef.current = setTimeout(() => {
      runCue(currentCueIndex < totalCues ? currentCueIndex : 0);
    }, initialDelay);

    return () => {
      cancelled = true;
      clearPlaybackTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, isPlaying, currentStepIndex, isMuted, speechRate, playbackNonce]);

  // Echo-Safe Voice Commands Recognition Engine (opt-in via Voice button)
  const handleVoiceTranscript = useCallback(
    (rawTranscript: string) => {
      const now = Date.now();
      if (now - lastCommandTimeRef.current < 900) return;

      // Never trigger commands from speaker echo while narrating or right after a sentence finishes
      if (isSpeakingRef.current || now < speechTailUntilRef.current) {
        return;
      }

      const text = rawTranscript.toLowerCase().trim();
      if (!text) return;

      const spokenSentence = activeUtteranceTextRef.current;
      if (spokenSentence && text.length > 8 && spokenSentence.includes(text)) {
        return;
      }

      const trigger = (label: string, fn: () => void) => {
        lastCommandTimeRef.current = now;
        flashCommandFeedback(label);
        fn();
      };

      // Direct chapter jumps by name
      for (let i = 0; i < steps.length; i++) {
        const aliases = steps[i].voiceAliases || [];
        if (
          aliases.some(
            (alias) =>
              text === alias ||
              text.includes(`go to ${alias}`) ||
              text.includes(`open ${alias}`) ||
              text.includes(`show ${alias}`),
          )
        ) {
          trigger(`Jump to: ${steps[i].title}`, () => {
            setIsPlaying(true);
            goToStep(i);
          });
          return;
        }
      }

      if (/\b(exit|close|quit|end tour|stop tour|finish tour)\b/.test(text)) {
        trigger('Exiting Tour', stopTour);
      } else if (/\b(next|continue|skip|forward)\b/.test(text)) {
        trigger('Next Step', nextStep);
      } else if (/\b(back|previous|go back)\b/.test(text)) {
        trigger('Previous Step', prevStep);
      } else if (/\b(pause|wait|hold|stop)\b/.test(text)) {
        trigger('Paused', () => {
          clearPlaybackTimers();
          setIsPlaying(false);
        });
      } else if (/\b(play|resume|start)\b/.test(text)) {
        trigger('Resumed Playback', () => {
          setIsPlaying(true);
          setPlaybackNonce((n) => n + 1);
        });
      } else if (/\b(repeat|replay|again)\b/.test(text)) {
        trigger('Replaying Step', replayStep);
      } else if (/\b(restart|start over|beginning)\b/.test(text)) {
        trigger('Restarting Tour', restartTour);
      } else if (/\b(unmute|sound on|audio on|voice on)\b/.test(text)) {
        trigger('Narration Unmuted', () => {
          setIsMuted(false);
          clearPlaybackTimers();
          setPlaybackNonce((n) => n + 1);
        });
      } else if (/\b(mute|silent|quiet|sound off)\b/.test(text)) {
        trigger('Narration Muted', () => {
          setIsMuted(true);
          clearPlaybackTimers();
          setPlaybackNonce((n) => n + 1);
        });
      } else if (/\b(subtitle|subtitles|caption|captions)\b/.test(text)) {
        if (/\b(off|hide)\b/.test(text)) {
          trigger('Subtitles Hidden', () => setShowSubtitles(false));
        } else if (/\b(on|show)\b/.test(text)) {
          trigger('Subtitles Shown', () => setShowSubtitles(true));
        } else {
          trigger('Toggled Subtitles', toggleSubtitles);
        }
      } else if (/\b(faster|speed up)\b/.test(text)) {
        const idx = SPEECH_RATES.indexOf(speechRate);
        const faster = SPEECH_RATES[Math.min(SPEECH_RATES.length - 1, idx + 1)];
        trigger(`Speed: ${faster}x`, () => setSpeechRate(faster));
      } else if (/\b(slower|slow down)\b/.test(text)) {
        const idx = SPEECH_RATES.indexOf(speechRate);
        const slower = SPEECH_RATES[Math.max(0, idx - 1)];
        trigger(`Speed: ${slower}x`, () => setSpeechRate(slower));
      } else if (/\b(fullscreen|full screen)\b/.test(text)) {
        trigger('Toggled Fullscreen', toggleFullscreen);
      }
    },
    [
      steps,
      goToStep,
      stopTour,
      nextStep,
      prevStep,
      clearPlaybackTimers,
      replayStep,
      restartTour,
      toggleSubtitles,
      speechRate,
      setSpeechRate,
      toggleFullscreen,
      flashCommandFeedback,
    ],
  );

  const handleVoiceTranscriptRef = useRef(handleVoiceTranscript);
  handleVoiceTranscriptRef.current = handleVoiceTranscript;

  useEffect(() => {
    if (!isActive || !voiceCommandsEnabled || !voiceSupported) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      setIsListening(false);
      return;
    }

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;

    let active = true;
    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-US';
    recognition.maxAlternatives = 2;

    recognition.onstart = () => {
      if (active) setIsListening(true);
    };

    recognition.onresult = (event: any) => {
      if (!active) return;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          const transcript = res[0]?.transcript || '';
          if (transcript) {
            handleVoiceTranscriptRef.current(transcript);
          }
        }
      }
    };

    recognition.onerror = (event: any) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setVoiceCommandsEnabled(false);
        setIsListening(false);
        flashCommandFeedback('Microphone permission denied');
      }
    };

    recognition.onend = () => {
      if (!active) return;
      setTimeout(() => {
        if (active && recognitionRef.current === recognition) {
          try {
            recognition.start();
          } catch {
            // ignore restart race
          }
        }
      }, 300);
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      // ignore if already started
    }

    return () => {
      active = false;
      recognition.onend = null;
      try {
        recognition.stop();
      } catch {
        // ignore
      }
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
      setIsListening(false);
    };
  }, [isActive, voiceCommandsEnabled, voiceSupported, flashCommandFeedback]);

  // Keyboard shortcuts during active tour
  useEffect(() => {
    if (!isActive) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      switch (e.key) {
        case 'Escape':
          e.preventDefault();
          stopTour();
          break;
        case 'ArrowRight':
          e.preventDefault();
          nextStep();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          prevStep();
          break;
        case ' ':
          e.preventDefault();
          togglePlayPause();
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          replayStep();
          break;
        case 'm':
        case 'M':
          e.preventDefault();
          toggleMute();
          break;
        case 'c':
        case 'C':
          e.preventDefault();
          toggleSubtitles();
          break;
        case 'v':
        case 'V':
          e.preventDefault();
          toggleVoiceCommands();
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          toggleFullscreen();
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isActive,
    stopTour,
    nextStep,
    prevStep,
    togglePlayPause,
    replayStep,
    toggleMute,
    toggleSubtitles,
    toggleVoiceCommands,
    toggleFullscreen,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearPlaybackTimers();
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, [clearPlaybackTimers]);

  const value = useMemo<TourContextValue>(
    () => ({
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
      startTour,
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
      setSpeechRate,
      toggleFullscreen,
      toggleVoiceCommands,
    }),
    [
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
      startTour,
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
      setSpeechRate,
      toggleFullscreen,
      toggleVoiceCommands,
    ],
  );

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
};

export const useTour = () => {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error('useTour must be used within a TourProvider');
  }
  return ctx;
};
