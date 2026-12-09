"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

/** Admin-controlled strip. With several announcements it rotates every 5s. */
export function AnnouncementBar({ messages }: { messages: string[] }) {
  const [index, setIndex] = useState(0);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (messages.length < 2 || reduce) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % messages.length), 5000);
    return () => clearInterval(id);
  }, [messages.length, reduce]);

  if (messages.length === 0) return null;
  return (
    <div className="bg-ink text-white" role="region" aria-label="Announcements">
      <div className="relative mx-auto flex h-9 max-w-7xl items-center justify-center overflow-hidden px-4">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={index}
            className="truncate text-center text-xs font-medium tracking-wide"
            initial={reduce ? false : { y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { y: -12, opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            {messages[index]}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}
