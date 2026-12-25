import { motion } from 'motion/react';
import { SplashPontoAnimation } from '../SplashPontoAnimation';

export const SPLASH_LOGO_SRC = '/assets/aistudio/2739ef24-4de9-4140-923f-e4089e254503_01464727.png';
export const SPLASH_BG_SRC = '/assets/aistudio/fdcc8b99-0252-413a-a737-5b76cecc6b6d_a1ca81b4.png';

interface SplashScreenProps {
  durationMs?: number;
  onFinish?: () => void;
}

export default function SplashScreen({ onFinish }: SplashScreenProps) {
  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.45, ease: 'easeInOut' } }}
      className="fixed inset-0 w-screen h-[100dvh] z-[100] flex flex-col items-center justify-center overflow-hidden select-none px-6 bg-[#040914]"
    >
      {/* Full-screen background image edge-to-edge */}
      <img
        src={SPLASH_BG_SRC}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover object-center"
      />

      {/* Subtle contrast overlay so the logo and progress bar stay clearly legible */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(4, 9, 20, 0.45) 0%, rgba(4, 9, 20, 0.30) 55%, rgba(4, 9, 20, 0.65) 100%)'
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

        {/* Walking-to-totem transparent video animation over the blue splash background */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.4 }}
          className="w-full max-w-sm bg-transparent"
        >
          <SplashPontoAnimation onFinish={onFinish} />
        </motion.div>
      </div>
    </motion.div>
  );
}
