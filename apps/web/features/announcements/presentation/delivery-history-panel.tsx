"use client";

import * as React from "react";
import { AlertTriangle, Check, Clock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
   channelDisplayName,
   formatDeliveryTime,
   friendlyDeliveryError,
   getAnnouncementEventDisplay,
   getAnnouncementStatusDisplay,
} from "../domain/announcement-display";
import type {
   AnnouncementGuildOptions,
   AnnouncementOutboxRowView,
} from "../domain/announcement.types";
import { TEAM_FORMATION_DECLINED_REASON } from "../domain/announcement.types";

function StatusIcon({ icon }: { icon: "check" | "clock" | "alert" }) {
   if (icon === "check") {
      return <Check aria-hidden="true" className="h-3.5 w-3.5" />;
   }
   if (icon === "clock") {
      return <Clock aria-hidden="true" className="h-3.5 w-3.5" />;
   }
   return <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />;
}

const STATUS_BADGE_CLASS = {
   success:
      "border-feedback-success/30 bg-feedback-success-bg text-feedback-success-text",
   neutral: "border-border-default bg-surface-elevated text-text-secondary",
   attention:
      "border-feedback-error/30 bg-feedback-error-bg text-feedback-error-text",
} as const;

export function DeliveryHistoryPanel({
   outbox,
   guildOptions,
   busyId,
   onRequeue,
}: {
   outbox: AnnouncementOutboxRowView[];
   guildOptions: AnnouncementGuildOptions;
   busyId: string | null;
   onRequeue: (outboxId: string) => void;
}) {
   return (
      <div className="mt-5 max-w-4xl">
         <div className="rounded-2xl border border-border-default bg-surface-primary p-5 sm:p-7">
            <h2 className="font-display text-xl font-semibold tracking-tight text-text-primary">
               Delivery history
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-text-muted">
               Recent messages HoldMeToIt has sent or scheduled for Discord.
            </p>

            {outbox.length === 0 ? (
               <div className="mt-4 rounded-xl border border-border-default bg-surface-secondary px-5 py-8 text-center">
                  <p className="text-sm font-medium text-text-primary">
                     No announcements have been sent yet
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-text-muted">
                     Messages will appear here after a challenge is created,
                     teams are formed, or the challenge starts or ends.
                  </p>
               </div>
            ) : (
               <ul className="mt-4 divide-y divide-border-default">
                  {outbox.map((row) => {
                     const event = getAnnouncementEventDisplay(row.kind);
                     const declined =
                        row.kind === "TEAM_FORMATION_DONE" &&
                        row.status === "SKIPPED" &&
                        row.lastError === TEAM_FORMATION_DECLINED_REASON;
                     const awaitingAcceptance =
                        row.status === "PENDING" && row.acceptReadyAt !== null;
                     const status = declined
                        ? {
                             label: "Declined",
                             tone: "neutral" as const,
                             icon: "clock" as const,
                          }
                        : awaitingAcceptance
                          ? {
                               label: "Awaiting acceptance",
                               tone: "neutral" as const,
                               icon: "clock" as const,
                            }
                          : getAnnouncementStatusDisplay(row.status);
                     const errorText = declined
                        ? null
                        : friendlyDeliveryError(row.status, row.lastError);
                     const canRetry =
                        row.status === "SENT" ||
                        row.status === "FAILED" ||
                        row.status === "SKIPPED";
                     const busy = busyId === row.id;

                     return (
                        <li
                           key={row.id}
                           className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                        >
                           <div className="min-w-0">
                              <p className="text-sm font-medium text-text-primary">
                                 {row.challengeTitle ?? event.label}
                              </p>
                              {row.challengeTitle ? (
                                 <p className="mt-0.5 text-xs font-medium text-text-secondary">
                                    {event.label}
                                 </p>
                              ) : null}
                              <p className="mt-1 text-sm leading-relaxed text-text-muted">
                                 {channelDisplayName(
                                    row.channelId,
                                    guildOptions.channels
                                 )}{" "}
                                 ·{" "}
                                 <span suppressHydrationWarning>
                                    {formatDeliveryTime(
                                       row.sentAt ?? row.createdAt
                                    )}
                                 </span>
                              </p>
                           </div>

                           <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                              <span
                                 className={cn(
                                    "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm font-medium",
                                    STATUS_BADGE_CLASS[status.tone]
                                 )}
                              >
                                 <StatusIcon icon={status.icon} />
                                 {status.label}
                              </span>

                              {errorText ? (
                                 <p className="max-w-xs text-sm leading-relaxed text-feedback-error-text sm:text-right">
                                    {errorText}
                                 </p>
                              ) : null}

                              {canRetry ? (
                                 <>
                                    <Button
                                       type="button"
                                       variant="outline"
                                       size="sm"
                                       data-testid={`retry-announcement-${row.id}`}
                                       disabled={busy}
                                       onClick={() => onRequeue(row.id)}
                                       className="min-h-11 sm:min-h-9"
                                    >
                                       <RefreshCw
                                          aria-hidden="true"
                                          className="h-3.5 w-3.5"
                                       />
                                       {busy ? "Retrying…" : "Retry"}
                                    </Button>
                                    <details className="w-full max-w-xs text-xs text-text-muted sm:text-right">
                                       <summary className="flex min-h-8 cursor-pointer items-center text-xs text-text-muted sm:justify-end">
                                          Technical details
                                       </summary>
                                       <dl className="mt-1 space-y-1 text-left sm:text-right">
                                          <div>
                                             <dt className="inline">
                                                Attempts:{" "}
                                             </dt>
                                             <dd className="inline text-text-secondary">
                                                {row.attempts}
                                             </dd>
                                          </div>
                                          <div>
                                             <dt className="inline">Error: </dt>
                                             <dd className="inline break-all font-mono text-text-secondary">
                                                {row.lastError ??
                                                   "None recorded"}
                                             </dd>
                                          </div>
                                          <div>
                                             <dt className="inline">
                                                Queue key:{" "}
                                             </dt>
                                             <dd className="inline break-all font-mono text-text-secondary">
                                                {row.dedupeKey}
                                             </dd>
                                          </div>
                                       </dl>
                                    </details>
                                 </>
                              ) : null}
                           </div>
                        </li>
                     );
                  })}
               </ul>
            )}
         </div>
      </div>
   );
}
