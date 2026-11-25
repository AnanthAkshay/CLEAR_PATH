"use client";

import { motion, useReducedMotion } from "framer-motion";

const EASE = [0.16, 1, 0.3, 1] as const;
const COLUMNS = 12;

/**
 * Route transition: twelve hairline columns sweep up across the viewport,
 * left to right, uncovering the new page. Content then enters on a short
 * stagger (see .page-stagger in globals.css). Templates remount on every
 * navigation, so the wipe replays per route without any exit bookkeeping.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();

  return (
    <>
      {reduced ? null : (
        <motion.div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-[60] flex"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
        >
          {Array.from({ length: COLUMNS }).map((_, index) => (
            <motion.span
              key={index}
              className="h-full flex-1 border-r border-hairline bg-bg last:border-r-0"
              initial={{ y: "0%" }}
              animate={{ y: "-100%" }}
              transition={{
                duration: 0.5,
                delay: index * 0.035,
                ease: EASE,
              }}
            />
          ))}
        </motion.div>
      )}
      <div className="page-stagger">{children}</div>
    </>
  );
}
