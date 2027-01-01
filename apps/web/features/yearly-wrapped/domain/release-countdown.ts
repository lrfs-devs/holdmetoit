// Pure countdown math for the locked Yearly Wrapped Home card.
// No React, Next.js, Prisma or clock side effects (Law L7).

export function remainingMs(
   unlocksAt: string | number | Date | null | undefined,
   nowMs: number
): number {
   if (unlocksAt === null || unlocksAt === undefined) return 0;
   const target = new Date(unlocksAt).getTime();
   if (!Number.isFinite(target) || !Number.isFinite(nowMs)) return 0;
   return Math.max(0, target - nowMs);
}

export function countdownParts(ms: number) {
   const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
   const total = Math.floor(safeMs / 1000);
   const days = Math.floor(total / 86_400);
   const hours = Math.floor((total % 86_400) / 3_600);
   const minutes = Math.floor((total % 3_600) / 60);
   const seconds = total % 60;
   return { days, hours, minutes, seconds };
}

export function formatCountdown(ms: number): string {
   const { days, hours, minutes, seconds } = countdownParts(ms);
   const pad = (n: number) => String(n).padStart(2, "0");
   const clock = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
   return days > 0 ? `${days}d ${clock}` : clock;
}
