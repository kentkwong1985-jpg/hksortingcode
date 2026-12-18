import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Flashlight,
  Keyboard,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { DispatchZone, ParcelRecord, ScanLogRecord, ScanResultStatus } from '../types/sortation';
import { scanParcelLocal } from '../services/localDbService';
import { normalizeTrackingNumber } from '../utils/geoMath';
import {
  playDoSuccessBeep,
  playScanFeedback,
  ScanSoundMode,
  speakDispatchCode,
  unlockAudioContext,
} from '../utils/sound';

interface ScannerTerminalProps {
  recentLogs: ScanLogRecord[];
  zones?: DispatchZone[];
  recentParcelsCount?: number;
  syncDays?: number;
  onScanSuccess?: () => void;
}

interface ActiveScanOutcome {
  trackingNumber: string;
  resultStatus: ScanResultStatus;
  parcel: ParcelRecord | null;
  previousScanCount: number;
  timestampStr: string;
}

export const ScannerTerminal: React.FC<ScannerTerminalProps> = ({
  recentLogs,
  zones,
  recentParcelsCount,
  syncDays = 7,
  onScanSuccess,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const isProcessingRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [soundMode, setSoundMode] = useState<ScanSoundMode>(() => {
    if (typeof window === 'undefined') return 'do';
    return window.localStorage.getItem('hk_sorthub_sound_mode') === 'tts' ? 'tts' : 'do';
  });
  const [manualSheetOpen, setManualSheetOpen] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [isQuerying, setIsQuerying] = useState(false);
  const [outcome, setOutcome] = useState<ActiveScanOutcome | null>(null);

  const handleBarcodeDetected = useCallback(
    async (rawCode: string) => {
      const normalized = normalizeTrackingNumber(rawCode);
      if (!normalized || normalized.length < 2) return;

      const now = Date.now();
      if (
        lastScanRef.current.code === normalized &&
        now - lastScanRef.current.time < 2200
      ) {
        return;
      }
      if (isProcessingRef.current) return;

      lastScanRef.current = { code: normalized, time: now };
      isProcessingRef.current = true;
      setIsQuerying(true);

      try {
        const res = await scanParcelLocal(normalized, 'PDA-Camera');
        const timeStr = new Date().toLocaleTimeString('zh-HK', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

        setOutcome({
          trackingNumber: normalized,
          resultStatus: res.resultStatus,
          parcel: res.parcel,
          previousScanCount: res.previousScanCount,
          timestampStr: timeStr,
        });

        playScanFeedback(res.resultStatus, soundEnabled, {
          soundMode,
          dispatchCode: res.parcel?.dispatchCode,
        });
        onScanSuccess?.();
      } catch (err) {
        console.error('Scan lookup error:', err);
      } finally {
        setIsQuerying(false);
        isProcessingRef.current = false;
      }
    },
    [soundEnabled, soundMode, onScanSuccess]
  );

  const onDetectRef = useRef(handleBarcodeDetected);
  useEffect(() => {
    onDetectRef.current = handleBarcodeDetected;
  }, [handleBarcodeDetected]);

  // Unlock mobile browser audio on first user interaction so camera scans play DO sound reliably
  useEffect(() => {
    const unlock = () => unlockAudioContext();
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('touchstart', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Start / Stop ZXing continuous barcode scanner
  useEffect(() => {
    if (!cameraActive || !videoRef.current) {
      try {
        controlsRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      controlsRef.current = null;
      return;
    }

    if (
      typeof window !== 'undefined' &&
      (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    ) {
      setCameraError(
        '手機瀏覽器安全限制：目前為非加密 HTTP 連線（例如 http://IP:3000），無法開啟鏡頭。請透過 HTTPS 網域連線，或先使用下方「手動輸入單號」。'
      );
      return;
    }

    const videoEl = videoRef.current;
    let cancelled = false;
    let acquiredStream: MediaStream | null = null;
    setCameraError(null);
    setTorchOn(false);
    setTorchSupported(false);

    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.ITF,
      BarcodeFormat.CODABAR,
      BarcodeFormat.QR_CODE,
    ]);
    hints.set(DecodeHintType.TRY_HARDER, true);

    const reader = new BrowserMultiFormatReader(hints, {
      delayBetweenScanAttempts: 180,
      delayBetweenScanSuccess: 800,
    });

    const releaseStream = () => {
      const streams = new Set<MediaStream>();
      if (acquiredStream) streams.add(acquiredStream);
      const attached = videoEl.srcObject as MediaStream | null;
      if (attached) streams.add(attached);

      streams.forEach((s) => {
        s.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // Ignore track stop errors
          }
        });
      });

      acquiredStream = null;
      videoEl.srcObject = null;
    };

    const stopVideoStream = () => {
      try {
        controlsRef.current?.stop();
      } catch {
        // Ignore scanner stop errors
      }
      controlsRef.current = null;
      releaseStream();
    };

    const startScanner = async () => {
      try {
        const constraints: MediaStreamConstraints = {
          audio: false,
          video: selectedDeviceId
            ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) {
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // Ignore
            }
          });
          return;
        }

        acquiredStream = stream;
        videoEl.srcObject = stream;

        await new Promise<void>((resolve) => {
          if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
            resolve();
            return;
          }
          const done = () => {
            videoEl.removeEventListener('loadeddata', done);
            videoEl.removeEventListener('canplay', done);
            resolve();
          };
          videoEl.addEventListener('loadeddata', done);
          videoEl.addEventListener('canplay', done);
          videoEl.play().catch(() => {});
          setTimeout(done, 1500);
        });

        await videoEl.play().catch(() => {});

        if (cancelled) {
          releaseStream();
          return;
        }

        const controls = reader.scan(
          videoEl,
          (result) => {
            if (cancelled) return;
            if (result) {
              onDetectRef.current(result.getText());
            }
          },
          () => {
            releaseStream();
          }
        );

        if (cancelled) {
          try {
            controls.stop();
          } catch {
            // Ignore
          }
          releaseStream();
          return;
        }
        controlsRef.current = controls;

        // Enumerate devices only after stream is active & permission granted
        BrowserMultiFormatReader.listVideoInputDevices()
          .then((videoDevices) => {
            if (!cancelled) {
              setDevices(videoDevices);
            }
          })
          .catch(() => {});

        // Check torch capability on active live stream track
        const track = stream.getVideoTracks()?.[0];
        if (track && track.readyState === 'live' && typeof track.getCapabilities === 'function') {
          try {
            const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
            if (caps.torch) {
              setTorchSupported(true);
            }
          } catch {
            // Ignore capability read errors on unsupported devices
          }
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (/Permission|NotAllowed|denied/i.test(msg)) {
          setCameraError('未取得鏡頭使用權限，請於瀏覽器設定允許相機權限或改用下方手動輸入單號。');
        } else if (/NotFound|DevicesNotFound/i.test(msg)) {
          setCameraError('此設備未偵測到可用鏡頭，請使用下方「手動輸入單號」功能。');
        } else {
          setCameraError(`鏡頭啟動失敗：${msg}`);
        }
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      stopVideoStream();
    };
  }, [cameraActive, selectedDeviceId]);

  const toggleTorch = async () => {
    const stream = videoRef.current?.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks()?.[0];
    if (!track || track.readyState !== 'live') {
      setTorchSupported(false);
      setTorchOn(false);
      return;
    }
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  };

  const handleToggleSound = () => {
    unlockAudioContext();
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        if (soundMode === 'tts') speakDispatchCode('語音播報', true);
        else playDoSuccessBeep();
      }
      return next;
    });
  };

  const handleSelectSoundMode = (mode: ScanSoundMode) => {
    unlockAudioContext();
    setSoundMode(mode);
    setSoundEnabled(true);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('hk_sorthub_sound_mode', mode);
    }
    if (mode === 'tts') {
      speakDispatchCode('播報分撥代碼', true);
    } else {
      playDoSuccessBeep();
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    unlockAudioContext();
    await handleBarcodeDetected(manualInput);
    setManualInput('');
    setManualSheetOpen(false);
  };

  const cycleCamera = () => {
    if (devices.length < 2) return;
    const stream = videoRef.current?.srcObject as MediaStream | null;
    const activeId =
      selectedDeviceId || stream?.getVideoTracks()?.[0]?.getSettings()?.deviceId || '';
    const idx = devices.findIndex((d) => d.deviceId === activeId);
    const nextIdx = (idx + 1) % devices.length;
    setSelectedDeviceId(devices[nextIdx].deviceId);
  };

  const renderOutcomeCard = () => {
    if (!outcome) {
      return (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-2">
          <p className="text-xs font-medium tracking-wide text-slate-400">
            準備掃描 · 等待包裹到倉
          </p>
          <p className="text-2xl sm:text-3xl font-bold text-slate-100 font-display">
            請將鏡頭對準「运单编号」條碼
          </p>
          <p className="text-sm text-slate-400">
            掃描成功後將立即於此顯示超大字體分撥代碼與聲光提示
          </p>
        </div>
      );
    }

    const resolvedDescription = outcome.parcel
      ? (
          outcome.parcel.zoneDescription ||
          zones?.find((z) => z.code === outcome.parcel?.dispatchCode)?.description ||
          ''
        ).trim()
      : '';

    if (outcome.resultStatus === 'SUCCESS' && outcome.parcel) {
      return (
        <div className="bg-emerald-950/90 border border-emerald-500/60 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 text-emerald-300 text-sm font-medium">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              正常分撥 · 首次到倉掃描
            </span>
            <span className="font-mono-tabular text-xs text-emerald-300/80">
              {outcome.timestampStr}
            </span>
          </div>

          <div className="py-2 text-center border-y border-emerald-500/25">
            <div className="text-xs text-emerald-300/80 mb-1">分撥代碼</div>
            <div className="text-5xl sm:text-7xl font-bold tracking-tight text-white font-mono-tabular leading-none">
              {outcome.parcel.dispatchCode}
            </div>
            {outcome.parcel.zoneName && (
              <div className="mt-2 text-base sm:text-lg font-medium text-emerald-200">
                {outcome.parcel.zoneName}
              </div>
            )}
            {resolvedDescription && (
              <div className="mt-2 text-sm text-emerald-100/95 whitespace-pre-line leading-relaxed bg-emerald-900/40 rounded-lg px-3 py-2">
                {resolvedDescription}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200/80">
            <span className="font-mono-tabular">單號：{outcome.trackingNumber}</span>
            <span>{outcome.parcel.district || outcome.parcel.city}</span>
          </div>
          <p className="text-xs text-emerald-100/80 truncate">
            {outcome.parcel.cleanedAddress}
          </p>
        </div>
      );
    }

    if (outcome.resultStatus === 'DUPLICATE' && outcome.parcel) {
      return (
        <div className="bg-sky-950/90 border border-sky-400/60 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 text-sky-300 text-sm font-medium">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              重複掃描 · 累計第 {outcome.parcel.scanCount} 次
            </span>
            <span className="font-mono-tabular text-xs text-sky-300/80">
              {outcome.timestampStr}
            </span>
          </div>

          <div className="py-2 text-center border-y border-sky-400/25">
            <div className="text-xs text-sky-300/80 mb-1">分撥代碼</div>
            <div className="text-5xl sm:text-7xl font-bold tracking-tight text-white font-mono-tabular leading-none">
              {outcome.parcel.dispatchCode}
            </div>
            {outcome.parcel.zoneName && (
              <div className="mt-2 text-base font-medium text-sky-200">
                {outcome.parcel.zoneName}
              </div>
            )}
            {resolvedDescription && (
              <div className="mt-2 text-sm text-sky-100/95 whitespace-pre-line leading-relaxed bg-sky-900/40 rounded-lg px-3 py-2">
                {resolvedDescription}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-sky-200/80">
            <span className="font-mono-tabular">單號：{outcome.trackingNumber}</span>
            <span>{outcome.parcel.district || outcome.parcel.city}</span>
          </div>
        </div>
      );
    }

    if (outcome.resultStatus === 'EXCEPTION' && outcome.parcel) {
      const reason =
        outcome.parcel.status === 'EXCEPTION_OUT_OF_ZONE'
          ? '座標超出所有分撥多邊形範圍'
          : '地址無法自動解析經緯度';
      return (
        <div className="bg-amber-950/90 border border-amber-400/60 rounded-2xl p-6 space-y-3">
          <div className="flex items-center justify-between gap-2 text-amber-300 text-sm font-medium">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              異常件 · 需人工覆核
            </span>
            <span className="font-mono-tabular text-xs">{outcome.timestampStr}</span>
          </div>

          <div className="py-3 text-center border-y border-amber-400/25">
            <div className="text-3xl sm:text-4xl font-bold text-amber-200 font-display">
              暫無分撥代碼
            </div>
            <p className="mt-1.5 text-sm text-amber-300">{reason}</p>
          </div>

          <div className="text-xs text-amber-100/90 space-y-1">
            <div className="font-mono-tabular">單號：{outcome.trackingNumber}</div>
            <div className="leading-relaxed">地址：{outcome.parcel.cleanedAddress}</div>
          </div>
        </div>
      );
    }

    return (
      <div className="bg-rose-950/90 border border-rose-500/60 rounded-2xl p-6 space-y-3">
        <div className="flex items-center justify-between gap-2 text-rose-300 text-sm font-medium">
          <span className="inline-flex items-center gap-2">
            <XCircle className="w-5 h-5 shrink-0" />
            查無此運單資料
          </span>
          <span className="font-mono-tabular text-xs">{outcome.timestampStr}</span>
        </div>

        <div className="py-3 text-center border-y border-rose-500/25">
          <div className="text-3xl sm:text-4xl font-bold text-white font-mono-tabular">
            {outcome.trackingNumber}
          </div>
          <p className="mt-2 text-sm text-rose-200">
            此單號尚未透過管理後台匯入系統，請移至異常區確認
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-[calc(100vh-56px)] bg-slate-950 text-slate-50 pb-28 lg:pb-10">
      <div className="max-w-6xl mx-auto px-4 py-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left / Top: Camera Viewport */}
        <div className="lg:col-span-6 space-y-3">
          <div className="relative w-full aspect-[4/3] sm:aspect-video bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            {cameraActive && !cameraError ? (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
                {/* Minimal Reticle Guide */}
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-8">
                  <div className="w-full max-w-sm h-28 sm:h-36 relative">
                    <span className="absolute top-0 left-0 w-7 h-7 border-t-3 border-l-3 border-blue-400 rounded-tl-md" />
                    <span className="absolute top-0 right-0 w-7 h-7 border-t-3 border-r-3 border-blue-400 rounded-tr-md" />
                    <span className="absolute bottom-0 left-0 w-7 h-7 border-b-3 border-l-3 border-blue-400 rounded-bl-md" />
                    <span className="absolute bottom-0 right-0 w-7 h-7 border-b-3 border-r-3 border-blue-400 rounded-br-md" />
                  </div>
                </div>
              </>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
                <CameraOff className="w-10 h-10 text-slate-500" />
                <p className="text-sm text-slate-300 max-w-sm leading-relaxed">
                  {cameraError || '鏡頭已暫停掃描'}
                </p>
                <button
                  type="button"
                  onClick={() => setCameraActive(true)}
                  className="min-h-[44px] px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-xl transition-colors cursor-pointer"
                >
                  重新啟用鏡頭
                </button>
              </div>
            )}

            {/* Floating Camera Controls (Touch Target >= 44px) */}
            <div className="absolute top-3 right-3 flex items-center gap-2">
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  aria-label="切換補光燈"
                  className={`min-w-[44px] min-h-[44px] px-3 rounded-xl flex items-center justify-center border transition-colors cursor-pointer ${
                    torchOn
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-slate-900/80 text-slate-100 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Flashlight className="w-5 h-5" />
                </button>
              )}

              {devices.length > 1 && (
                <button
                  type="button"
                  onClick={cycleCamera}
                  aria-label="切換前後鏡頭"
                  className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-slate-900/80 text-slate-100 border border-slate-700 hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setCameraActive((v) => !v)}
                aria-label={cameraActive ? '暫停鏡頭' : '啟動鏡頭'}
                className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-slate-900/80 text-slate-100 border border-slate-700 hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                {cameraActive ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
              </button>
            </div>

            {isQuerying && (
              <div className="absolute bottom-3 left-3 bg-slate-900/90 border border-slate-700 px-3 py-1.5 rounded-lg text-xs text-blue-300 font-medium">
                正在查詢本地資料庫分撥代碼...
              </div>
            )}
          </div>

          {/* Desktop Action Strip */}
          <div className="hidden lg:flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setManualSheetOpen(true)}
              className="flex-1 min-h-[48px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Keyboard className="w-4 h-4" />
              手動輸入單號（條碼破損備援）
            </button>

            <div
              role="group"
              aria-label="掃描成功提示方式"
              className="min-h-[48px] p-1 bg-slate-900 border border-slate-700 rounded-xl inline-flex items-center gap-1 shrink-0"
            >
              <button
                type="button"
                onClick={() => handleSelectSoundMode('do')}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  soundMode === 'do'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                DO 聲
              </button>
              <button
                type="button"
                onClick={() => handleSelectSoundMode('tts')}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  soundMode === 'tts'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                讀出分撥代碼
              </button>
            </div>

            <button
              type="button"
              onClick={handleToggleSound}
              className="min-h-[48px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 rounded-xl text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
              {soundEnabled ? '提示音開啟' : '提示音靜音'}
            </button>
          </div>
        </div>

        {/* Right / Bottom: Dominant Dispatch Code Display & Recent Scans */}
        <div className="lg:col-span-6 space-y-5">
          {renderOutcomeCard()}

          {/* Recent Scans History (Zero-pill clean list) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-200">最近掃描紀錄</h3>
                <p className="text-[11px] text-slate-400 mt-0.5 font-mono-tabular">
                  僅同步近 {syncDays} 天活躍數據{typeof recentParcelsCount === 'number' ? ` (${recentParcelsCount} 筆)` : ''} · 支援歷史單號即時查核
                </p>
              </div>
              <span className="text-xs text-slate-400 font-mono-tabular">
                顯示最新 {Math.min(recentLogs.length, 6)} 筆
              </span>
            </div>

            {recentLogs.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                尚無掃描紀錄，掃描包裹後將即時同步顯示
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {recentLogs.slice(0, 6).map((log, idx) => {
                  const statusLabel =
                    log.resultStatus === 'SUCCESS'
                      ? '正常'
                      : log.resultStatus === 'DUPLICATE'
                      ? '重複'
                      : log.resultStatus === 'EXCEPTION'
                      ? '異常'
                      : '未建檔';

                  const statusColor =
                    log.resultStatus === 'SUCCESS'
                      ? 'text-emerald-400'
                      : log.resultStatus === 'DUPLICATE'
                      ? 'text-sky-400'
                      : log.resultStatus === 'EXCEPTION'
                      ? 'text-amber-400'
                      : 'text-rose-400';

                  return (
                    <div
                      key={log.id || `${log.trackingNumber}-${idx}`}
                      className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <span className={`text-xs font-semibold shrink-0 ${statusColor}`}>
                          {statusLabel}
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-mono-tabular text-slate-200 truncate">
                          {log.trackingNumber}
                        </span>
                      </div>

                      <div className="font-mono-tabular font-bold text-base text-white shrink-0">
                        {log.dispatchCode || '—'}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Fixed Thumb-Zone Bar (<= 15% viewport height) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-slate-950/95 backdrop-blur-md border-t border-slate-800 px-3 py-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setManualSheetOpen(true)}
          className="flex-1 min-w-0 min-h-[48px] px-3 bg-blue-600 active:scale-[0.98] text-white font-medium text-sm rounded-xl inline-flex items-center justify-center gap-1.5 transition-transform cursor-pointer whitespace-nowrap"
        >
          <Keyboard className="w-4 h-4 shrink-0" />
          <span className="truncate">手動輸入</span>
        </button>

        <div
          role="group"
          aria-label="掃描成功提示方式"
          className="min-h-[48px] p-1 bg-slate-900 border border-slate-700 rounded-xl inline-flex items-center gap-1 shrink-0"
        >
          <button
            type="button"
            onClick={() => handleSelectSoundMode('do')}
            className={`min-h-[38px] px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              soundMode === 'do'
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            DO 聲
          </button>
          <button
            type="button"
            onClick={() => handleSelectSoundMode('tts')}
            className={`min-h-[38px] px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              soundMode === 'tts'
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            讀代碼
          </button>
        </div>

        <button
          type="button"
          onClick={handleToggleSound}
          aria-label="切換音效"
          className="min-w-[48px] min-h-[48px] px-3 bg-slate-900 border border-slate-700 text-slate-100 rounded-xl inline-flex items-center justify-center shrink-0 cursor-pointer"
        >
          {soundEnabled ? <Volume2 className="w-5 h-5 text-emerald-400" /> : <VolumeX className="w-5 h-5 text-slate-400" />}
        </button>
      </div>

      {/* Manual Input Bottom Sheet / Modal */}
      {manualSheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setManualSheetOpen(false)}
        >
          <div
            className="w-full sm:max-w-md bg-slate-900 border border-slate-700 rounded-t-3xl sm:rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">手動輸入運單編號</h3>
              <button
                type="button"
                onClick={() => setManualSheetOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  请輸入條碼上的「运单编号」（例：DPK365150264050）
                </label>
                <input
                  type="text"
                  autoFocus
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="輸入單號..."
                  className="w-full min-h-[48px] px-4 py-3 bg-slate-950 border border-slate-700 rounded-xl text-base text-white font-mono-tabular uppercase focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={!manualInput.trim() || isQuerying}
                className="w-full min-h-[48px] bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium text-sm rounded-xl transition-colors cursor-pointer"
              >
                查詢分撥代碼
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
