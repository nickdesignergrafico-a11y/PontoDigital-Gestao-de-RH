import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './hooks/useAuth';
import LoginPage from './components/auth/Login';
import Dashboard from './components/layout/Dashboard';
import SplashScreen, { SPLASH_LOGO_SRC } from './components/common/SplashScreen';
import { signOut } from 'firebase/auth';
import { auth } from './lib/firebase';
import { LogOut, ShieldAlert } from 'lucide-react';
import { AnimatePresence } from 'motion/react';

const SPLASH_DURATION_MS = 5000;

function AppContent() {
  const { user, loading } = useAuth();
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    if (splashDone) return;
    // Fallback de segurança caso o navegador bloqueie ou atrase a reprodução do vídeo
    const timer = window.setTimeout(() => {
      setSplashDone(true);
    }, SPLASH_DURATION_MS + 3000);

    return () => window.clearTimeout(timer);
  }, [splashDone]);

  const renderMainContent = () => {
    if (loading) {
      return (
        <div
          className="min-h-screen flex flex-col items-center justify-center text-white p-4"
          style={{
            background: 'radial-gradient(circle at 50% 38%, #102a5c 0%, #091326 55%, #040914 100%)'
          }}
        >
          <div className="flex flex-col items-center max-w-sm text-center">
            <img
              src={SPLASH_LOGO_SRC}
              alt="Ponto Digital"
              className="w-40 h-40 mb-5 object-contain drop-shadow-[0_12px_28px_rgba(0,0,0,0.6)]"
            />
            <div className="flex items-center gap-2 text-xs text-slate-300 bg-slate-900/80 px-4 py-2 rounded-full border border-slate-700/70">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Finalizando conexões de segurança...</span>
            </div>
          </div>
        </div>
      );
    }

    if (user && user.active === false && user.role !== 'admin') {
      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-slate-900 text-white">
          <div className="w-full max-w-md bg-slate-800 border border-slate-700 rounded-3xl p-8 text-center shadow-2xl">
            <div className="w-16 h-16 bg-rose-500/10 text-rose-500 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-rose-500/20">
              <ShieldAlert className="w-9 h-9" />
            </div>
            <h2 className="text-2xl font-black text-white mb-2">Acesso Desativado</h2>
            <p className="text-slate-400 text-sm leading-relaxed mb-6">
              O seu cadastro foi desligado dos quadros da empresa. Você não possui mais acesso aos módulos de ponto, holerite, férias ou benefícios.
            </p>
            <div className="bg-slate-900/60 rounded-2xl p-4 border border-slate-700/50 mb-6 text-left">
              <p className="text-xs text-slate-400">Colaborador:</p>
              <p className="text-sm font-bold text-slate-200">{user.name || user.email}</p>
              {user.cpf && <p className="text-xs text-slate-500 font-mono mt-0.5">CPF: {user.cpf}</p>}
            </div>
            <button
              onClick={() => signOut(auth)}
              className="w-full py-3.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-rose-600/20"
            >
              <LogOut className="w-4 h-4" />
              Sair do Aplicativo
            </button>
          </div>
        </div>
      );
    }

    return user ? <Dashboard /> : <LoginPage />;
  };

  return (
    <>
      <AnimatePresence>
        {!splashDone && (
          <SplashScreen
            key="splash"
            durationMs={SPLASH_DURATION_MS}
            onFinish={() => setSplashDone(true)}
          />
        )}
      </AnimatePresence>
      {splashDone && renderMainContent()}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
