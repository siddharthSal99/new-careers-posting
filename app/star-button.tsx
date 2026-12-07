"use client";

import { useOptimistic, useTransition } from "react";
import { setStarredAction } from "./actions";

/** A ☆/★ toggle. Flips immediately and reverts if saving fails. */
export function StarButton({ jobId, starred }: { jobId: number; starred: boolean }) {
  const [optimistic, setOptimistic] = useOptimistic(starred);
  const [, startTransition] = useTransition();
  const label = optimistic ? "Unstar this job" : "Star this job";
  return (
    <button
      type="button"
      className={`star${optimistic ? " on" : ""}`}
      aria-pressed={optimistic}
      aria-label={label}
      title={label}
      onClick={() =>
        startTransition(async () => {
          setOptimistic(!optimistic);
          await setStarredAction(jobId, !optimistic);
        })
      }
    >
      {optimistic ? "★" : "☆"}
    </button>
  );
}
