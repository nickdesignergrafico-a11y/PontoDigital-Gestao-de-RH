import { motion } from 'motion/react';

export const SPLASH_LOGO_SRC = '/assets/aistudio/22a5bc49-1adb-4b41-88db-4f39817995b1_01464727.png';
export const SPLASH_BG_SRC = '/assets/aistudio/fdcc8b99-0252-413a-a737-5b76cecc6b6d_a1ca81b4.png';

interface SplashScreenProps {
  durationMs?: number;
}

export default function SplashScreen({ durationMs = 5000 }: SplashScreenProps) {
  const durationSec = durationMs / 1000;

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.45, ease: 'easeInOut' } }}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden select-none px-6 bg-[#040914]"
    >
      {/* Ambient blurred fill for wide/landscape screens */}
      <img
        src={SPLASH_BG_SRC}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-45 hidden md:block"
      />

      {/* Main crisp splash background image */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative w-full h-full md:max-w-[520px] md:h-full overflow-hidden">
          <img
            src={SPLASH_BG_SRC}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover object-center"
          />
          {/* Soft edge blending on wider viewports */}
          <div
            className="hidden md:block absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, #040914 0%, transparent 12%, transparent 88%, #040914 100%)'
            }}
          />
        </div>
      </div>

      {/* Subtle contrast overlay so the logo and progress bar stay clearly legible */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(4, 9, 20, 0.55) 0%, rgba(4, 9, 20, 0.35) 55%, rgba(4, 9, 20, 0.72) 100%)'
        }}
      />

      <div className="relative z-10 flex flex-col items-center max-w-xs sm:max-w-sm w-full text-center">
        {/* Main Emblem */}
        <motion.div
          initial={{ scale: 0.82, opacity: 0, y: 14 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          className="relative mb-5 flex items-center justify-center"
        >
          <div className="absolute inset-4 rounded-full bg-slate-950/55 blur-2xl" />
          <img
            src={SPLASH_LOGO_SRC}
            alt="Ponto Digital"
            className="relative w-52 h-52 sm:w-60 sm:h-60 object-contain drop-shadow-[0_18px_36px_rgba(0,0,0,0.85)]"
          />
        </motion.div>

        {/* Subtitle */}
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35, duration: 0.5 }}
          className="text-xs sm:text-sm font-bold tracking-wide text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] bg-slate-950/55 backdrop-blur-sm px-4 py-1.5 rounded-full border border-white/15 mb-6"
        >
          Controle de Ponto & Holerites Digitais
        </motion.p>

        {/* 5-second progress bar */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4, duration: 0.4 }}
          className="w-full max-w-[230px] flex flex-col items-center gap-2.5 bg-slate-950/65 backdrop-blur-md px-4 py-3 rounded-2xl border border-white/15 shadow-2xl"
        >
          <div className="w-full h-1.5 bg-slate-800/95 rounded-full overflow-hidden border border-white/10 shadow-inner">
            <motion.div
              initial={{ width: '0%' }}
              animate={{ width: '100%' }}
              transition={{ duration: durationSec, ease: 'linear' }}
              className="h-full rounded-full bg-gradient-to-r from-blue-500 via-cyan-400 to-amber-400 shadow-[0_0_12px_rgba(56,189,248,0.65)]"
            />
          </div>

          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>Inicializando sistema seguro...</span>
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
}
