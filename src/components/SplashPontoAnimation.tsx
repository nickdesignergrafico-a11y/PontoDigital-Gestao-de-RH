import React, { useEffect, useRef, useState } from "react";

interface SplashPontoAnimationProps {
  onFinish?: () => void;
  srcVideo?: string;
}

const FIM_UTIL_SEGUNDOS = 5.0;
const LARGURA_PROCESSAMENTO = 480;
const ALTURA_PROCESSAMENTO = 270;
const TOTAL_PIXELS = LARGURA_PROCESSAMENTO * ALTURA_PROCESSAMENTO;
// O fundo preto puro do vídeo fica em 0..6, enquanto a borda e o tecido da camiseta ficam acima de 7
const LIMIAR_FUNDO_PRETO = 7;
const LIMIAR_RUIDO_ISOLADO = 14;
const LIMIAR_BORDA_SUAVE = 18;

// Buffers reutilizados entre frames para evitar pausas de coleta de lixo
const lumBuffer = new Uint8Array(TOTAL_PIXELS);
const fgRawBuffer = new Uint8Array(TOTAL_PIXELS);
const fgBuffer = new Uint8Array(TOTAL_PIXELS);
const barrierBuffer = new Uint8Array(TOTAL_PIXELS);
const bgBuffer = new Uint8Array(TOTAL_PIXELS);
const filaBuffer = new Int32Array(TOTAL_PIXELS);

function limparFundoPorBordas(
  ctx: CanvasRenderingContext2D,
  largura: number,
  altura: number
) {
  const frame = ctx.getImageData(0, 0, largura, altura);
  const data = frame.data;
  const totalPixels = largura * altura;

  // Limpa o canto superior esquerdo antes do flood fill (selo do canto)
  const limiteLogoX = Math.floor(largura * 0.18);
  const limiteLogoY = Math.floor(altura * 0.14);

  fgRawBuffer.fill(0);
  barrierBuffer.fill(0);
  bgBuffer.fill(0);

  for (let y = 0; y < altura; y++) {
    const rowOff = y * largura;
    const dentroLogoY = y < limiteLogoY;
    for (let x = 0; x < largura; x++) {
      const idx = rowOff + x;
      const p = idx * 4;
      if (dentroLogoY && x < limiteLogoX) {
        data[p] = 0;
        data[p + 1] = 0;
        data[p + 2] = 0;
        data[p + 3] = 0;
        lumBuffer[idx] = 0;
        continue;
      }
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const lum = r > g ? (r > b ? r : b) : g > b ? g : b;
      lumBuffer[idx] = lum;
      if (lum > LIMIAR_FUNDO_PRETO) {
        fgRawBuffer[idx] = 1;
      }
    }
  }

  // Remove pequenos ruídos isolados de compressão no fundo preto puro
  fgBuffer.set(fgRawBuffer);
  for (let y = 1; y < altura - 1; y++) {
    const rowOff = y * largura;
    for (let x = 1; x < largura - 1; x++) {
      const idx = rowOff + x;
      if (fgRawBuffer[idx] && lumBuffer[idx] < LIMIAR_RUIDO_ISOLADO) {
        const vizinhos =
          fgRawBuffer[idx - 1] +
          fgRawBuffer[idx + 1] +
          fgRawBuffer[idx - largura] +
          fgRawBuffer[idx + largura] +
          fgRawBuffer[idx - largura - 1] +
          fgRawBuffer[idx - largura + 1] +
          fgRawBuffer[idx + largura - 1] +
          fgRawBuffer[idx + largura + 1];
        if (vizinhos <= 1) {
          fgBuffer[idx] = 0;
        }
      }
    }
  }

  // Dilata a barreira em 1px para selar pequenas falhas na borda escura da camiseta/boné/totem
  for (let y = 0; y < altura; y++) {
    const rowOff = y * largura;
    const y0 = y > 0 ? y - 1 : 0;
    const y1 = y < altura - 1 ? y + 1 : altura - 1;
    for (let x = 0; x < largura; x++) {
      if (!fgBuffer[rowOff + x]) continue;
      const x0 = x > 0 ? x - 1 : 0;
      const x1 = x < largura - 1 ? x + 1 : largura - 1;
      for (let ny = y0; ny <= y1; ny++) {
        const nOff = ny * largura;
        for (let nx = x0; nx <= x1; nx++) {
          barrierBuffer[nOff + nx] = 1;
        }
      }
    }
  }

  // Flood fill do fundo a partir das 4 bordas parando na barreira selada
  let inicio = 0;
  let fim = 0;

  const enfileirar = (x: number, y: number) => {
    if (x < 0 || x >= largura || y < 0 || y >= altura) return;
    const idx = y * largura + x;
    if (bgBuffer[idx] || barrierBuffer[idx]) return;
    bgBuffer[idx] = 1;
    filaBuffer[fim++] = idx;
  };

  for (let x = 0; x < largura; x++) {
    enfileirar(x, 0);
    enfileirar(x, altura - 1);
  }
  for (let y = 0; y < altura; y++) {
    enfileirar(0, y);
    enfileirar(largura - 1, y);
  }

  while (inicio < fim) {
    const idx = filaBuffer[inicio++];
    const x = idx % largura;
    const y = (idx - x) / largura;
    enfileirar(x - 1, y);
    enfileirar(x + 1, y);
    enfileirar(x, y - 1);
    enfileirar(x, y + 1);
  }

  // Expande o fundo 1px de volta apenas em pixels puramente escuros (não-fg) para manter contorno firme sem halo
  let expandCount = 0;
  for (let y = 1; y < altura - 1; y++) {
    const rowOff = y * largura;
    for (let x = 1; x < largura - 1; x++) {
      const idx = rowOff + x;
      if (!bgBuffer[idx] && !fgBuffer[idx]) {
        if (
          bgBuffer[idx - 1] ||
          bgBuffer[idx + 1] ||
          bgBuffer[idx - largura] ||
          bgBuffer[idx + largura]
        ) {
          filaBuffer[expandCount++] = idx;
        }
      }
    }
  }
  for (let i = 0; i < expandCount; i++) {
    bgBuffer[filaBuffer[i]] = 1;
  }

  // Aplica transparência alfa no fundo e suaviza apenas 1px da borda externa
  for (let idx = 0; idx < totalPixels; idx++) {
    if (bgBuffer[idx]) {
      data[idx * 4 + 3] = 0;
    }
  }

  for (let y = 1; y < altura - 1; y++) {
    const rowOff = y * largura;
    for (let x = 1; x < largura - 1; x++) {
      const idx = rowOff + x;
      if (bgBuffer[idx]) continue;

      const encostaNoFundo =
        bgBuffer[idx - 1] ||
        bgBuffer[idx + 1] ||
        bgBuffer[idx - largura] ||
        bgBuffer[idx + largura];

      if (encostaNoFundo) {
        const lum = lumBuffer[idx];
        if (lum < LIMIAR_BORDA_SUAVE) {
          const fator = Math.max(
            0.25,
            (lum - LIMIAR_FUNDO_PRETO) / (LIMIAR_BORDA_SUAVE - LIMIAR_FUNDO_PRETO)
          );
          data[idx * 4 + 3] = Math.round(data[idx * 4 + 3] * fator);
        }
      }
    }
  }

  ctx.putImageData(frame, 0, 0);
}

export function SplashPontoAnimation({
  onFinish,
  srcVideo = "/assets/aistudio/Ponto_Personagem_5s_efaacc5d.mp4",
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
