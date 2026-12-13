"use client";

interface PunishmentReasonBadgesProps {
   reasons: readonly string[];
   className?: string;
   testId?: string;
}

/**
 * Renders clear pill badges explaining why a participant was punished at lock.
 */
export function PunishmentReasonBadges({
   reasons,
   className = "",
   testId,
}: PunishmentReasonBadgesProps) {
   if (reasons.length === 0) {
      return null;
   }

   return (
      <div
         data-testid={testId}
         className={`flex flex-wrap items-center gap-1.5 ${className}`.trim()}
      >
         <span className="font-sans text-xs font-semibold text-text-secondary">
            Punished because:
         </span>
         {reasons.map((label) => (
            <span
               key={label}
               className="inline-flex items-center rounded-full border border-feedback-error/40 bg-feedback-error-bg px-2.5 py-0.5 font-sans text-xs font-semibold text-feedback-error-text"
            >
               {label}
            </span>
         ))}
      </div>
   );
}
