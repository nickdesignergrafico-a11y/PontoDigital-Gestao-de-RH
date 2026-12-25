import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { format } from 'date-fns';
import { db } from '../lib/firebase';
import { PunchSchedule, User } from '../types';
import { parseFirestoreTimestamp } from '../lib/utils';
import { playPunchReminderSound } from '../lib/soundAlert';
import { createNotification, sendBrowserNotification } from '../lib/notifications';

export type PunchSlotType = 'entry' | 'lunch_out' | 'lunch_in' | 'exit';

export interface PunchSlot {
  type: PunchSlotType;
  label: string;
  time: string; // "HH:mm"
}

export interface ActivePunchAlert {
  type: PunchSlotType;
  label: string;
  scheduledTime: string;
  minutesLeft: number;
  triggeredAt: number;
}

export interface NextPunchInfo {
  type: PunchSlotType;
  label: string;
  time: string;
  minutesUntil: number;
}

const SLOT_LABELS: Record<PunchSlotType, string> = {
  entry: 'Entrada',
  lunch_out: 'Saída Almoço',
  lunch_in: 'Retorno Almoço',
  exit: 'Saída',
};

export function getDefaultPunchSchedule(workScale?: '12x36' | 'default'): PunchSchedule {
  if (workScale === '12x36') {
    return {
      enabled: true,
      entryTime: '06:00',
      lunchOutTime: '',
      lunchInTime: '',
      exitTime: '18:00',
    };
  }
  return {
    enabled: true,
    entryTime: '08:00',
    lunchOutTime: '12:00',
    lunchInTime: '13:00',
    exitTime: '17:00',
  };
}

export function resolvePunchSchedule(user: User | null): PunchSchedule {
  const defaults = getDefaultPunchSchedule(user?.workScale);
  if (!user?.punchSchedule) return defaults;
  return {
    enabled: user.punchSchedule.enabled !== false,
    entryTime: user.punchSchedule.entryTime ?? defaults.entryTime,
    lunchOutTime: user.punchSchedule.lunchOutTime ?? defaults.lunchOutTime,
    lunchInTime: user.punchSchedule.lunchInTime ?? defaults.lunchInTime,
    exitTime: user.punchSchedule.exitTime ?? defaults.exitTime,
  };
}

function parseTimeToTodayDate(hhmm: string, baseDate: Date): Date | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  const d = new Date(baseDate);
  d.setHours(h, m, 0, 0);
  return d;
}

function buildSlots(schedule: PunchSchedule): PunchSlot[] {
  const raw: { type: PunchSlotType; time?: string }[] = [
    { type: 'entry', time: schedule.entryTime },
    { type: 'lunch_out', time: schedule.lunchOutTime },
    { type: 'lunch_in', time: schedule.lunchInTime },
    { type: 'exit', time: schedule.exitTime },
  ];
  return raw
    .filter((s) => typeof s.time === 'string' && /^\d{2}:\d{2}$/.test(s.time.trim()))
    .map((s) => ({
      type: s.type,
      label: SLOT_LABELS[s.type],
      time: s.time!.trim(),
    }));
}

function getStorageKey(uid: string, dateStr: string, slotType: PunchSlotType) {
  return `pontodigital_punch_reminder_${uid}_${dateStr}_${slotType}`;
}

export function usePunchReminder(user: User | null) {
  const [punchedTypesToday, setPunchedTypesToday] = useState<Set<PunchSlotType>>(new Set());
  const [activeAlert, setActiveAlert] = useState<ActivePunchAlert | null>(null);
  const [nextPunchInfo, setNextPunchInfo] = useState<NextPunchInfo | null>(null);
  const dismissedKeysRef = useRef<Set<string>>(new Set());
  const punchedRef = useRef<Set<PunchSlotType>>(new Set());

  const schedule = useMemo(() => resolvePunchSchedule(user), [user]);
  const isActive = Boolean(user?.uid) && schedule.enabled && (user?.role !== 'admin' || Boolean(user?.punchSchedule?.enabled));

  // Mantém apenas UM listener leve de batidas do usuário (sem polling no Firestore)
  useEffect(() => {
    if (!user?.uid || !isActive) {
      setPunchedTypesToday(new Set());
      punchedRef.current = new Set();
      return;
    }

    const q = query(
      collection(db, 'attendance'),
      where('userId', '==', user.uid)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const punched = new Set<PunchSlotType>();

        snapshot.docs.forEach((d) => {
          const data = d.data() as { type?: PunchSlotType; timestamp?: any };
          if (!data.type || !data.timestamp) return;
          const dt = parseFirestoreTimestamp(data.timestamp);
          if (dt && !isNaN(dt.getTime()) && dt >= todayStart) {
            punched.add(data.type);
          }
        });

        punchedRef.current = punched;
        setPunchedTypesToday(punched);

        // Fecha o alerta automaticamente se o colaborador já bateu aquele ponto
        setActiveAlert((prev) => {
          if (prev && punched.has(prev.type)) {
            return null;
          }
          return prev;
        });
      },
      (err) => {
        console.warn('Aviso ao monitorar batidas para lembrete de ponto:', err);
      }
    );

    return () => unsubscribe();
  }, [user?.uid, isActive]);

  // Verifica em memória a cada 10s se falta <= 5 minutos para o próximo ponto
  useEffect(() => {
    if (!user?.uid || !isActive) {
      setActiveAlert(null);
      setNextPunchInfo(null);
      return;
    }

    const slots = buildSlots(schedule);
    if (slots.length === 0) {
      setActiveAlert(null);
      setNextPunchInfo(null);
      return;
    }

    const checkSchedule = () => {
      const now = new Date();
      const dateStr = format(now, 'yyyy-MM-dd');
      const punched = punchedRef.current;

      const entryDate = schedule.entryTime ? parseTimeToTodayDate(schedule.entryTime, now) : null;

      let closestFuture: NextPunchInfo | null = null;

      for (const slot of slots) {
        if (punched.has(slot.type)) continue;

        let target = parseTimeToTodayDate(slot.time, now);
        if (!target) continue;

        // Trata turno noturno (ex: 12x36 18:00 -> 06:00)
        if (slot.type === 'exit' && entryDate && target.getTime() < entryDate.getTime()) {
          if (now.getHours() >= entryDate.getHours()) {
            target = new Date(target.getTime() + 24 * 60 * 60 * 1000);
          }
        }

        const diffMs = target.getTime() - now.getTime();
        const minutesLeft = Math.ceil(diffMs / 60000);

        if (diffMs > 0) {
          if (!closestFuture || minutesLeft < closestFuture.minutesUntil) {
            closestFuture = {
              type: slot.type,
              label: slot.label,
              time: slot.time,
              minutesUntil: minutesLeft,
            };
          }
        }

        // Janela de alerta: entre 1 segundo e 5 minutos antes do horário agendado
        if (diffMs > 0 && diffMs <= 5 * 60 * 1000) {
          const storageKey = getStorageKey(user.uid, dateStr, slot.type);
          const alreadyTriggered = localStorage.getItem(storageKey) === '1';

          if (!dismissedKeysRef.current.has(storageKey)) {
            setActiveAlert((prev) => {
              if (prev && prev.type === slot.type && prev.scheduledTime === slot.time) {
                return { ...prev, minutesLeft: Math.max(1, minutesLeft) };
              }
              return {
                type: slot.type,
                label: slot.label,
                scheduledTime: slot.time,
                minutesLeft: Math.max(1, minutesLeft),
                triggeredAt: Date.now(),
              };
            });
          }

          if (!alreadyTriggered) {
            try {
              localStorage.setItem(storageKey, '1');
            } catch {
              // Ignora se storage estiver cheio
            }

            const title = `⏰ Faltam ${Math.max(1, minutesLeft)} min para bater o ponto!`;
            const body = `Seu horário de ${slot.label} está previsto para ${slot.time}. Não esqueça de registrar seu ponto.`;

            // 1. Toca alerta sonoro distinto + vibração imediatamente
            playPunchReminderSound(true);

            // 2. Exibe notificação do sistema operacional / PWA (sem tocar som duplicado)
            sendBrowserNotification(title, body, 'punch', true);

            // 3. Registra no Firestore e envia push de alta prioridade (desperta tela apagada)
            createNotification(user.uid, title, body, 'warning', 'punch').catch(() => {});
          }
        }
      }

      setNextPunchInfo(closestFuture);

      // Limpa alerta se o horário já passou há mais de 10 minutos
      setActiveAlert((prev) => {
        if (!prev) return null;
        if (punched.has(prev.type)) return null;
        const t = parseTimeToTodayDate(prev.scheduledTime, now);
        if (t && now.getTime() - t.getTime() > 10 * 60 * 1000) {
          return null;
        }
        return prev;
      });
    };

    checkSchedule();
    const interval = setInterval(checkSchedule, 10000);
    return () => clearInterval(interval);
  }, [user?.uid, isActive, schedule]);

  const dismissAlert = () => {
    if (activeAlert && user?.uid) {
      const dateStr = format(new Date(), 'yyyy-MM-dd');
      dismissedKeysRef.current.add(getStorageKey(user.uid, dateStr, activeAlert.type));
    }
    setActiveAlert(null);
  };

  const replaySound = () => {
    playPunchReminderSound(true);
  };

  return {
    schedule,
    isActive,
    punchedTypesToday,
    activeAlert,
    nextPunchInfo,
    dismissAlert,
    replaySound,
  };
}
