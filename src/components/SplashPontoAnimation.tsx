import React, { useEffect, useRef, useState } from "react";

interface SplashPontoAnimationProps {
  onFinish?: () => void;
  srcVideo?: string;
}

const FIM_UTIL_SEGUNDOS = 5.0;
const LARGURA_PROCESSAMENTO = 480;
const ALTURA_PROCESSAMENTO = 270;

function limparFundoPorBordas(
  ctx: CanvasRenderingContext2D,
  largura: number,
  altura: number
) {
  const frame = ctx.getImageData(0, 0, largura, altura);
  const data = frame.data;

  // Limpa o canto superior esquerdo
  const limiteLogoX = Math.floor(largura * 0.18);
  const limiteLogoY = Math.floor(altura * 0.14);
  for (let y = 0; y < limiteLogoY; y++) {
    for (let x = 0; x < limiteLogoX; x++) {
      data[(y * largura + x) * 4 + 3] = 0;
    }
  }

  // Área interna do visor do totem para preservar o filete verde da tela
  const visorX1 = Math.floor(largura * 0.6);
  const visorX2 = Math.floor(largura * 0.75);
  const visorY1 = Math.floor(altura * 0.21);
  const visorY2 = Math.floor(altura * 0.54);

  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      if (x >= visorX1 && x <= visorX2 && y >= visorY1 && y <= visorY2) {
        continue;
      }

      const i = (y * largura + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      const maxRB = Math.max(r, b);
      const excessoVerde = g - maxRB;

      // Fundo verde-limão (claro no alto e levemente sombreado perto dos pés)
      if (g > 85 && excessoVerde > 34 && b < g * 0.72) {
        data[i + 3] = 0;
      } else if (g > 70 && excessoVerde > 18 && b < g * 0.8) {
        // Suaviza o contorno e tira o reflexo verde (despill)
        const fator = 1 - (excessoVerde - 18) / 16;
        data[i + 3] = Math.round(data[i + 3] * Math.max(0, fator));
        data[i + 1] = maxRB;
      }
    }
  }

  ctx.putImageData(frame, 0, 0);
}

export function SplashPontoAnimation({
  onFinish,
  srcVideo = "/assets/aistudio/ClockInGreenScreen_ca9136d4.mp4",
}: SplashPontoAnimationProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const finalizouRef = useRef(false);
  const [progresso, setProgresso] = useState(0);

  const concluir = () => {
    if (finalizouRef.current) return;
    finalizouRef.current = true;
    onFinish?.();
  };

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const prefereMenosMovimento =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefereMenosMovimento) {
      setProgresso(100);
      const timer = setTimeout(concluir, 500);
      return () => clearTimeout(timer);
    }

    let frameId = 0;
    let finishTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const renderizarFrame = () => {
      if (cancelled) return;

      const tempoBruto = video.currentTime;

      // Mantém o último quadro visível do personagem/totem sem sobrescrever com o corte preto em ~5.0s
      if (video.readyState >= 2 && tempoBruto < 4.9) {
        ctx.clearRect(0, 0, LARGURA_PROCESSAMENTO, ALTURA_PROCESSAMENTO);
        ctx.drawImage(
          video,
          0,
          0,
          LARGURA_PROCESSAMENTO,
          ALTURA_PROCESSAMENTO
        );
        limparFundoPorBordas(ctx, LARGURA_PROCESSAMENTO, ALTURA_PROCESSAMENTO);
      }

      const tempoAtual = Math.min(tempoBruto, FIM_UTIL_SEGUNDOS);
      const pct = Math.min(
        100,
        Math.round((tempoAtual / FIM_UTIL_SEGUNDOS) * 100)
      );
      setProgresso(pct);

      if (tempoBruto >= FIM_UTIL_SEGUNDOS) {
        video.pause();
        setProgresso(100);
        finishTimer = setTimeout(concluir, 300);
        return;
      }

      frameId = requestAnimationFrame(renderizarFrame);
    };

    const iniciar = () => {
      if (cancelled) return;
      try {
        video.currentTime = 0;
      } catch {
        // Ignora caso o vídeo ainda não permita seek
      }
      video
        .play()
        .then(() => {
          if (!cancelled) {
            frameId = requestAnimationFrame(renderizarFrame);
          }
        })
        .catch(() => {
          setProgresso(100);
          finishTimer = setTimeout(concluir, 400);
        });
    };

    if (video.readyState >= 2) {
      iniciar();
    } else {
      video.addEventListener("loadeddata", iniciar, { once: true });
      video.load();
    }

    return () => {
      cancelled = true;
      video.removeEventListener("loadeddata", iniciar);
      cancelAnimationFrame(frameId);
      if (finishTimer) clearTimeout(finishTimer);
      video.pause();
    };
  }, []);

  const bateuPonto = progresso >= 95;

  return (
    <div className="w-full max-w-sm mx-auto px-4 select-none bg-transparent">
      {/* Vídeo oculto usado apenas como fonte de quadros (mantido no layout em 1px para compatibilidade iOS/WebView) */}
      <video
        ref={videoRef}
        src={srcVideo}
        muted
        playsInline
        preload="auto"
        className="pointer-events-none absolute h-px w-px opacity-0"
      />

      {/* Canvas com fundo 100% transparente sobre a imagem azulada da splash */}
      <div className="relative h-44 w-full overflow-hidden bg-transparent">
        <canvas
          ref={canvasRef}
          width={LARGURA_PROCESSAMENTO}
          height={ALTURA_PROCESSAMENTO}
          className="h-full w-full object-contain object-bottom bg-transparent"
        />
      </div>

      {/* Barra de progresso alinhada abaixo dos pés e do totem */}
      <div className="h-2.5 w-full rounded-full bg-white/20 overflow-hidden backdrop-blur-xs">
        <div
          className="h-full rounded-full transition-colors duration-200"
          style={{
            width: `${progresso}%`,
            backgroundColor: bateuPonto ? "#22c55e" : "#38bdf8",
          }}
        />
      </div>

      <p className="mt-2 text-center text-xs font-medium text-sky-100">
        {bateuPonto ? "Ponto registrado!" : `Carregando... ${progresso}%`}
      </p>
    </div>
  );
}
